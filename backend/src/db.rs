use std::{fs, path::Path};

use chrono::{DateTime, NaiveDate, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{
    auth::{hash_password, verify_password, AuthUser, UserRole},
    dlp::PhiCipher,
    error::{AppError, AppResult},
    models::{
        AuditLogEntry, BarcodeLookupResult, ComplianceReport, ControlledDispenseRecord,
        ControlledSchedule, CreateDrugRequest, CreatePrescriptionRequest, CreateTransferRequest, CreateUserRequest,
        DashboardSummary, DrugLot, DrugMaster, LotStatus, NearExpiryLotView, PackageTier,
        PatientDispenseRecord, PatientLocationUpdateRequest, PatientPortalMedItem,
        PatientPortalView, PatientRegistryEntry, PatientSelfRegisterRequest, UpsertPatientRequest,
        Prescription, PrescriptionItem, RecallLotDetail, RecallPatientExposure, RecallReport,
        ReceiveLotRequest, ReorderSuggestion, RxStatus, SafetyAlert, TransferStatus, WardTransfer,
    },
    seed::{build_seed_data, default_packages},
};

pub struct PharmacyDb {
    conn: Connection,
    pub packages: Vec<PackageTier>,
    phi_cipher: PhiCipher,
}

impl PharmacyDb {
    pub fn open(path: &Path, phi_secret: &str) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| AppError::Database(format!("failed to create db dir: {e}")))?;
            }
        }
        let conn = Connection::open(path)?;
        let mut db = Self {
            conn,
            packages: default_packages(),
            phi_cipher: PhiCipher::from_passphrase(phi_secret),
        };
        db.init_schema()?;
        db.seed_if_empty()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let conn = Connection::open_in_memory()?;
        let mut db = Self {
            conn,
            packages: default_packages(),
            phi_cipher: PhiCipher::from_passphrase("test-phi-secret"),
        };
        db.init_schema()?;
        db.seed_if_empty()?;
        Ok(db)
    }

    fn init_schema(&self) -> AppResult<()> {
        self.conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL,
                department TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS drug_master (
                id TEXT PRIMARY KEY,
                code_24 TEXT NOT NULL UNIQUE,
                tmt_code TEXT NOT NULL,
                generic_name TEXT NOT NULL,
                brand_name TEXT NOT NULL,
                dosage_form TEXT NOT NULL,
                strength TEXT NOT NULL,
                base_unit TEXT NOT NULL,
                pack_unit TEXT NOT NULL,
                pack_size INTEGER NOT NULL CHECK (pack_size > 0),
                nlem_category TEXT NOT NULL,
                is_had INTEGER NOT NULL DEFAULT 0,
                is_lasa INTEGER NOT NULL DEFAULT 0,
                is_cold_chain INTEGER NOT NULL DEFAULT 0,
                controlled_schedule TEXT NOT NULL DEFAULT 'none',
                min_stock INTEGER NOT NULL DEFAULT 0,
                max_stock INTEGER NOT NULL DEFAULT 0,
                unit_cost_thb REAL NOT NULL DEFAULT 0,
                reimbursement_schemes TEXT NOT NULL DEFAULT '[]',
                barcodes TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS drug_lots (
                id TEXT PRIMARY KEY,
                drug_id TEXT NOT NULL REFERENCES drug_master(id),
                location_code TEXT NOT NULL,
                lot_number TEXT NOT NULL,
                vendor TEXT NOT NULL,
                manufactured_date TEXT NOT NULL,
                expiry_date TEXT NOT NULL,
                qty_on_hand INTEGER NOT NULL CHECK (qty_on_hand >= 0),
                unit_barcode TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                received_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_drug_lots_fefo
                ON drug_lots (drug_id, location_code, status, expiry_date ASC);
            CREATE INDEX IF NOT EXISTS idx_drug_lots_number
                ON drug_lots (lot_number);
            CREATE INDEX IF NOT EXISTS idx_drug_lots_barcode
                ON drug_lots (unit_barcode);

            CREATE TABLE IF NOT EXISTS ward_transfers (
                id TEXT PRIMARY KEY,
                transfer_no TEXT NOT NULL UNIQUE,
                from_location TEXT NOT NULL,
                to_location TEXT NOT NULL,
                drug_id TEXT NOT NULL REFERENCES drug_master(id),
                drug_name TEXT NOT NULL,
                lot_id TEXT REFERENCES drug_lots(id),
                lot_number TEXT,
                quantity INTEGER NOT NULL CHECK (quantity > 0),
                status TEXT NOT NULL,
                requested_by TEXT NOT NULL,
                approved_by TEXT,
                received_by TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS prescriptions (
                id TEXT PRIMARY KEY,
                rx_no TEXT NOT NULL UNIQUE,
                patient_hn TEXT NOT NULL,
                patient_name TEXT NOT NULL,
                visit_type TEXT NOT NULL,
                ward_code TEXT,
                coverage_scheme TEXT NOT NULL,
                allergies TEXT NOT NULL DEFAULT '[]',
                prescribed_by TEXT NOT NULL,
                status TEXT NOT NULL,
                items TEXT NOT NULL,
                safety_alerts TEXT NOT NULL DEFAULT '[]',
                verified_by TEXT,
                dispensed_by TEXT,
                co_signer TEXT,
                administered_by TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS patients (
                patient_hn TEXT PRIMARY KEY,
                patient_name TEXT NOT NULL,
                phone TEXT NOT NULL DEFAULT '',
                date_of_birth TEXT NOT NULL DEFAULT '',
                coverage_scheme TEXT NOT NULL DEFAULT 'UC',
                allergies_json TEXT NOT NULL DEFAULT '[]',
                chronic_conditions_json TEXT NOT NULL DEFAULT '[]',
                address TEXT NOT NULL DEFAULT '',
                latitude REAL,
                longitude REAL,
                pdpa_consent INTEGER NOT NULL DEFAULT 0,
                pdpa_consent_version TEXT NOT NULL DEFAULT '',
                pdpa_consent_at TEXT,
                location_consent INTEGER NOT NULL DEFAULT 0,
                location_updated_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS audit_logs (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                id TEXT NOT NULL UNIQUE,
                timestamp TEXT NOT NULL,
                actor TEXT NOT NULL,
                co_signer TEXT,
                action TEXT NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                details TEXT NOT NULL,
                prev_hash TEXT NOT NULL,
                entry_hash TEXT NOT NULL
            );
            ",
        )?;
        for alter in [
            "ALTER TABLE patients ADD COLUMN address TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE patients ADD COLUMN latitude REAL",
            "ALTER TABLE patients ADD COLUMN longitude REAL",
            "ALTER TABLE patients ADD COLUMN pdpa_consent INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE patients ADD COLUMN pdpa_consent_version TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE patients ADD COLUMN pdpa_consent_at TEXT",
            "ALTER TABLE patients ADD COLUMN location_consent INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE patients ADD COLUMN location_updated_at TEXT",
        ] {
            let _ = self.conn.execute(alter, []);
        }
        Ok(())
    }

    fn seed_if_empty(&mut self) -> AppResult<()> {
        let user_count: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))?;
        if user_count == 0 {
            let now = Utc::now().to_rfc3339();
            let default_users = [
                ("admin", "admin123", "ผอ.นพ.กิตติพงษ์ (Admin)", UserRole::Admin, "บริหารโรงพยาบาล"),
                ("pharm1", "pharm123", "ภก.กิตติศักดิ์ (หัวหน้าเภสัชกร)", UserRole::Pharmacist, "กลุ่มงานเภสัชกรรม"),
                ("pharm2", "pharm123", "ภญ.นภาพร (เภสัชกรคลินิก)", UserRole::Pharmacist, "กลุ่มงานเภสัชกรรม"),
                ("doctor1", "doc123", "นพ.ธนกร พิทักษ์", UserRole::Doctor, "อายุรกรรม OPD"),
                ("nurse1", "nurse123", "พว.สุดา ใจดี", UserRole::Nurse, "WARD-ICU"),
                ("store1", "store123", "จพ.วิชัย คลังยา", UserRole::Storekeeper, "MAIN-PHARM"),
            ];
            for (username, pass, full_name, role, dept) in default_users {
                self.conn.execute(
                    "INSERT INTO users (id, username, password_hash, full_name, role, department, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        Uuid::new_v4().to_string(),
                        username,
                        hash_password(username, pass),
                        full_name,
                        role.as_str(),
                        dept,
                        now
                    ],
                )?;
            }
        }

        let drug_count: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM drug_master", [], |r| r.get(0))?;
        if drug_count > 0 {
            return Ok(());
        }

        let seed = build_seed_data();
        for drug in &seed.drugs {
            self.insert_drug_row(drug)?;
        }
        for lot in &seed.lots {
            self.insert_lot_row(lot)?;
        }
        for tr in &seed.transfers {
            self.insert_transfer_row(tr)?;
        }
        for rx in &seed.prescriptions {
            self.insert_prescription_row(rx)?;
        }
        self.append_audit(
            "system",
            None,
            "BOOTSTRAP_SEED",
            "system",
            "initial",
            "Initialized GJSoftware SQLite WAL database with Hospital Drug Master, FEFO lots, and RBAC accounts",
        )?;
        Ok(())
    }

    pub fn authenticate(&self, username: &str, password: &str) -> AppResult<AuthUser> {
        let row = self
            .conn
            .query_row(
                "SELECT id, username, password_hash, full_name, role, department FROM users WHERE username = ?1",
                params![username.trim()],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                    ))
                },
            )
            .optional()?;

        let Some((id, uname, hash, full_name, role_str, department)) = row else {
            return Err(AppError::Unauthorized("invalid username or password".into()));
        };
        if !verify_password(&uname, password, &hash) {
            return Err(AppError::Unauthorized("invalid username or password".into()));
        }

        Ok(AuthUser {
            id,
            username: uname,
            full_name,
            role: UserRole::parse(&role_str)?,
            department,
        })
    }

    fn compute_hash(fields: &[&str]) -> String {
        let mut hasher = Sha256::new();
        for (idx, field) in fields.iter().enumerate() {
            if idx > 0 {
                hasher.update(b"|");
            }
            hasher.update(field.as_bytes());
        }
        hex::encode(hasher.finalize())
    }

    pub fn append_audit(
        &self,
        actor: &str,
        co_signer: Option<&str>,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        details: &str,
    ) -> AppResult<()> {
        let prev_hash: String = self
            .conn
            .query_row(
                "SELECT entry_hash FROM audit_logs ORDER BY seq DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or_else(|| "GENESIS".to_string());
        let ts = Utc::now().to_rfc3339();
        let co = co_signer.unwrap_or("");
        let entry_hash =
            Self::compute_hash(&[&prev_hash, &ts, actor, co, action, entity_type, entity_id, details]);
        self.conn.execute(
            "INSERT INTO audit_logs (id, timestamp, actor, co_signer, action, entity_type, entity_id, details, prev_hash, entry_hash)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                Uuid::new_v4().to_string(),
                ts,
                actor,
                co_signer,
                action,
                entity_type,
                entity_id,
                details,
                prev_hash,
                entry_hash
            ],
        )?;
        Ok(())
    }

    pub fn list_patient_registry(&self) -> AppResult<Vec<PatientRegistryEntry>> {
        let mut by_hn: std::collections::BTreeMap<String, PatientRegistryEntry> =
            std::collections::BTreeMap::new();

        // 1. Load explicitly registered patients from `patients` table (decrypting PHI)
        {
            let mut stmt = self.conn.prepare(
                "SELECT patient_hn, patient_name, phone, date_of_birth, coverage_scheme,
                        allergies_json, chronic_conditions_json, address, latitude, longitude,
                        pdpa_consent, pdpa_consent_version, pdpa_consent_at,
                        location_consent, location_updated_at, updated_at
                 FROM patients",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, Option<f64>>(8)?,
                    r.get::<_, Option<f64>>(9)?,
                    r.get::<_, i64>(10)?,
                    r.get::<_, String>(11)?,
                    r.get::<_, Option<String>>(12)?,
                    r.get::<_, i64>(13)?,
                    r.get::<_, Option<String>>(14)?,
                    r.get::<_, String>(15)?,
                ))
            })?;
            for row in rows {
                let (
                    hn,
                    enc_name,
                    enc_phone,
                    dob,
                    scheme,
                    enc_allergy,
                    cond_json,
                    enc_addr,
                    lat,
                    lng,
                    pdpa_int,
                    pdpa_ver,
                    pdpa_at_str,
                    loc_int,
                    loc_at_str,
                    updated_str,
                ) = row?;
                let name = self.phi_cipher.decrypt(&enc_name);
                let phone = self.phi_cipher.decrypt(&enc_phone);
                let address = if enc_addr.is_empty() {
                    String::new()
                } else {
                    self.phi_cipher.decrypt(&enc_addr)
                };
                let allergies: Vec<String> =
                    serde_json::from_str(&self.phi_cipher.decrypt(&enc_allergy)).unwrap_or_default();
                let chronic_conditions: Vec<String> =
                    serde_json::from_str(&cond_json).unwrap_or_default();
                let updated_at = DateTime::parse_from_rfc3339(&updated_str)
                    .map(|d| d.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now());
                let pdpa_consent_at = pdpa_at_str.and_then(|s| {
                    DateTime::parse_from_rfc3339(&s)
                        .ok()
                        .map(|d| d.with_timezone(&Utc))
                });
                let location_updated_at = loc_at_str.and_then(|s| {
                    DateTime::parse_from_rfc3339(&s)
                        .ok()
                        .map(|d| d.with_timezone(&Utc))
                });
                by_hn.insert(
                    hn.clone(),
                    PatientRegistryEntry {
                        patient_hn: hn,
                        patient_name: name,
                        phone,
                        date_of_birth: dob,
                        coverage_scheme: scheme,
                        last_visit_type: "OPD".into(),
                        last_ward_code: None,
                        chronic_conditions,
                        allergies,
                        address,
                        latitude: if loc_int != 0 { lat } else { None },
                        longitude: if loc_int != 0 { lng } else { None },
                        pdpa_consent: pdpa_int != 0,
                        pdpa_consent_version: pdpa_ver,
                        pdpa_consent_at,
                        location_consent: loc_int != 0,
                        location_updated_at,
                        total_prescriptions: 0,
                        total_units_dispensed: 0,
                        has_controlled_or_had: false,
                        last_visit_at: updated_at,
                        dispense_history: Vec::new(),
                    },
                );
            }
        }

        // 2. Merge prescriptions & dispense history
        let prescriptions = self.list_prescriptions()?;

        for rx in prescriptions {
            let entry = by_hn
                .entry(rx.patient_hn.clone())
                .or_insert_with(|| PatientRegistryEntry {
                    patient_hn: rx.patient_hn.clone(),
                    patient_name: rx.patient_name.clone(),
                    coverage_scheme: rx.coverage_scheme.clone(),
                    last_visit_type: rx.visit_type.clone(),
                    last_ward_code: rx.ward_code.clone(),
                    phone: String::new(),
                    date_of_birth: String::new(),
                    chronic_conditions: Vec::new(),
                    allergies: Vec::new(),
                    address: String::new(),
                    latitude: None,
                    longitude: None,
                    pdpa_consent: false,
                    pdpa_consent_version: String::new(),
                    pdpa_consent_at: None,
                    location_consent: false,
                    location_updated_at: None,
                    total_prescriptions: 0,
                    total_units_dispensed: 0,
                    has_controlled_or_had: false,
                    last_visit_at: rx.created_at,
                    dispense_history: Vec::new(),
                });

            entry.total_prescriptions += 1;
            if rx.created_at >= entry.last_visit_at {
                entry.last_visit_at = rx.created_at;
                entry.patient_name = rx.patient_name.clone();
                entry.coverage_scheme = rx.coverage_scheme.clone();
                entry.last_visit_type = rx.visit_type.clone();
                entry.last_ward_code = rx.ward_code.clone();
            }

            for allergy in &rx.allergies {
                let trimmed = allergy.trim();
                if !trimmed.is_empty()
                    && !entry
                        .allergies
                        .iter()
                        .any(|a| a.eq_ignore_ascii_case(trimmed))
                {
                    entry.allergies.push(trimmed.to_string());
                }
            }

            for item in rx.items {
                entry.total_units_dispensed += item.quantity;
                if item.requires_dual_signoff {
                    entry.has_controlled_or_had = true;
                }
                entry.dispense_history.push(PatientDispenseRecord {
                    rx_id: rx.id,
                    rx_no: rx.rx_no.clone(),
                    created_at: rx.created_at,
                    status: rx.status.clone(),
                    visit_type: rx.visit_type.clone(),
                    ward_code: rx.ward_code.clone(),
                    drug_name: item.drug_name,
                    generic_name: item.generic_name,
                    quantity: item.quantity,
                    dosage_instruction: item.dosage_instruction,
                    lot_number: item.allocated_lot_number,
                    dispensed_by: rx.dispensed_by.clone(),
                    co_signer: rx.co_signer.clone(),
                    requires_dual_signoff: item.requires_dual_signoff,
                });
            }
        }

        let mut list: Vec<PatientRegistryEntry> = by_hn.into_values().collect();
        for pt in &mut list {
            pt.dispense_history
                .sort_by_key(|a| std::cmp::Reverse(a.created_at));
        }
        list.sort_by_key(|a| std::cmp::Reverse(a.last_visit_at));
        Ok(list)
    }

    pub fn upsert_patient(
        &self,
        req: UpsertPatientRequest,
        actor: &str,
    ) -> AppResult<PatientRegistryEntry> {
        let hn = req.patient_hn.trim().to_uppercase();
        let name = req.patient_name.trim().to_string();
        if hn.is_empty() || name.is_empty() {
            return Err(AppError::BadRequest(
                "กรุณาระบุเลข HN และชื่อ-นามสกุลผู้ป่วย".into(),
            ));
        }
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let enc_name = self.phi_cipher.encrypt(&name)?;
        let enc_phone = self.phi_cipher.encrypt(req.phone.trim())?;
        let enc_address = self.phi_cipher.encrypt(req.address.trim())?;
        let clean_allergies: Vec<String> = req
            .allergies
            .into_iter()
            .map(|a| a.trim().to_string())
            .filter(|a| !a.is_empty())
            .collect();
        let clean_conditions: Vec<String> = req
            .chronic_conditions
            .into_iter()
            .map(|c| c.trim().to_string())
            .filter(|c| !c.is_empty())
            .collect();
        let enc_allergies = self
            .phi_cipher
            .encrypt(&serde_json::to_string(&clean_allergies).unwrap_or_else(|_| "[]".into()))?;
        let cond_json = serde_json::to_string(&clean_conditions).unwrap_or_else(|_| "[]".into());
        let (lat, lng, loc_at) = if req.location_consent {
            (
                req.latitude,
                req.longitude,
                if req.latitude.is_some() && req.longitude.is_some() {
                    Some(now_str.clone())
                } else {
                    None
                },
            )
        } else {
            (None, None, None)
        };
        let pdpa_at = if req.pdpa_consent {
            Some(now_str.clone())
        } else {
            None
        };
        let pdpa_ver = if req.pdpa_consent {
            "PDPA-2562-v1.0"
        } else {
            ""
        };

        let existed: bool = self
            .conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM patients WHERE patient_hn = ?1)",
                params![hn],
                |r| r.get(0),
            )?;

        self.conn.execute(
            "INSERT INTO patients (
                patient_hn, patient_name, phone, date_of_birth, coverage_scheme,
                allergies_json, chronic_conditions_json, address, latitude, longitude,
                pdpa_consent, pdpa_consent_version, pdpa_consent_at,
                location_consent, location_updated_at, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)
             ON CONFLICT(patient_hn) DO UPDATE SET
                patient_name = excluded.patient_name,
                phone = excluded.phone,
                date_of_birth = excluded.date_of_birth,
                coverage_scheme = excluded.coverage_scheme,
                allergies_json = excluded.allergies_json,
                chronic_conditions_json = excluded.chronic_conditions_json,
                address = excluded.address,
                latitude = excluded.latitude,
                longitude = excluded.longitude,
                pdpa_consent = excluded.pdpa_consent,
                pdpa_consent_version = CASE WHEN excluded.pdpa_consent = 1 THEN excluded.pdpa_consent_version ELSE patients.pdpa_consent_version END,
                pdpa_consent_at = COALESCE(patients.pdpa_consent_at, excluded.pdpa_consent_at),
                location_consent = excluded.location_consent,
                location_updated_at = excluded.location_updated_at,
                updated_at = excluded.updated_at",
            params![
                hn,
                enc_name,
                enc_phone,
                req.date_of_birth.trim(),
                req.coverage_scheme.trim(),
                enc_allergies,
                cond_json,
                enc_address,
                lat,
                lng,
                if req.pdpa_consent { 1i64 } else { 0i64 },
                pdpa_ver,
                pdpa_at,
                if req.location_consent { 1i64 } else { 0i64 },
                loc_at,
                now_str
            ],
        )?;

        self.append_audit(
            actor,
            None,
            if existed {
                "PATIENT_UPDATED"
            } else {
                "PATIENT_REGISTERED"
            },
            "patient",
            &hn,
            &format!(
                "{} patient profile {} (scheme {}) with AES-256-GCM PHI encryption",
                if existed { "Updated" } else { "Registered" },
                hn,
                req.coverage_scheme.trim()
            ),
        )?;

        self.list_patient_registry()?
            .into_iter()
            .find(|p| p.patient_hn == hn)
            .ok_or_else(|| AppError::NotFound(format!("patient {hn} not found")))
    }

    pub fn delete_patient(&self, patient_hn: &str, actor: &str) -> AppResult<()> {
        let hn = patient_hn.trim().to_uppercase();
        let rx_count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM prescriptions WHERE patient_hn = ?1",
            params![hn],
            |r| r.get(0),
        )?;
        if rx_count > 0 {
            return Err(AppError::BadRequest(format!(
                "ไม่สามารถลบผู้ป่วย {hn} ได้ เนื่องจากมีประวัติใบสั่งยา {rx_count} รายการในระบบ (สงวนไว้ตามกฎหมายและ Audit Trail)"
            )));
        }
        let changed = self.conn.execute(
            "DELETE FROM patients WHERE patient_hn = ?1",
            params![hn],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound(format!("ไม่พบข้อมูลผู้ป่วย {hn}")));
        }
        self.append_audit(
            actor,
            None,
            "PATIENT_DELETED",
            "patient",
            &hn,
            &format!("Deleted registered patient profile {hn} (0 prescriptions)"),
        )?;
        Ok(())
    }

    pub fn list_users(&self) -> AppResult<Vec<AuthUser>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, username, full_name, role, department FROM users ORDER BY username ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let role_str: String = r.get(3)?;
            Ok(AuthUser {
                id: r.get(0)?,
                username: r.get(1)?,
                full_name: r.get(2)?,
                role: serde_json::from_str(&format!("\"{role_str}\""))
                    .unwrap_or(UserRole::Pharmacist),
                department: r.get(4)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn create_user(&self, req: CreateUserRequest, actor: &str) -> AppResult<AuthUser> {
        let username = req.username.trim().to_lowercase();
        let full_name = req.full_name.trim().to_string();
        let department = req.department.trim().to_string();
        if username.len() < 3 || req.password.len() < 6 || full_name.is_empty() {
            return Err(AppError::BadRequest(
                "ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร รหัสผ่านอย่างน้อย 6 ตัวอักษร และต้องระบุชื่อ-นามสกุล".into(),
            ));
        }

        let exists: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM users WHERE LOWER(username) = ?1)",
            params![username],
            |r| r.get(0),
        )?;
        if exists {
            return Err(AppError::BadRequest(format!(
                "ชื่อผู้ใช้งาน '{username}' มีอยู่ในระบบแล้ว"
            )));
        }

        let id = Uuid::new_v4();
        let role_str = serde_json::to_string(&req.role).unwrap_or_else(|_| "pharmacist".into())
            .trim_matches('"')
            .to_string();
        let pw_hash = hash_password(&username, &req.password);

        self.conn.execute(
            "INSERT INTO users (id, username, password_hash, full_name, role, department, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id.to_string(), username, pw_hash, full_name, role_str, department, Utc::now().to_rfc3339()],
        )?;

        self.append_audit(
            actor,
            None,
            "USER_REGISTERED",
            "user",
            &username,
            &format!("Registered staff account {username} ({role_str}) in {department}"),
        )?;

        Ok(AuthUser {
            id: id.to_string(),
            username,
            full_name,
            role: req.role,
            department,
        })
    }

    pub fn delete_user(&self, user_id: &str, current_user_id: &str, actor: &str) -> AppResult<()> {
        if user_id == current_user_id {
            return Err(AppError::BadRequest(
                "ไม่สามารถลบบัญชีที่กำลังใช้งานอยู่ได้".into(),
            ));
        }
        let changed = self.conn.execute(
            "DELETE FROM users WHERE id = ?1",
            params![user_id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound("ไม่พบบัญชีบุคลากรที่ต้องการลบ".into()));
        }
        self.append_audit(
            actor,
            None,
            "USER_DELETED",
            "user",
            user_id,
            "Deleted staff account from RBAC directory",
        )?;
        Ok(())
    }

    pub fn patient_portal_lookup(
        &self,
        patient_hn: &str,
        patient_name: &str,
    ) -> AppResult<PatientPortalView> {
        let hn_q = patient_hn.trim();
        let name_q = patient_name.trim();
        if hn_q.is_empty() || name_q.is_empty() {
            return Err(AppError::BadRequest(
                "กรุณาระบุทั้งเลข HN และชื่อผู้ป่วยเพื่อยืนยันตัวตน".into(),
            ));
        }

        let registry = self.list_patient_registry()?;
        let pt = registry
            .into_iter()
            .find(|p| p.patient_hn.eq_ignore_ascii_case(hn_q))
            .ok_or_else(|| {
                AppError::Unauthorized("ไม่พบข้อมูลผู้ป่วย หรือชื่อ-HN ไม่ตรงกัน".into())
            })?;

        if !pt
            .patient_name
            .to_lowercase()
            .contains(&name_q.to_lowercase())
        {
            return Err(AppError::Unauthorized(
                "ไม่พบข้อมูลผู้ป่วย หรือชื่อ-HN ไม่ตรงกัน".into(),
            ));
        }

        let drugs = self.list_drugs()?;
        let mut active_prescriptions = Vec::new();
        let mut completed_prescriptions = Vec::new();

        for h in pt.dispense_history {
            let matched_drug = drugs
                .iter()
                .find(|d| d.generic_name.eq_ignore_ascii_case(&h.generic_name));
            let med = PatientPortalMedItem {
                rx_no: h.rx_no,
                created_at: h.created_at,
                status: h.status.clone(),
                drug_name: h.drug_name,
                generic_name: h.generic_name,
                quantity: h.quantity,
                dosage_instruction: h.dosage_instruction,
                lot_number: h.lot_number,
                is_cold_chain: matched_drug.map(|d| d.is_cold_chain).unwrap_or(false),
                is_had: matched_drug.map(|d| d.is_had).unwrap_or(false),
                requires_dual_signoff: h.requires_dual_signoff,
            };
            if matches!(h.status, RxStatus::Dispensed | RxStatus::Administered) {
                completed_prescriptions.push(med);
            } else {
                active_prescriptions.push(med);
            }
        }

        let _ = self.append_audit(
            &pt.patient_hn,
            None,
            "PATIENT_PORTAL_LOOKUP",
            "patient",
            &pt.patient_hn,
            "Patient accessed personal medication schedule via Patient Portal",
        );

        Ok(PatientPortalView {
            patient_hn: pt.patient_hn,
            patient_name: pt.patient_name,
            phone: pt.phone,
            coverage_scheme: pt.coverage_scheme,
            allergies: pt.allergies,
            address: pt.address,
            latitude: pt.latitude,
            longitude: pt.longitude,
            pdpa_consent: pt.pdpa_consent,
            pdpa_consent_version: pt.pdpa_consent_version,
            pdpa_consent_at: pt.pdpa_consent_at,
            location_consent: pt.location_consent,
            location_updated_at: pt.location_updated_at,
            active_prescriptions,
            completed_prescriptions,
        })
    }

    pub fn patient_self_register(
        &self,
        req: PatientSelfRegisterRequest,
    ) -> AppResult<PatientPortalView> {
        if !req.pdpa_consent {
            return Err(AppError::BadRequest(
                "กรุณาอ่านเอกสารและยืนยันความยินยอมการเก็บข้อมูลส่วนบุคคลตาม พ.ร.บ. PDPA พ.ศ. 2562 ก่อนลงทะเบียน".into(),
            ));
        }
        let name = req.patient_name.trim().to_string();
        if name.is_empty() {
            return Err(AppError::BadRequest("กรุณาระบุชื่อ-นามสกุลผู้ป่วย".into()));
        }

        let hn = match req.patient_hn.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(v) => v.to_uppercase(),
            None => {
                let rnd: u32 = rand::random::<u32>() % 90000 + 10000;
                format!("HN69{rnd}")
            }
        };

        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let enc_name = self.phi_cipher.encrypt(&name)?;
        let enc_phone = self.phi_cipher.encrypt(req.phone.trim())?;
        let enc_address = self.phi_cipher.encrypt(req.address.trim())?;
        let clean_allergies: Vec<String> = req
            .allergies
            .into_iter()
            .map(|a| a.trim().to_string())
            .filter(|a| !a.is_empty())
            .collect();
        let enc_allergies = self
            .phi_cipher
            .encrypt(&serde_json::to_string(&clean_allergies).unwrap_or_else(|_| "[]".into()))?;
        let scheme = if req.coverage_scheme.trim().is_empty() {
            "UC".to_string()
        } else {
            req.coverage_scheme.trim().to_string()
        };
        let consent_ver = if req.pdpa_consent_version.trim().is_empty() {
            "PDPA-2562-v1.0".to_string()
        } else {
            req.pdpa_consent_version.trim().to_string()
        };
        let (lat, lng, loc_at) = if req.location_consent {
            (
                req.latitude,
                req.longitude,
                if req.latitude.is_some() && req.longitude.is_some() {
                    Some(now_str.clone())
                } else {
                    None
                },
            )
        } else {
            (None, None, None)
        };

        self.conn.execute(
            "INSERT INTO patients (
                patient_hn, patient_name, phone, date_of_birth, coverage_scheme,
                allergies_json, chronic_conditions_json, address, latitude, longitude,
                pdpa_consent, pdpa_consent_version, pdpa_consent_at,
                location_consent, location_updated_at, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, '[]', ?7, ?8, ?9, 1, ?10, ?11, ?12, ?13, ?11, ?11)
             ON CONFLICT(patient_hn) DO UPDATE SET
                patient_name = excluded.patient_name,
                phone = excluded.phone,
                date_of_birth = excluded.date_of_birth,
                coverage_scheme = excluded.coverage_scheme,
                allergies_json = excluded.allergies_json,
                address = excluded.address,
                latitude = excluded.latitude,
                longitude = excluded.longitude,
                pdpa_consent = 1,
                pdpa_consent_version = excluded.pdpa_consent_version,
                pdpa_consent_at = excluded.pdpa_consent_at,
                location_consent = excluded.location_consent,
                location_updated_at = excluded.location_updated_at,
                updated_at = excluded.updated_at",
            params![
                hn,
                enc_name,
                enc_phone,
                req.date_of_birth.trim(),
                scheme,
                enc_allergies,
                enc_address,
                lat,
                lng,
                consent_ver,
                now_str,
                if req.location_consent { 1i64 } else { 0i64 },
                loc_at,
            ],
        )?;

        self.append_audit(
            &hn,
            None,
            "PATIENT_APP_REGISTERED",
            "patient",
            &hn,
            &format!(
                "Patient self-registered via App with PDPA consent ({}) | location_consent={}",
                consent_ver, req.location_consent
            ),
        )?;

        self.patient_portal_lookup(&hn, &name)
    }

    pub fn patient_update_location(
        &self,
        req: PatientLocationUpdateRequest,
    ) -> AppResult<PatientPortalView> {
        let verified = self.patient_portal_lookup(&req.patient_hn, &req.patient_name)?;
        let hn = verified.patient_hn.clone();
        let now_str = Utc::now().to_rfc3339();

        let new_addr = req
            .address
            .as_deref()
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|| verified.address.clone());
        let enc_name = self.phi_cipher.encrypt(&verified.patient_name)?;
        let enc_phone = self.phi_cipher.encrypt(&verified.phone)?;
        let enc_allergies = self
            .phi_cipher
            .encrypt(&serde_json::to_string(&verified.allergies).unwrap_or_else(|_| "[]".into()))?;
        let enc_address = self.phi_cipher.encrypt(&new_addr)?;

        let pdpa_ok = req.pdpa_consent.unwrap_or(verified.pdpa_consent);
        if req.location_consent && !pdpa_ok {
            return Err(AppError::BadRequest(
                "กรุณายืนยันความยินยอม PDPA ก่อนเปิดการติดตามตำแหน่งที่ตั้ง".into(),
            ));
        }

        let (lat, lng, loc_at) = if req.location_consent {
            (req.latitude, req.longitude, Some(now_str.clone()))
        } else {
            (None, None, None)
        };
        let pdpa_ver = if verified.pdpa_consent_version.is_empty() {
            "PDPA-2562-v1.0".to_string()
        } else {
            verified.pdpa_consent_version.clone()
        };
        let pdpa_at = verified
            .pdpa_consent_at
            .map(|d| d.to_rfc3339())
            .or_else(|| if pdpa_ok { Some(now_str.clone()) } else { None });

        self.conn.execute(
            "INSERT INTO patients (
                patient_hn, patient_name, phone, date_of_birth, coverage_scheme,
                allergies_json, chronic_conditions_json, address, latitude, longitude,
                pdpa_consent, pdpa_consent_version, pdpa_consent_at,
                location_consent, location_updated_at, created_at, updated_at
             ) VALUES (?1, ?2, ?3, '', ?4, ?5, '[]', ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)
             ON CONFLICT(patient_hn) DO UPDATE SET
                address = excluded.address,
                latitude = excluded.latitude,
                longitude = excluded.longitude,
                pdpa_consent = excluded.pdpa_consent,
                pdpa_consent_version = excluded.pdpa_consent_version,
                pdpa_consent_at = COALESCE(patients.pdpa_consent_at, excluded.pdpa_consent_at),
                location_consent = excluded.location_consent,
                location_updated_at = excluded.location_updated_at,
                updated_at = excluded.updated_at",
            params![
                hn,
                enc_name,
                enc_phone,
                verified.coverage_scheme,
                enc_allergies,
                enc_address,
                lat,
                lng,
                if pdpa_ok { 1i64 } else { 0i64 },
                pdpa_ver,
                pdpa_at,
                if req.location_consent { 1i64 } else { 0i64 },
                loc_at,
                now_str,
            ],
        )?;

        self.append_audit(
            &hn,
            None,
            if req.location_consent {
                "PATIENT_LOCATION_UPDATED"
            } else {
                "PATIENT_LOCATION_CONSENT_REVOKED"
            },
            "patient",
            &hn,
            if req.location_consent {
                "Patient updated consented address/GPS location via Patient App"
            } else {
                "Patient revoked GPS location tracking consent (coordinates cleared per PDPA)"
            },
        )?;

        self.patient_portal_lookup(&hn, &verified.patient_name)
    }

    pub fn list_audit_logs(&self) -> AppResult<(bool, Vec<AuditLogEntry>)> {
        let mut stmt = self.conn.prepare(
            "SELECT id, timestamp, actor, co_signer, action, entity_type, entity_id, details, prev_hash, entry_hash
             FROM audit_logs ORDER BY seq ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let id_s: String = r.get(0)?;
            let ts_s: String = r.get(1)?;
            Ok(AuditLogEntry {
                id: parse_uuid(&id_s),
                timestamp: parse_dt(&ts_s),
                actor: r.get(2)?,
                co_signer: r.get(3)?,
                action: r.get(4)?,
                entity_type: r.get(5)?,
                entity_id: r.get(6)?,
                details: r.get(7)?,
                prev_hash: r.get(8)?,
                entry_hash: r.get(9)?,
            })
        })?;

        let mut entries = Vec::new();
        for row in rows {
            entries.push(row?);
        }

        let mut expected_prev = "GENESIS".to_string();
        let mut valid = true;
        for entry in &entries {
            if entry.prev_hash != expected_prev {
                valid = false;
                break;
            }
            let ts_str = entry.timestamp.to_rfc3339();
            let computed = Self::compute_hash(&[
                &entry.prev_hash,
                &ts_str,
                &entry.actor,
                entry.co_signer.as_deref().unwrap_or(""),
                &entry.action,
                &entry.entity_type,
                &entry.entity_id,
                &entry.details,
            ]);
            if computed != entry.entry_hash {
                valid = false;
                break;
            }
            expected_prev = entry.entry_hash.clone();
        }
        entries.reverse();
        Ok((valid, entries))
    }

    fn insert_drug_row(&self, d: &DrugMaster) -> AppResult<()> {
        self.conn.execute(
            "INSERT INTO drug_master (
                id, code_24, tmt_code, generic_name, brand_name, dosage_form, strength,
                base_unit, pack_unit, pack_size, nlem_category, is_had, is_lasa, is_cold_chain,
                controlled_schedule, min_stock, max_stock, unit_cost_thb, reimbursement_schemes,
                barcodes, created_at
            ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21)",
            params![
                d.id.to_string(),
                d.code_24,
                d.tmt_code,
                d.generic_name,
                d.brand_name,
                d.dosage_form,
                d.strength,
                d.base_unit,
                d.pack_unit,
                d.pack_size,
                d.nlem_category,
                i32::from(d.is_had),
                i32::from(d.is_lasa),
                i32::from(d.is_cold_chain),
                d.controlled_schedule.as_str(),
                d.min_stock,
                d.max_stock,
                d.unit_cost_thb,
                serde_json::to_string(&d.reimbursement_schemes).unwrap_or_else(|_| "[]".into()),
                serde_json::to_string(&d.barcodes).unwrap_or_else(|_| "[]".into()),
                d.created_at.to_rfc3339()
            ],
        )?;
        Ok(())
    }

    fn map_drug(r: &rusqlite::Row<'_>) -> rusqlite::Result<DrugMaster> {
        let id_s: String = r.get(0)?;
        let sched_s: String = r.get(14)?;
        let reimb_s: String = r.get(18)?;
        let bar_s: String = r.get(19)?;
        let created_s: String = r.get(20)?;
        Ok(DrugMaster {
            id: parse_uuid(&id_s),
            code_24: r.get(1)?,
            tmt_code: r.get(2)?,
            generic_name: r.get(3)?,
            brand_name: r.get(4)?,
            dosage_form: r.get(5)?,
            strength: r.get(6)?,
            base_unit: r.get(7)?,
            pack_unit: r.get(8)?,
            pack_size: r.get(9)?,
            nlem_category: r.get(10)?,
            is_had: r.get::<_, i32>(11)? != 0,
            is_lasa: r.get::<_, i32>(12)? != 0,
            is_cold_chain: r.get::<_, i32>(13)? != 0,
            controlled_schedule: ControlledSchedule::parse(&sched_s),
            min_stock: r.get(15)?,
            max_stock: r.get(16)?,
            unit_cost_thb: r.get(17)?,
            reimbursement_schemes: serde_json::from_str(&reimb_s).unwrap_or_default(),
            barcodes: serde_json::from_str(&bar_s).unwrap_or_default(),
            created_at: parse_dt(&created_s),
        })
    }

    pub fn list_drugs(&self) -> AppResult<Vec<DrugMaster>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, code_24, tmt_code, generic_name, brand_name, dosage_form, strength,
                    base_unit, pack_unit, pack_size, nlem_category, is_had, is_lasa, is_cold_chain,
                    controlled_schedule, min_stock, max_stock, unit_cost_thb, reimbursement_schemes,
                    barcodes, created_at
             FROM drug_master ORDER BY generic_name ASC",
        )?;
        let rows = stmt.query_map([], Self::map_drug)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn get_drug(&self, id: Uuid) -> AppResult<DrugMaster> {
        self.conn
            .query_row(
                "SELECT id, code_24, tmt_code, generic_name, brand_name, dosage_form, strength,
                        base_unit, pack_unit, pack_size, nlem_category, is_had, is_lasa, is_cold_chain,
                        controlled_schedule, min_stock, max_stock, unit_cost_thb, reimbursement_schemes,
                        barcodes, created_at
                 FROM drug_master WHERE id = ?1",
                params![id.to_string()],
                Self::map_drug,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("drug {id} not found")))
    }

    pub fn create_drug(&self, req: CreateDrugRequest, actor: &str) -> AppResult<DrugMaster> {
        if req.code_24.trim().is_empty() || req.generic_name.trim().is_empty() {
            return Err(AppError::BadRequest("code_24 and generic_name are required".into()));
        }
        if req.pack_size == 0 {
            return Err(AppError::BadRequest("pack_size must be > 0".into()));
        }
        let exists: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM drug_master WHERE code_24 = ?1",
            params![req.code_24.trim()],
            |r| r.get(0),
        )?;
        if exists > 0 {
            return Err(AppError::Conflict(format!("code_24 '{}' already exists", req.code_24)));
        }

        let drug = DrugMaster {
            id: Uuid::new_v4(),
            code_24: req.code_24.trim().to_string(),
            tmt_code: req.tmt_code.trim().to_string(),
            generic_name: req.generic_name.trim().to_string(),
            brand_name: req.brand_name.trim().to_string(),
            dosage_form: req.dosage_form.trim().to_string(),
            strength: req.strength.trim().to_string(),
            base_unit: req.base_unit.trim().to_string(),
            pack_unit: req.pack_unit.trim().to_string(),
            pack_size: req.pack_size,
            nlem_category: req.nlem_category.trim().to_string(),
            is_had: req.is_had,
            is_lasa: req.is_lasa,
            is_cold_chain: req.is_cold_chain,
            controlled_schedule: req.controlled_schedule,
            min_stock: req.min_stock,
            max_stock: req.max_stock,
            unit_cost_thb: req.unit_cost_thb,
            reimbursement_schemes: req.reimbursement_schemes,
            barcodes: req.barcodes,
            created_at: Utc::now(),
        };
        self.insert_drug_row(&drug)?;
        self.append_audit(
            actor,
            None,
            "DRUG_CREATED",
            "drug_master",
            &drug.id.to_string(),
            &format!("Created {} {} ({})", drug.generic_name, drug.strength, drug.code_24),
        )?;
        Ok(drug)
    }

    fn insert_lot_row(&self, l: &DrugLot) -> AppResult<()> {
        self.conn.execute(
            "INSERT INTO drug_lots (
                id, drug_id, location_code, lot_number, vendor, manufactured_date,
                expiry_date, qty_on_hand, unit_barcode, status, received_at
            ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
            params![
                l.id.to_string(),
                l.drug_id.to_string(),
                l.location_code,
                l.lot_number,
                l.vendor,
                l.manufactured_date.to_string(),
                l.expiry_date.to_string(),
                l.qty_on_hand,
                l.unit_barcode,
                l.status.as_str(),
                l.received_at.to_rfc3339()
            ],
        )?;
        Ok(())
    }

    fn map_lot(r: &rusqlite::Row<'_>) -> rusqlite::Result<DrugLot> {
        let id_s: String = r.get(0)?;
        let drug_s: String = r.get(1)?;
        let mfg_s: String = r.get(5)?;
        let exp_s: String = r.get(6)?;
        let st_s: String = r.get(9)?;
        let rec_s: String = r.get(10)?;
        Ok(DrugLot {
            id: parse_uuid(&id_s),
            drug_id: parse_uuid(&drug_s),
            location_code: r.get(2)?,
            lot_number: r.get(3)?,
            vendor: r.get(4)?,
            manufactured_date: parse_date(&mfg_s),
            expiry_date: parse_date(&exp_s),
            qty_on_hand: r.get(7)?,
            unit_barcode: r.get(8)?,
            status: LotStatus::parse(&st_s),
            received_at: parse_dt(&rec_s),
        })
    }

    pub fn list_lots(&self) -> AppResult<Vec<DrugLot>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, drug_id, location_code, lot_number, vendor, manufactured_date,
                    expiry_date, qty_on_hand, unit_barcode, status, received_at
             FROM drug_lots ORDER BY expiry_date ASC",
        )?;
        let rows = stmt.query_map([], Self::map_lot)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn receive_lot(&self, req: ReceiveLotRequest, actor: &str) -> AppResult<DrugLot> {
        let drug = self.get_drug(req.drug_id)?;
        if req.qty_on_hand == 0 {
            return Err(AppError::BadRequest("qty_on_hand must be > 0".into()));
        }
        if req.expiry_date <= req.manufactured_date {
            return Err(AppError::BadRequest("expiry_date must be after manufactured_date".into()));
        }
        let lot = DrugLot {
            id: Uuid::new_v4(),
            drug_id: req.drug_id,
            location_code: req.location_code.trim().to_uppercase(),
            lot_number: req.lot_number.trim().to_uppercase(),
            vendor: req.vendor.trim().to_string(),
            manufactured_date: req.manufactured_date,
            expiry_date: req.expiry_date,
            qty_on_hand: req.qty_on_hand,
            unit_barcode: req.unit_barcode.trim().to_string(),
            status: LotStatus::Active,
            received_at: Utc::now(),
        };
        self.insert_lot_row(&lot)?;
        self.append_audit(
            actor,
            None,
            "LOT_RECEIVED",
            "drug_lot",
            &lot.id.to_string(),
            &format!(
                "GRN received {} x{} (Lot {}) at {}",
                drug.generic_name, lot.qty_on_hand, lot.lot_number, lot.location_code
            ),
        )?;
        Ok(lot)
    }

    pub fn scan_barcode(&self, code: &str) -> AppResult<BarcodeLookupResult> {
        let needle = code.trim();
        if needle.is_empty() {
            return Err(AppError::BadRequest("barcode is required".into()));
        }

        // 1. Try matching lot unit_barcode or lot_number
        let lot_opt = self
            .conn
            .query_row(
                "SELECT id, drug_id, location_code, lot_number, vendor, manufactured_date,
                        expiry_date, qty_on_hand, unit_barcode, status, received_at
                 FROM drug_lots
                 WHERE UPPER(unit_barcode) = UPPER(?1) OR UPPER(lot_number) = UPPER(?1)
                 ORDER BY expiry_date ASC LIMIT 1",
                params![needle],
                Self::map_lot,
            )
            .optional()?;

        let (matched_by, drug, matched_lot) = if let Some(lot) = lot_opt {
            let drug = self.get_drug(lot.drug_id)?;
            ("lot_barcode".to_string(), drug, Some(lot))
        } else {
            let drugs = self.list_drugs()?;
            let found = drugs
                .into_iter()
                .find(|d| {
                    d.code_24.eq_ignore_ascii_case(needle)
                        || d.tmt_code.eq_ignore_ascii_case(needle)
                        || d.barcodes.iter().any(|b| b.eq_ignore_ascii_case(needle))
                })
                .ok_or_else(|| AppError::NotFound(format!("no drug or lot matched '{needle}'")))?;
            ("drug_barcode".to_string(), found, None)
        };

        let mut stmt = self.conn.prepare(
            "SELECT id, drug_id, location_code, lot_number, vendor, manufactured_date,
                    expiry_date, qty_on_hand, unit_barcode, status, received_at
             FROM drug_lots
             WHERE drug_id = ?1 AND status = 'active'
             ORDER BY expiry_date ASC",
        )?;
        let rows = stmt.query_map(params![drug.id.to_string()], Self::map_lot)?;
        let mut active_lots = Vec::new();
        for row in rows {
            active_lots.push(row?);
        }
        let total_on_hand = active_lots.iter().map(|l| l.qty_on_hand).sum();

        Ok(BarcodeLookupResult {
            matched_by,
            drug,
            matched_lot,
            active_lots,
            total_on_hand,
        })
    }

    fn insert_transfer_row(&self, t: &WardTransfer) -> AppResult<()> {
        self.conn.execute(
            "INSERT INTO ward_transfers (
                id, transfer_no, from_location, to_location, drug_id, drug_name,
                lot_id, lot_number, quantity, status, requested_by, approved_by,
                received_by, created_at, updated_at
            ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
            params![
                t.id.to_string(),
                t.transfer_no,
                t.from_location,
                t.to_location,
                t.drug_id.to_string(),
                t.drug_name,
                t.lot_id.map(|u| u.to_string()),
                t.lot_number,
                t.quantity,
                t.status.as_str(),
                t.requested_by,
                t.approved_by,
                t.received_by,
                t.created_at.to_rfc3339(),
                t.updated_at.to_rfc3339()
            ],
        )?;
        Ok(())
    }

    fn map_transfer(r: &rusqlite::Row<'_>) -> rusqlite::Result<WardTransfer> {
        let id_s: String = r.get(0)?;
        let drug_s: String = r.get(4)?;
        let lot_s: Option<String> = r.get(6)?;
        let st_s: String = r.get(9)?;
        let c_s: String = r.get(13)?;
        let u_s: String = r.get(14)?;
        Ok(WardTransfer {
            id: parse_uuid(&id_s),
            transfer_no: r.get(1)?,
            from_location: r.get(2)?,
            to_location: r.get(3)?,
            drug_id: parse_uuid(&drug_s),
            drug_name: r.get(5)?,
            lot_id: lot_s.as_deref().map(parse_uuid),
            lot_number: r.get(7)?,
            quantity: r.get(8)?,
            status: TransferStatus::parse(&st_s),
            requested_by: r.get(10)?,
            approved_by: r.get(11)?,
            received_by: r.get(12)?,
            created_at: parse_dt(&c_s),
            updated_at: parse_dt(&u_s),
        })
    }

    pub fn list_transfers(&self) -> AppResult<Vec<WardTransfer>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, transfer_no, from_location, to_location, drug_id, drug_name,
                    lot_id, lot_number, quantity, status, requested_by, approved_by,
                    received_by, created_at, updated_at
             FROM ward_transfers ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], Self::map_transfer)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn create_transfer(&self, req: CreateTransferRequest, actor: &str) -> AppResult<WardTransfer> {
        let drug = self.get_drug(req.drug_id)?;
        if req.quantity == 0 {
            return Err(AppError::BadRequest("quantity must be > 0".into()));
        }
        if req.from_location.eq_ignore_ascii_case(&req.to_location) {
            return Err(AppError::BadRequest("from_location and to_location must differ".into()));
        }
        let count: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM ward_transfers", [], |r| r.get(0))?;
        let now = Utc::now();
        let transfer = WardTransfer {
            id: Uuid::new_v4(),
            transfer_no: format!("TRF-2026-{:04}", count + 1),
            from_location: req.from_location.trim().to_uppercase(),
            to_location: req.to_location.trim().to_uppercase(),
            drug_id: req.drug_id,
            drug_name: format!("{} {}", drug.generic_name, drug.strength),
            lot_id: None,
            lot_number: None,
            quantity: req.quantity,
            status: TransferStatus::Requested,
            requested_by: actor.to_string(),
            approved_by: None,
            received_by: None,
            created_at: now,
            updated_at: now,
        };
        self.insert_transfer_row(&transfer)?;
        self.append_audit(
            actor,
            None,
            "TRANSFER_REQUESTED",
            "ward_transfer",
            &transfer.id.to_string(),
            &format!(
                "{}: {} x{} ({} -> {})",
                transfer.transfer_no,
                transfer.drug_name,
                transfer.quantity,
                transfer.from_location,
                transfer.to_location
            ),
        )?;
        Ok(transfer)
    }

    pub fn advance_transfer(
        &mut self,
        transfer_id: Uuid,
        actor: &str,
        actor_role: &UserRole,
        co_signer: Option<&str>,
    ) -> AppResult<WardTransfer> {
        let mut transfer = self
            .conn
            .query_row(
                "SELECT id, transfer_no, from_location, to_location, drug_id, drug_name,
                        lot_id, lot_number, quantity, status, requested_by, approved_by,
                        received_by, created_at, updated_at
                 FROM ward_transfers WHERE id = ?1",
                params![transfer_id.to_string()],
                Self::map_transfer,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("transfer not found".into()))?;

        let Some(next_status) = transfer.status.next() else {
            return Err(AppError::Conflict("transfer already received".into()));
        };

        let step_allowed = match next_status {
            TransferStatus::Approved => matches!(actor_role, UserRole::Admin | UserRole::Pharmacist),
            TransferStatus::Picking | TransferStatus::InTransit => matches!(
                actor_role,
                UserRole::Admin | UserRole::Pharmacist | UserRole::Storekeeper
            ),
            TransferStatus::Received => matches!(
                actor_role,
                UserRole::Admin | UserRole::Pharmacist | UserRole::Nurse | UserRole::Storekeeper
            ),
            TransferStatus::Requested => true,
        };
        if !step_allowed {
            return Err(AppError::Forbidden(format!(
                "role '{}' cannot advance transfer to '{}'",
                actor_role.as_str(),
                next_status.as_str()
            )));
        }

        let tx = self.conn.transaction()?;
        match next_status {
            TransferStatus::Approved => {
                transfer.approved_by = Some(actor.to_string());
            }
            TransferStatus::Picking => {
                let fefo_lot: Option<DrugLot> = tx
                    .query_row(
                        "SELECT id, drug_id, location_code, lot_number, vendor, manufactured_date,
                                expiry_date, qty_on_hand, unit_barcode, status, received_at
                         FROM drug_lots
                         WHERE drug_id = ?1 AND UPPER(location_code) = UPPER(?2)
                           AND status = 'active' AND qty_on_hand >= ?3
                         ORDER BY expiry_date ASC LIMIT 1",
                        params![
                            transfer.drug_id.to_string(),
                            transfer.from_location,
                            transfer.quantity
                        ],
                        Self::map_lot,
                    )
                    .optional()?;
                let Some(lot) = fefo_lot else {
                    return Err(AppError::Conflict(format!(
                        "insufficient active stock in {} for FEFO allocation",
                        transfer.from_location
                    )));
                };
                let new_qty = lot.qty_on_hand - transfer.quantity;
                let new_status = if new_qty == 0 { "depleted" } else { "active" };
                tx.execute(
                    "UPDATE drug_lots SET qty_on_hand = ?1, status = ?2 WHERE id = ?3",
                    params![new_qty, new_status, lot.id.to_string()],
                )?;
                transfer.lot_id = Some(lot.id);
                transfer.lot_number = Some(lot.lot_number);
            }
            TransferStatus::Received => {
                if let Some(src_lot_id) = transfer.lot_id {
                    let src_lot: Option<DrugLot> = tx
                        .query_row(
                            "SELECT id, drug_id, location_code, lot_number, vendor, manufactured_date,
                                    expiry_date, qty_on_hand, unit_barcode, status, received_at
                             FROM drug_lots WHERE id = ?1",
                            params![src_lot_id.to_string()],
                            Self::map_lot,
                        )
                        .optional()?;
                    if let Some(src) = src_lot {
                        tx.execute(
                            "INSERT INTO drug_lots (
                                id, drug_id, location_code, lot_number, vendor, manufactured_date,
                                expiry_date, qty_on_hand, unit_barcode, status, received_at
                            ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'active',?10)",
                            params![
                                Uuid::new_v4().to_string(),
                                src.drug_id.to_string(),
                                transfer.to_location,
                                src.lot_number,
                                src.vendor,
                                src.manufactured_date.to_string(),
                                src.expiry_date.to_string(),
                                transfer.quantity,
                                src.unit_barcode,
                                Utc::now().to_rfc3339()
                            ],
                        )?;
                    }
                }
                transfer.received_by = Some(actor.to_string());
            }
            TransferStatus::InTransit | TransferStatus::Requested => {}
        }

        transfer.status = next_status;
        transfer.updated_at = Utc::now();
        tx.execute(
            "UPDATE ward_transfers
             SET lot_id = ?1, lot_number = ?2, status = ?3, approved_by = ?4, received_by = ?5, updated_at = ?6
             WHERE id = ?7",
            params![
                transfer.lot_id.map(|u| u.to_string()),
                transfer.lot_number,
                transfer.status.as_str(),
                transfer.approved_by,
                transfer.received_by,
                transfer.updated_at.to_rfc3339(),
                transfer.id.to_string()
            ],
        )?;
        tx.commit()?;

        self.append_audit(
            actor,
            co_signer,
            "TRANSFER_ADVANCED",
            "ward_transfer",
            &transfer.id.to_string(),
            &format!(
                "Transfer {} -> {:?} (Lot: {})",
                transfer.transfer_no,
                transfer.status,
                transfer.lot_number.as_deref().unwrap_or("N/A")
            ),
        )?;
        Ok(transfer)
    }

    fn insert_prescription_row(&self, p: &Prescription) -> AppResult<()> {
        self.conn.execute(
            "INSERT INTO prescriptions (
                id, rx_no, patient_hn, patient_name, visit_type, ward_code, coverage_scheme,
                allergies, prescribed_by, status, items, safety_alerts, verified_by,
                dispensed_by, co_signer, administered_by, created_at, updated_at
            ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)",
            params![
                p.id.to_string(),
                p.rx_no,
                p.patient_hn,
                self.phi_cipher.encrypt(&p.patient_name)?,
                p.visit_type,
                p.ward_code,
                p.coverage_scheme,
                self.phi_cipher.encrypt(&serde_json::to_string(&p.allergies).unwrap_or_else(|_| "[]".into()))?,
                p.prescribed_by,
                p.status.as_str(),
                serde_json::to_string(&p.items).unwrap_or_else(|_| "[]".into()),
                serde_json::to_string(&p.safety_alerts).unwrap_or_else(|_| "[]".into()),
                p.verified_by,
                p.dispensed_by,
                p.co_signer,
                p.administered_by,
                p.created_at.to_rfc3339(),
                p.updated_at.to_rfc3339()
            ],
        )?;
        Ok(())
    }

    fn map_prescription(&self, r: &rusqlite::Row<'_>) -> rusqlite::Result<Prescription> {
        let id_s: String = r.get(0)?;
        let enc_name: String = r.get(3)?;
        let enc_all: String = r.get(7)?;
        let st_s: String = r.get(9)?;
        let items_s: String = r.get(10)?;
        let alerts_s: String = r.get(11)?;
        let c_s: String = r.get(16)?;
        let u_s: String = r.get(17)?;
        let dec_all = self.phi_cipher.decrypt(&enc_all);
        Ok(Prescription {
            id: parse_uuid(&id_s),
            rx_no: r.get(1)?,
            patient_hn: r.get(2)?,
            patient_name: self.phi_cipher.decrypt(&enc_name),
            visit_type: r.get(4)?,
            ward_code: r.get(5)?,
            coverage_scheme: r.get(6)?,
            allergies: serde_json::from_str(&dec_all).unwrap_or_default(),
            prescribed_by: r.get(8)?,
            status: RxStatus::parse(&st_s),
            items: serde_json::from_str(&items_s).unwrap_or_default(),
            safety_alerts: serde_json::from_str(&alerts_s).unwrap_or_default(),
            verified_by: r.get(12)?,
            dispensed_by: r.get(13)?,
            co_signer: r.get(14)?,
            administered_by: r.get(15)?,
            created_at: parse_dt(&c_s),
            updated_at: parse_dt(&u_s),
        })
    }

    pub fn list_prescriptions(&self) -> AppResult<Vec<Prescription>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, rx_no, patient_hn, patient_name, visit_type, ward_code, coverage_scheme,
                    allergies, prescribed_by, status, items, safety_alerts, verified_by,
                    dispensed_by, co_signer, administered_by, created_at, updated_at
             FROM prescriptions ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |r| self.map_prescription(r))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    fn evaluate_safety_alerts(allergies: &[String], drugs: &[DrugMaster]) -> Vec<SafetyAlert> {
        let mut alerts = Vec::new();
        let lower_allergies: Vec<String> = allergies.iter().map(|a| a.to_lowercase()).collect();
        let lower_generics: Vec<String> = drugs.iter().map(|d| d.generic_name.to_lowercase()).collect();

        for drug in drugs {
            let gen = drug.generic_name.to_lowercase();
            let penicillin_cross = (gen.contains("amoxicillin") || gen.contains("ampicillin"))
                && lower_allergies.iter().any(|a| a.contains("penicillin"));
            let direct = lower_allergies.iter().any(|a| !a.is_empty() && gen.contains(a));
            if direct || penicillin_cross {
                alerts.push(SafetyAlert {
                    severity: "critical".into(),
                    rule: "drug_allergy".into(),
                    message: format!("แจ้งเตือนแพ้ยา: {} ขัดกับประวัติแพ้ยาผู้ป่วย", drug.generic_name),
                });
            }
            if drug.controlled_schedule != ControlledSchedule::None {
                alerts.push(SafetyAlert {
                    severity: "warning".into(),
                    rule: "controlled_drug".into(),
                    message: format!("{} เป็นยาควบคุมพิเศษ (ต้องมี Dual Sign-off)", drug.generic_name),
                });
            }
            if drug.is_had {
                alerts.push(SafetyAlert {
                    severity: "warning".into(),
                    rule: "high_alert_drug".into(),
                    message: format!("{} เป็น High-Alert Drug (HAD)", drug.generic_name),
                });
            }
        }

        let has_warfarin = lower_generics.iter().any(|g| g.contains("warfarin"));
        let has_aspirin = lower_generics.iter().any(|g| g.contains("aspirin"));
        if has_warfarin && has_aspirin {
            alerts.push(SafetyAlert {
                severity: "critical".into(),
                rule: "drug_interaction".into(),
                message: "Major DDI: Warfarin + Aspirin เสี่ยงเลือดออกรุนแรง".into(),
            });
        }

        // Duplicate therapy check
        for i in 0..lower_generics.len() {
            for j in (i + 1)..lower_generics.len() {
                if lower_generics[i] == lower_generics[j] {
                    alerts.push(SafetyAlert {
                        severity: "warning".into(),
                        rule: "duplicate_therapy".into(),
                        message: format!("สั่งยาซ้ำซ้อน: {}", drugs[i].generic_name),
                    });
                }
            }
        }

        alerts
    }

    pub fn create_prescription(
        &self,
        req: CreatePrescriptionRequest,
        actor: &str,
    ) -> AppResult<Prescription> {
        if req.items.is_empty() {
            return Err(AppError::BadRequest("prescription must contain at least one item".into()));
        }
        let mut items = Vec::new();
        let mut drugs = Vec::new();
        for input in &req.items {
            let drug = self.get_drug(input.drug_id)?;
            if input.quantity == 0 {
                return Err(AppError::BadRequest("quantity must be > 0".into()));
            }
            let requires_dual = drug.controlled_schedule != ControlledSchedule::None || drug.is_had;
            items.push(PrescriptionItem {
                drug_id: drug.id,
                drug_name: format!("{} {}", drug.generic_name, drug.strength),
                generic_name: drug.generic_name.clone(),
                quantity: input.quantity,
                dosage_instruction: input.dosage_instruction.clone(),
                allocated_lot_id: None,
                allocated_lot_number: None,
                requires_dual_signoff: requires_dual,
            });
            drugs.push(drug);
        }

        let safety_alerts = Self::evaluate_safety_alerts(&req.allergies, &drugs);
        let count: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM prescriptions", [], |r| r.get(0))?;
        let now = Utc::now();
        let rx = Prescription {
            id: Uuid::new_v4(),
            rx_no: format!("RX-2026-{:04}", count + 1),
            patient_hn: req.patient_hn.trim().to_uppercase(),
            patient_name: req.patient_name.trim().to_string(),
            visit_type: req.visit_type.trim().to_uppercase(),
            ward_code: req
                .ward_code
                .map(|w| w.trim().to_uppercase())
                .filter(|w| !w.is_empty()),
            coverage_scheme: req.coverage_scheme.trim().to_uppercase(),
            allergies: req.allergies,
            prescribed_by: actor.to_string(),
            status: RxStatus::Ordered,
            items,
            safety_alerts,
            verified_by: None,
            dispensed_by: None,
            co_signer: None,
            administered_by: None,
            created_at: now,
            updated_at: now,
        };
        self.insert_prescription_row(&rx)?;
        self.append_audit(
            actor,
            None,
            "RX_ORDERED",
            "prescription",
            &rx.id.to_string(),
            &format!("Ordered {} for {} ({} alerts)", rx.rx_no, rx.patient_hn, rx.safety_alerts.len()),
        )?;
        Ok(rx)
    }

    pub fn advance_prescription(
        &mut self,
        rx_id: Uuid,
        actor: &str,
        actor_role: &UserRole,
        co_signer: Option<&str>,
    ) -> AppResult<Prescription> {
        let mut rx = self
            .conn
            .query_row(
                "SELECT id, rx_no, patient_hn, patient_name, visit_type, ward_code, coverage_scheme,
                        allergies, prescribed_by, status, items, safety_alerts, verified_by,
                        dispensed_by, co_signer, administered_by, created_at, updated_at
                 FROM prescriptions WHERE id = ?1",
                params![rx_id.to_string()],
                |r| self.map_prescription(r),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("prescription not found".into()))?;

        let Some(next_status) = rx.status.next() else {
            return Err(AppError::Conflict("prescription already administered".into()));
        };

        let step_allowed = match next_status {
            RxStatus::Verified | RxStatus::Dispensed => {
                matches!(actor_role, UserRole::Admin | UserRole::Pharmacist)
            }
            RxStatus::Packed => matches!(
                actor_role,
                UserRole::Admin | UserRole::Pharmacist | UserRole::Storekeeper
            ),
            RxStatus::Administered => matches!(
                actor_role,
                UserRole::Admin | UserRole::Nurse | UserRole::Doctor | UserRole::Pharmacist
            ),
            RxStatus::Ordered => true,
        };
        if !step_allowed {
            return Err(AppError::Forbidden(format!(
                "role '{}' cannot advance prescription to '{}'",
                actor_role.as_str(),
                next_status.as_str()
            )));
        }

        let requires_dual = rx.items.iter().any(|i| i.requires_dual_signoff);
        let tx = self.conn.transaction()?;
        match next_status {
            RxStatus::Verified => {
                rx.verified_by = Some(actor.to_string());
            }
            RxStatus::Dispensed => {
                if requires_dual {
                    let co = co_signer
                        .map(str::trim)
                        .filter(|s| !s.is_empty() && *s != actor)
                        .ok_or_else(|| {
                            AppError::BadRequest(
                                "Controlled/HAD drug requires a distinct co_signer for dual sign-off"
                                    .into(),
                            )
                        })?;
                    rx.co_signer = Some(co.to_string());
                }
                for item in &mut rx.items {
                    if item.allocated_lot_id.is_some() {
                        continue;
                    }
                    let fefo_lot: Option<DrugLot> = tx
                        .query_row(
                            "SELECT id, drug_id, location_code, lot_number, vendor, manufactured_date,
                                    expiry_date, qty_on_hand, unit_barcode, status, received_at
                             FROM drug_lots
                             WHERE drug_id = ?1 AND status = 'active' AND qty_on_hand >= ?2
                             ORDER BY expiry_date ASC LIMIT 1",
                            params![item.drug_id.to_string(), item.quantity],
                            Self::map_lot,
                        )
                        .optional()?;
                    let Some(lot) = fefo_lot else {
                        return Err(AppError::Conflict(format!(
                            "insufficient active stock for {} (need {})",
                            item.drug_name, item.quantity
                        )));
                    };
                    let new_qty = lot.qty_on_hand - item.quantity;
                    let new_status = if new_qty == 0 { "depleted" } else { "active" };
                    tx.execute(
                        "UPDATE drug_lots SET qty_on_hand = ?1, status = ?2 WHERE id = ?3",
                        params![new_qty, new_status, lot.id.to_string()],
                    )?;
                    item.allocated_lot_id = Some(lot.id);
                    item.allocated_lot_number = Some(lot.lot_number);
                }
                rx.dispensed_by = Some(actor.to_string());
            }
            RxStatus::Administered => {
                rx.administered_by = Some(actor.to_string());
            }
            RxStatus::Packed | RxStatus::Ordered => {}
        }

        rx.status = next_status;
        rx.updated_at = Utc::now();
        tx.execute(
            "UPDATE prescriptions
             SET status = ?1, items = ?2, verified_by = ?3, dispensed_by = ?4,
                 co_signer = ?5, administered_by = ?6, updated_at = ?7
             WHERE id = ?8",
            params![
                rx.status.as_str(),
                serde_json::to_string(&rx.items).unwrap_or_else(|_| "[]".into()),
                rx.verified_by,
                rx.dispensed_by,
                rx.co_signer,
                rx.administered_by,
                rx.updated_at.to_rfc3339(),
                rx.id.to_string()
            ],
        )?;
        tx.commit()?;

        self.append_audit(
            actor,
            co_signer,
            "RX_ADVANCED",
            "prescription",
            &rx.id.to_string(),
            &format!("{} -> {:?} (HN {})", rx.rx_no, rx.status, rx.patient_hn),
        )?;
        Ok(rx)
    }

    pub fn recall_trace(&self, lot_number: &str) -> AppResult<RecallReport> {
        let needle = lot_number.trim().to_uppercase();
        let drugs = self.list_drugs()?;
        let lots = self.list_lots()?;
        let prescriptions = self.list_prescriptions()?;

        let mut affected_lots = Vec::new();
        let mut total_remaining_units = 0u32;
        for lot in lots {
            if lot.lot_number.to_uppercase().contains(&needle) {
                let drug_name = drugs
                    .iter()
                    .find(|d| d.id == lot.drug_id)
                    .map(|d| format!("{} {}", d.generic_name, d.strength))
                    .unwrap_or_else(|| "Unknown".into());
                total_remaining_units = total_remaining_units.saturating_add(lot.qty_on_hand);
                affected_lots.push(RecallLotDetail {
                    lot_id: lot.id,
                    drug_name,
                    location_code: lot.location_code,
                    expiry_date: lot.expiry_date,
                    qty_on_hand: lot.qty_on_hand,
                    status: lot.status,
                });
            }
        }

        let mut dispensed_patients = Vec::new();
        let mut total_dispensed_units = 0u32;
        for rx in prescriptions {
            for item in rx.items {
                if item
                    .allocated_lot_number
                    .as_deref()
                    .is_some_and(|ln| ln.to_uppercase().contains(&needle))
                {
                    total_dispensed_units = total_dispensed_units.saturating_add(item.quantity);
                    dispensed_patients.push(RecallPatientExposure {
                        rx_no: rx.rx_no.clone(),
                        patient_hn: rx.patient_hn.clone(),
                        patient_name: rx.patient_name.clone(),
                        ward_code: rx.ward_code.clone(),
                        drug_name: item.drug_name,
                        quantity: item.quantity,
                        status: rx.status.clone(),
                    });
                }
            }
        }

        Ok(RecallReport {
            lot_number: needle,
            affected_lots,
            dispensed_patients,
            total_remaining_units,
            total_dispensed_units,
        })
    }

    pub fn quarantine_recall(
        &mut self,
        lot_number: &str,
        reason: &str,
        actor: &str,
    ) -> AppResult<RecallReport> {
        let needle = lot_number.trim().to_uppercase();
        if needle.is_empty() {
            return Err(AppError::BadRequest("lot_number is required".into()));
        }
        let pattern = format!("%{needle}%");
        let changed = self.conn.execute(
            "UPDATE drug_lots SET status = 'recalled' WHERE UPPER(lot_number) LIKE ?1 AND status != 'recalled'",
            params![pattern],
        )?;
        self.append_audit(
            actor,
            None,
            "DRUG_RECALL_QUARANTINED",
            "drug_lot",
            &needle,
            &format!("Quarantined {changed} lot records matching {needle} (reason: {reason})"),
        )?;
        self.recall_trace(&needle)
    }

    pub fn dashboard(&self) -> AppResult<DashboardSummary> {
        let today = Utc::now().date_naive();
        let drugs = self.list_drugs()?;
        let lots = self.list_lots()?;
        let transfers = self.list_transfers()?;
        let prescriptions = self.list_prescriptions()?;
        let (audit_chain_valid, _) = self.list_audit_logs()?;

        let mut near_expiry_lots = Vec::new();
        let mut near_expiry_30d = 0usize;
        let mut near_expiry_90d = 0usize;
        let mut total_stock_units = 0u32;
        let mut total_inventory_value_thb = 0.0f64;

        for lot in &lots {
            if lot.status != LotStatus::Active {
                continue;
            }
            total_stock_units = total_stock_units.saturating_add(lot.qty_on_hand);
            if let Some(d) = drugs.iter().find(|d| d.id == lot.drug_id) {
                total_inventory_value_thb += f64::from(lot.qty_on_hand) * d.unit_cost_thb;
            }
            let days = (lot.expiry_date - today).num_days();
            if days <= 90 {
                near_expiry_90d += 1;
                if days <= 30 {
                    near_expiry_30d += 1;
                }
                let drug_name = drugs
                    .iter()
                    .find(|d| d.id == lot.drug_id)
                    .map(|d| format!("{} {}", d.generic_name, d.strength))
                    .unwrap_or_else(|| "Unknown".into());
                near_expiry_lots.push(NearExpiryLotView {
                    lot_id: lot.id,
                    drug_name,
                    location_code: lot.location_code.clone(),
                    lot_number: lot.lot_number.clone(),
                    expiry_date: lot.expiry_date,
                    days_until_expiry: days,
                    qty_on_hand: lot.qty_on_hand,
                });
            }
        }
        near_expiry_lots.sort_by_key(|x| x.days_until_expiry);

        let low_stock_drugs = drugs
            .iter()
            .filter(|d| {
                let on_hand: u32 = lots
                    .iter()
                    .filter(|l| l.drug_id == d.id && l.status == LotStatus::Active)
                    .map(|l| l.qty_on_hand)
                    .sum();
                on_hand < d.min_stock
            })
            .count();

        Ok(DashboardSummary {
            total_drugs: drugs.len(),
            total_stock_units,
            total_inventory_value_thb: (total_inventory_value_thb * 100.0).round() / 100.0,
            near_expiry_90d,
            near_expiry_30d,
            low_stock_drugs,
            active_transfers: transfers
                .iter()
                .filter(|t| t.status != TransferStatus::Received)
                .count(),
            pending_prescriptions: prescriptions
                .iter()
                .filter(|p| p.status != RxStatus::Administered)
                .count(),
            had_drug_count: drugs.iter().filter(|d| d.is_had).count(),
            controlled_drug_count: drugs
                .iter()
                .filter(|d| d.controlled_schedule != ControlledSchedule::None)
                .count(),
            audit_chain_valid,
            near_expiry_lots,
        })
    }

    pub fn compliance_report(&self) -> AppResult<ComplianceReport> {
        let drugs = self.list_drugs()?;
        let lots = self.list_lots()?;
        let prescriptions = self.list_prescriptions()?;

        let mut total_inventory_value_thb = 0.0f64;
        let mut reorder_suggestions = Vec::new();

        for drug in &drugs {
            let on_hand: u32 = lots
                .iter()
                .filter(|l| l.drug_id == drug.id && l.status == LotStatus::Active)
                .map(|l| l.qty_on_hand)
                .sum();
            total_inventory_value_thb += f64::from(on_hand) * drug.unit_cost_thb;
            if on_hand < drug.min_stock {
                let order_qty = drug.max_stock.saturating_sub(on_hand);
                reorder_suggestions.push(ReorderSuggestion {
                    drug_id: drug.id,
                    code_24: drug.code_24.clone(),
                    drug_name: format!("{} {}", drug.generic_name, drug.strength),
                    on_hand,
                    min_stock: drug.min_stock,
                    max_stock: drug.max_stock,
                    suggested_order_qty: order_qty,
                    estimated_cost_thb: (f64::from(order_qty) * drug.unit_cost_thb * 100.0).round()
                        / 100.0,
                });
            }
        }

        let mut controlled_dispense_log = Vec::new();
        for rx in prescriptions {
            for item in rx.items {
                if let Some(drug) = drugs.iter().find(|d| d.id == item.drug_id) {
                    if drug.controlled_schedule != ControlledSchedule::None {
                        controlled_dispense_log.push(ControlledDispenseRecord {
                            rx_no: rx.rx_no.clone(),
                            patient_hn: rx.patient_hn.clone(),
                            patient_name: rx.patient_name.clone(),
                            drug_name: item.drug_name,
                            schedule: drug.controlled_schedule.clone(),
                            lot_number: item.allocated_lot_number,
                            quantity: item.quantity,
                            dispensed_by: rx.dispensed_by.clone(),
                            co_signer: rx.co_signer.clone(),
                            status: rx.status.clone(),
                            updated_at: rx.updated_at,
                        });
                    }
                }
            }
        }

        Ok(ComplianceReport {
            generated_at: Utc::now(),
            total_inventory_value_thb: (total_inventory_value_thb * 100.0).round() / 100.0,
            reorder_suggestions,
            controlled_dispense_log,
        })
    }
}

