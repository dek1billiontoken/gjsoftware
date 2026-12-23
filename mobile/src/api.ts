import type {
  AuthUser,
  BarcodeLookupResult,
  DashboardSummary,
  DrugLot,
  DrugMaster,
  LoginResponse,
  Prescription,
  WardTransfer,
} from "./types";

const TOKEN_KEY = "gj_mobile_jwt";
const SERVER_KEY = "gj_mobile_server_url";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getApiBase(): string {
  return (
    localStorage.getItem(SERVER_KEY) ||
    import.meta.env.VITE_API_BASE_URL ||
    "/api"
  );
}

export function setApiBase(url: string) {
  const clean = url.trim().replace(/\/+$/, "");
  if (clean) {
    localStorage.setItem(SERVER_KEY, clean);
  } else {
    localStorage.removeItem(SERVER_KEY);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const mobileApi = {
  login: (username: string, password: string) =>
    request<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  me: () => request<AuthUser>("/auth/me"),
  dashboard: () => request<DashboardSummary>("/dashboard"),
  drugs: () => request<DrugMaster[]>("/drugs"),
  lots: () => request<DrugLot[]>("/lots"),
  scanBarcode: (code: string) =>
    request<BarcodeLookupResult>(`/scan/${encodeURIComponent(code)}`),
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
  advancePrescription: (id: string, coSigner?: string) =>
    request<Prescription>(`/prescriptions/${id}/advance`, {
      method: "POST",
      body: JSON.stringify({ co_signer: coSigner || null }),
    }),
};
