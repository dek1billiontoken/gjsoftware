# GJSoftware — Hospital Pharmacy & Closed-Loop Drug Tracking (v0.6)

ระบบบริหารคลังยา จ่ายยา และติดตามยาสำหรับโรงพยาบาล (Hospital Edition) ครบทั้ง **Rust Backend (Axum + SQLite WAL)**, **Web Dashboard (React 18 + TS)**, **Mobile App (React + Capacitor Android/iOS + PWA)** และ **ระบบป้องกันข้อมูลรั่วไหล (DLP & PDPA)**

## สถาปัตยกรรมระบบ

```mermaid
flowchart LR
    WEB["Web Dashboard (React + TS)"] -->|Bearer JWT + Idle Lock| API["Rust Axum REST API"]
    MOB["Mobile App (Capacitor iOS/Android + PWA)"] -->|Bearer JWT| API
    API --> DLP["DLP & PDPA Guard (AES-256-GCM + Masking + Rate Limit)"]
    DLP --> AUTH["RBAC & HMAC-SHA256 Auth"]
    AUTH --> ENGINE["FEFO + Safety DDI + Recall Engine"]
    ENGINE --> DB[("SQLite WAL ACID DB (Encrypted PHI)")]
    ENGINE --> AUDIT[("Immutable SHA-256 Audit Chain")]
```

## ระบบป้องกันข้อมูลรั่วไหล (DLP & PDPA Protection — v0.5)

- **Field-Level PHI Encryption at Rest (AES-256-GCM)**: เข้ารหัสชื่อผู้ป่วยและประวัติแพ้ยาใน SQLite ด้วยคีย์ `GJ_DATA_KEY` พร้อม 96-bit Random Nonce แยกทุกรายการ หากไฟล์ฐานข้อมูลรั่วไหลจะอ่านข้อมูลผู้ป่วยไม่ได้
- **PDPA Role-Based Data Masking**: ปกปิดชื่อ-นามสกุล, เลข HN และประวัติแพ้ยาโดยอัตโนมัติสำหรับบทบาทที่ไม่จำเป็นต้องเห็นข้อมูลผู้ป่วย (เช่น `Storekeeper`)
- **Watermarked & Rate-Limited CSV Export (`/api/dlp/export-audit`)**: จำกัดสิทธิ์ส่งออกข้อมูลเฉพาะ `Admin` / `Pharmacist`, จำกัดโควต้าไม่เกิน 5 ครั้งต่อ 10 นาที, ฝังลายน้ำระบุผู้ส่งออกและเวลาในไฟล์ CSV และบันทึกลง Immutable Audit Chain ทุกครั้ง
- **Brute-Force Lockout & Anomaly Detection**: ล็อกบัญชีชั่วคราว 5 นาทีเมื่อกรอกรหัสผ่านผิด 5 ครั้งติดกัน และตรวจจับการสืบค้น Recall ปริมาณผิดปกติ (เกิน 30 ครั้งต่อ 5 นาที) พร้อมบันทึกเหตุการณ์ลง Audit Log
- **Anti-Cache Security Headers & 15-Minute Idle Auto-Lock**: ส่ง `Cache-Control: no-store`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` ทุก API response พร้อมปุ่มล็อกหน้าจอทันทีและล็อกอัตโนมัติเมื่อไม่ได้ใช้งานเกิน 15 นาที

## โครงสร้าง Repo

- `backend/` — Rust Axum REST API, SQLite WAL ACID persistence, AES-256-GCM PHI encryption, PDPA Masking, DLP Guard, RBAC + JWT, FEFO Engine, Barcode Scanner API, Drug Recall Quarantine, Compliance Reports และ Immutable SHA-256 Audit Chain
- `frontend/` — Calm Hospital Daylight Web Dashboard สำหรับห้องยา คลังยา และผู้บริหาร (Slide-over Drawers, Thai Closed-Loop Steppers, `/` Barcode Shortcut, พิมพ์ฉลากยา SVG Barcode, Watermarked CSV Export, Idle Auto-Lock, DLP Status Center)
- `mobile/` — แอปมือถือสำหรับพยาบาลหอผู้ป่วยและทีมเภสัชกรรม รองรับทั้ง **Android / iOS (Capacitor)** และ **Installable PWA**:
  - **Camera Barcode / QR Scanner** สแกนบาร์โค้ดยา/Lot จากกล้องมือถือ
  - **Bedside BCMA (5 Rights Checklist)** ยืนยันการให้ยาข้างเตียงผู้ป่วย
  - **Ward Requisition & Receive** เบิก-รับยาระหว่างคลังใหญ่กับหอผู้ป่วย
  - **Mobile Stock & FEFO Alerts** เช็คสต็อกและแจ้งเตือนยาใกล้หมดอายุจากมือถือ

## วิธีรันระบบ

### 1. Rust Backend

```bash
export GJ_JWT_SECRET="your-production-jwt-secret"
export GJ_DATA_KEY="your-production-aes256-phi-key"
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

### 5. ทดสอบ E2E ด้วย Playwright

```bash
cd e2e && npm install
npx playwright install chromium
npm test              # รัน Rust Backend + React Frontend + Playwright E2E ครบ 6 เคสอัตโนมัติ
```

## ลิขสิทธิ์

Proprietary License — All Rights Reserved © 2026 Nattapong Tapachoom (`dek1billiontoken`)
