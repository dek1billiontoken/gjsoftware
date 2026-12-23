import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  CheckCircle2,
  Home,
  LogOut,
  Package,
  QrCode,
  RefreshCw,
  Syringe,
} from "lucide-react";
import { getApiBase, getToken, mobileApi, setApiBase, setToken } from "./api";
import { CameraScanner } from "./components/CameraScanner";
import type {
  AuthUser,
  BarcodeLookupResult,
  DashboardSummary,
  DrugLot,
  DrugMaster,
  Prescription,
  WardTransfer,
} from "./types";

type MobileTab = "home" | "scan" | "bcma" | "transfers" | "stock";

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [serverUrl, setServerUrl] = useState(getApiBase());
  const [username, setUsername] = useState("nurse1");
  const [password, setPassword] = useState("nurse123");

  const [tab, setTab] = useState<MobileTab>("home");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [drugs, setDrugs] = useState<DrugMaster[]>([]);
  const [lots, setLots] = useState<DrugLot[]>([]);
  const [transfers, setTransfers] = useState<WardTransfer[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);

  const [scanResult, setScanResult] = useState<BarcodeLookupResult | null>(null);
  const [stockSearch, setStockSearch] = useState("");
  const [rightsChecked, setRightsChecked] = useState<Record<string, boolean[]>>({});

  const [reqDrugId, setReqDrugId] = useState("");
  const [reqQty, setReqQty] = useState(20);
  const [reqWard, setReqWard] = useState("WARD-ICU");

  const loadAll = useCallback(async () => {
    try {
      setError(null);
      const [d, dr, l, t, p] = await Promise.all([
        mobileApi.dashboard(),
        mobileApi.drugs(),
        mobileApi.lots(),
        mobileApi.transfers(),
        mobileApi.prescriptions(),
      ]);
      setDashboard(d);
      setDrugs(dr);
      setLots(l);
      setTransfers(t);
      setPrescriptions(p);
      if (dr.length > 0) {
        setReqDrugId((prev) => prev || dr[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
  }, []);

  useEffect(() => {
    const boot = async () => {
      if (getToken()) {
        try {
          setUser(await mobileApi.me());
        } catch {
          setToken(null);
        }
      }
      setChecked(true);
    };
    void boot();
  }, []);

  useEffect(() => {
    if (user) void loadAll();
  }, [user, loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      setApiBase(serverUrl);
      const res = await mobileApi.login(username, password);
      setToken(res.token);
      setUser(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เข้าสู่ระบบไม่สำเร็จ");
    }
  };

  const handleScan = useCallback(async (code: string) => {
    try {
      setError(null);
      const res = await mobileApi.scanBarcode(code);
      setScanResult(res);
      setNotice(`พบข้อมูล: ${res.drug.generic_name} ${res.drug.strength}`);
    } catch (err) {
      setScanResult(null);
      setError(err instanceof Error ? err.message : "ไม่พบบาร์โค้ดนี้ในระบบ");
    }
  }, []);

  const toggleRight = (rxId: string, index: number) => {
    setRightsChecked((prev) => {
      const current = prev[rxId] ?? [false, false, false, false, false];
      const next = [...current];
      next[index] = !next[index];
      return { ...prev, [rxId]: next };
    });
  };

  const handleAdminister = async (rx: Prescription) => {
    const checks = rightsChecked[rx.id] ?? [false, false, false, false, false];
    if (!checks.every(Boolean)) {
      setError("กรุณาตรวจสอบ 5 Rights ให้ครบทั้ง 5 ข้อก่อนยืนยันให้ยาผู้ป่วย");
      return;
    }
    try {
      setError(null);
      await mobileApi.advancePrescription(rx.id);
      setNotice(`บันทึกการให้ยา ${rx.rx_no} (${rx.patient_hn}) เรียบร้อยแล้ว`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกการให้ยาไม่สำเร็จ");
    }
  };

  const handleAdvanceTransfer = async (id: string) => {
    try {
      setError(null);
      await mobileApi.advanceTransfer(id);
      setNotice("อัปเดตสถานะใบเบิกยาเรียบร้อยแล้ว");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "อัปเดตใบเบิกไม่สำเร็จ");
    }
  };

  const handleCreateWardRequest = async () => {
    try {
      setError(null);
      await mobileApi.createTransfer({
        from_location: "MAIN-PHARM",
        to_location: reqWard,
        drug_id: reqDrugId,
        quantity: reqQty,
      });
      setNotice(`ส่งคำขอเบิกยาไปยัง MAIN-PHARM สำหรับ ${reqWard} แล้ว`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ส่งใบเบิกยาไม่สำเร็จ");
    }
  };

  if (!checked) return null;

  if (!user) {
    const quickRoles = [
      { label: "พยาบาล (BCMA)", u: "nurse1", p: "nurse123" },
      { label: "เภสัชกร", u: "pharm1", p: "pharm123" },
      { label: "คลังยา", u: "store1", p: "store123" },
    ];
    return (
      <div className="m-shell" style={{ justifyContent: "center", padding: 18 }}>
        <form className="m-card" onSubmit={(e) => void handleLogin(e)}>
          <h2 style={{ margin: "0 0 4px", display: "flex", alignItems: "center", gap: 8 }}>
            <Activity size={22} color="#0d9488" /> GJSoftware Mobile
          </h2>
          <p style={{ margin: "0 0 14px", color: "var(--muted)", fontSize: "0.86rem" }}>
            แอปมือถือสำหรับพยาบาลหอผู้ป่วย (BCMA), สแกนบาร์โค้ดยา และเช็คสต็อก
          </p>
          {error && <div className="m-alert m-alert-err">{error}</div>}
          <div style={{ display: "grid", gap: 10 }}>
            <input
              className="m-input"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="API URL (เช่น /api หรือ http://192.168.1.50:8080/api)"
            />
            <input
              className="m-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              required
            />
            <input
              className="m-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              required
            />
            <button className="m-btn m-btn-primary">เข้าสู่ระบบ</button>
          </div>
          <div style={{ marginTop: 14, display: "flex", gap: 6, flexWrap: "wrap" }}>
            {quickRoles.map((r) => (
              <button
                key={r.u}
                type="button"
                className="m-btn m-btn-outline"
                style={{ flex: 1, minHeight: 38, fontSize: "0.78rem" }}
                onClick={() => {
                  setUsername(r.u);
                  setPassword(r.p);
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
        </form>
      </div>
    );
  }

  const bcmaQueue = prescriptions.filter((p) => p.status === "dispensed");
  const fiveRightsLabels = ["ถูกคน (HN)", "ถูกยา", "ถูกขนาด", "ถูกวิธี", "ถูกเวลา"];

  const stockRows = drugs
    .map((d) => ({
      drug: d,
      onHand: lots
        .filter((l) => l.drug_id === d.id && l.status === "active")
        .reduce((acc, l) => acc + l.qty_on_hand, 0),
    }))
    .filter(({ drug }) => {
      const q = stockSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        drug.generic_name.toLowerCase().includes(q) ||
        drug.brand_name.toLowerCase().includes(q) ||
        drug.tmt_code.toLowerCase().includes(q)
      );
    });

  return (
    <div className="m-shell">
      <header className="m-topbar">
        <div>
          <h1>
            <Activity size={18} color="#2dd4bf" /> GJSoftware Mobile
          </h1>
          <small>
            {user.full_name} • {user.department}
          </small>
        </div>
        <div className="m-row">
          <button
            className="m-btn m-btn-outline"
            style={{ minHeight: 34, padding: "6px 10px" }}
            onClick={() => void loadAll()}
            aria-label="Refresh"
          >
            <RefreshCw size={15} />
          </button>
          <button
            className="m-btn m-btn-outline"
            style={{ minHeight: 34, padding: "6px 10px" }}
            onClick={() => {
              setToken(null);
              setUser(null);
            }}
            aria-label="Logout"
          >
            <LogOut size={15} />
          </button>
        </div>
      </header>

      <main className="m-content">
        {error && <div className="m-alert m-alert-err">{error}</div>}
        {notice && <div className="m-alert m-alert-ok">{notice}</div>}

        {tab === "home" && dashboard && (
          <>
            <div className="m-kpi-grid">
              <div className="m-kpi">
                <span>รอให้ยาข้างเตียง (BCMA)</span>
                <strong style={{ color: "var(--accent)" }}>{bcmaQueue.length}</strong>
              </div>
              <div className="m-kpi">
                <span>ใกล้หมดอายุ ≤ 30 วัน</span>
                <strong style={{ color: "var(--danger)" }}>{dashboard.near_expiry_30d}</strong>
              </div>
              <div className="m-kpi">
                <span>ใบเบิกยาระหว่างทาง</span>
                <strong>{dashboard.active_transfers}</strong>
              </div>
              <div className="m-kpi">
                <span>ยาต่ำกว่า Min-Stock</span>
                <strong style={{ color: "var(--warn)" }}>{dashboard.low_stock_drugs}</strong>
              </div>
            </div>

            <div className="m-card">
              <h3>แจ้งเตือน Lot ใกล้หมดอายุ (FEFO)</h3>
              {dashboard.near_expiry_lots.map((lot) => (
                <div
                  key={lot.lot_id}
                  style={{
                    padding: "10px 0",
                    borderBottom: "1px solid var(--border)",
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{lot.drug_name}</div>
                    <div className="mono" style={{ color: "var(--muted)" }}>
                      {lot.lot_number} • {lot.location_code}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <span
                      className={`m-badge ${
                        lot.days_until_expiry <= 30 ? "b-danger" : "b-warn"
                      }`}
                    >
                      {lot.days_until_expiry} วัน
                    </span>
                    <div style={{ fontSize: "0.8rem", marginTop: 2 }}>{lot.qty_on_hand} หน่วย</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === "scan" && (
          <>
            <CameraScanner onDetected={(code) => void handleScan(code)} />
            {scanResult && (
              <div className="m-card" style={{ borderColor: "var(--accent)" }}>
                <h3>
                  {scanResult.drug.generic_name} {scanResult.drug.strength}
                </h3>
                <div style={{ marginBottom: 8 }}>
                  {scanResult.drug.is_had && <span className="m-badge b-danger">HAD</span>}
                  {scanResult.drug.is_lasa && <span className="m-badge b-warn">LASA</span>}
                  {scanResult.drug.is_cold_chain && (
                    <span className="m-badge b-neutral">Cold Chain</span>
                  )}
                  {scanResult.drug.controlled_schedule !== "none" && (
                    <span className="m-badge b-danger">ยาควบคุมพิเศษ</span>
                  )}
                </div>
                <div style={{ fontSize: "0.86rem", color: "var(--muted)" }}>
                  TMT: <span className="mono">{scanResult.drug.tmt_code}</span> • คงเหลือรวม{" "}
                  <strong>{scanResult.total_on_hand}</strong> {scanResult.drug.base_unit}
                </div>
                {scanResult.active_lots.map((l) => (
                  <div
                    key={l.id}
                    style={{
                      marginTop: 8,
                      padding: 10,
                      borderRadius: 10,
                      background: "#f8fafc",
                      display: "flex",
                      justifyContent: "space-between",
                    }}
                  >
                    <div>
                      <div className="mono">{l.lot_number}</div>
                      <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                        {l.location_code} • EXP {l.expiry_date}
                      </div>
                    </div>
                    <strong>{l.qty_on_hand}</strong>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "bcma" && (
          <>
            <div className="m-card">
              <h3>คิวให้ยาข้างเตียง (BCMA — 5 Rights Verification)</h3>
              {bcmaQueue.length === 0 ? (
                <p style={{ color: "var(--muted)", margin: 0 }}>
                  ไม่มีใบสั่งยาที่รอให้ยาผู้ป่วยในขณะนี้
                </p>
              ) : (
                bcmaQueue.map((rx) => {
                  const checks = rightsChecked[rx.id] ?? [false, false, false, false, false];
                  return (
                    <div
                      key={rx.id}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        border: "1px solid var(--border)",
                        marginBottom: 10,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <strong>
                          {rx.patient_name} ({rx.patient_hn})
                        </strong>
                        <span className="m-badge b-neutral">
                          {rx.ward_code ?? rx.visit_type}
                        </span>
                      </div>
                      <div className="mono" style={{ color: "var(--muted)", marginTop: 2 }}>
                        {rx.rx_no}
                      </div>
                      {rx.items.map((it) => (
                        <div key={it.drug_id} style={{ marginTop: 8 }}>
                          <strong>
                            {it.drug_name} x{it.quantity}
                          </strong>
                          <div style={{ fontSize: "0.84rem" }}>{it.dosage_instruction}</div>
                          {it.allocated_lot_number && (
                            <div className="mono" style={{ color: "var(--muted)" }}>
                              LOT: {it.allocated_lot_number}
                            </div>
                          )}
                        </div>
                      ))}
                      <div className="rights-grid">
                        {fiveRightsLabels.map((lbl, idx) => (
                          <label key={lbl} className="rights-item">
                            <input
                              type="checkbox"
                              checked={checks[idx]}
                              onChange={() => toggleRight(rx.id, idx)}
                            />
                            <span>{lbl}</span>
                          </label>
                        ))}
                      </div>
                      <button
                        className="m-btn m-btn-primary"
                        style={{ width: "100%" }}
                        onClick={() => void handleAdminister(rx)}
                      >
                        <CheckCircle2 size={16} /> ยืนยันให้ยาผู้ป่วย (Administered)
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {tab === "transfers" && (
          <>
            <div className="m-card">
              <h3>เบิกยาด่วนจากคลังใหญ่ (Ward Requisition)</h3>
              <div style={{ display: "grid", gap: 8 }}>
                <select
                  className="m-select"
                  value={reqDrugId}
                  onChange={(e) => setReqDrugId(e.target.value)}
                >
                  {drugs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.generic_name} {d.strength}
                    </option>
                  ))}
                </select>
                <div className="m-row">
                  <input
                    className="m-input"
                    value={reqWard}
                    onChange={(e) => setReqWard(e.target.value)}
                    placeholder="Ward ปลายทาง"
                  />
                  <input
                    className="m-input"
                    type="number"
                    min={1}
                    value={reqQty}
                    onChange={(e) => setReqQty(Number(e.target.value) || 1)}
                    style={{ width: 96 }}
                  />
                </div>
                <button
                  className="m-btn m-btn-primary"
                  onClick={() => void handleCreateWardRequest()}
                >
                  ส่งใบเบิกยา
                </button>
              </div>
            </div>

            {transfers.map((tr) => (
              <div className="m-card" key={tr.id}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <strong>{tr.drug_name}</strong>
                  <span className="m-badge b-warn">{tr.status}</span>
                </div>
                <div style={{ fontSize: "0.84rem", color: "var(--muted)", marginTop: 4 }}>
                  {tr.from_location} → {tr.to_location} • จำนวน {tr.quantity}
                  {tr.lot_number ? ` (Lot ${tr.lot_number})` : ""}
                </div>
                {tr.status !== "received" && (
                  <button
                    className="m-btn m-btn-outline"
                    style={{ width: "100%", marginTop: 10 }}
                    onClick={() => void handleAdvanceTransfer(tr.id)}
                  >
                    อัปเดตสถานะถัดไป
                  </button>
                )}
              </div>
            ))}
          </>
        )}

        {tab === "stock" && (
          <>
            <div className="m-card">
              <input
                className="m-input"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="ค้นหายาในคลัง (ชื่อสามัญ / ชื่อการค้า / TMT)"
              />
            </div>
            {stockRows.map(({ drug, onHand }) => (
              <div className="m-card" key={drug.id}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <div>
                    <strong>
                      {drug.generic_name} {drug.strength}
                    </strong>
                    <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                      {drug.brand_name} • {drug.tmt_code}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <strong
                      style={{
                        color: onHand < drug.min_stock ? "var(--danger)" : "var(--ok)",
                        fontSize: "1.1rem",
                      }}
                    >
                      {onHand}
                    </strong>
                    <div style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                      {drug.base_unit} (Min {drug.min_stock})
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </>
        )}
      </main>

      <nav className="m-bottom-nav">
        <button
          className={`m-tab ${tab === "home" ? "active" : ""}`}
          onClick={() => setTab("home")}
        >
          <Home size={20} />
          <span>หน้าหลัก</span>
        </button>
        <button
          className={`m-tab ${tab === "scan" ? "active" : ""}`}
          onClick={() => setTab("scan")}
        >
          <QrCode size={20} />
          <span>สแกน</span>
        </button>
        <button
          className={`m-tab ${tab === "bcma" ? "active" : ""}`}
          onClick={() => setTab("bcma")}
        >
          <Syringe size={20} />
          <span>BCMA</span>
        </button>
        <button
          className={`m-tab ${tab === "transfers" ? "active" : ""}`}
          onClick={() => setTab("transfers")}
        >
          <ArrowLeftRight size={20} />
          <span>รับ-เบิก</span>
        </button>
        <button
          className={`m-tab ${tab === "stock" ? "active" : ""}`}
          onClick={() => setTab("stock")}
        >
          <Package size={20} />
          <span>สต็อก</span>
        </button>
      </nav>
    </div>
  );
}
