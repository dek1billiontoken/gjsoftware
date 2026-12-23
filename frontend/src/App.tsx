import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  ClipboardCheck,
  LayoutDashboard,
  PackageCheck,
  Pill,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { api } from "./api";
import type {
  AuditLogResponse,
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
  | "audit"
  | "packages";

export default function App() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [drugs, setDrugs] = useState<DrugMaster[]>([]);
  const [lots, setLots] = useState<DrugLot[]>([]);
  const [transfers, setTransfers] = useState<WardTransfer[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [audit, setAudit] = useState<AuditLogResponse | null>(null);
  const [packages, setPackages] = useState<PackageTier[]>([]);

  const [recallQuery, setRecallQuery] = useState("AMOX-2026-B7");
  const [recallResult, setRecallResult] = useState<RecallReport | null>(null);

  const [transferForm, setTransferForm] = useState({
    from_location: "MAIN-PHARM",
    to_location: "WARD-MED-1",
    drug_id: "",
    quantity: 20,
    requested_by: "พว.อรุณี",
  });

  const loadAll = useCallback(async () => {
    try {
      setError(null);
      const [d, dr, l, t, p, a, pk] = await Promise.all([
        api.dashboard(),
        api.drugs(),
        api.lots(),
        api.transfers(),
        api.prescriptions(),
        api.auditLogs(),
        api.packages(),
      ]);
      setDashboard(d);
      setDrugs(dr);
      setLots(l);
      setTransfers(t);
      setPrescriptions(p);
      setAudit(a);
      setPackages(pk);
      setTransferForm((prev) =>
        prev.drug_id || dr.length === 0 ? prev : { ...prev, drug_id: dr[0].id }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "เชื่อมต่อ API ไม่สำเร็จ");
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const drugNameById = (id: string) => {
    const found = drugs.find((d) => d.id === id);
    return found ? `${found.generic_name} ${found.strength}` : id;
  };

  const handleRecallSearch = async () => {
    if (!recallQuery.trim()) return;
    try {
      setError(null);
      const res = await api.recallTrace(recallQuery.trim());
      setRecallResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ค้นหา Recall ไม่สำเร็จ");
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
      await api.advanceTransfer(id, "ภก.วิชัย");
      setNotice("อัปเดตสถานะใบเบิกยาและ FEFO เรียบร้อยแล้ว");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "อัปเดตสถานะไม่สำเร็จ");
    }
  };

  const handleAdvanceRx = async (rx: Prescription) => {
    try {
      setError(null);
      const needsDual =
        rx.status === "packed" &&
        rx.items.some((item) => item.requires_dual_signoff);
      const coSigner = needsDual ? "ภญ.นภาพร" : undefined;
      await api.advancePrescription(rx.id, "ภก.กิตติศักดิ์", coSigner);
      setNotice(`อัปเดตใบสั่งยา ${rx.rx_no} สำเร็จ`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "อัปเดตใบสั่งยาไม่สำเร็จ");
    }
  };

  const navItems: Array<{ id: Tab; label: string; icon: JSX.Element }> = [
    { id: "dashboard", label: "ภาพรวมคลังยา", icon: <LayoutDashboard size={18} /> },
    { id: "drugs", label: "Hospital Drug Master", icon: <Pill size={18} /> },
    { id: "lots", label: "Lot / FEFO & Recall", icon: <Search size={18} /> },
    { id: "dispensing", label: "จ่ายยา OPD / IPD", icon: <ClipboardCheck size={18} /> },
    { id: "transfers", label: "เบิก-โอนยา Ward", icon: <ArrowLeftRight size={18} /> },
    { id: "audit", label: "Audit Hash Chain", icon: <ShieldCheck size={18} /> },
    { id: "packages", label: "แพ็กเกจ GJSoftware", icon: <PackageCheck size={18} /> },
  ];

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <h1>
            <Activity size={20} color="#2dd4bf" /> GJSoftware
          </h1>
          <p>Hospital Pharmacy & Drug Tracking</p>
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
      </aside>

      <main className="main">
        <div className="page-header">
          <div>
            <h2>{navItems.find((n) => n.id === tab)?.label}</h2>
            <p>ระบบติดตามยาแบบ Closed-Loop สำหรับโรงพยาบาล (Rust + React)</p>
          </div>
          <button className="btn btn-outline" onClick={() => void loadAll()}>
            <RefreshCw size={15} /> รีเฟรชข้อมูล
          </button>
        </div>

        {error && <div className="alert-box alert-error">{error}</div>}
        {notice && <div className="alert-box alert-ok">{notice}</div>}

        {tab === "dashboard" && dashboard && (
          <>
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">รายการยาทั้งหมด</div>
                <div className="kpi-value">{dashboard.total_drugs}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">สต็อกคงเหลือรวม (หน่วย)</div>
                <div className="kpi-value">
                  {dashboard.total_stock_units.toLocaleString()}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Lot ใกล้หมดอายุ ≤ 30 วัน</div>
                <div className="kpi-value" style={{ color: "var(--danger)" }}>
                  {dashboard.near_expiry_30d}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">ใบสั่งยารอดำเนินการ</div>
                <div className="kpi-value">{dashboard.pending_prescriptions}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">ใบเบิกยาระหว่างทาง</div>
                <div className="kpi-value">{dashboard.active_transfers}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Audit Hash Chain</div>
                <div className="kpi-value" style={{ fontSize: "1.1rem" }}>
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
                    <th>ตำแหน่งคลัง</th>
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
          <div className="card">
            <h3>Hospital Drug Master (รหัส 24 หลัก / TMT / NLEM)</h3>
            <table>
              <thead>
                <tr>
                  <th>รหัส TMT / 24 หลัก</th>
                  <th>Generic / Brand</th>
                  <th>รูปแบบ / ความแรง</th>
                  <th>หน่วยย่อย → ใหญ่</th>
                  <th>แท็กความปลอดภัย</th>
                  <th>สิทธิ์เบิกจ่าย</th>
                </tr>
              </thead>
              <tbody>
                {drugs.map((d) => (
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
                      {d.base_unit} / {d.pack_unit}
                    </td>
                    <td>
                      {d.is_had && <span className="badge badge-danger">HAD</span>}
                      {d.is_lasa && <span className="badge badge-warn">LASA</span>}
                      {d.is_cold_chain && (
                        <span className="badge badge-neutral">Cold Chain</span>
                      )}
                      {d.controlled_schedule !== "none" && (
                        <span className="badge badge-danger">
                          {d.controlled_schedule === "narcotic_ys2" ? "ย.ส.2" : "ว.จ.2"}
                        </span>
                      )}
                      <span className="badge badge-ok">บัญชี {d.nlem_category}</span>
                    </td>
                    <td>{d.reimbursement_schemes.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "lots" && (
          <>
            <div className="card">
              <h3>Drug Recall Traceability (ค้นหาจากเลข Lot)</h3>
              <div className="toolbar">
                <input
                  value={recallQuery}
                  onChange={(e) => setRecallQuery(e.target.value)}
                  placeholder="ระบุเลข Lot เช่น AMOX-2026-B7"
                  style={{ minWidth: 260 }}
                />
                <button
                  className="btn btn-primary"
                  onClick={() => void handleRecallSearch()}
                >
                  <Search size={15} /> ตรวจสอบย้อนกลับ
                </button>
              </div>
              {recallResult && (
                <div>
                  <p>
                    พบคงเหลือในคลัง <strong>{recallResult.total_remaining_units}</strong> หน่วย |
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
              <h3>รายการ Lot ทั้งหมด (เรียงตามวันหมดอายุ — FEFO)</h3>
              <table>
                <thead>
                  <tr>
                    <th>ยา</th>
                    <th>Lot No.</th>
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
                      <td className="mono">{l.lot_number}</td>
                      <td>{l.location_code}</td>
                      <td>{l.vendor}</td>
                      <td>{l.expiry_date}</td>
                      <td>{l.qty_on_hand}</td>
                      <td>
                        <span
                          className={`badge ${
                            l.status === "active" ? "badge-ok" : "badge-neutral"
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
                      {rx.status !== "administered" && (
                        <button
                          className="btn btn-primary"
                          onClick={() => void handleAdvanceRx(rx)}
                        >
                          เลื่อนขั้นตอน
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "transfers" && (
          <>
            <div className="card">
              <h3>สร้างใบเบิกยาระหว่างคลัง / หอผู้ป่วย (Internal Supply Chain)</h3>
              <div className="toolbar">
                <select
                  value={transferForm.drug_id}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, drug_id: e.target.value })
                  }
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
                    setTransferForm({
                      ...transferForm,
                      quantity: Number(e.target.value) || 1,
                    })
                  }
                  style={{ width: 90 }}
                />
                <button
                  className="btn btn-primary"
                  onClick={() => void handleCreateTransfer()}
                >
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
                        {tr.lot_number ? (
                          <span className="mono">({tr.lot_number})</span>
                        ) : (
                          ""
                        )}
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

        {tab === "audit" && audit && (
          <div className="card">
            <h3>
              Immutable Audit Log (SHA-256 Hash Chain){" "}
              <span
                className={`badge ${audit.chain_valid ? "badge-ok" : "badge-danger"}`}
              >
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
                <div style={{ fontSize: "0.82rem", fontWeight: 600 }}>
                  {pkg.pricing_note}
                </div>
                <ul>
                  {pkg.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
