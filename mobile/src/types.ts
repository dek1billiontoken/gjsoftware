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
}

export interface WardTransfer {
  id: string;
  transfer_no: string;
  from_location: string;
  to_location: string;
  drug_id: string;
  drug_name: string;
  lot_number: string | null;
  quantity: number;
  status: TransferStatus;
  requested_by: string;
}

export interface PrescriptionItem {
  drug_id: string;
  drug_name: string;
  generic_name: string;
  quantity: number;
  dosage_instruction: string;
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
  status: RxStatus;
  items: PrescriptionItem[];
  safety_alerts: SafetyAlert[];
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
  audit_chain_valid: boolean;
  near_expiry_lots: Array<{
    lot_id: string;
    drug_name: string;
    location_code: string;
    lot_number: string;
    expiry_date: string;
    days_until_expiry: number;
    qty_on_hand: number;
  }>;
}

export interface BarcodeLookupResult {
  matched_by: string;
  drug: DrugMaster;
  matched_lot: DrugLot | null;
  active_lots: DrugLot[];
  total_on_hand: number;
}
