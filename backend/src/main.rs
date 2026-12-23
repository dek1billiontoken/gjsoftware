mod error;
mod models;
mod routes;
mod seed;
mod store;

use std::{
    net::SocketAddr,
    path::PathBuf,
    sync::{Arc, RwLock},
};

use axum::{
    routing::{get, post},
    Router,
};
use tower_http::cors::{Any, CorsLayer};

use crate::{routes::SharedState, store::PharmacyStore};

#[tokio::main]
async fn main() {
    let bind_addr = std::env::var("GJ_BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:8080".to_string());
    let data_path = PathBuf::from(
        std::env::var("GJ_DATA_PATH").unwrap_or_else(|_| "data/gjsoftware_store.json".to_string()),
    );

    let store = PharmacyStore::load_or_seed(data_path)
        .expect("failed to initialize GJSoftware pharmacy store");
    let state: SharedState = Arc::new(RwLock::new(store));

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(routes::health))
        .route("/api/dashboard", get(routes::get_dashboard))
        .route("/api/drugs", get(routes::list_drugs).post(routes::create_drug))
        .route("/api/lots", get(routes::list_lots).post(routes::receive_lot))
        .route("/api/recall/:lot_number", get(routes::recall_trace))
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
        .route("/api/audit-logs", get(routes::list_audit_logs))
        .route("/api/packages", get(routes::list_packages))
        .layer(cors)
        .with_state(state);

    let addr: SocketAddr = bind_addr.parse().expect("invalid GJ_BIND_ADDR");
    println!("GJSoftware Hospital Pharmacy API listening on http://{addr}");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, app)
        .await
        .expect("server terminated with error");
}
