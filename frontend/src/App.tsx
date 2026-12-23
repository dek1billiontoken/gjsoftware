import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  PackageCheck,
  Pill,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { api, getStoredToken, setStoredToken } from "./api";
import type {
  AuditLogResponse,
  AuthUser,
  BarcodeLookupResult,
  ComplianceReport,
  ControlledSchedule,
  DashboardSummary,
  DrugLot,
  DrugMaster,
  PackageTier,
  Prescription,
  RecallReport,
  WardTransfer,
} from "./types";

type Tab =
  | "dashboard"
  | "drugs"
  | "lots"
  | "dispensing"
  | "transfers"
  | "reports"
  | "audit"
  | "packages";

function exportCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loginUser, setLoginUser] = useState("pharm1");
  const [loginPass, setLoginPass] = useState("pharm123");

  const [tab, setTab] = useState<Tab>("dashboard");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [drugs, setDrugs] = useState<DrugMaster[]>([]);
  const [lots, setLots] = useState<DrugLot[]>([]);
  const [transfers, setTransfers] = useState<WardTransfer[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [compliance, setCompliance] = useState<ComplianceReport | null>(null);
  const [audit, setAudit] = useState<AuditLogResponse | null>(null);
  const [packages, setPackages] = useState<PackageTier[]>([]);

  const [scanCode, setScanCode] = useState("");
  const [scanResult, setScanResult] = useState<BarcodeLookupResult | null>(null);

  const [drugFilter, setDrugFilter] = useState("");
  const [newDrug, setNewDrug] = useState({
    code_24: "",
    tmt_code: "",
    generic_name: "",
    brand_name: "",
    dosage_form: "Tablet",
    strength: "500 mg",
    base_unit: "เม็ด",
    pack_unit: "กล่อง (100 เม็ด)",
    pack_size: 100,
    nlem_category: "ก",
    is_had: false,
    is_lasa: false,
    is_cold_chain: false,
    controlled_schedule: "none" as ControlledSchedule,
    min_stock: 100,
    max_stock: 1000,
    unit_cost_thb: 1.5,
    barcode: "",
  });

  const [grnForm, setGrnForm] = useState({
    drug_id: "",
    location_code: "MAIN-PHARM",
    lot_number: "",
    vendor: "GPO Thailand",
    manufactured_date: "2026-06-01",
    expiry_date: "2028-06-01",
    qty_on_hand: 200,
    unit_barcode: "",
  });

  const [recallQuery, setRecallQuery] = useState("AMOX-2026-B7");
  const [recallReason, setRecallReason] = useState("FDA Batch Quality Alert");
  const [recallResult, setRecallResult] = useState<RecallReport | null>(null);

  const [rxForm, setRxForm] = useState({
    patient_hn: "HN6903501",
    patient_name: "นายประวิทย์ ใจมั่น",
    visit_type: "OPD",
    ward_code: "",
    coverage_scheme: "UC",
    allergies: "",
    drug_id: "",
    quantity: 10,
    dosage_instruction: "1 เม็ด วันละ 2 ครั้ง หลังอาหาร",
  });
  const [printRx, setPrintRx] = useState<Prescription | null>(null);

  const [transferForm, setTransferForm] = useState({
    from_location: "MAIN-PHARM",
    to_location: "WARD-MED-1",
    drug_id: "",
    quantity: 20,
  });

  const loadAll = useCallback(async () => {
    try {
      setError(null);
      const [d, dr, l, t, p, rep, a, pk] = await Promise.all([
        api.dashboard(),
        api.drugs(),
        api.lots(),
        api.transfers(),
        api.prescriptions(),
        api.complianceReport(),
        api.auditLogs(),
        api.packages(),
      ]);
      setDashboard(d);
      setDrugs(dr);
      setLots(l);
      setTransfers(t);
      setPrescriptions(p);
      setCompliance(rep);
      setAudit(a);
      setPackages(pk);
      if (dr.length > 0) {
        setGrnForm((prev) => (prev.drug_id ? prev : { ...prev, drug_id: dr[0].id }));
        setRxForm((prev) => (prev.drug_id ? prev : { ...prev, drug_id: dr[0].id }));
        setTransferForm((prev) => (prev.drug_id ? prev : { ...prev, drug_id: dr[0].id }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "เชื่อมต่อ API ไม่สำเร็จ");
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      if (getStoredToken()) {
        try {
          const me = await api.me();
          setUser(me);
        } catch {
          setStoredToken(null);
        }
      }
      setAuthChecked(true);
    };
    void init();
  }, []);

  useEffect(() => {
    if (user) {
      void loadAll();
    }
  }, [user, loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      const res = await api.login(loginUser, loginPass);
      setStoredToken(res.token);
      setUser(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เข้าสู่ระบบไม่สำเร็จ");
    }
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setNotice(null);
    setError(null);
  };

  const drugNameById = (id: string) => {
    const found = drugs.find((d) => d.id === id);
    return found ? `${found.generic_name} ${found.strength}` : id;
  };

  const handleScan = async () => {
    if (!scanCode.trim()) return;
    try {
      setError(null);
      setScanResult(await api.scanBarcode(scanCode.trim()));
    } catch (err) {
      setScanResult(null);
      setError(err instanceof Error ? err.message : "ไม่พบข้อมูลบาร์โค้ด");
    }
  };

  const handleCreateDrug = async () => {
    try {
      setError(null);
      await api.createDrug({
        ...newDrug,
        reimbursement_schemes: ["UC", "SSS", "OFC"],
        barcodes: newDrug.barcode.trim() ? [newDrug.barcode.trim()] : [],
      });
      setNotice(`เพิ่มรายการยา ${newDrug.generic_name} เรียบร้อยแล้ว`);
      setNewDrug((prev) => ({
        ...prev,
        code_24: "",
        tmt_code: "",
        generic_name: "",
        brand_name: "",
        barcode: "",
      }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "เพิ่มรายการยาไม่สำเร็จ");
    }
  };

  const handleReceiveLot = async () => {
    try {
      setError(null);
      await api.receiveLot(grnForm);
      setNotice(`รับยาเข้าคลัง Lot ${grnForm.lot_number} สำเร็จ`);
      setGrnForm((prev) => ({ ...prev, lot_number: "", unit_barcode: "" }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "รับยาเข้าคลังไม่สำเร็จ");
    }
  };

  const handleRecallSearch = async () => {
    if (!recallQuery.trim()) return;
    try {
      setError(null);
      setRecallResult(await api.recallTrace(recallQuery.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "ค้นหา Recall ไม่สำเร็จ");
    }
  };

  const handleQuarantineRecall = async () => {
    if (!recallQuery.trim()) return;
    try {
      setError(null);
      const res = await api.quarantineRecall(recallQuery.trim(), recallReason);
      setRecallResult(res);
      setNotice(`กักกัน/เรียกคืนยา Lot ${recallQuery} เรียบร้อยแล้วและบันทึกลง Audit Chain`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "กักกันยาไม่สำเร็จ");
    }
  };

  const handleCreateRx = async () => {
    try {
      setError(null);
      await api.createPrescription({
        patient_hn: rxForm.patient_hn,
        patient_name: rxForm.patient_name,
        visit_type: rxForm.visit_type,
        ward_code: rxForm.ward_code.trim() || null,
        coverage_scheme: rxForm.coverage_scheme,
        allergies: rxForm.allergies
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        items: [
          {
            drug_id: rxForm.drug_id,
            quantity: rxForm.quantity,
            dosage_instruction: rxForm.dosage_instruction,
          },
        ],
      });
      setNotice(`สร้างใบสั่งยาให้ ${rxForm.patient_hn} พร้อมตรวจ Safety Check แล้ว`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "สร้างใบสั่งยาไม่สำเร็จ");
    }
  };

  const handleAdvanceRx = async (rx: Prescription) => {
    try {
      setError(null);
      const needsDual =
        rx.status === "packed" && rx.items.some((item) => item.requires_dual_signoff);
      let coSigner: string | undefined;
      if (needsDual) {
        const input = window.prompt(
          "ยาควบคุมพิเศษ / HAD ต้องมีผู้ร่วมลงนาม (Dual Sign-off) ที่ต่างจากผู้จ่าย:",
          user?.username === "pharm1" ? "ภญ.นภาพร (เภสัชกรคลินิก)" : "ภก.กิตติศักดิ์ (หัวหน้าเภสัชกร)"
        );
        if (!input) return;
        coSigner = input;
      }
      await api.advancePrescription(rx.id, coSigner);
      setNotice(`อัปเดตสถานะใบสั่งยา ${rx.rx_no} สำเร็จ`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "อัปเดตใบสั่งยาไม่สำเร็จ");
    }
  };

  const handleCreateTransfer = async () => {
    try {
      setError(null);
      await api.createTransfer(transferForm);
      setNotice("สร้างใบเบิกยาระหว่างแผนกเรียบร้อยแล้ว");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "สร้างใบเบิกไม่สำเร็จ");
    }
  };

  const handleAdvanceTransfer = async (id: string) => {
    try {
      setError(null);
      await api.advanceTransfer(id);
      setNotice("อัปเดตสถานะใบเบิกยาและตัด/รับ FEFO เรียบร้อยแล้ว");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "อัปเดตสถานะไม่สำเร็จ");
    }
  };

  if (!authChecked) {
    return null;
  }

  if (!user) {
    const presets = [
      { label: "เภสัชกร", u: "pharm1", p: "pharm123" },
      { label: "แพทย์", u: "doctor1", p: "doc123" },
      { label: "พยาบาล Ward", u: "nurse1", p: "nurse123" },
      { label: "คลังยา", u: "store1", p: "store123" },
      { label: "Admin", u: "admin", p: "admin123" },
    ];
    return (
      <div className="login-shell">
        <form className="login-card" onSubmit={(e) => void handleLogin(e)}>
          <h1>
            <Activity size={24} color="#0d9488" /> GJSoftware
          </h1>
          <p style={{ color: "var(--muted)", marginTop: 4, fontSize: "0.9rem" }}>
            Hospital Pharmacy & Closed-Loop Drug Tracking System (v0.2)
          </p>
          {error && <div className="alert-box alert-error">{error}</div>}
          <div className="field" style={{ marginBottom: 10 }}>
            <label>ชื่อผู้ใช้งาน (Username)</label>
            <input value={loginUser} onChange={(e) => setLoginUser(e.target.value)} required />
          </div>
          <div className="field" style={{ marginBottom: 14 }}>
            <label>รหัสผ่าน (Password)</label>
            <input
              type="password"
              value={loginPass}
              onChange={(e) => setLoginPass(e.target.value)}
              required
            />
          </div>
          <button className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }}>
            เข้าสู่ระบบโรงพยาบาล
          </button>
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: "0.78rem", color: "var(--muted)", marginBottom: 6 }}>
              เลือกบัญชีทดสอบตามบทบาท (RBAC):
            </div>
            <div className="toolbar" style={{ marginBottom: 0 }}>
              {presets.map((pr) => (
                <button
                  type="button"
                  key={pr.u}
                  className="btn btn-outline"
                  onClick={() => {
                    setLoginUser(pr.u);
                    setLoginPass(pr.p);
                  }}
                >
                  {pr.label}
                </button>
              ))}
            </div>
          </div>
        </form>
      </div>
    );
  }

  const navItems: Array<{ id: Tab; label: string; icon: JSX.Element }> = [
    { id: "dashboard", label: "ภาพรวมคลังยา", icon: <LayoutDashboard size={18} /> },
    { id: "drugs", label: "Hospital Drug Master", icon: <Pill size={18} /> },
    { id: "lots", label: "รับยา GRN / FEFO / Recall", icon: <Search size={18} /> },
    { id: "dispensing", label: "จ่ายยา OPD / IPD & ฉลาก", icon: <ClipboardCheck size={18} /> },
    { id: "transfers", label: "เบิก-โอนยา Ward", icon: <ArrowLeftRight size={18} /> },
    { id: "reports", label: "รายงาน อย. & สั่งซื้อ PO", icon: <FileSpreadsheet size={18} /> },
    { id: "audit", label: "Audit Hash Chain", icon: <ShieldCheck size={18} /> },
    { id: "packages", label: "แพ็กเกจ GJSoftware", icon: <PackageCheck size={18} /> },
  ];

  const filteredDrugs = drugs.filter((d) => {
    const q = drugFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      d.generic_name.toLowerCase().includes(q) ||
      d.brand_name.toLowerCase().includes(q) ||
      d.code_24.toLowerCase().includes(q) ||
      d.tmt_code.toLowerCase().includes(q)
    );
  });

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <h1>
            <Activity size={20} color="#2dd4bf" /> GJSoftware
          </h1>
          <p>Hospital Pharmacy & Drug Tracking v0.2</p>
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            className={`nav-btn ${tab === item.id ? "active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}

        <div className="user-pill">
          <div style={{ fontWeight: 600, color: "#fff" }}>{user.full_name}</div>
          <div style={{ color: "#94a3b8", marginTop: 2 }}>
            {user.role.toUpperCase()} • {user.department}
          </div>
          <button
            className="btn btn-outline"
            style={{ marginTop: 10, width: "100%", justifyContent: "center" }}
            onClick={handleLogout}
          >
            <LogOut size={14} /> ออกจากระบบ
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="page-header no-print">
          <div>
            <h2>{navItems.find((n) => n.id === tab)?.label}</h2>
            <p>SQLite WAL + RBAC + Closed-Loop Tracking</p>
          </div>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <input
              value={scanCode}
              onChange={(e) => setScanCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleScan();
              }}
              placeholder="สแกน Barcode ยา / Lot (เช่น GJ-LOT-MORP-YS2)"
              style={{ minWidth: 270 }}
            />
            <button className="btn btn-primary" onClick={() => void handleScan()}>
              <QrCode size={15} /> สแกน
            </button>
            <button className="btn btn-outline" onClick={() => void loadAll()}>
              <RefreshCw size={15} /> รีเฟรช
            </button>
          </div>
        </div>

        {error && <div className="alert-box alert-error no-print">{error}</div>}
        {notice && <div className="alert-box alert-ok no-print">{notice}</div>}

        {scanResult && (
          <div className="card no-print" style={{ borderColor: "var(--accent)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3>
                ผลการสแกน ({scanResult.matched_by}): {scanResult.drug.generic_name}{" "}
                {scanResult.drug.strength}
              </h3>
              <button className="btn btn-outline" onClick={() => setScanResult(null)}>
                ปิด
              </button>
            </div>
            <p style={{ margin: "4px 0 8px", fontSize: "0.88rem" }}>
              TMT: <span className="mono">{scanResult.drug.tmt_code}</span> | คงเหลือรวม:{" "}
              <strong>{scanResult.total_on_hand}</strong> {scanResult.drug.base_unit}
              {scanResult.matched_lot && (
                <>
                  {" "}
                  | Lot ที่สแกน: <span className="mono">{scanResult.matched_lot.lot_number}</span>{" "}
                  ({scanResult.matched_lot.location_code}, หมดอายุ{" "}
                  {scanResult.matched_lot.expiry_date})
                </>
              )}
            </p>
          </div>
        )}

        {tab === "dashboard" && dashboard && (
          <>
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">รายการยาทั้งหมด</div>
                <div className="kpi-value">{dashboard.total_drugs}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">มูลค่าคลังยาคงเหลือ</div>
                <div className="kpi-value">
                  ฿{dashboard.total_inventory_value_thb.toLocaleString()}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">ใกล้หมดอายุ ≤ 30 วัน</div>
                <div className="kpi-value" style={{ color: "var(--danger)" }}>
                  {dashboard.near_expiry_30d}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">ยาต่ำกว่า Min-Stock</div>
                <div className="kpi-value" style={{ color: "var(--warn)" }}>
                  {dashboard.low_stock_drugs}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">ใบสั่งยารอดำเนินการ</div>
                <div className="kpi-value">{dashboard.pending_prescriptions}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Audit Hash Chain</div>
                <div className="kpi-value" style={{ fontSize: "1.05rem" }}>
                  <span
                    className={`badge ${
                      dashboard.audit_chain_valid ? "badge-ok" : "badge-danger"
                    }`}
                  >
                    {dashboard.audit_chain_valid ? "VERIFIED" : "TAMPERED"}
                  </span>
                </div>
              </div>
            </div>

            <div className="card">
              <h3>แจ้งเตือน Lot ใกล้หมดอายุ (≤ 90 วัน — เรียงตาม FEFO)</h3>
              <table>
                <thead>
                  <tr>
                    <th>ชื่อยา</th>
                    <th>Lot No.</th>
                    <th>คลัง / Ward</th>
                    <th>วันหมดอายุ</th>
                    <th>คงเหลือ (วัน)</th>
                    <th>จำนวน</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.near_expiry_lots.map((lot) => (
                    <tr key={lot.lot_id}>
                      <td>{lot.drug_name}</td>
                      <td className="mono">{lot.lot_number}</td>
                      <td>{lot.location_code}</td>
                      <td>{lot.expiry_date}</td>
                      <td>
                        <span
                          className={`badge ${
                            lot.days_until_expiry <= 30 ? "badge-danger" : "badge-warn"
                          }`}
                        >
                          {lot.days_until_expiry} วัน
                        </span>
                      </td>
                      <td>{lot.qty_on_hand}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "drugs" && (
          <>
            {(user.role === "admin" || user.role === "pharmacist") && (
              <div className="card">
                <h3>เพิ่มรายการยาใหม่เข้า Hospital Drug Master</h3>
                <div className="form-grid">
                  <div className="field">
                    <label>รหัส 24 หลัก</label>
                    <input
                      value={newDrug.code_24}
                      onChange={(e) => setNewDrug({ ...newDrug, code_24: e.target.value })}
                      placeholder="101190000900..."
                    />
                  </div>
                  <div className="field">
                    <label>รหัส TMT</label>
                    <input
                      value={newDrug.tmt_code}
                      onChange={(e) => setNewDrug({ ...newDrug, tmt_code: e.target.value })}
                      placeholder="TMT-882100"
                    />
                  </div>
                  <div className="field">
                    <label>Generic Name</label>
                    <input
                      value={newDrug.generic_name}
                      onChange={(e) => setNewDrug({ ...newDrug, generic_name: e.target.value })}
                      placeholder="Metformin"
                    />
                  </div>
                  <div className="field">
                    <label>Brand Name</label>
                    <input
                      value={newDrug.brand_name}
                      onChange={(e) => setNewDrug({ ...newDrug, brand_name: e.target.value })}
                      placeholder="Glucophage"
                    />
                  </div>
                  <div className="field">
                    <label>ความแรง</label>
                    <input
                      value={newDrug.strength}
                      onChange={(e) => setNewDrug({ ...newDrug, strength: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>บาร์โค้ด</label>
                    <input
                      value={newDrug.barcode}
                      onChange={(e) => setNewDrug({ ...newDrug, barcode: e.target.value })}
                      placeholder="8850100000999"
                    />
                  </div>
                  <div className="field">
                    <label>Min / Max Stock</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="number"
                        value={newDrug.min_stock}
                        onChange={(e) =>
                          setNewDrug({ ...newDrug, min_stock: Number(e.target.value) || 0 })
                        }
                        style={{ width: "50%" }}
                      />
                      <input
                        type="number"
                        value={newDrug.max_stock}
                        onChange={(e) =>
                          setNewDrug({ ...newDrug, max_stock: Number(e.target.value) || 0 })
                        }
                        style={{ width: "50%" }}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label>กลุ่มยาควบคุม</label>
                    <select
                      value={newDrug.controlled_schedule}
                      onChange={(e) =>
                        setNewDrug({
                          ...newDrug,
                          controlled_schedule: e.target.value as ControlledSchedule,
                        })
                      }
                    >
                      <option value="none">ยาปกติ</option>
                      <option value="narcotic_ys2">ยาเสพติด (ย.ส.2)</option>
                      <option value="psychotropic_wj2">วัตถุออกฤทธิ์ (ว.จ.2)</option>
                    </select>
                  </div>
                </div>
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  <label>
                    <input
                      type="checkbox"
                      checked={newDrug.is_had}
                      onChange={(e) => setNewDrug({ ...newDrug, is_had: e.target.checked })}
                    />{" "}
                    HAD
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={newDrug.is_lasa}
                      onChange={(e) => setNewDrug({ ...newDrug, is_lasa: e.target.checked })}
                    />{" "}
                    LASA
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={newDrug.is_cold_chain}
                      onChange={(e) =>
                        setNewDrug({ ...newDrug, is_cold_chain: e.target.checked })
                      }
                    />{" "}
                    Cold Chain
                  </label>
                  <button className="btn btn-primary" onClick={() => void handleCreateDrug()}>
                    บันทึกรายการยา
                  </button>
                </div>
              </div>
            )}

            <div className="card">
              <div className="toolbar">
                <h3 style={{ margin: 0, marginRight: "auto" }}>
                  Hospital Drug Master ({filteredDrugs.length} รายการ)
                </h3>
                <input
                  value={drugFilter}
                  onChange={(e) => setDrugFilter(e.target.value)}
                  placeholder="ค้นหาชื่อยา / TMT / รหัส 24 หลัก"
                />
              </div>
              <table>
                <thead>
                  <tr>
                    <th>TMT / 24 หลัก</th>
                    <th>Generic / Brand</th>
                    <th>รูปแบบ / ความแรง</th>
                    <th>Min–Max / ต้นทุน</th>
                    <th>แท็กความปลอดภัย</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDrugs.map((d) => (
                    <tr key={d.id}>
                      <td className="mono">
                        <div>{d.tmt_code}</div>
                        <div style={{ color: "var(--muted)" }}>{d.code_24}</div>
                      </td>
                      <td>
                        <strong>{d.generic_name}</strong>
                        <div style={{ color: "var(--muted)" }}>{d.brand_name}</div>
                      </td>
                      <td>
                        {d.dosage_form} {d.strength}
                      </td>
                      <td>
                        {d.min_stock}–{d.max_stock} {d.base_unit} (฿{d.unit_cost_thb})
                      </td>
                      <td>
                        {d.is_had && <span className="badge badge-danger">HAD</span>}
                        {d.is_lasa && <span className="badge badge-warn">LASA</span>}
                        {d.is_cold_chain && <span className="badge badge-neutral">Cold Chain</span>}
                        {d.controlled_schedule !== "none" && (
                          <span className="badge badge-danger">
                            {d.controlled_schedule === "narcotic_ys2" ? "ย.ส.2" : "ว.จ.2"}
                          </span>
                        )}
                        <span className="badge badge-ok">บัญชี {d.nlem_category}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "lots" && (
          <>
            <div className="card">
              <h3>รับยาเข้าคลัง (GRN — Goods Receipt Note)</h3>
              <div className="form-grid">
                <div className="field">
                  <label>รายการยา</label>
                  <select
                    value={grnForm.drug_id}
                    onChange={(e) => setGrnForm({ ...grnForm, drug_id: e.target.value })}
                  >
                    {drugs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.generic_name} {d.strength}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>คลังปลายทาง</label>
                  <input
                    value={grnForm.location_code}
                    onChange={(e) => setGrnForm({ ...grnForm, location_code: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Lot No.</label>
                  <input
                    value={grnForm.lot_number}
                    onChange={(e) => setGrnForm({ ...grnForm, lot_number: e.target.value })}
                    placeholder="LOT-2026-Z1"
                  />
                </div>
                <div className="field">
                  <label>ผู้จำหน่าย (Vendor)</label>
                  <input
                    value={grnForm.vendor}
                    onChange={(e) => setGrnForm({ ...grnForm, vendor: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>วันหมดอายุ</label>
                  <input
                    type="date"
                    value={grnForm.expiry_date}
                    onChange={(e) => setGrnForm({ ...grnForm, expiry_date: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>จำนวน (หน่วยย่อย)</label>
                  <input
                    type="number"
                    min={1}
                    value={grnForm.qty_on_hand}
                    onChange={(e) =>
                      setGrnForm({ ...grnForm, qty_on_hand: Number(e.target.value) || 1 })
                    }
                  />
                </div>
                <div className="field">
                  <label>Unit Barcode</label>
                  <input
                    value={grnForm.unit_barcode}
                    onChange={(e) => setGrnForm({ ...grnForm, unit_barcode: e.target.value })}
                    placeholder="GJ-LOT-..."
                  />
                </div>
              </div>
              <button className="btn btn-primary" onClick={() => void handleReceiveLot()}>
                บันทึกรับเข้าสต็อก
              </button>
            </div>

            <div className="card">
              <h3>Drug Recall Traceability & Quarantine</h3>
              <div className="toolbar">
                <input
                  value={recallQuery}
                  onChange={(e) => setRecallQuery(e.target.value)}
                  placeholder="ระบุเลข Lot เช่น AMOX-2026-B7"
                  style={{ minWidth: 220 }}
                />
                <input
                  value={recallReason}
                  onChange={(e) => setRecallReason(e.target.value)}
                  placeholder="เหตุผลการเรียกคืน"
                  style={{ minWidth: 220 }}
                />
                <button className="btn btn-primary" onClick={() => void handleRecallSearch()}>
                  <Search size={15} /> ตรวจสอบย้อนกลับ
                </button>
                {(user.role === "admin" || user.role === "pharmacist") && (
                  <button
                    className="btn btn-danger"
                    onClick={() => void handleQuarantineRecall()}
                  >
                    <AlertTriangle size={15} /> สั่งกักกัน / เรียกคืน Lot นี้
                  </button>
                )}
              </div>
              {recallResult && (
                <div>
                  <p>
                    คงเหลือในคลัง <strong>{recallResult.total_remaining_units}</strong> หน่วย |
                    จ่ายให้ผู้ป่วยแล้ว <strong>{recallResult.total_dispensed_units}</strong> หน่วย
                  </p>
                  {recallResult.dispensed_patients.length > 0 && (
                    <table>
                      <thead>
                        <tr>
                          <th>Rx No.</th>
                          <th>HN</th>
                          <th>ผู้ป่วย</th>
                          <th>ยา</th>
                          <th>จำนวน</th>
                          <th>สถานะ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recallResult.dispensed_patients.map((pt) => (
                          <tr key={`${pt.rx_no}-${pt.patient_hn}`}>
                            <td className="mono">{pt.rx_no}</td>
                            <td className="mono">{pt.patient_hn}</td>
                            <td>{pt.patient_name}</td>
                            <td>{pt.drug_name}</td>
                            <td>{pt.quantity}</td>
                            <td>
                              <span className="badge badge-warn">{pt.status}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>

            <div className="card">
              <h3>รายการ Lot ทั้งหมด (เรียงตาม FEFO)</h3>
              <table>
                <thead>
                  <tr>
                    <th>ยา</th>
                    <th>Lot No. / Barcode</th>
                    <th>คลัง / Ward</th>
                    <th>ผู้จำหน่าย</th>
                    <th>วันหมดอายุ</th>
                    <th>คงเหลือ</th>
                    <th>สถานะ</th>
                  </tr>
                </thead>
                <tbody>
                  {lots.map((l) => (
                    <tr key={l.id}>
                      <td>{drugNameById(l.drug_id)}</td>
                      <td className="mono">
                        <div>{l.lot_number}</div>
                        <div style={{ color: "var(--muted)" }}>{l.unit_barcode}</div>
                      </td>
                      <td>{l.location_code}</td>
                      <td>{l.vendor}</td>
                      <td>{l.expiry_date}</td>
                      <td>{l.qty_on_hand}</td>
                      <td>
                        <span
                          className={`badge ${
                            l.status === "active"
                              ? "badge-ok"
                              : l.status === "recalled"
                              ? "badge-danger"
                              : "badge-neutral"
                          }`}
                        >
                          {l.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "dispensing" && (
          <>
            {(user.role === "admin" || user.role === "doctor" || user.role === "pharmacist") && (
              <div className="card">
                <h3>สร้างใบสั่งยา e-Prescription (ตรวจแพ้ยา + DDI + HAD อัตโนมัติ)</h3>
                <div className="form-grid">
                  <div className="field">
                    <label>HN ผู้ป่วย</label>
                    <input
                      value={rxForm.patient_hn}
                      onChange={(e) => setRxForm({ ...rxForm, patient_hn: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>ชื่อผู้ป่วย</label>
                    <input
                      value={rxForm.patient_name}
                      onChange={(e) => setRxForm({ ...rxForm, patient_name: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>ประเภท / สิทธิ์</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <select
                        value={rxForm.visit_type}
                        onChange={(e) => setRxForm({ ...rxForm, visit_type: e.target.value })}
                        style={{ width: "50%" }}
                      >
                        <option value="OPD">OPD</option>
                        <option value="IPD">IPD</option>
                        <option value="ER">ER</option>
                      </select>
                      <select
                        value={rxForm.coverage_scheme}
                        onChange={(e) =>
                          setRxForm({ ...rxForm, coverage_scheme: e.target.value })
                        }
                        style={{ width: "50%" }}
                      >
                        <option value="UC">UC (บัตรทอง)</option>
                        <option value="SSS">SSS (ประกันสังคม)</option>
                        <option value="OFC">OFC (ข้าราชการ)</option>
                        <option value="SELF">ชำระเอง</option>
                      </select>
                    </div>
                  </div>
                  <div className="field">
                    <label>ประวัติแพ้ยา (คั่นด้วยจุลภาค)</label>
                    <input
                      value={rxForm.allergies}
                      onChange={(e) => setRxForm({ ...rxForm, allergies: e.target.value })}
                      placeholder="เช่น Penicillin, Sulfa"
                    />
                  </div>
                  <div className="field">
                    <label>รายการยา</label>
                    <select
                      value={rxForm.drug_id}
                      onChange={(e) => setRxForm({ ...rxForm, drug_id: e.target.value })}
                    >
                      {drugs.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.generic_name} {d.strength}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>จำนวน / วิธีใช้</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="number"
                        min={1}
                        value={rxForm.quantity}
                        onChange={(e) =>
                          setRxForm({ ...rxForm, quantity: Number(e.target.value) || 1 })
                        }
                        style={{ width: 75 }}
                      />
                      <input
                        value={rxForm.dosage_instruction}
                        onChange={(e) =>
                          setRxForm({ ...rxForm, dosage_instruction: e.target.value })
                        }
                        style={{ flex: 1 }}
                      />
                    </div>
                  </div>
                </div>
                <button className="btn btn-primary" onClick={() => void handleCreateRx()}>
                  ส่งใบสั่งยาเข้าห้องยา
                </button>
              </div>
            )}

            <div className="card">
              <h3>Closed-Loop Dispensing (Ordered → Verified → Packed → Dispensed → Administered)</h3>
              <table>
                <thead>
                  <tr>
                    <th>Rx No. / HN</th>
                    <th>ผู้ป่วย / สิทธิ์</th>
                    <th>รายการยา & Lot</th>
                    <th>Safety Alerts</th>
                    <th>สถานะ</th>
                    <th>ดำเนินการ</th>
                  </tr>
                </thead>
                <tbody>
                  {prescriptions.map((rx) => (
                    <tr key={rx.id}>
                      <td className="mono">
                        <div>{rx.rx_no}</div>
                        <div>{rx.patient_hn}</div>
                      </td>
                      <td>
                        <div>{rx.patient_name}</div>
                        <div style={{ color: "var(--muted)" }}>
                          {rx.visit_type} {rx.ward_code ? `(${rx.ward_code})` : ""} •{" "}
                          {rx.coverage_scheme}
                        </div>
                      </td>
                      <td>
                        {rx.items.map((item) => (
                          <div key={item.drug_id}>
                            {item.drug_name} x{item.quantity}
                            {item.allocated_lot_number && (
                              <span className="mono" style={{ color: "var(--muted)" }}>
                                {" "}
                                [{item.allocated_lot_number}]
                              </span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td>
                        {rx.safety_alerts.length === 0 ? (
                          <span className="badge badge-ok">ผ่าน</span>
                        ) : (
                          rx.safety_alerts.map((al, i) => (
                            <div
                              key={i}
                              className={`badge ${
                                al.severity === "critical" ? "badge-danger" : "badge-warn"
                              }`}
                            >
                              {al.message}
                            </div>
                          ))
                        )}
                      </td>
                      <td>
                        <span className="badge badge-neutral">{rx.status}</span>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {rx.status !== "administered" && (
                            <button
                              className="btn btn-primary"
                              onClick={() => void handleAdvanceRx(rx)}
                            >
                              เลื่อนขั้นตอน
                            </button>
                          )}
                          <button className="btn btn-outline" onClick={() => setPrintRx(rx)}>
                            <Printer size={14} /> ฉลากยา
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "transfers" && (
          <>
            <div className="card">
              <h3>สร้างใบเบิกยาระหว่างคลัง / หอผู้ป่วย (Internal Supply Chain)</h3>
              <div className="toolbar">
                <select
                  value={transferForm.drug_id}
                  onChange={(e) => setTransferForm({ ...transferForm, drug_id: e.target.value })}
                >
                  {drugs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.generic_name} {d.strength}
                    </option>
                  ))}
                </select>
                <input
                  value={transferForm.from_location}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, from_location: e.target.value })
                  }
                  placeholder="จากคลัง"
                />
                <input
                  value={transferForm.to_location}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, to_location: e.target.value })
                  }
                  placeholder="ไปยัง Ward"
                />
                <input
                  type="number"
                  min={1}
                  value={transferForm.quantity}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, quantity: Number(e.target.value) || 1 })
                  }
                  style={{ width: 90 }}
                />
                <button className="btn btn-primary" onClick={() => void handleCreateTransfer()}>
                  ส่งใบเบิกยา
                </button>
              </div>
            </div>

            <div className="card">
              <h3>สถานะใบเบิก-โอนยาทั้งหมด</h3>
              <table>
                <thead>
                  <tr>
                    <th>เลขที่ใบเบิก</th>
                    <th>ยา</th>
                    <th>เส้นทาง</th>
                    <th>จำนวน / Lot (FEFO)</th>
                    <th>สถานะ</th>
                    <th>ดำเนินการ</th>
                  </tr>
                </thead>
                <tbody>
                  {transfers.map((tr) => (
                    <tr key={tr.id}>
                      <td className="mono">{tr.transfer_no}</td>
                      <td>{tr.drug_name}</td>
                      <td>
                        {tr.from_location} → {tr.to_location}
                      </td>
                      <td>
                        {tr.quantity}{" "}
                        {tr.lot_number && <span className="mono">({tr.lot_number})</span>}
                      </td>
                      <td>
                        <span className="badge badge-warn">{tr.status}</span>
                      </td>
                      <td>
                        {tr.status !== "received" && (
                          <button
                            className="btn btn-primary"
                            onClick={() => void handleAdvanceTransfer(tr.id)}
                          >
                            เลื่อนสถานะ
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "reports" && compliance && (
          <>
            <div className="card">
              <div className="toolbar">
                <h3 style={{ margin: 0, marginRight: "auto" }}>
                  รายงานยาเสพติด / วัตถุออกฤทธิ์ (อย. ย.ส.2 / ว.จ.2)
                </h3>
                <button
                  className="btn btn-outline"
                  onClick={() =>
                    exportCsv(
                      "gjsoftware_fda_controlled_drugs.csv",
                      ["Rx No", "HN", "ผู้ป่วย", "ชื่อยา", "กลุ่ม", "Lot", "จำนวน", "ผู้จ่าย", "Co-signer", "สถานะ"],
                      compliance.controlled_dispense_log.map((r) => [
                        r.rx_no,
                        r.patient_hn,
                        r.patient_name,
                        r.drug_name,
                        r.schedule,
                        r.lot_number ?? "",
                        r.quantity,
                        r.dispensed_by ?? "",
                        r.co_signer ?? "",
                        r.status,
                      ])
                    )
                  }
                >
                  <Download size={14} /> Export CSV (อย.)
                </button>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Rx No. / HN</th>
                    <th>ผู้ป่วย</th>
                    <th>ยา / Lot</th>
                    <th>จำนวน</th>
                    <th>ผู้จ่าย + Co-signer</th>
                    <th>สถานะ</th>
                  </tr>
                </thead>
                <tbody>
                  {compliance.controlled_dispense_log.map((r, i) => (
                    <tr key={`${r.rx_no}-${i}`}>
                      <td className="mono">
                        {r.rx_no} / {r.patient_hn}
                      </td>
                      <td>{r.patient_name}</td>
                      <td>
                        {r.drug_name} <span className="mono">{r.lot_number ?? ""}</span>
                      </td>
                      <td>{r.quantity}</td>
                      <td>
                        {r.dispensed_by ?? "-"} {r.co_signer ? `+ ${r.co_signer}` : ""}
                      </td>
                      <td>
                        <span className="badge badge-ok">{r.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card">
              <div className="toolbar">
                <h3 style={{ margin: 0, marginRight: "auto" }}>
                  ประมวลผลสั่งซื้ออัตโนมัติ (Min-Max Reorder PO) — มูลค่าคลังรวม ฿
                  {compliance.total_inventory_value_thb.toLocaleString()}
                </h3>
                <button
                  className="btn btn-outline"
                  onClick={() =>
                    exportCsv(
                      "gjsoftware_po_reorder.csv",
                      ["รหัส 24 หลัก", "ชื่อยา", "คงเหลือ", "Min", "Max", "แนะนำสั่งซื้อ", "งบประมาณ (บาท)"],
                      compliance.reorder_suggestions.map((r) => [
                        r.code_24,
                        r.drug_name,
                        r.on_hand,
                        r.min_stock,
                        r.max_stock,
                        r.suggested_order_qty,
                        r.estimated_cost_thb,
                      ])
                    )
                  }
                >
                  <Download size={14} /> Export CSV (PO)
                </button>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>รหัส 24 หลัก</th>
                    <th>ชื่อยา</th>
                    <th>คงเหลือ / Min–Max</th>
                    <th>จำนวนแนะนำสั่งซื้อ</th>
                    <th>มูลค่าประมาณการ</th>
                  </tr>
                </thead>
                <tbody>
                  {compliance.reorder_suggestions.map((r) => (
                    <tr key={r.drug_id}>
                      <td className="mono">{r.code_24}</td>
                      <td>{r.drug_name}</td>
                      <td>
                        <strong style={{ color: "var(--danger)" }}>{r.on_hand}</strong> /{" "}
                        {r.min_stock}–{r.max_stock}
                      </td>
                      <td>
                        <strong>{r.suggested_order_qty}</strong>
                      </td>
                      <td>฿{r.estimated_cost_thb.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "audit" && audit && (
          <div className="card">
            <h3>
              Immutable Audit Log (SHA-256 Hash Chain){" "}
              <span className={`badge ${audit.chain_valid ? "badge-ok" : "badge-danger"}`}>
                {audit.chain_valid ? "CHAIN VALID" : "BROKEN"}
              </span>
            </h3>
            <table>
              <thead>
                <tr>
                  <th>เวลา</th>
                  <th>ผู้ดำเนินการ / Co-signer</th>
                  <th>การกระทำ</th>
                  <th>รายละเอียด</th>
                  <th>Hash (ย่อ)</th>
                </tr>
              </thead>
              <tbody>
                {audit.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="mono">
                      {new Date(entry.timestamp).toLocaleString("th-TH")}
                    </td>
                    <td>
                      {entry.actor}
                      {entry.co_signer ? ` + ${entry.co_signer}` : ""}
                    </td>
                    <td>
                      <span className="badge badge-neutral">{entry.action}</span>
                    </td>
                    <td>{entry.details}</td>
                    <td className="mono">{entry.entry_hash.slice(0, 12)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "packages" && (
          <div className="pkg-grid">
            {packages.map((pkg) => (
              <div className="pkg-card" key={pkg.code}>
                <span className="badge badge-ok">{pkg.comparable_cw}</span>
                <h3 style={{ margin: "4px 0" }}>{pkg.name}</h3>
                <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                  {pkg.target_facility}
                </div>
                <div style={{ fontSize: "0.82rem", fontWeight: 600 }}>{pkg.pricing_note}</div>
                <ul>
                  {pkg.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {printRx && (
          <div className="modal-backdrop">
            <div className="label-sheet">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong>โรงพยาบาล GJSoftware — ฉลากยา</strong>
                <span className="mono">{printRx.rx_no}</span>
              </div>
              <div style={{ fontSize: "0.86rem", margin: "8px 0", borderBottom: "1px dashed #94a3b8", paddingBottom: 8 }}>
                <div>
                  <strong>ผู้ป่วย:</strong> {printRx.patient_name} ({printRx.patient_hn})
                </div>
                <div>
                  <strong>สิทธิ์:</strong> {printRx.coverage_scheme} | <strong>แผนก:</strong>{" "}
                  {printRx.visit_type} {printRx.ward_code ?? ""}
                </div>
              </div>
              {printRx.items.map((it) => (
                <div key={it.drug_id} style={{ marginBottom: 10 }}>
                  <div style={{ fontWeight: 700, fontSize: "1rem" }}>
                    {it.drug_name} — จำนวน {it.quantity}
                  </div>
                  <div style={{ fontSize: "0.9rem", marginTop: 2 }}>{it.dosage_instruction}</div>
                  <div className="mono" style={{ color: "var(--muted)", marginTop: 4 }}>
                    LOT: {it.allocated_lot_number ?? "รอจัด Lot"}
                  </div>
                  {it.requires_dual_signoff && (
                    <div className="badge badge-danger" style={{ marginTop: 4 }}>
                      ยาควบคุมพิเศษ / High-Alert Drug (HAD)
                    </div>
                  )}
                </div>
              ))}
              <svg width="100%" height="44" viewBox="0 0 280 44" style={{ marginTop: 4 }}>
                {Array.from({ length: 42 }).map((_, i) => (
                  <rect
                    key={i}
                    x={10 + i * 6.2}
                    y={2}
                    width={((printRx.rx_no.charCodeAt(i % printRx.rx_no.length) + i) % 3) + 1.5}
                    height={30}
                    fill="#0f172a"
                  />
                ))}
                <text x="140" y="42" textAnchor="middle" fontSize="10" fontFamily="monospace">
                  {printRx.rx_no} | {printRx.patient_hn}
                </text>
              </svg>
              <div className="toolbar no-print" style={{ marginTop: 14, marginBottom: 0 }}>
                <button className="btn btn-primary" onClick={() => window.print()}>
                  <Printer size={14} /> พิมพ์ฉลากยา
                </button>
                <button className="btn btn-outline" onClick={() => setPrintRx(null)}>
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
