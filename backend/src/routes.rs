use std::sync::{Arc, Mutex};

use axum::{
    extract::{Path, State},
    http::HeaderMap,
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{
    auth::{issue_token, require_roles, verify_token, AuthUser, UserRole},
    db::PharmacyDb,
    dlp::{mask_hn, mask_patient_name, should_mask_phi, DlpGuard, DlpStatusSummary},
    error::{AppError, AppResult},
    models::{
        AdvanceActionRequest, BarcodeLookupResult, ComplianceReport, CreateDrugRequest,
        CreatePrescriptionRequest, CreateTransferRequest, CreateUserRequest, DashboardSummary, DrugLot, DrugMaster,
        LoginRequest, LoginResponse, PackageTier, PatientLocationUpdateRequest,
        PatientPortalLookupRequest, PatientPortalView, PatientRegistryEntry,
        PatientSelfRegisterRequest, Prescription, UpsertPatientRequest, QuarantineRequest,
        RecallReport, ReceiveLotRequest, WardTransfer,
    },
};

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Mutex<PharmacyDb>>,
    pub dlp: Arc<Mutex<DlpGuard>>,
    pub jwt_secret: Arc<String>,
}

fn lock_db(state: &AppState) -> AppResult<std::sync::MutexGuard<'_, PharmacyDb>> {
    state
        .db
        .lock()
        .map_err(|_| AppError::Database("database lock poisoned".into()))
}

fn lock_dlp(state: &AppState) -> AppResult<std::sync::MutexGuard<'_, DlpGuard>> {
    state
        .dlp
        .lock()
        .map_err(|_| AppError::Database("dlp guard lock poisoned".into()))
}

fn extract_user(headers: &HeaderMap, state: &AppState) -> AppResult<AuthUser> {
    let header_val = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| AppError::Unauthorized("missing Authorization Bearer token".into()))?;
    let token = header_val
        .strip_prefix("Bearer ")
        .ok_or_else(|| AppError::Unauthorized("invalid Authorization scheme".into()))?;
    verify_token(token.trim(), &state.jwt_secret)
}

fn apply_rx_mask(mut list: Vec<Prescription>, role: &UserRole) -> Vec<Prescription> {
    if should_mask_phi(role) {
        for rx in &mut list {
            rx.patient_name = mask_patient_name(&rx.patient_name);
            rx.patient_hn = mask_hn(&rx.patient_hn);
            rx.allergies = vec!["[MASKED BY PDPA]".into()];
        }
    }
    list
}

fn apply_recall_mask(mut report: RecallReport, role: &UserRole) -> RecallReport {
    if should_mask_phi(role) {
        for pt in &mut report.dispensed_patients {
            pt.patient_name = mask_patient_name(&pt.patient_name);
            pt.patient_hn = mask_hn(&pt.patient_hn);
        }
    }
    report
}

pub async fn health() -> Json<Value> {
    Json(json!({
        "service": "GJSoftware Hospital Pharmacy API",
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
        "storage": "sqlite-wal",
        "dlp": "aes-256-gcm + pdpa-masking + rate-limit"
    }))
}

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> AppResult<Json<LoginResponse>> {
    {
        let mut dlp = lock_dlp(&state)?;
        dlp.check_login_allowed(&req.username)?;
    }

    let auth_res = {
        let db = lock_db(&state)?;
        db.authenticate(&req.username, &req.password)
    };

    match auth_res {
        Ok(user) => {
            lock_dlp(&state)?.clear_failed_login(&req.username);
            let token = issue_token(&user, &state.jwt_secret)?;
            Ok(Json(LoginResponse { token, user }))
        }
        Err(err) => {
            let locked = lock_dlp(&state)?.record_failed_login(&req.username);
            if locked {
                let db = lock_db(&state)?;
                let _ = db.append_audit(
                    &req.username,
                    None,
                    "DLP_AUTH_LOCKOUT",
                    "auth",
                    &req.username,
                    "Account locked for 5 minutes after 5 consecutive failed login attempts",
                );
            }
            Err(err)
        }
    }
}

