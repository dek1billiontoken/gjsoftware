import type {
  AuditLogResponse,
  AuthUser,
  BarcodeLookupResult,
  ComplianceReport,
  ControlledSchedule,
  DashboardSummary,
  DlpStatusSummary,
  DrugLot,
  DrugMaster,
  ExportAuditResponse,
  LoginResponse,
  PackageTier,
  PatientPortalView,
  PatientRegistryEntry,
  Prescription,
  RecallReport,
  UserRole,
  WardTransfer,
} from "./types";

const BASE = import.meta.env.VITE_API_BASE_URL ?? "/api";
const TOKEN_KEY = "gjsoftware_jwt";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  login: (username: string, password: string) =>
    request<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  me: () => request<AuthUser>("/auth/me"),
  dashboard: () => request<DashboardSummary>("/dashboard"),
  drugs: () => request<DrugMaster[]>("/drugs"),
  createDrug: (payload: {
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
  }) =>
    request<DrugMaster>("/drugs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  lots: () => request<DrugLot[]>("/lots"),
  receiveLot: (payload: {
    drug_id: string;
    location_code: string;
    lot_number: string;
    vendor: string;
    manufactured_date: string;
    expiry_date: string;
    qty_on_hand: number;
    unit_barcode: string;
  }) =>
    request<DrugLot>("/lots", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  scanBarcode: (code: string) =>
    request<BarcodeLookupResult>(`/scan/${encodeURIComponent(code)}`),
  recallTrace: (lotNumber: string) =>
    request<RecallReport>(`/recall/${encodeURIComponent(lotNumber)}`),
  quarantineRecall: (lotNumber: string, reason: string) =>
    request<RecallReport>(`/recall/${encodeURIComponent(lotNumber)}/quarantine`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  transfers: () => request<WardTransfer[]>("/transfers"),
  createTransfer: (payload: {
    from_location: string;
    to_location: string;
    drug_id: string;
    quantity: number;
  }) =>
    request<WardTransfer>("/transfers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  advanceTransfer: (id: string) =>
    request<WardTransfer>(`/transfers/${id}/advance`, {
      method: "POST",
      body: JSON.stringify({ co_signer: null }),
    }),
  prescriptions: () => request<Prescription[]>("/prescriptions"),
  patients: () => request<PatientRegistryEntry[]>("/patients"),
  upsertPatient: (payload: {
    patient_hn: string;
    patient_name: string;
    phone: string;
    date_of_birth: string;
    coverage_scheme: string;
    allergies: string[];
    chronic_conditions: string[];
    address: string;
    latitude: number | null;
    longitude: number | null;
    pdpa_consent: boolean;
    location_consent: boolean;
  }) =>
    request<PatientRegistryEntry>("/patients", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deletePatient: (hn: string) =>
    request<{ deleted: boolean }>(`/patients/${encodeURIComponent(hn)}`, {
      method: "DELETE",
    }),
  users: () => request<AuthUser[]>("/users"),
  createUser: (payload: {
    username: string;
    password: string;
    full_name: string;
    role: UserRole;
    department: string;
  }) =>
    request<AuthUser>("/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteUser: (id: string) =>
    request<{ deleted: boolean }>(`/users/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  patientPortalLookup: (patient_hn: string, patient_name: string) =>
    request<PatientPortalView>("/patient-portal/lookup", {
      method: "POST",
      body: JSON.stringify({ patient_hn, patient_name }),
    }),
  patientPortalRegister: (payload: import("./types").PatientSelfRegisterPayload) =>
    request<PatientPortalView>("/patient-portal/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  patientPortalUpdateLocation: (payload: import("./types").PatientLocationUpdatePayload) =>
    request<PatientPortalView>("/patient-portal/location", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  createPrescription: (payload: {
    patient_hn: string;
    patient_name: string;
    visit_type: string;
    ward_code: string | null;
    coverage_scheme: string;
    allergies: string[];
    items: Array<{
      drug_id: string;
      quantity: number;
      dosage_instruction: string;
    }>;
  }) =>
    request<Prescription>("/prescriptions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  advancePrescription: (id: string, coSigner?: string) =>
    request<Prescription>(`/prescriptions/${id}/advance`, {
      method: "POST",
      body: JSON.stringify({ co_signer: coSigner || null }),
    }),
  complianceReport: () => request<ComplianceReport>("/reports/compliance"),
  auditLogs: () => request<AuditLogResponse>("/audit-logs"),
  dlpStatus: () => request<DlpStatusSummary>("/dlp/status"),
  dlpExportAudit: (dataset: string, row_count: number) =>
    request<ExportAuditResponse>("/dlp/export-audit", {
      method: "POST",
      body: JSON.stringify({ dataset, row_count }),
    }),
  packages: () => request<PackageTier[]>("/packages"),
};
