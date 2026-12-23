use std::{
    fs,
    path::{Path, PathBuf},
};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    models::{
        AdvanceActionRequest, AuditLogEntry, ControlledSchedule, CreateDrugRequest,
        CreatePrescriptionRequest, CreateTransferRequest, DashboardSummary, DrugLot, DrugMaster,
        LotStatus, NearExpiryLotView, PackageTier, Prescription, PrescriptionItem,
        RecallLotDetail, RecallPatientExposure, RecallReport, ReceiveLotRequest, RxStatus,
        SafetyAlert, TransferStatus, WardTransfer,
    },
    seed::{build_seed_data, default_packages},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoreSnapshot {
    pub drugs: Vec<DrugMaster>,
    pub lots: Vec<DrugLot>,
    pub transfers: Vec<WardTransfer>,
    pub prescriptions: Vec<Prescription>,
    pub audit_logs: Vec<AuditLogEntry>,
}

pub struct PharmacyStore {
    data_path: Option<PathBuf>,
    pub snapshot: StoreSnapshot,
    pub packages: Vec<PackageTier>,
}

impl PharmacyStore {
    pub fn load_or_seed(path: PathBuf) -> AppResult<Self> {
        let packages = default_packages();
        if path.exists() {
            let content = fs::read_to_string(&path)
                .map_err(|e| AppError::Storage(format!("failed to read store: {e}")))?;
            let snapshot: StoreSnapshot = serde_json::from_str(&content)
                .map_err(|e| AppError::Storage(format!("failed to parse store: {e}")))?;
            return Ok(Self {
                data_path: Some(path),
                snapshot,
                packages,
            });
        }

        let store = Self::new_seeded(Some(path));
        store.persist()?;
        Ok(store)
    }

    pub fn new_seeded(data_path: Option<PathBuf>) -> Self {
        let seed = build_seed_data();
        let mut store = Self {
            data_path,
            snapshot: StoreSnapshot {
                drugs: seed.drugs,
                lots: seed.lots,
                transfers: seed.transfers,
                prescriptions: seed.prescriptions,
                audit_logs: Vec::new(),
            },
            packages: default_packages(),
        };
        store.append_audit(
            "system",
            None,
            "BOOTSTRAP_SEED",
            "system",
            "initial",
            "Seeded GJSoftware Hospital Pharmacy database with initial drug master & lots",
        );
        store
    }

