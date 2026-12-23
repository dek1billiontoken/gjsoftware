use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::AuthUser;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ControlledSchedule {
    None,
    NarcoticYs2,
    PsychotropicWj2,
}

impl ControlledSchedule {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::None => "none",
            Self::NarcoticYs2 => "narcotic_ys2",
            Self::PsychotropicWj2 => "psychotropic_wj2",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "narcotic_ys2" => Self::NarcoticYs2,
            "psychotropic_wj2" => Self::PsychotropicWj2,
            _ => Self::None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LotStatus {
    Active,
    Quarantined,
    Recalled,
    Depleted,
}

impl LotStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Quarantined => "quarantined",
            Self::Recalled => "recalled",
            Self::Depleted => "depleted",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "quarantined" => Self::Quarantined,
            "recalled" => Self::Recalled,
            "depleted" => Self::Depleted,
            _ => Self::Active,
        }
    }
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
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Requested => "requested",
            Self::Approved => "approved",
            Self::Picking => "picking",
            Self::InTransit => "in_transit",
            Self::Received => "received",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "approved" => Self::Approved,
            "picking" => Self::Picking,
            "in_transit" => Self::InTransit,
            "received" => Self::Received,
            _ => Self::Requested,
        }
    }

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
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Ordered => "ordered",
            Self::Verified => "verified",
            Self::Packed => "packed",
            Self::Dispensed => "dispensed",
            Self::Administered => "administered",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "verified" => Self::Verified,
            "packed" => Self::Packed,
            "dispensed" => Self::Dispensed,
            "administered" => Self::Administered,
            _ => Self::Ordered,
        }
    }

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
    pub total_inventory_value_thb: f64,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BarcodeLookupResult {
    pub matched_by: String,
    pub drug: DrugMaster,
    pub matched_lot: Option<DrugLot>,
    pub active_lots: Vec<DrugLot>,
    pub total_on_hand: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReorderSuggestion {
    pub drug_id: Uuid,
    pub code_24: String,
    pub drug_name: String,
    pub on_hand: u32,
    pub min_stock: u32,
    pub max_stock: u32,
    pub suggested_order_qty: u32,
    pub estimated_cost_thb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ControlledDispenseRecord {
    pub rx_no: String,
    pub patient_hn: String,
    pub patient_name: String,
    pub drug_name: String,
    pub schedule: ControlledSchedule,
    pub lot_number: Option<String>,
    pub quantity: u32,
    pub dispensed_by: Option<String>,
    pub co_signer: Option<String>,
    pub status: RxStatus,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ComplianceReport {
    pub generated_at: DateTime<Utc>,
    pub total_inventory_value_thb: f64,
    pub reorder_suggestions: Vec<ReorderSuggestion>,
    pub controlled_dispense_log: Vec<ControlledDispenseRecord>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LoginResponse {
    pub token: String,
    pub user: AuthUser,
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
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateTransferRequest {
    pub from_location: String,
    pub to_location: String,
    pub drug_id: Uuid,
    pub quantity: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AdvanceActionRequest {
    pub co_signer: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct QuarantineRequest {
    pub reason: String,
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
    pub items: Vec<CreatePrescriptionItemInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PatientDispenseRecord {
    pub rx_id: Uuid,
    pub rx_no: String,
    pub created_at: DateTime<Utc>,
    pub status: RxStatus,
    pub visit_type: String,
    pub ward_code: Option<String>,
    pub drug_name: String,
    pub generic_name: String,
    pub quantity: u32,
    pub dosage_instruction: String,
    pub lot_number: Option<String>,
    pub dispensed_by: Option<String>,
    pub co_signer: Option<String>,
    pub requires_dual_signoff: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PatientRegistryEntry {
    pub patient_hn: String,
    pub patient_name: String,
    pub coverage_scheme: String,
    pub last_visit_type: String,
    pub last_ward_code: Option<String>,
    pub phone: String,
    pub date_of_birth: String,
    pub chronic_conditions: Vec<String>,
    pub allergies: Vec<String>,
    pub address: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub pdpa_consent: bool,
    pub pdpa_consent_version: String,
    pub pdpa_consent_at: Option<DateTime<Utc>>,
    pub location_consent: bool,
    pub location_updated_at: Option<DateTime<Utc>>,
    pub total_prescriptions: usize,
    pub total_units_dispensed: u32,
    pub has_controlled_or_had: bool,
    pub last_visit_at: DateTime<Utc>,
    pub dispense_history: Vec<PatientDispenseRecord>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PatientPortalLookupRequest {
    pub patient_hn: String,
    pub patient_name: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PatientSelfRegisterRequest {
    pub patient_hn: Option<String>,
    pub patient_name: String,
    pub phone: String,
    pub date_of_birth: String,
    pub coverage_scheme: String,
    pub allergies: Vec<String>,
    pub address: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub pdpa_consent: bool,
    pub pdpa_consent_version: String,
    pub location_consent: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PatientLocationUpdateRequest {
    pub patient_hn: String,
    pub patient_name: String,
    pub address: Option<String>,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub location_consent: bool,
    pub pdpa_consent: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PatientPortalMedItem {
    pub rx_no: String,
    pub created_at: DateTime<Utc>,
    pub status: RxStatus,
    pub drug_name: String,
    pub generic_name: String,
    pub quantity: u32,
    pub dosage_instruction: String,
    pub lot_number: Option<String>,
    pub is_cold_chain: bool,
    pub is_had: bool,
    pub requires_dual_signoff: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PatientPortalView {
    pub patient_hn: String,
    pub patient_name: String,
    pub phone: String,
    pub coverage_scheme: String,
    pub allergies: Vec<String>,
    pub address: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub pdpa_consent: bool,
    pub pdpa_consent_version: String,
    pub pdpa_consent_at: Option<DateTime<Utc>>,
    pub location_consent: bool,
    pub location_updated_at: Option<DateTime<Utc>>,
    pub active_prescriptions: Vec<PatientPortalMedItem>,
    pub completed_prescriptions: Vec<PatientPortalMedItem>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertPatientRequest {
    pub patient_hn: String,
    pub patient_name: String,
    pub phone: String,
    pub date_of_birth: String,
    pub coverage_scheme: String,
    pub allergies: Vec<String>,
    pub chronic_conditions: Vec<String>,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub latitude: Option<f64>,
    #[serde(default)]
    pub longitude: Option<f64>,
    #[serde(default)]
    pub pdpa_consent: bool,
    #[serde(default)]
    pub location_consent: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateUserRequest {
    pub username: String,
    pub password: String,
    pub full_name: String,
    pub role: crate::auth::UserRole,
    pub department: String,
}
