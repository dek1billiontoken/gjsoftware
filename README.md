# GJSoftware — Hospital Pharmacy & Closed-Loop Drug Tracking (v0.3)

ระบบบริหารคลังยา จ่ายยา และติดตามยาสำหรับโรงพยาบาล (Hospital Edition) ครบทั้ง **Rust Backend (Axum + SQLite WAL)**, **Web Dashboard (React 18 + TS)** และ **Mobile App (React + Capacitor Android/iOS + PWA)**

## สถาปัตยกรรมระบบ

```mermaid
flowchart LR
    WEB["Web Dashboard (React + TS)"] -->|Bearer JWT| API["Rust Axum REST API"]
    MOB["Mobile App (Capacitor iOS/Android + PWA)"] -->|Bearer JWT| API
    API --> AUTH["RBAC & HMAC-SHA256 Auth"]
    API --> ENGINE["FEFO + Safety DDI + Recall Engine"]
    ENGINE --> DB[("SQLite WAL ACID DB")]
    ENGINE --> AUDIT[("Immutable SHA-256 Audit Chain")]
```

## โครงสร้าง Repo

- `backend/` — Rust Axum REST API, SQLite WAL ACID persistence, RBAC + JWT, FEFO Engine, Barcode Scanner API, Drug Recall Quarantine, Compliance Reports และ Immutable SHA-256 Audit Chain
- `frontend/` — Web Dashboard สำหรับห้องยา คลังยา และผู้บริหาร (Drug Master CRUD, GRN, Recall Quarantine, e-Prescription, พิมพ์ฉลากยา SVG Barcode, รายงาน อย./PO Export CSV)
- `mobile/` — แอปมือถือสำหรับพยาบาลหอผู้ป่วยและทีมเภสัชกรรม รองรับทั้ง **Android / iOS (Capacitor)** และ **Installable PWA**:
  - **Camera Barcode / QR Scanner** สแกนบาร์โค้ดยา/Lot จากกล้องมือถือ
  - **Bedside BCMA (5 Rights Checklist)** ยืนยันการให้ยาข้างเตียงผู้ป่วย
  - **Ward Requisition & Receive** เบิก-รับยาระหว่างคลังใหญ่กับหอผู้ป่วย
  - **Mobile Stock & FEFO Alerts** เช็คสต็อกและแจ้งเตือนยาใกล้หมดอายุจากมือถือ

## วิธีรันระบบ

### 1. Rust Backend

```bash
cargo run -p gjsoftware-backend            # API: http://127.0.0.1:8080
```

### 2. Web Dashboard

```bash
cd frontend && npm install && npm run dev  # Web: http://localhost:5173
```

### 3. Mobile App (PWA & Native Android / iOS)

```bash
cd mobile && npm install
npm run dev           # เปิดบนมือถือในวง LAN (Port 5174) หรือ Add to Home Screen เป็น PWA
npx cap add android   # สร้างโปรเจกต์ Native Android (ครั้งแรก)
npm run cap:android   # Build + Sync + เปิดใน Android Studio
npx cap add ios       # สร้างโปรเจกต์ Native iOS (macOS)
npm run cap:ios       # Build + Sync + เปิดใน Xcode
```

### 4. Production (Docker Compose)

```bash
docker compose up --build
```

## ลิขสิทธิ์

Proprietary License — All Rights Reserved © 2026 Nattapong Tapachoom (`dek1billiontoken`)