fn parse_uuid(s: &str) -> Uuid {
    Uuid::parse_str(s).unwrap_or_else(|_| Uuid::nil())
}

fn parse_dt(s: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(s)
        .map(|d| d.with_timezone(&Utc))
        .unwrap_or_else(|_| Utc::now())
}

fn parse_date(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap_or_else(|_| Utc::now().date_naive())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::{issue_token, verify_token};
    use crate::models::CreatePrescriptionItemInput;

    #[test]
    fn auth_login_and_jwt_roundtrip() {
        let db = PharmacyDb::open_in_memory().unwrap();
        let user = db.authenticate("pharm1", "pharm123").unwrap();
        assert_eq!(user.role, UserRole::Pharmacist);
        let token = issue_token(&user, "test-secret").unwrap();
        let verified = verify_token(&token, "test-secret").unwrap();
        assert_eq!(verified.username, "pharm1");
        assert!(db.authenticate("pharm1", "wrongpass").is_err());
    }

    #[test]
    fn fefo_transfer_and_audit_chain_sqlite() {
        let mut db = PharmacyDb::open_in_memory().unwrap();
        let para = db
            .list_drugs()
            .unwrap()
            .into_iter()
            .find(|d| d.generic_name == "Paracetamol")
            .unwrap();
        let tr = db
            .create_transfer(
                CreateTransferRequest {
                    from_location: "MAIN-PHARM".into(),
                    to_location: "ER".into(),
                    drug_id: para.id,
                    quantity: 50,
                },
                "nurse1",
            )
            .unwrap();
        db.advance_transfer(tr.id, "pharm1", &UserRole::Pharmacist, None).unwrap();
        let picked = db.advance_transfer(tr.id, "store1", &UserRole::Storekeeper, None).unwrap();
        assert_eq!(picked.lot_number.as_deref(), Some("PARA-2025-EXP25"));
        let (valid, _) = db.list_audit_logs().unwrap();
        assert!(valid);
    }

    #[test]
    fn recall_quarantine_blocks_lot_and_reports_patients() {
        let mut db = PharmacyDb::open_in_memory().unwrap();
        let report = db
            .quarantine_recall("AMOX-2026-B7", "FDA Batch Alert", "pharm1")
            .unwrap();
        assert_eq!(report.affected_lots.len(), 1);
        assert_eq!(report.affected_lots[0].status, LotStatus::Recalled);
        assert_eq!(report.dispensed_patients.len(), 1);
        assert_eq!(report.dispensed_patients[0].patient_hn, "HN6901042");
    }

    #[test]
    fn barcode_scan_and_compliance_report() {
        let db = PharmacyDb::open_in_memory().unwrap();
        let scan = db.scan_barcode("GJ-LOT-MORP-YS2").unwrap();
        assert_eq!(scan.matched_by, "lot_barcode");
        assert_eq!(scan.drug.controlled_schedule, ControlledSchedule::NarcoticYs2);

        let report = db.compliance_report().unwrap();
        assert!(report.total_inventory_value_thb > 0.0);
        assert!(!report.controlled_dispense_log.is_empty());
        assert!(report.reorder_suggestions.iter().any(|r| r.drug_name.contains("Insulin")));
    }

    #[test]
    fn ddi_and_dual_signoff_enforced() {
        let mut db = PharmacyDb::open_in_memory().unwrap();
        let drugs = db.list_drugs().unwrap();
        let warfarin = drugs.iter().find(|d| d.generic_name.contains("Warfarin")).unwrap();
        let aspirin = drugs.iter().find(|d| d.generic_name.contains("Aspirin")).unwrap();
        let rx = db
            .create_prescription(
                CreatePrescriptionRequest {
                    patient_hn: "HN777123".into(),
                    patient_name: "Test Patient".into(),
                    visit_type: "OPD".into(),
                    ward_code: None,
                    coverage_scheme: "UC".into(),
                    allergies: vec![],
                    items: vec![
                        CreatePrescriptionItemInput {
                            drug_id: warfarin.id,
                            quantity: 5,
                            dosage_instruction: "OD".into(),
                        },
                        CreatePrescriptionItemInput {
                            drug_id: aspirin.id,
                            quantity: 5,
                            dosage_instruction: "OD".into(),
                        },
                    ],
                },
                "doctor1",
            )
            .unwrap();
        assert!(rx.safety_alerts.iter().any(|a| a.rule == "drug_interaction"));
        db.advance_prescription(rx.id, "pharm1", &UserRole::Pharmacist, None).unwrap();
        db.advance_prescription(rx.id, "store1", &UserRole::Storekeeper, None).unwrap();
        // Warfarin is HAD -> requires distinct co-signer
        assert!(db.advance_prescription(rx.id, "pharm1", &UserRole::Pharmacist, Some("pharm1")).is_err());
        let dispensed = db
            .advance_prescription(rx.id, "pharm1", &UserRole::Pharmacist, Some("pharm2"))
            .unwrap();
        assert_eq!(dispensed.status, RxStatus::Dispensed);
    }

    #[test]
    fn rbac_blocks_unauthorized_workflow_transitions_and_recalled_lots() {
        let mut db = PharmacyDb::open_in_memory().unwrap();
        let amox = db
            .list_drugs()
            .unwrap()
            .into_iter()
            .find(|d| d.generic_name == "Amoxicillin")
            .unwrap();

        let rx = db
            .create_prescription(
                CreatePrescriptionRequest {
                    patient_hn: "HN555001".into(),
                    patient_name: "Security Test".into(),
                    visit_type: "OPD".into(),
                    ward_code: None,
                    coverage_scheme: "UC".into(),
                    allergies: vec![],
                    items: vec![CreatePrescriptionItemInput {
                        drug_id: amox.id,
                        quantity: 10,
                        dosage_instruction: "TID".into(),
                    }],
                },
                "doctor1",
            )
            .unwrap();

        // Nurse cannot verify a prescription
        assert!(db
            .advance_prescription(rx.id, "nurse1", &UserRole::Nurse, None)
            .is_err());

        // Quarantine the only Amoxicillin lot -> Dispense must fail (never dispense recalled stock)
        db.quarantine_recall("AMOX-2026-B7", "Test Recall", "pharm1")
            .unwrap();
        db.advance_prescription(rx.id, "pharm1", &UserRole::Pharmacist, None)
            .unwrap();
        db.advance_prescription(rx.id, "store1", &UserRole::Storekeeper, None)
            .unwrap();
        assert!(db
            .advance_prescription(rx.id, "pharm1", &UserRole::Pharmacist, None)
            .is_err());
    }

    #[test]
    fn patient_registry_aggregates_history_by_hn() {
        let db = PharmacyDb::open_in_memory().unwrap();
        let drug_id = db.list_drugs().unwrap()[0].id;
        db.create_prescription(
            CreatePrescriptionRequest {
                patient_hn: "HN6901042".into(),
                patient_name: "นายสมชาย ใจดี".into(),
                visit_type: "OPD".into(),
                ward_code: None,
                coverage_scheme: "UC".into(),
                allergies: vec!["Sulfa".into()],
                items: vec![crate::models::CreatePrescriptionItemInput {
                    drug_id,
                    quantity: 12,
                    dosage_instruction: "1 เม็ด หลังอาหาร".into(),
                }],
            },
            "นพ.ทดสอบ",
        )
        .unwrap();

        let registry = db.list_patient_registry().unwrap();
        let somchai = registry
            .iter()
            .find(|p| p.patient_hn == "HN6901042")
            .expect("patient should be grouped in registry");
        assert!(somchai.total_prescriptions >= 2);
        assert!(somchai.allergies.iter().any(|a| a.eq_ignore_ascii_case("Sulfa")));
        assert!(somchai.dispense_history.len() >= 2);
    }

    #[test]
    fn patient_portal_lookup_verifies_hn_and_name() {
        let db = PharmacyDb::open_in_memory().unwrap();
        let ok = db.patient_portal_lookup("HN6901042", "สมชาย").unwrap();
        assert_eq!(ok.patient_hn, "HN6901042");
        assert!(!ok.active_prescriptions.is_empty() || !ok.completed_prescriptions.is_empty());

        // Wrong name must be rejected
        assert!(db.patient_portal_lookup("HN6901042", "ชื่อผิด").is_err());
    }

    #[test]
    fn register_patient_and_staff_user_works_and_encrypts_phi() {
        let db = PharmacyDb::open_in_memory().unwrap();
        let pt = db
            .upsert_patient(
                UpsertPatientRequest {
                    patient_hn: "HN6908888".into(),
                    patient_name: "นางสาวพิมพ์ชนก สดใส".into(),
                    phone: "081-234-5678".into(),
                    date_of_birth: "1995-04-12".into(),
                    coverage_scheme: "SSS".into(),
                    allergies: vec!["Aspirin".into()],
                    chronic_conditions: vec!["Asthma".into()],
                    address: "123 ถ.สีลม กรุงเทพฯ".into(),
                    latitude: Some(13.7285),
                    longitude: Some(100.5341),
                    pdpa_consent: true,
                    location_consent: true,
                },
                "admin",
            )
            .unwrap();
        assert_eq!(pt.patient_hn, "HN6908888");
        assert_eq!(pt.allergies, vec!["Aspirin"]);

        // Raw SQLite must be encrypted
        let raw_phone: String = db
            .conn
            .query_row(
                "SELECT phone FROM patients WHERE patient_hn = 'HN6908888'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(raw_phone.starts_with("enc:v1:"));
        assert!(!raw_phone.contains("081"));

        // Register new doctor account & authenticate
        let doc = db
            .create_user(
                CreateUserRequest {
                    username: "doctor2".into(),
                    password: "doc2password".into(),
                    full_name: "นพ.ภาคิน ใจเย็น".into(),
                    role: UserRole::Doctor,
                    department: "อายุรกรรม".into(),
                },
                "admin",
            )
            .unwrap();
        assert_eq!(doc.username, "doctor2");
        assert!(db.authenticate("doctor2", "doc2password").is_ok());

        // Delete newly registered patient with 0 prescriptions succeeds
        db.delete_patient("HN6908888", "admin").unwrap();
    }

    #[test]
    fn patient_phi_is_encrypted_at_rest_in_sqlite() {
        let db = PharmacyDb::open_in_memory().unwrap();
        let raw_name: String = db
            .conn
            .query_row("SELECT patient_name FROM prescriptions LIMIT 1", [], |r| r.get(0))
            .unwrap();
        assert!(raw_name.starts_with("enc:v1:"));
        assert!(!raw_name.contains("สมชาย"));
        assert!(!raw_name.contains("มาลี"));

        // Decrypted via API layer
        let list = db.list_prescriptions().unwrap();
        assert!(list.iter().any(|rx| rx.patient_name.contains("สมชาย")));
    }
}
