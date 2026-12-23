# GJSoftware — Hospital Pharmacy & Closed-Loop Drug Tracking (v0.2)

ระบบบริหารคลังยา จ่ายยา และติดตามยาสำหรับโรงพยาบาล (Hospital Edition) พัฒนาด้วย **Rust (Axum + SQLite WAL)** และ **React 18 (Vite + TypeScript)** พร้อมระบบสิทธิ์ **RBAC + JWT**, **Drug Recall Quarantine**, **สแกนบาร์โค้ด**, **พิมพ์ฉลากยา**, และ **Export รายงาน อย. / PO**

## สถาปัตยกรรมระบบ

```mermaid
flowchart LR
    UI["React 18 + TS Dashboard"] -->|Bearer JWT| API["Rust Axum REST API"]
    API --> AUTH["RBAC & HMAC-SHA256 Auth"]
    API --> ENGINE["FEFO + Safety DDI + Recall Engine"]
    ENGINE --> DB[("SQLite WAL ACID DB")]
    ENGINE --> AUDIT[("Immutable SHA-256 Audit Chain")]
```

## ความสามารถหลัก (v0.2 Production Ready)

1. **Authentication & RBAC (5 บทบาทโรงพยาบาล)** — แยกสิทธิ์ `Admin`, `Pharmacist`, `Doctor`, `Nurse`, `Storekeeper` พร้อม Password Hashing + HMAC-SHA256 Bearer JWT
2. **ACID Persistence (SQLite WAL)** — เก็บข้อมูลลง `data/gjsoftware.db` ด้วยธุรกรรม ACID และ index สำหรับการค้นหา FEFO / Lot / Barcode (พร้อม `migrations/001_initial_schema.sql` สำหรับย้ายขึ้น PostgreSQL 16)
3. **Hospital Drug Master (CRUD + Search)** — รหัสยา 24 หลัก, รหัส TMT, บัญชียาหลัก (NLEM), หลายบาร์โค้ด, Min-Max, ต้นทุน และแท็ก `HAD`, `LASA`, `Cold Chain`, ยาเสพติด/วัตถุออกฤทธิ์ (`ย.ส.2` / `ว.จ.2`)
4. **GRN, FEFO & Drug Recall Quarantine** — รับยาเข้าคลัง (GRN), ตัดจ่ายแบบ FEFO อัตโนมัติ, ตรวจสอบย้อนกลับ Lot ถึงผู้ป่วย HN และกด **Quarantine / Recall** ระงับการจ่ายทั้ง Lot ได้ทันที
5. **Global Barcode / QR Scanner** — สแกนบาร์โค้ดยา หรือบาร์โค้ด Lot (`GJ-LOT-...`) เพื่อดูยอดคงเหลือ, ตำแหน่งคลัง, วันหมดอายุ และแท็กความปลอดภัยทันที
6. **Closed-Loop Dispensing + พิมพ์ฉลากยา** — สร้างใบสั่งยา OPD/IPD/ER พร้อมตรวจแพ้ยา, Major DDI (เช่น Warfarin + Aspirin), Duplicate Therapy, Dual Sign-off สำหรับยาเสพติด/HAD และพิมพ์ฉลากยาพร้อมบาร์โค้ด
7. **Compliance Reports & CSV Export** — รายงานยาเสพติด อย. (`ย.ส.2` / `ว.จ.2`) และรายงานประมวลผลสั่งซื้ออัตโนมัติ (Min-Max Reorder PO) ส่งออก CSV (UTF-8 BOM) เปิดใน Excel ภาษาไทยได้ทันที

## บัญชีทดสอบเริ่มต้น (RBAC)

| Username | Password | Role | หน่วยงาน |
| :--- | :--- | :--- | :--- |
| `pharm1` | `pharm123` | Pharmacist | กลุ่มงานเภสัชกรรม |
| `pharm2` | `pharm123` | Pharmacist | กลุ่มงานเภสัชกรรม (Co-signer) |
| `doctor1` | `doc123` | Doctor | อายุรกรรม OPD |
| `nurse1` | `nurse123` | Nurse | WARD-ICU |
| `store1` | `store123` | Storekeeper | MAIN-PHARM |
| `admin` | `admin123` | Admin | บริหารโรงพยาบาล |

## วิธีรันระบบ

### รันแบบ Local Dev

```bash
cargo run -p gjsoftware-backend            # API: http://127.0.0.1:8080
cd frontend && npm install && npm run dev  # Web: http://localhost:5173
```

### รันแบบ Production (Docker Compose)

```bash
docker compose up --build
# เปิดใช้งานที่ http://localhost:3000
```

## ลิขสิทธิ์

Proprietary License — All Rights Reserved © 2026 Nattapong Tapachoom (`dek1billiontoken`)
