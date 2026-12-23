export type UserRole = "admin" | "pharmacist" | "doctor" | "nurse" | "storekeeper";
export type ControlledSchedule = "none" | "narcotic_ys2" | "psychotropic_wj2";
export type LotStatus = "active" | "quarantined" | "recalled" | "depleted";
export type TransferStatus = "requested" | "approved" | "picking" | "in_transit" | "received";
export type RxStatus = "ordered" | "verified" | "packed" | "dispensed" | "administered";

export interface AuthUser {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  department: string;
}

export interface LoginResponse {
  token: string;
  user: AuthUser;
}

export interface DrugMaster {
  id: string;
  code_24: string;
  tmt_code: string;
  generic_name: string;
  brand_name: string;
  dosage_form: string;
  strength: string;
  base_unit: string;
  pack_unit: string;
  pack_size: number;
  nlem_category: string;
  is_had: boolean;
  is_lasa: boolean;
  is_cold_chain: boolean;
  controlled_schedule: ControlledSchedule;
  min_stock: number;
  max_stock: number;
  unit_cost_thb: number;
  reimbursement_schemes: string[];
  barcodes: string[];
}

export interface DrugLot {
  id: string;
  drug_id: string;
  location_code: string;
  lot_number: string;
  vendor: string;
  manufactured_date: string;
  expiry_date: string;
  qty_on_hand: number;
  unit_barcode: string;
  status: LotStatus;
  received_at: string;
}

