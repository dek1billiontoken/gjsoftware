use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ControlledSchedule {
    None,
    NarcoticYs2,
    PsychotropicWj2,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LotStatus {
    Active,
    Quarantined,
    Recalled,
    Depleted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TransferStatus {
    Requested,
    Approved,
    Picking,
    InTransit,
    Received,
}

impl TransferStatus {
    pub fn next(&self) -> Option<Self> {
        match self {
            Self::Requested => Some(Self::Approved),
            Self::Approved => Some(Self::Picking),
            Self::Picking => Some(Self::InTransit),
            Self::InTransit => Some(Self::Received),
            Self::Received => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RxStatus {
    Ordered,
    Verified,
    Packed,
    Dispensed,
    Administered,
}

impl RxStatus {
    pub fn next(&self) -> Option<Self> {
        match self {
            Self::Ordered => Some(Self::Verified),
            Self::Verified => Some(Self::Packed),
            Self::Packed => Some(Self::Dispensed),
            Self::Dispensed => Some(Self::Administered),
            Self::Administered => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrugMaster {
    pub id: Uuid,
    pub code_24: String,
    pub tmt_code: String,
    pub generic_name: String,
    pub brand_name: String,
    pub dosage_form: String,
    pub strength: String,
    pub base_unit: String,
    pub pack_unit: String,
    pub pack_size: u32,
    pub nlem_category: String,
    pub is_had: bool,
    pub is_lasa: bool,
    pub is_cold_chain: bool,
    pub controlled_schedule: ControlledSchedule,
    pub min_stock: u32,
    pub max_stock: u32,
    pub unit_cost_thb: f64,
    pub reimbursement_schemes: Vec<String>,
    pub barcodes: Vec<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrugLot {
    pub id: Uuid,
    pub drug_id: Uuid,
    pub location_code: String,
    pub lot_number: String,
    pub vendor: String,
    pub manufactured_date: NaiveDate,
    pub expiry_date: NaiveDate,
    pub qty_on_hand: u32,
    pub unit_barcode: String,
    pub status: LotStatus,
    pub received_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WardTransfer {
    pub id: Uuid,
    pub transfer_no: String,
    pub from_location: String,
    pub to_location: String,
    pub drug_id: Uuid,
    pub drug_name: String,
    pub lot_id: Option<Uuid>,
    pub lot_number: Option<String>,
    pub quantity: u32,
    pub status: TransferStatus,
    pub requested_by: String,
    pub approved_by: Option<String>,
    pub received_by: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrescriptionItem {
    pub drug_id: Uuid,
    pub drug_name: String,
    pub generic_name: String,
    pub quantity: u32,
    pub dosage_instruction: String,
    pub allocated_lot_id: Option<Uuid>,
    pub allocated_lot_number: Option<String>,
    pub requires_dual_signoff: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SafetyAlert {
    pub severity: String,
    pub rule: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Prescription {
    pub id: Uuid,
    pub rx_no: String,
    pub patient_hn: String,
    pub patient_name: String,
    pub visit_type: String,
    pub ward_code: Option<String>,
    pub coverage_scheme: String,
    pub allergies: Vec<String>,
    pub prescribed_by: String,
    pub status: RxStatus,
    pub items: Vec<PrescriptionItem>,
    pub safety_alerts: Vec<SafetyAlert>,
    pub verified_by: Option<String>,
    pub dispensed_by: Option<String>,
    pub co_signer: Option<String>,
    pub administered_by: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditLogEntry {
    pub id: Uuid,
    pub timestamp: DateTime<Utc>,
    pub actor: String,
    pub co_signer: Option<String>,
    pub action: String,
    pub entity_type: String,
    pub entity_id: String,
    pub details: String,
    pub prev_hash: String,
    pub entry_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackageTier {
    pub code: String,
    pub name: String,
    pub comparable_cw: String,
    pub target_facility: String,
    pub pricing_note: String,
    pub features: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardSummary {
    pub total_drugs: usize,
    pub total_stock_units: u32,
    pub near_expiry_90d: usize,
    pub near_expiry_30d: usize,
    pub low_stock_drugs: usize,
    pub active_transfers: usize,
    pub pending_prescriptions: usize,
    pub had_drug_count: usize,
    pub controlled_drug_count: usize,
    pub audit_chain_valid: bool,
    pub near_expiry_lots: Vec<NearExpiryLotView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NearExpiryLotView {
    pub lot_id: Uuid,
    pub drug_name: String,
    pub location_code: String,
    pub lot_number: String,
    pub expiry_date: NaiveDate,
    pub days_until_expiry: i64,
    pub qty_on_hand: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecallReport {
    pub lot_number: String,
    pub affected_lots: Vec<RecallLotDetail>,
    pub dispensed_patients: Vec<RecallPatientExposure>,
    pub total_remaining_units: u32,
    pub total_dispensed_units: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecallLotDetail {
    pub lot_id: Uuid,
    pub drug_name: String,
    pub location_code: String,
    pub expiry_date: NaiveDate,
    pub qty_on_hand: u32,
    pub status: LotStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecallPatientExposure {
    pub rx_no: String,
    pub patient_hn: String,
    pub patient_name: String,
    pub ward_code: Option<String>,
    pub drug_name: String,
    pub quantity: u32,
    pub status: RxStatus,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateDrugRequest {
    pub code_24: String,
    pub tmt_code: String,
    pub generic_name: String,
    pub brand_name: String,
    pub dosage_form: String,
    pub strength: String,
    pub base_unit: String,
    pub pack_unit: String,
    pub pack_size: u32,
    pub nlem_category: String,
    #[serde(default)]
    pub is_had: bool,
    #[serde(default)]
    pub is_lasa: bool,
    #[serde(default)]
    pub is_cold_chain: bool,
    pub controlled_schedule: ControlledSchedule,
    pub min_stock: u32,
    pub max_stock: u32,
    pub unit_cost_thb: f64,
    #[serde(default)]
    pub reimbursement_schemes: Vec<String>,
    #[serde(default)]
    pub barcodes: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReceiveLotRequest {
    pub drug_id: Uuid,
    pub location_code: String,
    pub lot_number: String,
    pub vendor: String,
    pub manufactured_date: NaiveDate,
    pub expiry_date: NaiveDate,
    pub qty_on_hand: u32,
    pub unit_barcode: String,
    pub actor: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateTransferRequest {
    pub from_location: String,
    pub to_location: String,
    pub drug_id: Uuid,
    pub quantity: u32,
    pub requested_by: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AdvanceActionRequest {
    pub actor: String,
    pub co_signer: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePrescriptionItemInput {
    pub drug_id: Uuid,
    pub quantity: u32,
    pub dosage_instruction: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePrescriptionRequest {
    pub patient_hn: String,
    pub patient_name: String,
    pub visit_type: String,
    pub ward_code: Option<String>,
    pub coverage_scheme: String,
    #[serde(default)]
    pub allergies: Vec<String>,
    pub prescribed_by: String,
    pub items: Vec<CreatePrescriptionItemInput>,
}
