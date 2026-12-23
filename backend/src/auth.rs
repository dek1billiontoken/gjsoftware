use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{Duration, Utc};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UserRole {
    Admin,
    Pharmacist,
    Doctor,
    Nurse,
    Storekeeper,
}

impl UserRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Admin => "admin",
            Self::Pharmacist => "pharmacist",
            Self::Doctor => "doctor",
            Self::Nurse => "nurse",
            Self::Storekeeper => "storekeeper",
        }
    }

    pub fn parse(value: &str) -> AppResult<Self> {
        match value {
            "admin" => Ok(Self::Admin),
            "pharmacist" => Ok(Self::Pharmacist),
            "doctor" => Ok(Self::Doctor),
            "nurse" => Ok(Self::Nurse),
            "storekeeper" => Ok(Self::Storekeeper),
            other => Err(AppError::Database(format!("invalid role: {other}"))),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthUser {
    pub id: String,
    pub username: String,
    pub full_name: String,
    pub role: UserRole,
    pub department: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenClaims {
    pub sub: String,
    pub username: String,
    pub full_name: String,
    pub role: UserRole,
    pub department: String,
    pub exp: i64,
}

pub fn hash_password(username: &str, password: &str) -> String {
    // Iterative salted SHA-256 (10,000 rounds) for zero-dependency portable password storage
    let mut digest = Sha256::digest(format!("gjsoftware:v2:{username}:{password}").as_bytes());
    for _ in 0..10_000 {
        let mut h = Sha256::new();
        h.update(digest);
        h.update(b":gj-salt");
        digest = h.finalize();
    }
    hex::encode(digest)
}

pub fn verify_password(username: &str, password: &str, expected_hash: &str) -> bool {
    let actual = hash_password(username, password);
    constant_time_eq(actual.as_bytes(), expected_hash.as_bytes())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn issue_token(user: &AuthUser, secret: &str) -> AppResult<String> {
    let claims = TokenClaims {
        sub: user.id.clone(),
        username: user.username.clone(),
        full_name: user.full_name.clone(),
        role: user.role.clone(),
        department: user.department.clone(),
        exp: (Utc::now() + Duration::hours(12)).timestamp(),
    };
    let header_b64 = URL_SAFE_NO_PAD.encode(r#"{"alg":"HS256","typ":"JWT"}"#);
    let payload_json = serde_json::to_vec(&claims)
        .map_err(|e| AppError::Database(format!("token serialize error: {e}")))?;
    let payload_b64 = URL_SAFE_NO_PAD.encode(payload_json);
    let signing_input = format!("{header_b64}.{payload_b64}");

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|e| AppError::Database(format!("hmac init error: {e}")))?;
    mac.update(signing_input.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());

    Ok(format!("{signing_input}.{sig_b64}"))
}

pub fn verify_token(token: &str, secret: &str) -> AppResult<AuthUser> {
    let mut parts = token.split('.');
    let Some(header_b64) = parts.next() else {
        return Err(AppError::Unauthorized("malformed token".into()));
    };
    let Some(payload_b64) = parts.next() else {
        return Err(AppError::Unauthorized("malformed token".into()));
    };
    let Some(sig_b64) = parts.next() else {
        return Err(AppError::Unauthorized("malformed token".into()));
    };
    if parts.next().is_some() {
        return Err(AppError::Unauthorized("malformed token".into()));
    }

    let signing_input = format!("{header_b64}.{payload_b64}");
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|e| AppError::Database(format!("hmac init error: {e}")))?;
    mac.update(signing_input.as_bytes());
    let expected_sig = mac.finalize().into_bytes();
    let provided_sig = URL_SAFE_NO_PAD
        .decode(sig_b64)
        .map_err(|_| AppError::Unauthorized("invalid token signature encoding".into()))?;
    if !constant_time_eq(&expected_sig, &provided_sig) {
        return Err(AppError::Unauthorized("invalid token signature".into()));
    }

    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_b64)
        .map_err(|_| AppError::Unauthorized("invalid token payload".into()))?;
    let claims: TokenClaims = serde_json::from_slice(&payload_bytes)
        .map_err(|_| AppError::Unauthorized("invalid token claims".into()))?;
    if claims.exp < Utc::now().timestamp() {
        return Err(AppError::Unauthorized("token expired".into()));
    }

    Ok(AuthUser {
        id: claims.sub,
        username: claims.username,
        full_name: claims.full_name,
        role: claims.role,
        department: claims.department,
    })
}

pub fn require_roles(user: &AuthUser, allowed: &[UserRole]) -> AppResult<()> {
    if allowed.contains(&user.role) {
        Ok(())
    } else {
        Err(AppError::Forbidden(format!(
            "role '{}' does not have permission for this action",
            user.role.as_str()
        )))
    }
}
