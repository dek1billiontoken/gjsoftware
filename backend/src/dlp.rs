use std::collections::HashMap;

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::{DateTime, Duration, Utc};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::{
    auth::UserRole,
    error::{AppError, AppResult},
};

const ENC_PREFIX: &str = "enc:v1:";

/// AES-256-GCM field-level cipher for encrypting Patient Health Information (PHI) at rest in SQLite.
#[derive(Clone)]
pub struct PhiCipher {
    key_bytes: [u8; 32],
}

impl PhiCipher {
    pub fn from_passphrase(secret: &str) -> Self {
        let digest = Sha256::digest(format!("gjsoftware:phi:v1:{secret}").as_bytes());
        let mut key_bytes = [0u8; 32];
        key_bytes.copy_from_slice(&digest);
        Self { key_bytes }
    }

    pub fn encrypt(&self, plaintext: &str) -> AppResult<String> {
        let cipher = Aes256Gcm::new_from_slice(&self.key_bytes)
            .map_err(|e| AppError::Database(format!("cipher init error: {e}")))?;
        let mut nonce_bytes = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|e| AppError::Database(format!("phi encrypt error: {e}")))?;

        let mut combined = Vec::with_capacity(12 + ciphertext.len());
        combined.extend_from_slice(&nonce_bytes);
        combined.extend_from_slice(&ciphertext);
        Ok(format!("{ENC_PREFIX}{}", STANDARD.encode(combined)))
    }

    pub fn decrypt(&self, stored: &str) -> String {
        let Some(b64) = stored.strip_prefix(ENC_PREFIX) else {
            return stored.to_string();
        };
        let Ok(combined) = STANDARD.decode(b64) else {
            return "[ENCRYPTED_PHI]".to_string();
        };
        if combined.len() <= 12 {
            return "[ENCRYPTED_PHI]".to_string();
        }
        let Ok(cipher) = Aes256Gcm::new_from_slice(&self.key_bytes) else {
            return "[ENCRYPTED_PHI]".to_string();
        };
        let (nonce_bytes, ct) = combined.split_at(12);
        let nonce = Nonce::from_slice(nonce_bytes);
        match cipher.decrypt(nonce, ct) {
            Ok(plain) => String::from_utf8(plain).unwrap_or_else(|_| "[ENCRYPTED_PHI]".to_string()),
            Err(_) => "[ENCRYPTED_PHI]".to_string(),
        }
    }
}

/// PDPA Data Minimization: mask patient identity fields for roles that do not require full PHI.
pub fn should_mask_phi(role: &UserRole) -> bool {
    matches!(role, UserRole::Storekeeper)
}