pub async fn me(headers: HeaderMap, State(state): State<AppState>) -> AppResult<Json<AuthUser>> {
    Ok(Json(extract_user(&headers, &state)?))
}

pub async fn dlp_status(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<DlpStatusSummary>> {
    let _user = extract_user(&headers, &state)?;
    let dlp = lock_dlp(&state)?;
    Ok(Json(dlp.summary()))
}

#[derive(Debug, Deserialize)]
pub struct ExportAuditRequest {
    pub dataset: String,
    pub row_count: usize,
}

#[derive(Debug, Serialize)]
pub struct ExportAuditResponse {
    pub allowed: bool,
    pub watermark: String,
    pub exported_at: String,
}

pub async fn dlp_export_audit(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<ExportAuditRequest>,
) -> AppResult<Json<ExportAuditResponse>> {
    let user = extract_user(&headers, &state)?;
    // Strict PDPA/DLP gate: only Admin & Pharmacist may export bulk hospital reports
    require_roles(&user, &[UserRole::Admin, UserRole::Pharmacist])?;

    let quota_res = lock_dlp(&state)?.check_export_quota(&user.username);
    if let Err(err) = quota_res {
        let db = lock_db(&state)?;
        let _ = db.append_audit(
            &user.full_name,
            None,
            "DLP_ALERT_EXPORT_BLOCKED",
            "dlp",
            &req.dataset,
            &format!("Blocked excessive export of '{}' ({} rows)", req.dataset, req.row_count),
        );
        return Err(err);
    }

    let now = Utc::now().to_rfc3339();
    let watermark = format!(
        "CONFIDENTIAL - GJSOFTWARE HOSPITAL DLP | Exported by: {} ({}) | At: {} | Unauthorized sharing prohibited",
        user.full_name, user.username, now
    );
    let db = lock_db(&state)?;
    db.append_audit(
        &user.full_name,
        None,
        "DLP_DATA_EXPORT",
        "export",
        &req.dataset,
        &format!("Exported {} rows from '{}' with DLP watermark", req.row_count, req.dataset),
    )?;

    Ok(Json(ExportAuditResponse {
        allowed: true,
        watermark,
        exported_at: now,
    }))
}

pub async fn get_dashboard(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<DashboardSummary>> {
    let _user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    Ok(Json(db.dashboard()?))
}

pub async fn list_drugs(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<Vec<DrugMaster>>> {
    let _user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    Ok(Json(db.list_drugs()?))
}

pub async fn create_drug(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<CreateDrugRequest>,
) -> AppResult<Json<DrugMaster>> {
    let user = extract_user(&headers, &state)?;
    require_roles(&user, &[UserRole::Admin, UserRole::Pharmacist])?;
    let db = lock_db(&state)?;
    Ok(Json(db.create_drug(req, &user.full_name)?))
}

pub async fn list_lots(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<Vec<DrugLot>>> {
    let _user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    Ok(Json(db.list_lots()?))
}

pub async fn receive_lot(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<ReceiveLotRequest>,
) -> AppResult<Json<DrugLot>> {
    let user = extract_user(&headers, &state)?;
    require_roles(
        &user,
        &[UserRole::Admin, UserRole::Pharmacist, UserRole::Storekeeper],
    )?;
    let db = lock_db(&state)?;
    Ok(Json(db.receive_lot(req, &user.full_name)?))
}

pub async fn scan_barcode(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(code): Path<String>,
) -> AppResult<Json<BarcodeLookupResult>> {
    let _user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    Ok(Json(db.scan_barcode(&code)?))
}

pub async fn recall_trace(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(lot_number): Path<String>,
) -> AppResult<Json<RecallReport>> {
    let user = extract_user(&headers, &state)?;
    let q_res = lock_dlp(&state)?.check_sensitive_query_quota(&user.username);
    if let Err(err) = q_res {
        let db = lock_db(&state)?;
        let _ = db.append_audit(
            &user.full_name,
            None,
            "DLP_ALERT_QUERY_SPIKE",
            "dlp",
            &lot_number,
            "Blocked anomalous burst of patient recall trace lookups",
        );
        return Err(err);
    }
    let db = lock_db(&state)?;
    Ok(Json(apply_recall_mask(db.recall_trace(&lot_number)?, &user.role)))
}

pub async fn quarantine_recall(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(lot_number): Path<String>,
    Json(req): Json<QuarantineRequest>,
) -> AppResult<Json<RecallReport>> {
    let user = extract_user(&headers, &state)?;
    require_roles(&user, &[UserRole::Admin, UserRole::Pharmacist])?;
    let mut db = lock_db(&state)?;
    Ok(Json(apply_recall_mask(
        db.quarantine_recall(&lot_number, &req.reason, &user.full_name)?,
        &user.role,
    )))
}

pub async fn list_transfers(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<Vec<WardTransfer>>> {
    let _user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    Ok(Json(db.list_transfers()?))
}

pub async fn create_transfer(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<CreateTransferRequest>,
) -> AppResult<Json<WardTransfer>> {
    let user = extract_user(&headers, &state)?;
    require_roles(
        &user,
        &[
            UserRole::Admin,
            UserRole::Pharmacist,
            UserRole::Nurse,
            UserRole::Storekeeper,
        ],
    )?;
    let db = lock_db(&state)?;
    Ok(Json(db.create_transfer(req, &user.full_name)?))
}

pub async fn advance_transfer(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(req): Json<AdvanceActionRequest>,
) -> AppResult<Json<WardTransfer>> {
    let user = extract_user(&headers, &state)?;
    require_roles(
        &user,
        &[
            UserRole::Admin,
            UserRole::Pharmacist,
            UserRole::Nurse,
            UserRole::Storekeeper,
        ],
    )?;
    let mut db = lock_db(&state)?;
    Ok(Json(db.advance_transfer(
        id,
        &user.full_name,
        &user.role,
        req.co_signer.as_deref(),
    )?))
}

pub async fn list_prescriptions(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<Vec<Prescription>>> {
    let user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    Ok(Json(apply_rx_mask(db.list_prescriptions()?, &user.role)))
}

pub async fn create_prescription(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<CreatePrescriptionRequest>,
) -> AppResult<Json<Prescription>> {
    let user = extract_user(&headers, &state)?;
    require_roles(&user, &[UserRole::Admin, UserRole::Doctor, UserRole::Pharmacist])?;
    let db = lock_db(&state)?;
    Ok(Json(db.create_prescription(req, &user.full_name)?))
}

pub async fn advance_prescription(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(req): Json<AdvanceActionRequest>,
) -> AppResult<Json<Prescription>> {
    let user = extract_user(&headers, &state)?;
    require_roles(
        &user,
        &[
            UserRole::Admin,
            UserRole::Pharmacist,
            UserRole::Nurse,
            UserRole::Storekeeper,
        ],
    )?;
    let mut db = lock_db(&state)?;
    Ok(Json(db.advance_prescription(
        id,
        &user.full_name,
        &user.role,
        req.co_signer.as_deref(),
    )?))
}

pub async fn patient_portal_lookup(
    State(state): State<AppState>,
    Json(req): Json<PatientPortalLookupRequest>,
) -> AppResult<Json<PatientPortalView>> {
    let key = format!("portal:{}", req.patient_hn.trim().to_lowercase());
    {
        let mut dlp = lock_dlp(&state)?;
        dlp.check_login_allowed(&key)?;
    }
    let res = {
        let db = lock_db(&state)?;
        db.patient_portal_lookup(&req.patient_hn, &req.patient_name)
    };
    match res {
        Ok(view) => {
            lock_dlp(&state)?.clear_failed_login(&key);
            Ok(Json(view))
        }
        Err(err) => {
            let locked = lock_dlp(&state)?.record_failed_login(&key);
            if locked {
                let db = lock_db(&state)?;
                let _ = db.append_audit(
                    &key,
                    None,
                    "DLP_PORTAL_LOCKOUT",
                    "patient_portal",
                    &req.patient_hn,
                    "Patient Portal lookup locked for 5 minutes after 5 failed attempts",
                );
            }
            Err(err)
        }
    }
}

pub async fn patient_portal_register(
    State(state): State<AppState>,
    Json(req): Json<PatientSelfRegisterRequest>,
) -> AppResult<Json<PatientPortalView>> {
    let db = lock_db(&state)?;
    Ok(Json(db.patient_self_register(req)?))
}

pub async fn patient_portal_update_location(
    State(state): State<AppState>,
    Json(req): Json<PatientLocationUpdateRequest>,
) -> AppResult<Json<PatientPortalView>> {
    let db = lock_db(&state)?;
    Ok(Json(db.patient_update_location(req)?))
}

pub async fn list_patients(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<Vec<PatientRegistryEntry>>> {
    let user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    let mut registry = db.list_patient_registry()?;
    if should_mask_phi(&user.role) {
        for pt in &mut registry {
            pt.patient_name = mask_patient_name(&pt.patient_name);
            pt.patient_hn = mask_hn(&pt.patient_hn);
            if !pt.phone.is_empty() {
                pt.phone = "***-***-****".into();
            }
            if !pt.allergies.is_empty() {
                pt.allergies = vec!["[MASKED BY PDPA]".into()];
            }
            if !pt.address.is_empty() {
                pt.address = "[MASKED BY PDPA]".into();
            }
            pt.latitude = None;
            pt.longitude = None;
        }
    }
    Ok(Json(registry))
}

pub async fn upsert_patient(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<UpsertPatientRequest>,
) -> AppResult<Json<PatientRegistryEntry>> {
    let user = extract_user(&headers, &state)?;
    require_roles(
        &user,
        &[
            UserRole::Admin,
            UserRole::Doctor,
            UserRole::Pharmacist,
            UserRole::Nurse,
        ],
    )?;
    let db = lock_db(&state)?;
    Ok(Json(db.upsert_patient(req, &user.full_name)?))
}

pub async fn delete_patient(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(hn): Path<String>,
) -> AppResult<Json<Value>> {
    let user = extract_user(&headers, &state)?;
    require_roles(&user, &[UserRole::Admin])?;
    let db = lock_db(&state)?;
    db.delete_patient(&hn, &user.full_name)?;
    Ok(Json(json!({ "deleted": true, "patient_hn": hn })))
}

pub async fn list_users(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<Vec<AuthUser>>> {
    let user = extract_user(&headers, &state)?;
    require_roles(&user, &[UserRole::Admin, UserRole::Pharmacist])?;
    let db = lock_db(&state)?;
    Ok(Json(db.list_users()?))
}

pub async fn create_user(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<CreateUserRequest>,
) -> AppResult<Json<AuthUser>> {
    let user = extract_user(&headers, &state)?;
    require_roles(&user, &[UserRole::Admin])?;
    let db = lock_db(&state)?;
    Ok(Json(db.create_user(req, &user.full_name)?))
}

pub async fn delete_user(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    let user = extract_user(&headers, &state)?;
    require_roles(&user, &[UserRole::Admin])?;
    let db = lock_db(&state)?;
    db.delete_user(&id, &user.id, &user.full_name)?;
    Ok(Json(json!({ "deleted": true, "id": id })))
}

pub async fn compliance_report(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<ComplianceReport>> {
    let user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    let mut report = db.compliance_report()?;
    if should_mask_phi(&user.role) {
        for row in &mut report.controlled_dispense_log {
            row.patient_name = mask_patient_name(&row.patient_name);
            row.patient_hn = mask_hn(&row.patient_hn);
        }
    }
    Ok(Json(report))
}

pub async fn list_audit_logs(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> AppResult<Json<Value>> {
    let _user = extract_user(&headers, &state)?;
    let db = lock_db(&state)?;
    let (chain_valid, entries) = db.list_audit_logs()?;
    Ok(Json(json!({
        "chain_valid": chain_valid,
        "entries": entries
    })))
}

pub async fn list_packages(State(state): State<AppState>) -> AppResult<Json<Vec<PackageTier>>> {
    let db = lock_db(&state)?;
    Ok(Json(db.packages.clone()))
}
