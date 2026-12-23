mod auth;
mod db;
mod dlp;
mod error;
mod models;
mod routes;
mod seed;

use std::{
    net::SocketAddr,
    path::PathBuf,
    sync::{Arc, Mutex},
};

use axum::{
    extract::Request,
    http::{header, HeaderValue},
    middleware::{self, Next},
    response::Response,
    routing::{delete, get, post},
    Router,
};
use tower_http::cors::{Any, CorsLayer};

use crate::{db::PharmacyDb, dlp::DlpGuard, routes::AppState};

async fn security_headers_middleware(req: Request, next: Next) -> Response {
    let mut res = next.run(req).await;
    let headers = res.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, no-cache, must-revalidate"),
    );
    headers.insert(header::PRAGMA, HeaderValue::from_static("no-cache"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    res
}

#[tokio::main]
async fn main() {
    let bind_addr = std::env::var("GJ_BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8080".to_string());
    let db_path = PathBuf::from(
        std::env::var("GJ_DB_PATH").unwrap_or_else(|_| "data/gjsoftware.db".to_string()),
    );
    let jwt_secret = std::env::var("GJ_JWT_SECRET")
        .unwrap_or_else(|_| "gjsoftware-hospital-dev-secret-change-in-prod".to_string());
    let data_key = std::env::var("GJ_DATA_KEY")
        .unwrap_or_else(|_| "gjsoftware-phi-aes256-dev-key-change-in-prod".to_string());

    let db = PharmacyDb::open(&db_path, &data_key)
        .expect("failed to initialize GJSoftware SQLite database");
    let state = AppState {
        db: Arc::new(Mutex::new(db)),
        dlp: Arc::new(Mutex::new(DlpGuard::default())),
        jwt_secret: Arc::new(jwt_secret),
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(routes::health))
        .route("/api/auth/login", post(routes::login))
        .route("/api/auth/me", get(routes::me))
        .route("/api/dlp/status", get(routes::dlp_status))
        .route("/api/dlp/export-audit", post(routes::dlp_export_audit))
        .route("/api/dashboard", get(routes::get_dashboard))
        .route("/api/drugs", get(routes::list_drugs).post(routes::create_drug))
        .route("/api/lots", get(routes::list_lots).post(routes::receive_lot))
        .route("/api/scan/:code", get(routes::scan_barcode))
        .route("/api/recall/:lot_number", get(routes::recall_trace))
        .route(
            "/api/recall/:lot_number/quarantine",
            post(routes::quarantine_recall),
        )
        .route(
            "/api/transfers",
            get(routes::list_transfers).post(routes::create_transfer),
        )
        .route("/api/transfers/:id/advance", post(routes::advance_transfer))
        .route(
            "/api/prescriptions",
            get(routes::list_prescriptions).post(routes::create_prescription),
        )
        .route(
            "/api/prescriptions/:id/advance",
            post(routes::advance_prescription),
        )
        .route("/api/patient-portal/lookup", post(routes::patient_portal_lookup))
        .route("/api/patient-portal/register", post(routes::patient_portal_register))
        .route("/api/patient-portal/location", post(routes::patient_portal_update_location))
        .route(
            "/api/patients",
            get(routes::list_patients).post(routes::upsert_patient),
        )
        .route("/api/patients/:hn", delete(routes::delete_patient))
        .route("/api/users", get(routes::list_users).post(routes::create_user))
        .route("/api/users/:id", delete(routes::delete_user))
        .route("/api/reports/compliance", get(routes::compliance_report))
        .route("/api/audit-logs", get(routes::list_audit_logs))
        .route("/api/packages", get(routes::list_packages))
        .layer(middleware::from_fn(security_headers_middleware))
        .layer(cors)
        .with_state(state);

    let addr: SocketAddr = bind_addr.parse().expect("invalid GJ_BIND_ADDR");
    println!("GJSoftware Hospital Pharmacy API v0.8 (Patient/Doctor/Pharmacist Portals + DLP) listening on http://{addr}");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, app)
        .await
        .expect("server terminated with error");
}