pub fn mask_patient_name(name: &str) -> String {
    name.split_whitespace()
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => format!("{first}***"),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn mask_hn(hn: &str) -> String {
    let chars: Vec<char> = hn.chars().collect();
    if chars.len() <= 4 {
        return "***".to_string();
    }
    let tail: String = chars[chars.len() - 3..].iter().collect();
    format!("HN***{tail}")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DlpStatusSummary {
    pub phi_encryption_at_rest: String,
    pub pdpa_role_masking_enabled: bool,
    pub cache_control_no_store: bool,
    pub max_failed_logins: u32,
    pub max_exports_per_10m: usize,
    pub active_lockouts: usize,
    pub blocked_exfiltration_attempts: u64,
}

#[derive(Debug, Default)]
pub struct DlpGuard {
    failed_logins: HashMap<String, (u32, DateTime<Utc>)>,
    locked_until: HashMap<String, DateTime<Utc>>,
    export_timestamps: HashMap<String, Vec<DateTime<Utc>>>,
    query_timestamps: HashMap<String, Vec<DateTime<Utc>>>,
    pub blocked_attempts: u64,
}

impl DlpGuard {
    pub const MAX_FAILED_LOGINS: u32 = 5;
    pub const LOCKOUT_MINUTES: i64 = 5;
    pub const MAX_EXPORTS_PER_10M: usize = 5;
    pub const MAX_SENSITIVE_QUERIES_PER_5M: usize = 30;

    pub fn check_login_allowed(&mut self, username: &str) -> AppResult<()> {
        let key = username.trim().to_lowercase();
        let now = Utc::now();
        if let Some(&until) = self.locked_until.get(&key) {
            if until > now {
                self.blocked_attempts += 1;
                let secs = (until - now).num_seconds().max(1);
                return Err(AppError::TooManyRequests(format!(
                    "บัญชีถูกล็อกชั่วคราวจากการกรอกรหัสผ่านผิดเกินกำหนด (รออีก {secs} วินาที)"
                )));
            }
            self.locked_until.remove(&key);
            self.failed_logins.remove(&key);
        }
        Ok(())
    }

    /// Returns `true` if this failure triggered a new account lockout.
    pub fn record_failed_login(&mut self, username: &str) -> bool {
        let key = username.trim().to_lowercase();
        let now = Utc::now();
        let entry = self.failed_logins.entry(key.clone()).or_insert((0, now));
        if now - entry.1 > Duration::minutes(10) {
            *entry = (1, now);
            return false;
        }
        entry.0 += 1;
        entry.1 = now;
        if entry.0 >= Self::MAX_FAILED_LOGINS {
            self.locked_until
                .insert(key, now + Duration::minutes(Self::LOCKOUT_MINUTES));
            return true;
        }
        false
    }

    pub fn clear_failed_login(&mut self, username: &str) {
        let key = username.trim().to_lowercase();
        self.failed_logins.remove(&key);
        self.locked_until.remove(&key);
    }

    pub fn check_export_quota(&mut self, username: &str) -> AppResult<()> {
        let now = Utc::now();
        let window = Duration::minutes(10);
        let list = self.export_timestamps.entry(username.to_string()).or_default();
        list.retain(|ts| now - *ts <= window);
        if list.len() >= Self::MAX_EXPORTS_PER_10M {
            self.blocked_attempts += 1;
            return Err(AppError::TooManyRequests(
                "เกินโควต้าการส่งออกข้อมูล (สูงสุด 5 ครั้งต่อ 10 นาที) — ระบบ DLP บันทึกเหตุการณ์แล้ว"
                    .into(),
            ));
        }
        list.push(now);
        Ok(())
    }

    pub fn check_sensitive_query_quota(&mut self, username: &str) -> AppResult<()> {
        let now = Utc::now();
        let window = Duration::minutes(5);
        let list = self.query_timestamps.entry(username.to_string()).or_default();
        list.retain(|ts| now - *ts <= window);
        if list.len() >= Self::MAX_SENSITIVE_QUERIES_PER_5M {
            self.blocked_attempts += 1;
            return Err(AppError::TooManyRequests(
                "ตรวจพบการค้นหาข้อมูลผู้ป่วยถี่ผิดปกติ — ถูกระงับชั่วคราวโดยระบบ DLP".into(),
            ));
        }
        list.push(now);
        Ok(())
    }

    pub fn summary(&self) -> DlpStatusSummary {
        let now = Utc::now();
        let active_lockouts = self.locked_until.values().filter(|&&t| t > now).count();
        DlpStatusSummary {
            phi_encryption_at_rest: "AES-256-GCM (Per-record 96-bit Nonce)".to_string(),
            pdpa_role_masking_enabled: true,
            cache_control_no_store: true,
            max_failed_logins: Self::MAX_FAILED_LOGINS,
            max_exports_per_10m: Self::MAX_EXPORTS_PER_10M,
            active_lockouts,
            blocked_exfiltration_attempts: self.blocked_attempts,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phi_cipher_encrypts_and_decrypts_with_unique_nonces() {
        let cipher = PhiCipher::from_passphrase("hospital-secret-key");
        let e1 = cipher.encrypt("นายสมชาย วัฒนากูล").unwrap();
        let e2 = cipher.encrypt("นายสมชาย วัฒนากูล").unwrap();
        assert!(e1.starts_with(ENC_PREFIX));
        assert_ne!(e1, e2); // random nonce ensures semantic security
        assert!(!e1.contains("สมชาย"));
        assert_eq!(cipher.decrypt(&e1), "นายสมชาย วัฒนากูล");
        assert_eq!(cipher.decrypt(&e2), "นายสมชาย วัฒนากูล");
    }

    #[test]
    fn pdpa_masking_hides_patient_identity() {
        assert_eq!(mask_patient_name("นายสมชาย วัฒนากูล"), "น*** ว***");
        assert_eq!(mask_hn("HN6901042"), "HN***042");
    }

    #[test]
    fn dlp_guard_blocks_brute_force_and_bulk_exports() {
        let mut guard = DlpGuard::default();
        for _ in 0..4 {
            assert!(!guard.record_failed_login("pharm1"));
        }
        assert!(guard.record_failed_login("pharm1"));
        assert!(guard.check_login_allowed("pharm1").is_err());

        for _ in 0..DlpGuard::MAX_EXPORTS_PER_10M {
            assert!(guard.check_export_quota("admin").is_ok());
        }
        assert!(guard.check_export_quota("admin").is_err());
    }
}
