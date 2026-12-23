# GJSoftware — Hospital Pharmacy & Closed-Loop Drug Tracking

ระบบบริหารคลังยา จ่ายยา และติดตามยาสำหรับโรงพยาบาล (Hospital Edition) ต่อยอดจากโครงสร้างฟีเจอร์และแพ็กเกจของ CW Software โดยเปลี่ยนแกนหลักจาก POS ร้านยาไปสู่ **End-to-End Drug Traceability** พัฒนาด้วย **Rust (Axum)** และ **React (Vite + TypeScript)**

## โครงสร้างโปรเจกต์

```text
gjsoftware/
├── backend/                  # Rust Axum REST API + FEFO Engine + Audit Hash Chain
│   └── src/
│       ├── main.rs
│       ├── error.rs
│       ├── models.rs
│       ├── store.rs
│       ├── seed.rs
│       └── routes.rs
├── frontend/                 # React 18 + Vite + TypeScript Dashboard
│   └── src/
│       ├── api.ts
│       ├── types.ts
│       ├── App.tsx
│       └── components/
└── migrations/
    └── 001_initial_schema.sql # PostgreSQL schema สำหรับใช้งานจริง
```

## ความสามารถหลัก (Hospital Edition)

1. **Hospital Drug Master** — รหัสยา 24 หลัก, รหัส TMT, บัญชียาหลักแห่งชาติ (NLEM), หน่วยใหญ่-หน่วยย่อย, หลายบาร์โค้ด และแท็กความปลอดภัย `HAD`, `LASA`, `Cold Chain`, ยาเสพติด/วัตถุออกฤทธิ์ (`ย.ส.2` / `ว.จ.2`)
2. **Lot, Batch & FEFO Tracking** — ตัดจ่ายตาม **First-Expired, First-Out (FEFO)** อัตโนมัติ, แจ้งเตือนใกล้หมดอายุ (30 / 60 / 90 วัน) และค้นหา **Drug Recall Traceability** จากเลข Lot เพื่อดูทันทีว่ายาเหลือที่คลัง/Ward ไหน และถูกจ่ายให้ HN ใดไปแล้วบ้าง
3. **Internal Supply Chain Tracking** — ติดตามใบเบิกยาระหว่างคลังใหญ่ ↔ คลังย่อย/หอผู้ป่วย แบบ Real-time: `Requested → Approved → Picking → InTransit → Received`
4. **Closed-Loop Dispensing & Safety Check** — ติดตามใบสั่งยา OPD/IPD ตั้งแต่ `Ordered → Verified → Packed → Dispensed → Administered` พร้อมตรวจสอบประวัติแพ้ยาและ Drug-Drug Interaction อัตโนมัติก่อนจ่าย
5. **Controlled Drug Dual Sign-off & Immutable Audit Log** — บังคับลงนาม 2 ชั้น (Dual Sign-off) สำหรับยาเสพติด/HAD และเชื่อมโยง Audit Log ด้วย SHA-256 hash chain เพื่อป้องกันการแก้ไขย้อนหลัง
6. **Package Tier Management** — รองรับโครงสร้างแพ็กเกจ `GJ-OPD Core`, `GJ-Hospital Pro`, `GJ-Enterprise Network` และ Add-on `GJ-Sync & Track+`

## วิธีเริ่มต้นใช้งาน

### 1. รัน Backend (Rust)

```bash
cargo run -p gjsoftware-backend
```

เซิร์ฟเวอร์จะเปิดที่ `http://127.0.0.1:8080` พร้อม seed ข้อมูลยาโรงพยาบาลตัวอย่างอัตโนมัติและบันทึกลง `data/gjsoftware_store.json`

### 2. รันทดสอบ Backend

```bash
cargo test -p gjsoftware-backend
```

### 3. รัน Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

เปิดเบราว์เซอร์ที่ `http://localhost:5173` (ตั้งค่า proxy ไปยัง `http://127.0.0.1:8080` ไว้แล้วใน `vite.config.ts`)

## API Endpoints หลัก

| Method | Path | รายละเอียด |
| :--- | :--- | :--- |
| `GET` | `/api/health` | ตรวจสอบสถานะเซิร์ฟเวอร์ |
| `GET` | `/api/dashboard` | สรุป KPI คลังยา ใกล้หมดอายุ ใบสั่งยา และใบเบิก |
| `GET` / `POST` | `/api/drugs` | รายการ / เพิ่ม Hospital Drug Master |
| `GET` / `POST` | `/api/lots` | รายการ Lot / รับยาเข้าคลัง (GRN) |
| `GET` | `/api/recall/:lot_number` | ตรวจสอบย้อนกลับ Drug Recall จากเลข Lot |
| `GET` / `POST` | `/api/transfers` | รายการ / สร้างใบเบิก-โอนยาระหว่างคลังและ Ward |
| `POST` | `/api/transfers/:id/advance` | เลื่อนสถานะใบเบิกยา (ตัดสต็อก FEFO / โอนเข้าปลายทาง) |
| `GET` / `POST` | `/api/prescriptions` | รายการ / สร้างใบสั่งยา OPD/IPD พร้อม Safety Check |
| `POST` | `/api/prescriptions/:id/advance` | เลื่อนสถานะใบสั่งยา (รองรับ Dual Sign-off) |
| `GET` | `/api/audit-logs` | ตรวจสอบ Immutable Audit Log (Hash Chain) |
| `GET` | `/api/packages` | ข้อมูลแพ็กเกจ GJSoftware |
