-- GJSoftware Hospital Pharmacy & Closed-Loop Drug Tracking Schema (PostgreSQL 16+)

CREATE TABLE IF NOT EXISTS drug_master (
    id UUID PRIMARY KEY,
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
    is_had BOOLEAN NOT NULL DEFAULT FALSE,
    is_lasa BOOLEAN NOT NULL DEFAULT FALSE,
    is_cold_chain BOOLEAN NOT NULL DEFAULT FALSE,
    controlled_schedule TEXT NOT NULL DEFAULT 'none',
    min_stock INTEGER NOT NULL DEFAULT 0,
    max_stock INTEGER NOT NULL DEFAULT 0,
    unit_cost_thb DOUBLE PRECISION NOT NULL DEFAULT 0,
    reimbursement_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
    barcodes JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS drug_lots (
    id UUID PRIMARY KEY,
    drug_id UUID NOT NULL REFERENCES drug_master(id),
    location_code TEXT NOT NULL,
    lot_number TEXT NOT NULL,
    vendor TEXT NOT NULL,
    manufactured_date DATE NOT NULL,
    expiry_date DATE NOT NULL,
    qty_on_hand INTEGER NOT NULL CHECK (qty_on_hand >= 0),
    unit_barcode TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_drug_lots_fefo ON drug_lots (drug_id, location_code, expiry_date ASC) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_drug_lots_number ON drug_lots (lot_number);

CREATE TABLE IF NOT EXISTS ward_transfers (
    id UUID PRIMARY KEY,
    transfer_no TEXT NOT NULL UNIQUE,
    from_location TEXT NOT NULL,
    to_location TEXT NOT NULL,
    drug_id UUID NOT NULL REFERENCES drug_master(id),
    lot_id UUID REFERENCES drug_lots(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    status TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    approved_by TEXT,
    received_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prescriptions (
    id UUID PRIMARY KEY,
    rx_no TEXT NOT NULL UNIQUE,
    patient_hn TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    visit_type TEXT NOT NULL,
    ward_code TEXT,
    coverage_scheme TEXT NOT NULL,
    allergies JSONB NOT NULL DEFAULT '[]'::jsonb,
    prescribed_by TEXT NOT NULL,
    status TEXT NOT NULL,
    items JSONB NOT NULL,
    safety_alerts JSONB NOT NULL DEFAULT '[]'::jsonb,
    verified_by TEXT,
    dispensed_by TEXT,
    administered_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor TEXT NOT NULL,
    co_signer TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    details TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL
);
