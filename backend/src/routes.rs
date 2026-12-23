use std::sync::{Arc, RwLock};

use axum::{
    extract::{Path, State},
    Json,
};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    models::{
        AdvanceActionRequest, AuditLogEntry, CreateDrugRequest, CreatePrescriptionRequest,
        CreateTransferRequest, DashboardSummary, DrugLot, DrugMaster, PackageTier, Prescription,
        RecallReport, ReceiveLotRequest, WardTransfer,
    },
    store::PharmacyStore,
};

pub type SharedState = Arc<RwLock<PharmacyStore>>;

fn read_store(state: &SharedState) -> AppResult<std::sync::RwLockReadGuard<'_, PharmacyStore>> {
    state
        .read()
        .map_err(|_| AppError::Storage("store read lock poisoned".to_string()))
}

fn write_store(state: &SharedState) -> AppResult<std::sync::RwLockWriteGuard<'_, PharmacyStore>> {
    state
        .write()
        .map_err(|_| AppError::Storage("store write lock poisoned".to_string()))
}

pub async fn health() -> Json<Value> {
    Json(json!({
        "service": "GJSoftware Hospital Pharmacy API",
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

pub async fn get_dashboard(State(state): State<SharedState>) -> AppResult<Json<DashboardSummary>> {
    let store = read_store(&state)?;
    Ok(Json(store.dashboard()))
}

pub async fn list_drugs(State(state): State<SharedState>) -> AppResult<Json<Vec<DrugMaster>>> {
    let store = read_store(&state)?;
    Ok(Json(store.snapshot.drugs.clone()))
}

pub async fn create_drug(
    State(state): State<SharedState>,
    Json(req): Json<CreateDrugRequest>,
) -> AppResult<Json<DrugMaster>> {
    let mut store = write_store(&state)?;
    Ok(Json(store.create_drug(req)?))
}

pub async fn list_lots(State(state): State<SharedState>) -> AppResult<Json<Vec<DrugLot>>> {
    let store = read_store(&state)?;
    let mut lots = store.snapshot.lots.clone();
    lots.sort_by_key(|lot| lot.expiry_date);
    Ok(Json(lots))
}

pub async fn receive_lot(
    State(state): State<SharedState>,
    Json(req): Json<ReceiveLotRequest>,
) -> AppResult<Json<DrugLot>> {
    let mut store = write_store(&state)?;
    Ok(Json(store.receive_lot(req)?))
}

pub async fn recall_trace(
    State(state): State<SharedState>,
    Path(lot_number): Path<String>,
) -> AppResult<Json<RecallReport>> {
    let store = read_store(&state)?;
    Ok(Json(store.recall_trace(&lot_number)))
}

pub async fn list_transfers(State(state): State<SharedState>) -> AppResult<Json<Vec<WardTransfer>>> {
    let store = read_store(&state)?;
    Ok(Json(store.snapshot.transfers.clone()))
}

pub async fn create_transfer(
    State(state): State<SharedState>,
    Json(req): Json<CreateTransferRequest>,
) -> AppResult<Json<WardTransfer>> {
    let mut store = write_store(&state)?;
    Ok(Json(store.create_transfer(req)?))
}

pub async fn advance_transfer(
    State(state): State<SharedState>,
    Path(id): Path<Uuid>,
    Json(req): Json<AdvanceActionRequest>,
) -> AppResult<Json<WardTransfer>> {
    let mut store = write_store(&state)?;
    Ok(Json(store.advance_transfer(id, req)?))
}

pub async fn list_prescriptions(
    State(state): State<SharedState>,
) -> AppResult<Json<Vec<Prescription>>> {
    let store = read_store(&state)?;
    Ok(Json(store.snapshot.prescriptions.clone()))
}

pub async fn create_prescription(
    State(state): State<SharedState>,
    Json(req): Json<CreatePrescriptionRequest>,
) -> AppResult<Json<Prescription>> {
    let mut store = write_store(&state)?;
    Ok(Json(store.create_prescription(req)?))
}

pub async fn advance_prescription(
    State(state): State<SharedState>,
    Path(id): Path<Uuid>,
    Json(req): Json<AdvanceActionRequest>,
) -> AppResult<Json<Prescription>> {
    let mut store = write_store(&state)?;
    Ok(Json(store.advance_prescription(id, req)?))
}

pub async fn list_audit_logs(
    State(state): State<SharedState>,
) -> AppResult<Json<Value>> {
    let store = read_store(&state)?;
    let logs: Vec<AuditLogEntry> = store.snapshot.audit_logs.iter().rev().cloned().collect();
    Ok(Json(json!({
        "chain_valid": store.verify_audit_chain(),
        "entries": logs
    })))
}

pub async fn list_packages(State(state): State<SharedState>) -> AppResult<Json<Vec<PackageTier>>> {
    let store = read_store(&state)?;
    Ok(Json(store.packages.clone()))
}
