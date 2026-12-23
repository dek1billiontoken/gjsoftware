import type {
  AuditLogResponse,
  DashboardSummary,
  DrugLot,
  DrugMaster,
  PackageTier,
  Prescription,
  RecallReport,
  WardTransfer,
} from "./types";

const BASE = import.meta.env.VITE_API_BASE_URL ?? "/api";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  dashboard: () => request<DashboardSummary>("/dashboard"),
  drugs: () => request<DrugMaster[]>("/drugs"),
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
    actor: string;
  }) =>
    request<DrugLot>("/lots", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  recallTrace: (lotNumber: string) =>
    request<RecallReport>(`/recall/${encodeURIComponent(lotNumber)}`),
  transfers: () => request<WardTransfer[]>("/transfers"),
  createTransfer: (payload: {
    from_location: string;
    to_location: string;
    drug_id: string;
    quantity: number;
    requested_by: string;
  }) =>
    request<WardTransfer>("/transfers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  advanceTransfer: (id: string, actor: string) =>
    request<WardTransfer>(`/transfers/${id}/advance`, {
      method: "POST",
      body: JSON.stringify({ actor }),
    }),
  prescriptions: () => request<Prescription[]>("/prescriptions"),
  advancePrescription: (id: string, actor: string, coSigner?: string) =>
    request<Prescription>(`/prescriptions/${id}/advance`, {
      method: "POST",
      body: JSON.stringify({ actor, co_signer: coSigner || null }),
    }),
  auditLogs: () => request<AuditLogResponse>("/audit-logs"),
  packages: () => request<PackageTier[]>("/packages"),
};