    fn persist(&self) -> AppResult<()> {
        let Some(path) = self.data_path.as_deref() else {
            return Ok(());
        };
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| AppError::Storage(format!("failed to create data dir: {e}")))?;
            }
        }
        let encoded = serde_json::to_string_pretty(&self.snapshot)
            .map_err(|e| AppError::Storage(format!("failed to serialize store: {e}")))?;
        write_atomic(path, encoded.as_bytes())
    }

    fn compute_hash(
        prev_hash: &str,
        timestamp: &str,
        actor: &str,
        co_signer: &str,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        details: &str,
    ) -> String {
        let mut hasher = Sha256::new();
        hasher.update(prev_hash.as_bytes());
        hasher.update(b"|");
        hasher.update(timestamp.as_bytes());
        hasher.update(b"|");
        hasher.update(actor.as_bytes());
        hasher.update(b"|");
        hasher.update(co_signer.as_bytes());
        hasher.update(b"|");
        hasher.update(action.as_bytes());
        hasher.update(b"|");
        hasher.update(entity_type.as_bytes());
        hasher.update(b"|");
        hasher.update(entity_id.as_bytes());
        hasher.update(b"|");
        hasher.update(details.as_bytes());
        hex::encode(hasher.finalize())
    }

    fn append_audit(
        &mut self,
        actor: &str,
        co_signer: Option<&str>,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        details: &str,
    ) {
        let prev_hash = self
            .snapshot
            .audit_logs
            .last()
            .map(|entry| entry.entry_hash.clone())
            .unwrap_or_else(|| "GENESIS".to_string());
        let timestamp = Utc::now();
        let ts_rfc = timestamp.to_rfc3339();
        let co = co_signer.unwrap_or("");
        let entry_hash =
            Self::compute_hash(&prev_hash, &ts_rfc, actor, co, action, entity_type, entity_id, details);

        self.snapshot.audit_logs.push(AuditLogEntry {
            id: Uuid::new_v4(),
            timestamp,
            actor: actor.to_string(),
            co_signer: co_signer.map(str::to_string),
            action: action.to_string(),
            entity_type: entity_type.to_string(),
            entity_id: entity_id.to_string(),
            details: details.to_string(),
            prev_hash,
            entry_hash,
        });
    }

    pub fn verify_audit_chain(&self) -> bool {
        let mut expected_prev = "GENESIS".to_string();
        for entry in &self.snapshot.audit_logs {
            if entry.prev_hash != expected_prev {
                return false;
            }
            let computed = Self::compute_hash(
                &entry.prev_hash,
                &entry.timestamp.to_rfc3339(),
                &entry.actor,
                entry.co_signer.as_deref().unwrap_or(""),
                &entry.action,
                &entry.entity_type,
                &entry.entity_id,
                &entry.details,
            );
            if computed != entry.entry_hash {
                return false;
            }
            expected_prev = entry.entry_hash.clone();
        }
        true
    }

    pub fn dashboard(&self) -> DashboardSummary {
        let today = Utc::now().date_naive();
        let mut near_expiry_lots = Vec::new();
        let mut near_expiry_30d = 0usize;
        let mut near_expiry_90d = 0usize;
        let mut total_stock_units = 0u32;

        for lot in &self.snapshot.lots {
            if lot.status != LotStatus::Active {
                continue;
            }
            total_stock_units = total_stock_units.saturating_add(lot.qty_on_hand);
            let days = (lot.expiry_date - today).num_days();
            if days <= 90 {
                near_expiry_90d += 1;
                if days <= 30 {
                    near_expiry_30d += 1;
                }
                let drug_name = self
                    .snapshot
                    .drugs
                    .iter()
                    .find(|d| d.id == lot.drug_id)
                    .map(|d| format!("{} {}", d.generic_name, d.strength))
                    .unwrap_or_else(|| "Unknown Drug".to_string());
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
        near_expiry_lots.sort_by_key(|item| item.days_until_expiry);

        let low_stock_drugs = self
            .snapshot
            .drugs
            .iter()
            .filter(|drug| {
                let on_hand: u32 = self
                    .snapshot
                    .lots
                    .iter()
                    .filter(|l| l.drug_id == drug.id && l.status == LotStatus::Active)
                    .map(|l| l.qty_on_hand)
                    .sum();
                on_hand < drug.min_stock
            })
            .count();

        let active_transfers = self
            .snapshot
            .transfers
            .iter()
            .filter(|t| t.status != TransferStatus::Received)
            .count();

        let pending_prescriptions = self
            .snapshot
            .prescriptions
            .iter()
            .filter(|p| p.status != RxStatus::Administered)
            .count();

        let had_drug_count = self.snapshot.drugs.iter().filter(|d| d.is_had).count();
        let controlled_drug_count = self
            .snapshot
            .drugs
            .iter()
            .filter(|d| d.controlled_schedule != ControlledSchedule::None)
            .count();

        DashboardSummary {
            total_drugs: self.snapshot.drugs.len(),
            total_stock_units,
            near_expiry_90d,
            near_expiry_30d,
            low_stock_drugs,
            active_transfers,
            pending_prescriptions,
            had_drug_count,
            controlled_drug_count,
            audit_chain_valid: self.verify_audit_chain(),
            near_expiry_lots,
        }
    }

    pub fn create_drug(&mut self, req: CreateDrugRequest) -> AppResult<DrugMaster> {
        if req.code_24.trim().is_empty() || req.generic_name.trim().is_empty() {
            return Err(AppError::BadRequest(
                "code_24 and generic_name are required".to_string(),
            ));
        }
        if req.pack_size == 0 {
            return Err(AppError::BadRequest("pack_size must be > 0".to_string()));
        }
        if self.snapshot.drugs.iter().any(|d| d.code_24 == req.code_24) {
            return Err(AppError::Conflict(format!(
                "drug code_24 '{}' already exists",
                req.code_24
            )));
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

        let details = format!("Created drug {} ({})", drug.generic_name, drug.code_24);
        let entity_id = drug.id.to_string();
        self.snapshot.drugs.push(drug.clone());
        self.append_audit("pharmacist", None, "DRUG_CREATED", "drug_master", &entity_id, &details);
        self.persist()?;
        Ok(drug)
    }

    pub fn receive_lot(&mut self, req: ReceiveLotRequest) -> AppResult<DrugLot> {
        let drug = self
            .snapshot
            .drugs
            .iter()
            .find(|d| d.id == req.drug_id)
            .cloned()
            .ok_or_else(|| AppError::NotFound("drug_id not found".to_string()))?;

        if req.qty_on_hand == 0 {
            return Err(AppError::BadRequest("qty_on_hand must be > 0".to_string()));
        }
        if req.expiry_date <= req.manufactured_date {
            return Err(AppError::BadRequest(
                "expiry_date must be after manufactured_date".to_string(),
            ));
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

        let details = format!(
            "GRN received {} x{} (Lot {}) at {}",
            drug.generic_name, lot.qty_on_hand, lot.lot_number, lot.location_code
        );
        self.snapshot.lots.push(lot.clone());
        self.append_audit(
            req.actor.trim(),
            None,
            "LOT_RECEIVED",
            "drug_lot",
            &lot.id.to_string(),
            &details,
        );
        self.persist()?;
        Ok(lot)
    }

    /// Select the active lot with the earliest expiry date (FEFO) that can cover `qty`.
    fn find_fefo_lot_index(
        &self,
        drug_id: Uuid,
        location_code: &str,
        qty: u32,
    ) -> Option<usize> {
        let mut candidates: Vec<(usize, chrono::NaiveDate)> = self
            .snapshot
            .lots
            .iter()
            .enumerate()
            .filter(|(_, lot)| {
                lot.drug_id == drug_id
                    && lot.location_code.eq_ignore_ascii_case(location_code)
                    && lot.status == LotStatus::Active
                    && lot.qty_on_hand >= qty
            })
            .map(|(idx, lot)| (idx, lot.expiry_date))
            .collect();
        candidates.sort_by_key(|(_, exp)| *exp);
        candidates.first().map(|(idx, _)| *idx)
    }

    pub fn create_transfer(&mut self, req: CreateTransferRequest) -> AppResult<WardTransfer> {
        let drug = self
            .snapshot
            .drugs
            .iter()
            .find(|d| d.id == req.drug_id)
            .cloned()
            .ok_or_else(|| AppError::NotFound("drug_id not found".to_string()))?;

        if req.quantity == 0 {
            return Err(AppError::BadRequest("quantity must be > 0".to_string()));
        }
        if req.from_location.eq_ignore_ascii_case(&req.to_location) {
            return Err(AppError::BadRequest(
                "from_location and to_location must differ".to_string(),
            ));
        }

        let seq = self.snapshot.transfers.len() + 1;
        let now = Utc::now();
        let transfer = WardTransfer {
            id: Uuid::new_v4(),
            transfer_no: format!("TRF-2026-{seq:04}"),
            from_location: req.from_location.trim().to_uppercase(),
            to_location: req.to_location.trim().to_uppercase(),
            drug_id: req.drug_id,
            drug_name: format!("{} {}", drug.generic_name, drug.strength),
            lot_id: None,
            lot_number: None,
            quantity: req.quantity,
            status: TransferStatus::Requested,
            requested_by: req.requested_by.trim().to_string(),
            approved_by: None,
            received_by: None,
            created_at: now,
            updated_at: now,
        };

        let details = format!(
            "Transfer {} requested: {} x{} from {} to {}",
            transfer.transfer_no,
            transfer.drug_name,
            transfer.quantity,
            transfer.from_location,
            transfer.to_location
        );
        self.snapshot.transfers.push(transfer.clone());
        self.append_audit(
            &transfer.requested_by,
            None,
            "TRANSFER_REQUESTED",
            "ward_transfer",
            &transfer.id.to_string(),
            &details,
        );
        self.persist()?;
        Ok(transfer)
    }

    pub fn advance_transfer(
        &mut self,
        transfer_id: Uuid,
        req: AdvanceActionRequest,
    ) -> AppResult<WardTransfer> {
        let idx = self
            .snapshot
            .transfers
            .iter()
            .position(|t| t.id == transfer_id)
            .ok_or_else(|| AppError::NotFound("transfer not found".to_string()))?;

        let current_status = self.snapshot.transfers[idx].status.clone();
        let Some(next_status) = current_status.next() else {
            return Err(AppError::Conflict("transfer already received".to_string()));
        };

        let actor = req.actor.trim().to_string();
        if actor.is_empty() {
            return Err(AppError::BadRequest("actor is required".to_string()));
        }

        match next_status {
            TransferStatus::Approved => {
                self.snapshot.transfers[idx].approved_by = Some(actor.clone());
            }
            TransferStatus::Picking => {
                let drug_id = self.snapshot.transfers[idx].drug_id;
                let from_loc = self.snapshot.transfers[idx].from_location.clone();
                let qty = self.snapshot.transfers[idx].quantity;
                let lot_idx = self
                    .find_fefo_lot_index(drug_id, &from_loc, qty)
                    .ok_or_else(|| {
                        AppError::Conflict(format!(
                            "insufficient active stock in {from_loc} for FEFO allocation"
                        ))
                    })?;
                let lot_id = self.snapshot.lots[lot_idx].id;
                let lot_number = self.snapshot.lots[lot_idx].lot_number.clone();
                self.snapshot.lots[lot_idx].qty_on_hand -= qty;
                if self.snapshot.lots[lot_idx].qty_on_hand == 0 {
                    self.snapshot.lots[lot_idx].status = LotStatus::Depleted;
                }
                self.snapshot.transfers[idx].lot_id = Some(lot_id);
                self.snapshot.transfers[idx].lot_number = Some(lot_number);
            }
            TransferStatus::Received => {
                let to_loc = self.snapshot.transfers[idx].to_location.clone();
                let qty = self.snapshot.transfers[idx].quantity;
                let lot_id = self.snapshot.transfers[idx].lot_id;
                if let Some(src_lot_id) = lot_id {
                    if let Some(src_lot) = self
                        .snapshot
                        .lots
                        .iter()
                        .find(|l| l.id == src_lot_id)
                        .cloned()
                    {
                        self.snapshot.lots.push(DrugLot {
                            id: Uuid::new_v4(),
                            drug_id: src_lot.drug_id,
                            location_code: to_loc,
                            lot_number: src_lot.lot_number,
                            vendor: src_lot.vendor,
                            manufactured_date: src_lot.manufactured_date,
                            expiry_date: src_lot.expiry_date,
                            qty_on_hand: qty,
                            unit_barcode: src_lot.unit_barcode,
                            status: LotStatus::Active,
                            received_at: Utc::now(),
                        });
                    }
                }
                self.snapshot.transfers[idx].received_by = Some(actor.clone());
            }
            TransferStatus::InTransit | TransferStatus::Requested => {}
        }

        self.snapshot.transfers[idx].status = next_status.clone();
        self.snapshot.transfers[idx].updated_at = Utc::now();
        let updated = self.snapshot.transfers[idx].clone();

        let details = format!(
            "Transfer {} moved to {:?} (Lot: {})",
            updated.transfer_no,
            updated.status,
            updated.lot_number.as_deref().unwrap_or("N/A")
        );
        self.append_audit(
            &actor,
            req.co_signer.as_deref(),
            "TRANSFER_ADVANCED",
            "ward_transfer",
            &updated.id.to_string(),
            &details,
        );
        self.persist()?;
        Ok(updated)
    }

    fn evaluate_safety_alerts(
        allergies: &[String],
        drugs: &[DrugMaster],
    ) -> Vec<SafetyAlert> {
        let mut alerts = Vec::new();
        let lower_allergies: Vec<String> = allergies.iter().map(|a| a.to_lowercase()).collect();
        let lower_generics: Vec<String> = drugs
            .iter()
            .map(|d| d.generic_name.to_lowercase())
            .collect();

        for drug in drugs {
            let gen = drug.generic_name.to_lowercase();
            let penicillin_cross =
                gen.contains("amoxicillin") && lower_allergies.iter().any(|a| a.contains("penicillin"));
            let direct_allergy = lower_allergies.iter().any(|a| !a.is_empty() && gen.contains(a));
            if direct_allergy || penicillin_cross {
                alerts.push(SafetyAlert {
                    severity: "critical".to_string(),
                    rule: "drug_allergy".to_string(),
                    message: format!("แจ้งเตือนแพ้ยา: พบ {} ขัดกับประวัติแพ้ยาของผู้ป่วย", drug.generic_name),
                });
            }
            if drug.controlled_schedule != ControlledSchedule::None {
                alerts.push(SafetyAlert {
                    severity: "warning".to_string(),
                    rule: "controlled_drug".to_string(),
                    message: format!(
                        "{} เป็นยาควบคุมพิเศษ (ต้องมี Dual Sign-off ก่อนจ่าย)",
                        drug.generic_name
                    ),
                });
            }
            if drug.is_had {
                alerts.push(SafetyAlert {
                    severity: "warning".to_string(),
                    rule: "high_alert_drug".to_string(),
                    message: format!("{} เป็น High-Alert Drug (HAD) ควรตรวจสอบขนาดยาซ้ำ", drug.generic_name),
                });
            }
        }

        let has_warfarin = lower_generics.iter().any(|g| g.contains("warfarin"));
        let has_aspirin = lower_generics.iter().any(|g| g.contains("aspirin"));
        if has_warfarin && has_aspirin {
            alerts.push(SafetyAlert {
                severity: "critical".to_string(),
                rule: "drug_interaction".to_string(),
                message: "Major DDI: Warfarin + Aspirin เพิ่มความเสี่ยงภาวะเลือดออกรุนแรง".to_string(),
            });
        }

        alerts
    }

    pub fn create_prescription(
        &mut self,
        req: CreatePrescriptionRequest,
    ) -> AppResult<Prescription> {
        if req.items.is_empty() {
            return Err(AppError::BadRequest(
                "prescription must contain at least one item".to_string(),
            ));
        }

        let mut items = Vec::new();
        let mut matched_drugs = Vec::new();
        for input in &req.items {
            let drug = self
                .snapshot
                .drugs
                .iter()
                .find(|d| d.id == input.drug_id)
                .cloned()
                .ok_or_else(|| AppError::NotFound(format!("drug_id {} not found", input.drug_id)))?;
            if input.quantity == 0 {
                return Err(AppError::BadRequest("item quantity must be > 0".to_string()));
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
            matched_drugs.push(drug);
        }

        let safety_alerts = Self::evaluate_safety_alerts(&req.allergies, &matched_drugs);
        let seq = self.snapshot.prescriptions.len() + 1;
        let now = Utc::now();

        let rx = Prescription {
            id: Uuid::new_v4(),
            rx_no: format!("RX-2026-{seq:04}"),
            patient_hn: req.patient_hn.trim().to_string(),
            patient_name: req.patient_name.trim().to_string(),
            visit_type: req.visit_type.trim().to_uppercase(),
            ward_code: req.ward_code.map(|w| w.trim().to_uppercase()),
            coverage_scheme: req.coverage_scheme.trim().to_uppercase(),
            allergies: req.allergies,
            prescribed_by: req.prescribed_by.trim().to_string(),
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

        let details = format!(
            "Created {} for {} ({}) with {} alerts",
            rx.rx_no,
            rx.patient_hn,
            rx.visit_type,
            rx.safety_alerts.len()
        );
        self.snapshot.prescriptions.push(rx.clone());
        self.append_audit(
            &rx.prescribed_by,
            None,
            "RX_ORDERED",
            "prescription",
            &rx.id.to_string(),
            &details,
        );
        self.persist()?;
        Ok(rx)
    }

    pub fn advance_prescription(
        &mut self,
        rx_id: Uuid,
        req: AdvanceActionRequest,
    ) -> AppResult<Prescription> {
        let idx = self
            .snapshot
            .prescriptions
            .iter()
            .position(|p| p.id == rx_id)
            .ok_or_else(|| AppError::NotFound("prescription not found".to_string()))?;

        let actor = req.actor.trim().to_string();
        if actor.is_empty() {
            return Err(AppError::BadRequest("actor is required".to_string()));
        }

        let current = self.snapshot.prescriptions[idx].status.clone();
        let Some(next_status) = current.next() else {
            return Err(AppError::Conflict(
                "prescription already administered".to_string(),
            ));
        };

        let requires_dual = self.snapshot.prescriptions[idx]
            .items
            .iter()
            .any(|item| item.requires_dual_signoff);

        match next_status {
            RxStatus::Verified => {
                self.snapshot.prescriptions[idx].verified_by = Some(actor.clone());
            }
            RxStatus::Dispensed => {
                if requires_dual {
                    let co = req
                        .co_signer
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty() && *s != actor)
                        .ok_or_else(|| {
                            AppError::BadRequest(
                                "Controlled/HAD drug requires a different co_signer for dual sign-off"
                                    .to_string(),
                            )
                        })?;
                    self.snapshot.prescriptions[idx].co_signer = Some(co.to_string());
                }

                // Allocate FEFO lots & deduct stock for any unallocated items
                let item_count = self.snapshot.prescriptions[idx].items.len();
                for item_i in 0..item_count {
                    let drug_id = self.snapshot.prescriptions[idx].items[item_i].drug_id;
                    let qty = self.snapshot.prescriptions[idx].items[item_i].quantity;
                    let already_allocated = self.snapshot.prescriptions[idx].items[item_i]
                        .allocated_lot_id
                        .is_some();
                    if already_allocated {
                        continue;
                    }
                    let mut candidates: Vec<(usize, chrono::NaiveDate)> = self
                        .snapshot
                        .lots
                        .iter()
                        .enumerate()
                        .filter(|(_, l)| {
                            l.drug_id == drug_id
                                && l.status == LotStatus::Active
                                && l.qty_on_hand >= qty
                        })
                        .map(|(i, l)| (i, l.expiry_date))
                        .collect();
                    candidates.sort_by_key(|(_, exp)| *exp);
                    if let Some((lot_idx, _)) = candidates.first().copied() {
                        self.snapshot.lots[lot_idx].qty_on_hand -= qty;
                        if self.snapshot.lots[lot_idx].qty_on_hand == 0 {
                            self.snapshot.lots[lot_idx].status = LotStatus::Depleted;
                        }
                        let lot_id = self.snapshot.lots[lot_idx].id;
                        let lot_no = self.snapshot.lots[lot_idx].lot_number.clone();
                        self.snapshot.prescriptions[idx].items[item_i].allocated_lot_id =
                            Some(lot_id);
                        self.snapshot.prescriptions[idx].items[item_i].allocated_lot_number =
                            Some(lot_no);
                    }
                }
                self.snapshot.prescriptions[idx].dispensed_by = Some(actor.clone());
            }
            RxStatus::Administered => {
                self.snapshot.prescriptions[idx].administered_by = Some(actor.clone());
            }
            RxStatus::Packed | RxStatus::Ordered => {}
        }

        self.snapshot.prescriptions[idx].status = next_status;
        self.snapshot.prescriptions[idx].updated_at = Utc::now();
        let updated = self.snapshot.prescriptions[idx].clone();

        let details = format!(
            "Prescription {} moved to {:?} (HN {})",
            updated.rx_no, updated.status, updated.patient_hn
        );
        self.append_audit(
            &actor,
            req.co_signer.as_deref(),
            "RX_ADVANCED",
            "prescription",
            &updated.id.to_string(),
            &details,
        );
        self.persist()?;
        Ok(updated)
    }

    pub fn recall_trace(&self, lot_number: &str) -> RecallReport {
        let needle = lot_number.trim().to_uppercase();
        let mut affected_lots = Vec::new();
        let mut total_remaining_units = 0u32;

        for lot in &self.snapshot.lots {
            if lot.lot_number.to_uppercase().contains(&needle) {
                let drug_name = self
                    .snapshot
                    .drugs
                    .iter()
                    .find(|d| d.id == lot.drug_id)
                    .map(|d| format!("{} {}", d.generic_name, d.strength))
                    .unwrap_or_else(|| "Unknown".to_string());
                total_remaining_units = total_remaining_units.saturating_add(lot.qty_on_hand);
                affected_lots.push(RecallLotDetail {
                    lot_id: lot.id,
                    drug_name,
                    location_code: lot.location_code.clone(),
                    expiry_date: lot.expiry_date,
                    qty_on_hand: lot.qty_on_hand,
                    status: lot.status.clone(),
                });
            }
        }

        let mut dispensed_patients = Vec::new();
        let mut total_dispensed_units = 0u32;
        for rx in &self.snapshot.prescriptions {
            for item in &rx.items {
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
                        drug_name: item.drug_name.clone(),
                        quantity: item.quantity,
                        status: rx.status.clone(),
                    });
                }
            }
        }

        RecallReport {
            lot_number: needle,
            affected_lots,
            dispensed_patients,
            total_remaining_units,
            total_dispensed_units,
        }
    }
}

fn write_atomic(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, bytes)
        .map_err(|e| AppError::Storage(format!("failed to write temp store: {e}")))?;
    fs::rename(&tmp_path, path)
        .map_err(|e| AppError::Storage(format!("failed to commit store: {e}")))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::CreatePrescriptionItemInput;

    #[test]
    fn fefo_selects_earliest_expiry_lot_for_transfer() {
        let mut store = PharmacyStore::new_seeded(None);
        let para_id = store
            .snapshot
            .drugs
            .iter()
            .find(|d| d.generic_name == "Paracetamol")
            .unwrap()
            .id;

        let trf = store
            .create_transfer(CreateTransferRequest {
                from_location: "MAIN-PHARM".into(),
                to_location: "ER".into(),
                drug_id: para_id,
                quantity: 50,
                requested_by: "ER-Nurse".into(),
            })
            .unwrap();

        store
            .advance_transfer(
                trf.id,
                AdvanceActionRequest {
                    actor: "Chief-Pharm".into(),
                    co_signer: None,
                },
            )
            .unwrap();
        let picked = store
            .advance_transfer(
                trf.id,
                AdvanceActionRequest {
                    actor: "Picker-1".into(),
                    co_signer: None,
                },
            )
            .unwrap();

        assert_eq!(picked.status, TransferStatus::Picking);
        assert_eq!(picked.lot_number.as_deref(), Some("PARA-2025-EXP25"));
        assert!(store.verify_audit_chain());
    }

    #[test]
    fn safety_engine_detects_warfarin_aspirin_ddi() {
        let mut store = PharmacyStore::new_seeded(None);
        let warfarin_id = store
            .snapshot
            .drugs
            .iter()
            .find(|d| d.generic_name.contains("Warfarin"))
            .unwrap()
            .id;
        let aspirin_id = store
            .snapshot
            .drugs
            .iter()
            .find(|d| d.generic_name.contains("Aspirin"))
            .unwrap()
            .id;

        let rx = store
            .create_prescription(CreatePrescriptionRequest {
                patient_hn: "HN999999".into(),
                patient_name: "Test Patient".into(),
                visit_type: "OPD".into(),
                ward_code: None,
                coverage_scheme: "UC".into(),
                allergies: vec![],
                prescribed_by: "Dr. A".into(),
                items: vec![
                    CreatePrescriptionItemInput {
                        drug_id: warfarin_id,
                        quantity: 10,
                        dosage_instruction: "OD".into(),
                    },
                    CreatePrescriptionItemInput {
                        drug_id: aspirin_id,
                        quantity: 10,
                        dosage_instruction: "OD".into(),
                    },
                ],
            })
            .unwrap();

        assert!(rx.safety_alerts.iter().any(|a| a.rule == "drug_interaction"));
    }

    #[test]
    fn controlled_drug_requires_distinct_dual_signoff() {
        let mut store = PharmacyStore::new_seeded(None);
        let morphine_id = store
            .snapshot
            .drugs
            .iter()
            .find(|d| d.generic_name.contains("Morphine"))
            .unwrap()
            .id;

        let rx = store
            .create_prescription(CreatePrescriptionRequest {
                patient_hn: "HN888888".into(),
                patient_name: "Pain Patient".into(),
                visit_type: "IPD".into(),
                ward_code: Some("WARD-ICU".into()),
                coverage_scheme: "OFC".into(),
                allergies: vec![],
                prescribed_by: "Dr. B".into(),
                items: vec![CreatePrescriptionItemInput {
                    drug_id: morphine_id,
                    quantity: 1,
                    dosage_instruction: "IV PRN".into(),
                }],
            })
            .unwrap();

        store
            .advance_prescription(
                rx.id,
                AdvanceActionRequest {
                    actor: "Pharm-1".into(),
                    co_signer: None,
                },
            )
            .unwrap();
        store
            .advance_prescription(
                rx.id,
                AdvanceActionRequest {
                    actor: "Pharm-1".into(),
                    co_signer: None,
                },
            )
            .unwrap();

        let err = store.advance_prescription(
            rx.id,
            AdvanceActionRequest {
                actor: "Pharm-1".into(),
                co_signer: Some("Pharm-1".into()),
            },
        );
        assert!(err.is_err());

        let dispensed = store
            .advance_prescription(
                rx.id,
                AdvanceActionRequest {
                    actor: "Pharm-1".into(),
                    co_signer: Some("Pharm-2".into()),
                },
            )
            .unwrap();
        assert_eq!(dispensed.status, RxStatus::Dispensed);
        assert!(store.verify_audit_chain());
    }

    #[test]
    fn recall_trace_finds_both_stock_and_patient_exposure() {
        let store = PharmacyStore::new_seeded(None);
        let report = store.recall_trace("AMOX-2026-B7");
        assert_eq!(report.affected_lots.len(), 1);
        assert_eq!(report.dispensed_patients.len(), 1);
        assert_eq!(report.dispensed_patients[0].patient_hn, "HN6901042");
    }
}