export interface WardTransfer {
  id: string;
  transfer_no: string;
  from_location: string;
  to_location: string;
  drug_id: string;
  drug_name: string;
  lot_id: string | null;
  lot_number: string | null;
  quantity: number;
  status: TransferStatus;
  requested_by: string;
  approved_by: string | null;
  received_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PrescriptionItem {
  drug_id: string;
  drug_name: string;
  generic_name: string;
  quantity: number;
  dosage_instruction: string;
  allocated_lot_id: string | null;
  allocated_lot_number: string | null;
  requires_dual_signoff: boolean;
}

export interface SafetyAlert {
  severity: string;
  rule: string;
  message: string;
}

export interface Prescription {
  id: string;
  rx_no: string;
  patient_hn: string;
  patient_name: string;
  visit_type: string;
  ward_code: string | null;
  coverage_scheme: string;
  allergies: string[];
  prescribed_by: string;
  status: RxStatus;
  items: PrescriptionItem[];
  safety_alerts: SafetyAlert[];
  verified_by: string | null;
  dispensed_by: string | null;
  co_signer: string | null;
  administered_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  co_signer: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  prev_hash: string;
  entry_hash: string;
}

export interface AuditLogResponse {
  chain_valid: boolean;
  entries: AuditLogEntry[];
}

export interface PackageTier {
  code: string;
  name: string;
  comparable_cw: string;
  target_facility: string;
  pricing_note: string;
  features: string[];
}

export interface NearExpiryLotView {
  lot_id: string;
  drug_name: string;
  location_code: string;
  lot_number: string;
  expiry_date: string;
  days_until_expiry: number;
  qty_on_hand: number;
}

export interface DashboardSummary {
  total_drugs: number;
  total_stock_units: number;
  total_inventory_value_thb: number;
  near_expiry_90d: number;
  near_expiry_30d: number;
  low_stock_drugs: number;
  active_transfers: number;
  pending_prescriptions: number;
  had_drug_count: number;
  controlled_drug_count: number;
  audit_chain_valid: boolean;
  near_expiry_lots: NearExpiryLotView[];
}

export interface RecallReport {
  lot_number: string;
  affected_lots: Array<{
    lot_id: string;
    drug_name: string;
    location_code: string;
    expiry_date: string;
    qty_on_hand: number;
    status: LotStatus;
  }>;
  dispensed_patients: Array<{
    rx_no: string;
    patient_hn: string;
    patient_name: string;
    ward_code: string | null;
    drug_name: string;
    quantity: number;
    status: RxStatus;
  }>;
  total_remaining_units: number;
  total_dispensed_units: number;
}

export interface BarcodeLookupResult {
  matched_by: string;
  drug: DrugMaster;
  matched_lot: DrugLot | null;
  active_lots: DrugLot[];
  total_on_hand: number;
}

export interface ComplianceReport {
  generated_at: string;
  total_inventory_value_thb: number;
  reorder_suggestions: Array<{
    drug_id: string;
    code_24: string;
    drug_name: string;
    on_hand: number;
    min_stock: number;
    max_stock: number;
    suggested_order_qty: number;
    estimated_cost_thb: number;
  }>;
  controlled_dispense_log: Array<{
    rx_no: string;
    patient_hn: string;
    patient_name: string;
    drug_name: string;
    schedule: ControlledSchedule;
    lot_number: string | null;
    quantity: number;
    dispensed_by: string | null;
    co_signer: string | null;
    status: RxStatus;
    updated_at: string;
  }>;
}

export interface DlpStatusSummary {
  phi_encryption_at_rest: string;
  pdpa_role_masking_enabled: boolean;
  cache_control_no_store: boolean;
  max_failed_logins: number;
  max_exports_per_10m: number;
  active_lockouts: number;
  blocked_exfiltration_attempts: number;
}

export interface ExportAuditResponse {
  allowed: boolean;
  watermark: string;
  exported_at: string;
}

export interface PatientDispenseRecord {
  rx_id: string;
  rx_no: string;
  created_at: string;
  status: RxStatus;
  visit_type: string;
  ward_code: string | null;
  drug_name: string;
  generic_name: string;
  quantity: number;
  dosage_instruction: string;
  lot_number: string | null;
  dispensed_by: string | null;
  co_signer: string | null;
  requires_dual_signoff: boolean;
}

export interface PatientRegistryEntry {
  patient_hn: string;
  patient_name: string;
  coverage_scheme: string;
  last_visit_type: string;
  last_ward_code: string | null;
  phone: string;
  date_of_birth: string;
  chronic_conditions: string[];
  allergies: string[];
  address: string;
  latitude: number | null;
  longitude: number | null;
  pdpa_consent: boolean;
  pdpa_consent_version: string;
  pdpa_consent_at: string | null;
  location_consent: boolean;
  location_updated_at: string | null;
  total_prescriptions: number;
  total_units_dispensed: number;
  has_controlled_or_had: boolean;
  last_visit_at: string;
  dispense_history: PatientDispenseRecord[];
}

export interface PatientPortalMedItem {
  rx_no: string;
  created_at: string;
  status: RxStatus;
  drug_name: string;
  generic_name: string;
  quantity: number;
  dosage_instruction: string;
  lot_number: string | null;
  is_cold_chain: boolean;
  is_had: boolean;
  requires_dual_signoff: boolean;
}

export interface PatientPortalView {
  patient_hn: string;
  patient_name: string;
  phone: string;
  coverage_scheme: string;
  allergies: string[];
  address: string;
  latitude: number | null;
  longitude: number | null;
  pdpa_consent: boolean;
  pdpa_consent_version: string;
  pdpa_consent_at: string | null;
  location_consent: boolean;
  location_updated_at: string | null;
  active_prescriptions: PatientPortalMedItem[];
  completed_prescriptions: PatientPortalMedItem[];
}

export interface PatientSelfRegisterPayload {
  patient_hn: string | null;
  patient_name: string;
  phone: string;
  date_of_birth: string;
  coverage_scheme: string;
  allergies: string[];
  address: string;
  latitude: number | null;
  longitude: number | null;
  pdpa_consent: boolean;
  pdpa_consent_version: string;
  location_consent: boolean;
}

export interface PatientLocationUpdatePayload {
  patient_hn: string;
  patient_name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  location_consent: boolean;
  pdpa_consent: boolean | null;
}
