import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  HeartPulse,
  LayoutDashboard,
  LocateFixed,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  PackageCheck,
  Pill,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api, getStoredToken, setStoredToken } from "./api";
import { DrugMapView } from "./components/DrugMapView";
import { LocationPickerMap } from "./components/LocationPickerMap";
import { PatientAppAuth } from "./components/PatientAppAuth";
import { PatientLocationCard } from "./components/PatientLocationCard";
import type {
  AuditLogResponse,
  AuthUser,
  BarcodeLookupResult,
  ComplianceReport,
  ControlledSchedule,
  DashboardSummary,
  DlpStatusSummary,
  DrugLot,
  DrugMaster,
  PackageTier,
  PatientPortalView,
  PatientRegistryEntry,
  Prescription,
  RecallReport,
  RxStatus,
  TransferStatus,
  UserRole,
  WardTransfer,
} from "./types";

type Tab =
  | "workbench"
  | "dashboard"
  | "map"
  | "dispensing"
  | "patients"
  | "register"
  | "transfers"
  | "drugs"
  | "lots"
  | "reports"
  | "audit"
  | "packages";

type DrawerKind = null | "new-rx" | "new-drug" | "new-lot" | "new-transfer";

const RX_STEPS: Array<{ key: RxStatus; label: string; nextAction: string }> = [
  { key: "ordered", label: "สั่งยา", nextAction: "ยืนยันตรวจใบสั่งยา" },
  { key: "verified", label: "ตรวจแล้ว", nextAction: "จัดยาเสร็จสิ้น" },
  { key: "packed", label: "จัดยาแล้ว", nextAction: "จ่ายยา + ตัด FEFO" },
  { key: "dispensed", label: "จ่ายแล้ว", nextAction: "บันทึกให้ยาผู้ป่วย" },
  { key: "administered", label: "ให้ยาแล้ว", nextAction: "" },
];

const TRF_STEPS: Array<{ key: TransferStatus; label: string; nextAction: string }> = [
  { key: "requested", label: "ขอเบิก", nextAction: "อนุมัติใบเบิก" },
  { key: "approved", label: "อนุมัติแล้ว", nextAction: "จัดยาตาม FEFO" },
  { key: "picking", label: "จัดยาแล้ว", nextAction: "ส่งออกไปยัง Ward" },
  { key: "in_transit", label: "กำลังส่ง", nextAction: "ยืนยันรับยาเข้า Ward" },
  { key: "received", label: "รับแล้ว", nextAction: "" },
];

function exportCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  watermark?: string
) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    ...(watermark ? [watermark] : []),
    headers.map(esc).join(","),
    ...rows.map((r) => r.map(esc).join(",")),
  ];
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
  const [loginMode, setLoginMode] = useState<"staff" | "patient">("staff");
  const [patientRegWide, setPatientRegWide] = useState(false);
  const [portalHn, setPortalHn] = useState("HN6901042");
  const [portalName, setPortalName] = useState("นายสมชาย วัฒนากูล");
  const [patientPortal, setPatientPortal] = useState<PatientPortalView | null>(null);

  const [tab, setTab] = useState<Tab>("dashboard");
  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [drugs, setDrugs] = useState<DrugMaster[]>([]);
  const [lots, setLots] = useState<DrugLot[]>([]);
  const [transfers, setTransfers] = useState<WardTransfer[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [patients, setPatients] = useState<PatientRegistryEntry[]>([]);
  const [patientFilter, setPatientFilter] = useState("");
  const [patientTag, setPatientTag] = useState<"all" | "allergy" | "ctrl" | "UC" | "SSS" | "OFC">("all");
  const [selectedPatient, setSelectedPatient] = useState<PatientRegistryEntry | null>(null);
  const [staffUsers, setStaffUsers] = useState<AuthUser[]>([]);
  const [regSubTab, setRegSubTab] = useState<"patient" | "staff">("patient");
  const [patientForm, setPatientForm] = useState({
    patient_hn: "",
    patient_name: "",
    phone: "",
    date_of_birth: "",
    coverage_scheme: "UC",
    allergies: "",
    chronic_conditions: "",
    address: "",
    latitude: "",
    longitude: "",
    pdpa_consent: true,
    location_consent: true,
  });
  const [staffForm, setStaffForm] = useState({
    username: "",
    password: "",
    full_name: "",
    role: "doctor" as UserRole,
    department: "อายุรกรรม",
  });
  const [compliance, setCompliance] = useState<ComplianceReport | null>(null);
  const [audit, setAudit] = useState<AuditLogResponse | null>(null);
  const [dlpStatus, setDlpStatus] = useState<DlpStatusSummary | null>(null);
  const [packages, setPackages] = useState<PackageTier[]>([]);

  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const [scanCode, setScanCode] = useState("");
  const [scanResult, setScanResult] = useState<BarcodeLookupResult | null>(null);

  const [drugFilter, setDrugFilter] = useState("");
  const [drugTag, setDrugTag] = useState<"all" | "had" | "lasa" | "cold" | "ctrl">("all");
  const [rxFilter, setRxFilter] = useState<"all" | "active" | "done">("all");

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
  const [recallReason, setRecallReason] = useState("แจ้งเตือนคุณภาพ Lot จาก อย.");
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

  const showToast = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Keyboard shortcut `/` focuses Barcode Scanner
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        scanInputRef.current?.focus();
      }
      if (e.key === "Escape") {
        setDrawer(null);
        setPrintRx(null);
        setSelectedPatient(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [d, dr, l, t, p, pts, rep, a, dlp, pk] = await Promise.all([
        api.dashboard(),
        api.drugs(),
        api.lots(),
        api.transfers(),
        api.prescriptions(),
        api.patients(),
        api.complianceReport(),
        api.auditLogs(),
        api.dlpStatus(),
        api.packages(),
      ]);
      setDashboard(d);
      setDrugs(dr);
      setLots(l);
      setTransfers(t);
      setPrescriptions(p);
      setPatients(pts);
      setCompliance(rep);
      setAudit(a);
      setDlpStatus(dlp);
      setPackages(pk);
      try {
        setStaffUsers(await api.users());
      } catch {
        setStaffUsers([]);
      }
      if (dr.length > 0) {
        setGrnForm((prev) => (prev.drug_id ? prev : { ...prev, drug_id: dr[0].id }));
        setRxForm((prev) => (prev.drug_id ? prev : { ...prev, drug_id: dr[0].id }));
        setTransferForm((prev) => (prev.drug_id ? prev : { ...prev, drug_id: dr[0].id }));
      }
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    }
  }, [showToast]);

  useEffect(() => {
    const init = async () => {
      if (getStoredToken()) {
        try {
          setUser(await api.me());
        } catch {
          setStoredToken(null);
        }
      }
      setAuthChecked(true);
    };
    void init();
  }, []);

  useEffect(() => {
    if (user) void loadAll();
  }, [user, loadAll]);

  const handleGeocodePatientAddress = async () => {
    const q = patientForm.address.trim();
    if (!q) {
      showToast("err", "กรุณากรอกที่อยู่ก่อนค้นหาพิกัด");
      return;
    }
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
      );
      const data = (await res.json()) as Array<{ lat: string; lon: string }>;
      if (!data.length) {
        showToast("err", "ไม่พบพิกัดจากที่อยู่นี้ — สามารถกรอกละติจูด/ลองจิจูด หรือปักหมุดตัวอย่างได้");
        return;
      }
      setPatientForm((prev) => ({
        ...prev,
        latitude: Number(data[0].lat).toFixed(6),
        longitude: Number(data[0].lon).toFixed(6),
        location_consent: true,
        pdpa_consent: true,
      }));
      showToast("ok", "ค้นหาพิกัดจากที่อยู่สำเร็จแล้ว");
    } catch {
      showToast("err", "เชื่อมต่อบริการค้นหาพิกัดไม่สำเร็จ");
    }
  };

  const handleSavePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const latNum = patientForm.latitude.trim() ? Number(patientForm.latitude.trim()) : null;
      const lngNum = patientForm.longitude.trim() ? Number(patientForm.longitude.trim()) : null;
      const saved = await api.upsertPatient({
        patient_hn: patientForm.patient_hn,
        patient_name: patientForm.patient_name,
        phone: patientForm.phone,
        date_of_birth: patientForm.date_of_birth,
        coverage_scheme: patientForm.coverage_scheme,
        allergies: patientForm.allergies
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        chronic_conditions: patientForm.chronic_conditions
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        address: patientForm.address.trim(),
        latitude: latNum !== null && !Number.isNaN(latNum) ? latNum : null,
        longitude: lngNum !== null && !Number.isNaN(lngNum) ? lngNum : null,
        pdpa_consent: patientForm.pdpa_consent,
        location_consent: patientForm.location_consent,
      });
      showToast("ok", `บันทึกข้อมูลผู้ป่วย ${saved.patient_hn} (${saved.patient_name}) เรียบร้อยแล้ว`);
      setPatientForm({
        patient_hn: "",
        patient_name: "",
        phone: "",
        date_of_birth: "",
        coverage_scheme: "UC",
        allergies: "",
        chronic_conditions: "",
        address: "",
        latitude: "",
        longitude: "",
        pdpa_consent: true,
        location_consent: true,
      });
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "บันทึกข้อมูลผู้ป่วยไม่สำเร็จ");
    }
  };

  const handleDeletePatient = async (hn: string) => {
    try {
      await api.deletePatient(hn);
      showToast("ok", `ลบข้อมูลผู้ป่วย ${hn} แล้ว`);
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "ไม่สามารถลบข้อมูลผู้ป่วยได้");
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.createUser(staffForm);
      showToast("ok", `ลงทะเบียนบุคลากร ${created.full_name} (${created.username}) เรียบร้อยแล้ว`);
      setStaffForm({
        username: "",
        password: "",
        full_name: "",
        role: "doctor",
        department: "อายุรกรรม",
      });
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "ลงทะเบียนบุคลากรไม่สำเร็จ");
    }
  };

  const handleDeleteStaff = async (u: AuthUser) => {
    try {
      await api.deleteUser(u.id);
      showToast("ok", `ลบบัญชีบุคลากร ${u.username} แล้ว`);
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "ไม่สามารถลบบัญชีบุคลากรได้");
    }
  };

  const lockSession = useCallback(
    (reason: string) => {
      setStoredToken(null);
      setUser(null);
      setDrawer(null);
      setPrintRx(null);
      setScanResult(null);
      setSelectedPatient(null);
      showToast("ok", reason);
    },
    [showToast]
  );

  // DLP: 15-minute idle auto-lock to prevent unattended workstation data leaks
  useEffect(() => {
    if (!user) return;
    const IDLE_MS = 15 * 60 * 1000;
    let timer = window.setTimeout(() => {
      lockSession("ล็อกหน้าจออัตโนมัติเนื่องจากไม่มีการใช้งานเกิน 15 นาที (DLP)");
    }, IDLE_MS);
    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        lockSession("ล็อกหน้าจออัตโนมัติเนื่องจากไม่มีการใช้งานเกิน 15 นาที (DLP)");
      }, IDLE_MS);
    };
    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "keydown",
      "mousedown",
      "touchstart",
    ];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [user, lockSession]);

  const handleExportCsv = async (
    dataset: string,
    filename: string,
    headers: string[],
    rows: Array<Array<string | number>>
  ) => {
    try {
      const res = await api.dlpExportAudit(dataset, rows.length);
      exportCsv(filename, headers, rows, res.watermark);
      showToast("ok", `ส่งออก ${filename} สำเร็จ (ฝังลายน้ำ DLP + บันทึก Audit Log แล้ว)`);
      void loadAll();
    } catch (err) {
      showToast(
        "err",
        err instanceof Error ? err.message : "ถูกบล็อกโดยระบบป้องกันข้อมูลรั่วไหล (DLP)"
      );
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.login(loginUser, loginPass);
      setStoredToken(res.token);
      setUser(res.user);
      if (res.user.role === "doctor") {
        setTab("workbench");
      }
      showToast("ok", `ยินดีต้อนรับ ${res.user.full_name}`);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
    }
  };

  const handlePatientPortalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const view = await api.patientPortalLookup(portalHn, portalName);
      setPatientPortal(view);
      showToast("ok", `ยินดีต้อนรับ ${view.patient_name}`);
    } catch (err) {
      showToast(
        "err",
        err instanceof Error ? err.message : "ไม่พบข้อมูลผู้ป่วย หรือชื่อ-HN ไม่ตรงกัน"
      );
    }
  };

  const drugNameById = (id: string) => {
    const found = drugs.find((d) => d.id === id);
    return found ? `${found.generic_name} ${found.strength}` : id;
  };

  const handleScan = async () => {
    if (!scanCode.trim()) return;
    try {
      setScanResult(await api.scanBarcode(scanCode.trim()));
    } catch (err) {
      setScanResult(null);
      showToast("err", err instanceof Error ? err.message : "ไม่พบข้อมูลบาร์โค้ดนี้");
    }
  };

  const handleCreateDrug = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createDrug({
        ...newDrug,
        reimbursement_schemes: ["UC", "SSS", "OFC"],
        barcodes: newDrug.barcode.trim() ? [newDrug.barcode.trim()] : [],
      });
      showToast("ok", `เพิ่มรายการยา ${newDrug.generic_name} เรียบร้อยแล้ว`);
      setDrawer(null);
      setNewDrug((p) => ({ ...p, code_24: "", tmt_code: "", generic_name: "", brand_name: "", barcode: "" }));
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "เพิ่มรายการยาไม่สำเร็จ");
    }
  };

  const handleReceiveLot = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.receiveLot(grnForm);
      showToast("ok", `รับยา Lot ${grnForm.lot_number} เข้าคลังแล้ว`);
      setDrawer(null);
      setGrnForm((p) => ({ ...p, lot_number: "", unit_barcode: "" }));
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "รับยาเข้าคลังไม่สำเร็จ");
    }
  };

  const handleCreateRx = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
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
      showToast("ok", `สร้างใบสั่งยาให้ ${rxForm.patient_hn} แล้ว`);
      setDrawer(null);
      setTab("dispensing");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "สร้างใบสั่งยาไม่สำเร็จ");
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createTransfer(transferForm);
      showToast("ok", `ส่งใบเบิกยาไปยัง ${transferForm.to_location} แล้ว`);
      setDrawer(null);
      setTab("transfers");
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "สร้างใบเบิกยาไม่สำเร็จ");
    }
  };

  const handleAdvanceRx = async (rx: Prescription) => {
    try {
      const needsDual =
        rx.status === "packed" && rx.items.some((item) => item.requires_dual_signoff);
      let coSigner: string | undefined;
      if (needsDual) {
        const input = window.prompt(
          "ยาควบคุมพิเศษ / HAD ต้องระบุชื่อผู้ร่วมลงนาม (Dual Sign-off) ที่ต่างจากผู้จ่าย:",
          user?.username === "pharm1" ? "ภญ.นภาพร (เภสัชกรคลินิก)" : "ภก.กิตติศักดิ์ (หัวหน้าเภสัชกร)"
        );
        if (!input) return;
        coSigner = input;
      }
      await api.advancePrescription(rx.id, coSigner);
      showToast("ok", `อัปเดตสถานะ ${rx.rx_no} เรียบร้อยแล้ว`);
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "ไม่มีสิทธิ์หรือข้อมูลไม่ครบ");
    }
  };

  const handleAdvanceTransfer = async (tr: WardTransfer) => {
    try {
      await api.advanceTransfer(tr.id);
      showToast("ok", `อัปเดตใบเบิก ${tr.transfer_no} เรียบร้อยแล้ว`);
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "อัปเดตใบเบิกไม่สำเร็จ");
    }
  };

  const handleRecallSearch = async () => {
    if (!recallQuery.trim()) return;
    try {
      setRecallResult(await api.recallTrace(recallQuery.trim()));
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "ค้นหา Lot ไม่สำเร็จ");
    }
  };

  const handleQuarantineRecall = async () => {
    if (!recallQuery.trim()) return;
    try {
      const res = await api.quarantineRecall(recallQuery.trim(), recallReason);
      setRecallResult(res);
      showToast("ok", `กักกัน Lot ${recallQuery} และบันทึก Audit Chain แล้ว`);
      await loadAll();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "สั่งกักกันยาไม่สำเร็จ");
    }
  };

  if (!authChecked) return null;

  if (patientPortal) {
    const statusLabel = (st: RxStatus) =>
      RX_STEPS.find((x) => x.key === st)?.label ?? st;
    return (
      <div style={{ minHeight: "100vh", background: "var(--bg)", padding: "24px 16px" }}>
        <div style={{ maxWidth: 880, margin: "0 auto" }}>
          <div className="sheet" style={{ marginBottom: 16, borderColor: "var(--brand)" }}>
            <div className="sheet-head" style={{ alignItems: "flex-start" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--brand)", fontWeight: 700 }}>
                  <HeartPulse size={20} /> หน้าต่างสำหรับผู้ป่วย (Patient Portal)
                </div>
                <h2 style={{ marginTop: 6 }}>{patientPortal.patient_name}</h2>
                <div className="mono" style={{ fontSize: "0.88rem", color: "var(--muted)" }}>
                  HN: {patientPortal.patient_hn} • สิทธิ์การรักษา: {patientPortal.coverage_scheme}
                </div>
              </div>
              <div className="no-print" style={{ display: "flex", gap: 8 }}>
                <button className="btn btn-outline btn-sm" onClick={() => window.print()}>
                  <Printer size={14} /> พิมพ์รายการยา
                </button>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setPatientPortal(null);
                    showToast("ok", "ออกจากหน้าต่างผู้ป่วยแล้ว");
                  }}
                >
                  <LogOut size={14} /> ออกจากระบบผู้ป่วย
                </button>
              </div>
            </div>

            <div
              style={{
                marginTop: 12,
                padding: "12px 14px",
                borderRadius: 10,
                background: patientPortal.allergies.length > 0 ? "#fef2f2" : "#f0fdfa",
                border: `1px solid ${patientPortal.allergies.length > 0 ? "#fecaca" : "#99f6e4"}`,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: "0.9rem", marginBottom: 4 }}>
                บัตรแจ้งเตือนประวัติแพ้ยา (Allergy Card)
              </div>
              {patientPortal.allergies.length === 0 ? (
                <div style={{ fontSize: "0.88rem", color: "#0f766e" }}>
                  ยังไม่มีประวัติการแพ้ยาในระบบโรงพยาบาล (หากมีอาการแพ้ยา กรุณาแจ้งแพทย์หรือเภสัชกรทันที)
                </div>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                  {patientPortal.allergies.map((a) => (
                    <span key={a} className="badge b-danger">
                      แพ้ยา: {a}
                    </span>
                  ))}
                  <span style={{ fontSize: "0.84rem", color: "#991b1b" }}>
                    กรุณาแสดงบัตรนี้ทุกครั้งเมื่อรับบริการทางการแพทย์
                  </span>
                </div>
              )}
            </div>
          </div>

          <PatientLocationCard
            patient={patientPortal}
            onUpdated={(updated, msg) => {
              setPatientPortal(updated);
              showToast("ok", msg);
            }}
            onError={(msg) => showToast("err", msg)}
          />

          <div className="sheet" style={{ marginBottom: 16 }}>
            <div className="sheet-head">
              <h3>สถานะการรับยาวันนี้ ({patientPortal.active_prescriptions.length} รายการ)</h3>
            </div>
            {patientPortal.active_prescriptions.length === 0 ? (
              <div className="empty-state">ไม่มีใบสั่งยาที่กำลังรอจัดยาในขณะนี้</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {patientPortal.active_prescriptions.map((m, i) => (
                  <div
                    key={`${m.rx_no}-${i}`}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 12,
                      padding: "12px 14px",
                      background: "#fff",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <strong style={{ fontSize: "1rem" }}>{m.drug_name}</strong>
                      <span className="badge b-warn">{statusLabel(m.status)}</span>
                    </div>
                    <div style={{ fontSize: "0.92rem", marginTop: 6 }}>
                      <strong>วิธีรับประทาน:</strong> {m.dosage_instruction} • จำนวน{" "}
                      <strong>{m.quantity}</strong> หน่วย
                    </div>
                    <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                      <span className="mono" style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                        ใบสั่งยา {m.rx_no}
                      </span>
                      {m.is_cold_chain && <span className="badge b-neutral">แช่ตู้เย็น 2–8°C</span>}
                      {m.is_had && <span className="badge b-danger">ยาความเสี่ยงสูง (HAD)</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="sheet">
            <div className="sheet-head">
              <h3>รายการยาที่ได้รับแล้วและวิธีใช้ ({patientPortal.completed_prescriptions.length} รายการ)</h3>
            </div>
            {patientPortal.completed_prescriptions.length === 0 ? (
              <div className="empty-state">ยังไม่มีประวัติการรับยาที่เสร็จสิ้น</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {patientPortal.completed_prescriptions.map((m, i) => (
                  <div
                    key={`${m.rx_no}-${i}`}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 12,
                      padding: "12px 14px",
                      background: "var(--surface-alt)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <strong style={{ fontSize: "1rem" }}>{m.drug_name}</strong>
                      <span className="badge b-ok">{statusLabel(m.status)}</span>
                    </div>
                    <div style={{ fontSize: "0.92rem", marginTop: 6 }}>
                      <strong>วิธีรับประทาน:</strong> {m.dosage_instruction} • จำนวน{" "}
                      <strong>{m.quantity}</strong> หน่วย
                    </div>
                    <div className="mono" style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: 4 }}>
                      {m.rx_no} • {new Date(m.created_at).toLocaleString("th-TH")}
                      {m.lot_number ? ` • Lot: ${m.lot_number}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        {toast && <div className={`toast no-print ${toast.kind === "ok" ? "toast-ok" : "toast-err"}`}>{toast.text}</div>}
      </div>
    );
  }

  if (!user) {
    const presets = [
      { label: "เภสัชกร", role: "Pharmacist", u: "pharm1", p: "pharm123" },
      { label: "แพทย์", role: "Doctor", u: "doctor1", p: "doc123" },
      { label: "พยาบาล", role: "Nurse", u: "nurse1", p: "nurse123" },
      { label: "คลังยา", role: "Store", u: "store1", p: "store123" },
      { label: "แอดมิน", role: "Admin", u: "admin", p: "admin123" },
    ];
    return (
      <div className="login-split">
        <aside className="login-aside">
          <div className="login-aside-top">
            <div className="login-brand">
              <span className="login-brand-mark">
                <Activity size={17} strokeWidth={2.3} />
              </span>
              <div>
                <div className="login-brand-name">GJSoftware</div>
                <div className="login-brand-tag">Hospital Pharmacy System</div>
              </div>
            </div>
            <div className="login-status-pill">
              <span className="login-status-dot" />
              ระบบพร้อมใช้งาน
            </div>
          </div>

          <div className="login-aside-body">
            <div className="login-eyebrow">CLOSED-LOOP PHARMACY &amp; DRUG TRACKING</div>
            <h1 className="login-headline">
              บริหารคลังยา จ่ายยา
              <br />
              และติดตามผู้ป่วยครบวงจร
            </h1>
            <p className="login-lead">
              ออกแบบมาเพื่อห้องยา คลังยา และหอผู้ป่วยในโรงพยาบาล ลดความคลาดเคลื่อนทางยา
              ตรวจสอบย้อนกลับได้ทุก Lot และคุ้มครองข้อมูลผู้ป่วยตามกฎหมาย PDPA
            </p>

            <figure className="login-photo-frame">
              <img
                src="/images/pharmacy-hero.jpg"
                alt="ห้องยาคลินิกมาตรฐาน GJSoftware"
                loading="eager"
              />
              <figcaption>
                <span>Clinical Dispensing &amp; Cold-Chain Standard</span>
                <span className="mono">FEFO • BCMA • PDPA</span>
              </figcaption>
            </figure>

            <div className="login-specs">
              <div className="login-spec-row">
                <span className="login-spec-num">01</span>
                <div>
                  <strong>FEFO &amp; Clinical Safety</strong>
                  <span>ตัดสต็อกตามวันหมดอายุอัตโนมัติ แจ้งเตือนแพ้ยา DDI และยาควบคุม ย.ส.2</span>
                </div>
              </div>
              <div className="login-spec-row">
                <span className="login-spec-num">02</span>
                <div>
                  <strong>PDPA &amp; AES-256-GCM</strong>
                  <span>เข้ารหัสข้อมูลสุขภาพและที่อยู่ผู้ป่วยระดับฟิลด์ พร้อมบันทึกความยินยอมตามกฎหมาย</span>
                </div>
              </div>
              <div className="login-spec-row">
                <span className="login-spec-num">03</span>
                <div>
                  <strong>Real-Time Map &amp; Recall Trace</strong>
                  <span>ติดตามคลังยา การเบิก-โอนหอผู้ป่วย และพิกัดจัดส่งยาถึงบ้านแบบเรียลไทม์</span>
                </div>
              </div>
            </div>
          </div>

          <div className="login-aside-foot">
            <span>GJSoftware v0.8 • Hospital Edition</span>
            <span>พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562</span>
          </div>
        </aside>

        <main className="login-main">
          <div
            className="login-form-wrap"
            style={
              loginMode === "patient" && patientRegWide
                ? { maxWidth: 580 }
                : undefined
            }
          >
            <div className="login-mobile-brand">
              <span className="login-brand-mark">
                <Activity size={16} strokeWidth={2.3} />
              </span>
              <strong>GJSoftware</strong>
            </div>

            <div className="login-form-head">
              <h2>
                {loginMode === "staff"
                  ? "เข้าสู่ระบบบุคลากร"
                  : "พอร์ทัลผู้ป่วยและการติดตามยา"}
              </h2>
              <p>
                {loginMode === "staff"
                  ? "ลงชื่อเข้าใช้ด้วยบัญชีโรงพยาบาลตามสิทธิ์การเข้าถึง (RBAC)"
                  : "ตรวจสอบรายการยา สมัครใช้งานแอปผู้ป่วย และจัดการความยินยอมพิกัด PDPA"}
              </p>
            </div>

            <div className="login-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === "staff"}
                className={`login-tab ${loginMode === "staff" ? "active" : ""}`}
                onClick={() => setLoginMode("staff")}
              >
                <Stethoscope size={15} /> บุคลากรโรงพยาบาล
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === "patient"}
                className={`login-tab ${loginMode === "patient" ? "active" : ""}`}
                onClick={() => setLoginMode("patient")}
              >
                <HeartPulse size={15} /> สำหรับผู้ป่วย
              </button>
            </div>

            {loginMode === "patient" ? (
              <PatientAppAuth
                onModeChange={setPatientRegWide}
                onSuccess={(view, msg) => {
                  setPatientPortal(view);
                  showToast("ok", msg);
                }}
                onError={(msg) => showToast("err", msg)}
              />
            ) : (
              <form onSubmit={(e) => void handleLogin(e)} className="login-form">
                <div className="field">
                  <label htmlFor="gj-login-user">ชื่อผู้ใช้งาน</label>
                  <input
                    id="gj-login-user"
                    className="input login-input"
                    value={loginUser}
                    onChange={(e) => setLoginUser(e.target.value)}
                    placeholder="เช่น pharm1 หรือ admin"
                    autoComplete="username"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="gj-login-pass">รหัสผ่าน</label>
                  <input
                    id="gj-login-pass"
                    className="input login-input"
                    type="password"
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    placeholder="กรอกรหัสผ่าน"
                    autoComplete="current-password"
                    required
                  />
                </div>
                <button className="btn btn-primary login-submit">
                  เข้าสู่ระบบ
                </button>

                <div className="login-demo-block">
                  <div className="login-demo-label">
                    เลือกบัญชีทดสอบตามบทบาท (RBAC)
                  </div>
                  <div className="login-preset-grid">
                    {presets.map((pr) => (
                      <button
                        key={pr.u}
                        type="button"
                        className={`login-preset-btn ${loginUser === pr.u ? "active" : ""}`}
                        onClick={() => {
                          setLoginUser(pr.u);
                          setLoginPass(pr.p);
                        }}
                      >
                        <strong>{pr.label}</strong>
                        <span className="mono">{pr.u}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </form>
            )}
          </div>
        </main>

        {toast && (
          <div className={`toast ${toast.kind === "ok" ? "toast-ok" : "toast-err"}`}>
            {toast.text}
          </div>
        )}
      </div>
    );
  }

  const canManageDrugs = user.role === "admin" || user.role === "pharmacist";
  const canPrescribe = user.role === "admin" || user.role === "doctor" || user.role === "pharmacist";
  const canReceiveLot =
    user.role === "admin" || user.role === "pharmacist" || user.role === "storekeeper";

  const filteredDrugs = drugs.filter((d) => {
    const q = drugFilter.trim().toLowerCase();
    const matchesText =
      !q ||
      d.generic_name.toLowerCase().includes(q) ||
      d.brand_name.toLowerCase().includes(q) ||
      d.code_24.toLowerCase().includes(q) ||
      d.tmt_code.toLowerCase().includes(q);
    if (!matchesText) return false;
    if (drugTag === "had") return d.is_had;
    if (drugTag === "lasa") return d.is_lasa;
    if (drugTag === "cold") return d.is_cold_chain;
    if (drugTag === "ctrl") return d.controlled_schedule !== "none";
    return true;
  });

  const filteredRx = prescriptions.filter((rx) => {
    if (rxFilter === "active") return rx.status !== "administered";
    if (rxFilter === "done") return rx.status === "administered";
    return true;
  });

  const filteredPatients = patients.filter((pt) => {
    const q = patientFilter.trim().toLowerCase();
    const matchesText =
      !q ||
      pt.patient_hn.toLowerCase().includes(q) ||
      pt.patient_name.toLowerCase().includes(q) ||
      pt.allergies.some((a) => a.toLowerCase().includes(q)) ||
      pt.dispense_history.some(
        (h) =>
          h.drug_name.toLowerCase().includes(q) ||
          h.generic_name.toLowerCase().includes(q) ||
          (h.lot_number ?? "").toLowerCase().includes(q)
      );
    if (!matchesText) return false;
    if (patientTag === "allergy") return pt.allergies.length > 0;
    if (patientTag === "ctrl") return pt.has_controlled_or_had;
    if (patientTag === "UC" || patientTag === "SSS" || patientTag === "OFC") {
      return pt.coverage_scheme === patientTag;
    }
    return true;
  });

  const navGroups: Array<{
    title: string;
    items: Array<{ id: Tab; label: string; icon: JSX.Element; count?: number; danger?: boolean }>;
  }> = [
    {
      title: "งานประจำวัน",
      items: [
        ...(user.role === "doctor" || user.role === "pharmacist" || user.role === "admin"
          ? [
              {
                id: "workbench" as Tab,
                label:
                  user.role === "doctor"
                    ? "หน้าต่างแพทย์"
                    : "หน้าต่างเภสัชกร",
                icon:
                  user.role === "doctor" ? (
                    <Stethoscope size={17} />
                  ) : (
                    <HeartPulse size={17} />
                  ),
                count:
                  user.role === "pharmacist"
                    ? prescriptions.filter(
                        (r) => r.status === "ordered" || r.status === "verified" || r.status === "packed"
                      ).length || undefined
                    : undefined,
              },
            ]
          : []),
        { id: "dashboard", label: "ภาพรวมวันนี้", icon: <LayoutDashboard size={17} /> },
        {
          id: "dispensing",
          label: "จ่ายยา & พิมพ์ฉลาก",
          icon: <ClipboardCheck size={17} />,
          count: dashboard?.pending_prescriptions || undefined,
        },
        {
          id: "patients",
          label: "ทะเบียนผู้ป่วยรับยา",
          icon: <Users size={17} />,
          count: patients.length || undefined,
        },
        {
          id: "register",
          label: "ลงทะเบียนจัดการข้อมูล",
          icon: <UserPlus size={17} />,
        },
        {
          id: "transfers",
          label: "เบิก-โอนยา Ward",
          icon: <ArrowLeftRight size={17} />,
          count: dashboard?.active_transfers || undefined,
        },
        {
          id: "map",
          label: "แผนที่ติดตามยา",
          icon: <MapIcon size={17} />,
        },
      ],
    },
    {
      title: "คลังยาและมาตรฐาน",
      items: [
        { id: "drugs", label: "ทะเบียนยาโรงพยาบาล", icon: <Pill size={17} /> },
        {
          id: "lots",
          label: "รับยา GRN & เรียกคืนยา",
          icon: <Search size={17} />,
          count: dashboard?.near_expiry_30d || undefined,
          danger: true,
        },
        { id: "reports", label: "รายงาน อย. & สั่งซื้อ PO", icon: <FileSpreadsheet size={17} /> },
      ],
    },
    {
      title: "ระบบ",
      items: [
        { id: "audit", label: "ประวัติตรวจสอบ (Audit)", icon: <ShieldCheck size={17} /> },
        { id: "packages", label: "แพ็กเกจ GJSoftware", icon: <PackageCheck size={17} /> },
      ],
    },
  ];

  return (
    <div className="shell">
      <aside className="rail no-print">
        <div className="brand-head">
          <h1>
            <Activity size={20} color="#2dd4bf" /> GJSoftware
          </h1>
          <p>Hospital Pharmacy & Drug Tracking</p>
        </div>

        {navGroups.map((group) => (
          <div key={group.title}>
            <div className="nav-group-label">{group.title}</div>
            <div className="nav-stack">
              {group.items.map((item) => (
                <button
                  key={item.id}
                  className={`nav-item ${tab === item.id ? "active" : ""}`}
                  onClick={() => setTab(item.id)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.count ? (
                    <span className={`nav-count ${item.danger ? "danger" : ""}`}>
                      {item.count}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        ))}

        <div className="user-box">
          <div style={{ fontWeight: 600, color: "#fff" }}>{user.full_name}</div>
          <div style={{ color: "#8ea4ae", marginTop: 2 }}>{user.department}</div>
          <button
            className="btn btn-outline btn-sm"
            style={{ marginTop: 10, width: "100%" }}
            onClick={() => {
              setStoredToken(null);
              setUser(null);
            }}
          >
            <LogOut size={14} /> ออกจากระบบ
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar no-print">
          <div className="scan-bar">
            <QrCode size={16} color="#5a6b73" />
            <input
              ref={scanInputRef}
              value={scanCode}
              onChange={(e) => setScanCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleScan();
              }}
              placeholder="สแกนบาร์โค้ดยา, TMT หรือ Lot (เช่น GJ-LOT-MORP-YS2)"
            />
            <span className="kbd-hint">/</span>
            <button className="btn btn-primary btn-sm" onClick={() => void handleScan()}>
              ค้นหา
            </button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button className="btn btn-outline btn-sm" onClick={() => void loadAll()}>
              <RefreshCw size={14} /> รีเฟรช
            </button>
            <button
              className="btn btn-outline btn-sm"
              onClick={() => lockSession("ล็อกหน้าจอเรียบร้อยแล้ว")}
              title="ล็อกหน้าจอทันทีเพื่อป้องกันข้อมูลผู้ป่วยรั่วไหล (DLP)"
            >
              <Lock size={14} /> ล็อกหน้าจอ
            </button>
          </div>
        </header>

        <main className="content">
          {scanResult && (
            <div className="sheet no-print" style={{ borderColor: "var(--brand)" }}>
              <div className="sheet-head" style={{ marginBottom: 6 }}>
                <h3>
                  ผลการสแกน: {scanResult.drug.generic_name} {scanResult.drug.strength}
                </h3>
                <button className="btn btn-outline btn-sm" onClick={() => setScanResult(null)}>
                  <X size={14} /> ปิด
                </button>
              </div>
              <div style={{ fontSize: "0.88rem", color: "var(--muted)" }}>
                รหัส TMT <span className="mono">{scanResult.drug.tmt_code}</span> • คงเหลือรวม{" "}
                <strong style={{ color: "var(--ink)" }}>
                  {scanResult.total_on_hand} {scanResult.drug.base_unit}
                </strong>
                {scanResult.matched_lot && (
                  <>
                    {" "}
                    • Lot ที่สแกน <span className="mono">{scanResult.matched_lot.lot_number}</span>{" "}
                    อยู่ที่ <strong>{scanResult.matched_lot.location_code}</strong> (หมดอายุ{" "}
                    {scanResult.matched_lot.expiry_date})
                  </>
                )}
              </div>
            </div>
          )}

          {tab === "workbench" && user.role === "doctor" && (
            <>
              <div className="page-head">
                <div>
                  <h2>หน้าต่างแพทย์ (Doctor Clinical Workbench)</h2>
                  <p>สั่งจ่ายยาอิเล็กทรอนิกส์ (e-Prescription) ตรวจสอบประวัติแพ้ยา-ปฏิกิริยาระหว่างยา และติดตามสถานะจ่ายยาแบบเรียลไทม์</p>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn btn-outline" onClick={() => setTab("patients")}>
                    <Users size={15} /> ทะเบียนผู้ป่วยรับยา
                  </button>
                  <button className="btn btn-primary" onClick={() => setDrawer("new-rx")}>
                    <Plus size={16} /> สั่งจ่ายยาใหม่ (e-Prescription)
                  </button>
                </div>
              </div>

              <div className="kpi-grid">
                <div className="kpi">
                  <div className="kpi-label">ใบสั่งยาทั้งหมดในระบบ</div>
                  <div className="kpi-value">{prescriptions.length}</div>
                  <div className="kpi-sub">กำลังดำเนินการ {prescriptions.filter((r) => r.status !== "administered").length} ใบ</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">คำเตือนความปลอดภัย (Allergy / DDI)</div>
                  <div className="kpi-value" style={{ color: "var(--critical)" }}>
                    {prescriptions.reduce((acc, r) => acc + r.safety_alerts.length, 0)}
                  </div>
                  <div className="kpi-sub">ตรวจจับอัตโนมัติขณะสั่งยา</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">ผู้ป่วยในทะเบียนทั้งหมด</div>
                  <div className="kpi-value">{patients.length}</div>
                  <div className="kpi-sub">มีประวัติแพ้ยา {patients.filter((p) => p.allergies.length > 0).length} ราย</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">รายการยาในโรงพยาบาล</div>
                  <div className="kpi-value">{drugs.length}</div>
                  <div className="kpi-sub">ยา HAD {drugs.filter((d) => d.is_had).length} รายการ</div>
                </div>
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <h3>ติดตามสถานะใบสั่งยาของแพทย์</h3>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>ผู้ป่วย / HN</th>
                        <th>รายการยา</th>
                        <th>คำเตือนคลินิก</th>
                        <th>สถานะห้องยา</th>
                        <th>ผู้ป่วย</th>
                      </tr>
                    </thead>
                    <tbody>
                      {prescriptions.map((rx) => (
                        <tr key={rx.id}>
                          <td>
                            <strong>{rx.patient_name}</strong>
                            <div className="mono" style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                              {rx.patient_hn} • {rx.rx_no}
                            </div>
                          </td>
                          <td>
                            {rx.items.map((it, idx) => (
                              <div key={idx}>
                                {it.drug_name} × {it.quantity}
                              </div>
                            ))}
                          </td>
                          <td>
                            {rx.safety_alerts.length === 0 ? (
                              <span className="badge b-ok">ปลอดภัย</span>
                            ) : (
                              rx.safety_alerts.map((al, i) => (
                                <span key={i} className="badge b-danger" style={{ marginRight: 4 }}>
                                  {al.rule}
                                </span>
                              ))
                            )}
                          </td>
                          <td>
                            <span className="badge b-neutral">
                              {RX_STEPS.find((st) => st.key === rx.status)?.label ?? rx.status}
                            </span>
                          </td>
                          <td>
                            <button
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                const pt = patients.find((p) => p.patient_hn === rx.patient_hn);
                                if (pt) setSelectedPatient(pt);
                              }}
                            >
                              ดูประวัติรับยา
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {tab === "workbench" && user.role !== "doctor" && (
            <>
              <div className="page-head">
                <div>
                  <h2>หน้าต่างเภสัชกร (Pharmacist Verification &amp; Dispensing Workbench)</h2>
                  <p>คิวตรวจใบสั่งยา จัดยา-จ่ายยาตาม FEFO พิมพ์ฉลาก และเฝ้าระวังยาควบคุม / ยาใกล้หมดอายุในหน้าเดียว</p>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn btn-outline" onClick={() => setTab("patients")}>
                    <Users size={15} /> ทะเบียนผู้ป่วยรับยา
                  </button>
                  <button className="btn btn-primary" onClick={() => setDrawer("new-rx")}>
                    <Plus size={16} /> สั่งจ่ายยาใหม่
                  </button>
                </div>
              </div>

              <div className="kpi-grid">
                <div className="kpi">
                  <div className="kpi-label">คิวรอตรวจสอบใบสั่งยา</div>
                  <div className="kpi-value" style={{ color: "var(--brand)" }}>
                    {prescriptions.filter((r) => r.status === "ordered").length}
                  </div>
                  <div className="kpi-sub">Verify DDI &amp; Allergy</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">คิวรอจัดยา / จ่ายยา FEFO</div>
                  <div className="kpi-value">
                    {prescriptions.filter((r) => r.status === "verified" || r.status === "packed").length}
                  </div>
                  <div className="kpi-sub">ตัดสต็อกอัตโนมัติตามวันหมดอายุ</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">ยาใกล้หมดอายุใน 30 วัน</div>
                  <div className="kpi-value" style={{ color: "var(--critical)" }}>
                    {dashboard?.near_expiry_30d ?? 0}
                  </div>
                  <div className="kpi-sub">ตรวจสอบในคลังยา FEFO</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">ใบเบิกยา Ward ที่รอดำเนินการ</div>
                  <div className="kpi-value">{dashboard?.active_transfers ?? 0}</div>
                  <div className="kpi-sub">โอนยาระหว่างคลังใหญ่-หอผู้ป่วย</div>
                </div>
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <h3>คิวงานห้องยาที่ต้องดำเนินการทันที</h3>
                </div>
                {prescriptions.filter((r) => r.status !== "administered").length === 0 ? (
                  <div className="empty-state">ไม่มีใบสั่งยาค้างในคิวห้องยาขณะนี้</div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>ผู้ป่วย / HN</th>
                          <th>รายการยา</th>
                          <th>สถานะปัจจุบัน</th>
                          <th>ดำเนินการด่วน</th>
                        </tr>
                      </thead>
                      <tbody>
                        {prescriptions
                          .filter((r) => r.status !== "administered")
                          .map((rx) => {
                            const stepIdx = RX_STEPS.findIndex((st) => st.key === rx.status);
                            const nextLabel = RX_STEPS[stepIdx]?.nextAction ?? "";
                            return (
                              <tr key={rx.id}>
                                <td>
                                  <strong>{rx.patient_name}</strong>
                                  <div className="mono" style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                                    {rx.patient_hn} • {rx.rx_no}
                                  </div>
                                </td>
                                <td>
                                  {rx.items.map((it, i) => (
                                    <div key={i}>
                                      {it.drug_name} × {it.quantity}
                                      {it.requires_dual_signoff && (
                                        <span className="badge b-danger" style={{ marginLeft: 6 }}>
                                          Dual Sign-off
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </td>
                                <td>
                                  <span className="badge b-warn">
                                    {RX_STEPS[stepIdx]?.label ?? rx.status}
                                  </span>
                                </td>
                                <td>
                                  <div style={{ display: "flex", gap: 6 }}>
                                    {nextLabel && rx.status !== "dispensed" && (
                                      <button
                                        className="btn btn-primary btn-sm"
                                        onClick={() => void handleAdvanceRx(rx)}
                                      >
                                        {nextLabel}
                                      </button>
                                    )}
                                    <button
                                      className="btn btn-outline btn-sm"
                                      onClick={() => setPrintRx(rx)}
                                    >
                                      <Printer size={13} /> ฉลาก
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "map" && (
            <DrugMapView
              drugs={drugs}
              lots={lots}
              transfers={transfers}
              prescriptions={prescriptions}
              patients={patients}
              onGoTransfers={() => setTab("transfers")}
              onGoDispensing={() => setTab("dispensing")}
              onGoLots={() => setTab("lots")}
            />
          )}

          {tab === "dashboard" && dashboard && (
            <>
              <div className="page-head">
                <div>
                  <h2>ภาพรวมงานเภสัชกรรมวันนี้</h2>
                  <p>เลือกคำสั่งด่วนด้านล่าง หรือตรวจสอบรายการยาใกล้หมดอายุที่ต้องตัดจ่ายก่อน (FEFO)</p>
                </div>
              </div>

              <div className="quick-grid">
                {canPrescribe && (
                  <button className="quick-btn" onClick={() => setDrawer("new-rx")}>
                    <div className="quick-icon">
                      <ClipboardCheck size={18} />
                    </div>
                    <div>
                      <strong>สั่งจ่ายยาใหม่</strong>
                      <span>OPD / IPD พร้อมตรวจแพ้ยาและ DDI</span>
                    </div>
                  </button>
                )}
                {canReceiveLot && (
                  <button className="quick-btn" onClick={() => setDrawer("new-lot")}>
                    <div className="quick-icon">
                      <Plus size={18} />
                    </div>
                    <div>
                      <strong>รับยาเข้าคลัง (GRN)</strong>
                      <span>บันทึก Lot, วันหมดอายุ และ Barcode</span>
                    </div>
                  </button>
                )}
                <button className="quick-btn" onClick={() => setDrawer("new-transfer")}>
                  <div className="quick-icon">
                    <ArrowLeftRight size={18} />
                  </div>
                  <div>
                    <strong>เบิก-โอนยาไปหอผู้ป่วย</strong>
                    <span>ตัดสต็อก FEFO จากคลังใหญ่อัตโนมัติ</span>
                  </div>
                </button>
                <button className="quick-btn" onClick={() => setTab("lots")}>
                  <div className="quick-icon">
                    <AlertTriangle size={18} />
                  </div>
                  <div>
                    <strong>ตรวจสอบเรียกคืนยา (Recall)</strong>
                    <span>ค้นหา Lot คงเหลือและผู้ป่วย HN</span>
                  </div>
                </button>
              </div>

              <div className="stat-strip">
                <div className="stat-tile">
                  <span>มูลค่าคลังยาคงเหลือ</span>
                  <strong>฿{dashboard.total_inventory_value_thb.toLocaleString()}</strong>
                </div>
                <div className="stat-tile">
                  <span>ใบสั่งยารอดำเนินการ</span>
                  <strong>{dashboard.pending_prescriptions}</strong>
                </div>
                <div className="stat-tile">
                  <span>Lot ใกล้หมดอายุ ≤ 30 วัน</span>
                  <strong style={{ color: "var(--critical)" }}>{dashboard.near_expiry_30d}</strong>
                </div>
                <div className="stat-tile">
                  <span>ยาต่ำกว่า Min-Stock</span>
                  <strong style={{ color: "var(--warn)" }}>{dashboard.low_stock_drugs}</strong>
                </div>
                <div className="stat-tile">
                  <span>ความถูกต้อง Audit Chain</span>
                  <strong style={{ fontSize: "1.05rem", marginTop: 12 }}>
                    <span className={`badge ${dashboard.audit_chain_valid ? "b-ok" : "b-danger"}`}>
                      {dashboard.audit_chain_valid ? "ผ่านการตรวจสอบ" : "พบความผิดปกติ"}
                    </span>
                  </strong>
                </div>
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <h3>รายการยาใกล้หมดอายุ (≤ 90 วัน — เรียงตาม FEFO)</h3>
                  <button className="btn btn-outline btn-sm" onClick={() => setTab("lots")}>
                    จัดการคลังทั้งหมด
                  </button>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>ชื่อยา</th>
                        <th>Lot</th>
                        <th>ตำแหน่งคลัง</th>
                        <th>วันหมดอายุ</th>
                        <th>เหลือเวลา</th>
                        <th>คงเหลือ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.near_expiry_lots.map((lot) => (
                        <tr key={lot.lot_id}>
                          <td><strong>{lot.drug_name}</strong></td>
                          <td className="mono">{lot.lot_number}</td>
                          <td>{lot.location_code}</td>
                          <td>{lot.expiry_date}</td>
                          <td>
                            <span
                              className={`badge ${
                                lot.days_until_expiry <= 30 ? "b-danger" : "b-warn"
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
              </div>
            </>
          )}

          {tab === "dispensing" && (
            <>
              <div className="page-head">
                <div>
                  <h2>จ่ายยา OPD / IPD และพิมพ์ฉลากยา</h2>
                  <p>ติดตามสถานะครบวงจรตั้งแต่สั่งยา ตรวจความปลอดภัย ตัด FEFO จนถึงพยาบาลให้ยาผู้ป่วย</p>
                </div>
                {canPrescribe && (
                  <button className="btn btn-primary" onClick={() => setDrawer("new-rx")}>
                    <Plus size={16} /> สั่งจ่ายยาใหม่
                  </button>
                )}
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <div className="filter-row">
                    {[
                      { id: "all", label: `ทั้งหมด (${prescriptions.length})` },
                      {
                        id: "active",
                        label: `กำลังดำเนินการ (${
                          prescriptions.filter((p) => p.status !== "administered").length
                        })`,
                      },
                      {
                        id: "done",
                        label: `ให้ยาแล้ว (${
                          prescriptions.filter((p) => p.status === "administered").length
                        })`,
                      },
                    ].map((f) => (
                      <button
                        key={f.id}
                        className={`chip ${rxFilter === f.id ? "active" : ""}`}
                        onClick={() => setRxFilter(f.id as "all" | "active" | "done")}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>ผู้ป่วย / สิทธิ์</th>
                        <th>รายการยา & Lot</th>
                        <th>การแจ้งเตือนความปลอดภัย</th>
                        <th>ความคืบหน้า</th>
                        <th>ดำเนินการ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRx.map((rx) => {
                        const stepIdx = RX_STEPS.findIndex((s) => s.key === rx.status);
                        const nextLabel = RX_STEPS[stepIdx]?.nextAction ?? "";
                        return (
                          <tr key={rx.id}>
                            <td>
                              <strong>{rx.patient_name}</strong>
                              <div className="mono" style={{ color: "var(--muted)" }}>
                                {rx.patient_hn} • {rx.rx_no}
                              </div>
                              <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                                {rx.visit_type} {rx.ward_code ? `(${rx.ward_code})` : ""} • สิทธิ์{" "}
                                {rx.coverage_scheme}
                              </div>
                            </td>
                            <td>
                              {rx.items.map((item) => (
                                <div key={item.drug_id} style={{ marginBottom: 4 }}>
                                  <strong>{item.drug_name}</strong> × {item.quantity}
                                  <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                                    {item.dosage_instruction}
                                    {item.allocated_lot_number && ` • Lot ${item.allocated_lot_number}`}
                                  </div>
                                </div>
                              ))}
                            </td>
                            <td>
                              {rx.safety_alerts.length === 0 ? (
                                <span className="badge b-ok">ไม่พบความเสี่ยง</span>
                              ) : (
                                rx.safety_alerts.map((al, i) => (
                                  <div
                                    key={i}
                                    className={`badge ${
                                      al.severity === "critical" ? "b-danger" : "b-warn"
                                    }`}
                                  >
                                    {al.message}
                                  </div>
                                ))
                              )}
                            </td>
                            <td>
                              <div className="stepper">
                                {RX_STEPS.map((st, i) => (
                                  <span
                                    key={st.key}
                                    className={`step-dot ${
                                      i < stepIdx ? "done" : i === stepIdx ? "current" : ""
                                    }`}
                                  >
                                    {st.label}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                {nextLabel && (
                                  <button
                                    className="btn btn-primary btn-sm"
                                    onClick={() => void handleAdvanceRx(rx)}
                                  >
                                    {nextLabel}
                                  </button>
                                )}
                                <button
                                  className="btn btn-outline btn-sm"
                                  onClick={() => setPrintRx(rx)}
                                >
                                  <Printer size={14} /> ฉลากยา
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {tab === "patients" && (
            <>
              <div className="page-head">
                <div>
                  <h2>ทะเบียนผู้ป่วยและประวัติการรับยา</h2>
                  <p>
                    รวบรวมรายชื่อผู้ป่วยที่มารับยา แยกตาม HN พร้อมประวัติแพ้ยาและรายการยาย้อนหลัง (เข้ารหัส AES-256-GCM และรองรับ PDPA)
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    className="btn btn-outline"
                    onClick={() =>
                      void handleExportCsv(
                        "Patient Medication Registry",
                        "gjsoftware_patient_registry.csv",
                        [
                          "HN",
                          "ชื่อผู้ป่วย",
                          "สิทธิ์การรักษา",
                          "แผนก/Ward ล่าสุด",
                          "ประวัติแพ้ยา",
                          "จำนวนครั้งที่รับยา",
                          "จำนวนหน่วยยารวม",
                          "รับยาล่าสุด",
                        ],
                        filteredPatients.map((pt) => [
                          pt.patient_hn,
                          pt.patient_name,
                          pt.coverage_scheme,
                          pt.last_ward_code
                            ? `${pt.last_visit_type} (${pt.last_ward_code})`
                            : pt.last_visit_type,
                          pt.allergies.length > 0 ? pt.allergies.join("; ") : "ไม่มี",
                          pt.total_prescriptions,
                          pt.total_units_dispensed,
                          new Date(pt.last_visit_at).toLocaleString("th-TH"),
                        ])
                      )
                    }
                  >
                    <Download size={15} /> ส่งออก CSV ผู้ป่วย
                  </button>
                  {canPrescribe && (
                    <button className="btn btn-primary" onClick={() => setDrawer("new-rx")}>
                      <Plus size={16} /> สั่งจ่ายยาใหม่
                    </button>
                  )}
                </div>
              </div>

              <div className="kpi-grid">
                <div className="kpi">
                  <div className="kpi-label">ผู้ป่วยที่รับยาทั้งหมด</div>
                  <div className="kpi-value">{patients.length}</div>
                  <div className="kpi-sub">รายชื่อผู้ป่วยแยกตาม HN</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">ผู้ป่วยที่มีประวัติแพ้ยา</div>
                  <div className="kpi-value" style={{ color: "var(--critical)" }}>
                    {patients.filter((p) => p.allergies.length > 0).length}
                  </div>
                  <div className="kpi-sub">ระบบแจ้งเตือนแพ้ยาอัตโนมัติ</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">ผู้ป่วยที่ได้รับยา HAD / ควบคุม</div>
                  <div className="kpi-value">
                    {patients.filter((p) => p.has_controlled_or_had).length}
                  </div>
                  <div className="kpi-sub">ต้องมี Dual Sign-off ทุกครั้ง</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">รายการจ่ายยาสะสม</div>
                  <div className="kpi-value">
                    {patients.reduce((acc, p) => acc + p.dispense_history.length, 0)}
                  </div>
                  <div className="kpi-sub">ตรวจสอบย้อนหลังได้ถึงเลข Lot</div>
                </div>
              </div>

              <div className="sheet">
                <div className="filter-row" style={{ marginBottom: 14 }}>
                  <div className="chip-row">
                    {[
                      { id: "all", label: "ทั้งหมด" },
                      { id: "allergy", label: "มีประวัติแพ้ยา" },
                      { id: "ctrl", label: "รับยา HAD / ควบคุม" },
                      { id: "UC", label: "บัตรทอง (UC)" },
                      { id: "SSS", label: "ประกันสังคม (SSS)" },
                      { id: "OFC", label: "ข้าราชการ (OFC)" },
                    ].map((c) => (
                      <button
                        key={c.id}
                        className={`chip ${patientTag === c.id ? "active" : ""}`}
                        onClick={() =>
                          setPatientTag(
                            c.id as "all" | "allergy" | "ctrl" | "UC" | "SSS" | "OFC"
                          )
                        }
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                  <input
                    className="input"
                    style={{ maxWidth: 300 }}
                    value={patientFilter}
                    onChange={(e) => setPatientFilter(e.target.value)}
                    placeholder="ค้นหา HN, ชื่อผู้ป่วย, ประวัติแพ้ยา หรือชื่อยา"
                  />
                </div>

                {filteredPatients.length === 0 ? (
                  <div className="empty-state">ไม่พบรายชื่อผู้ป่วยที่ตรงกับเงื่อนไข</div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>HN / ชื่อผู้ป่วย</th>
                          <th>สิทธิ์ / แผนกล่าสุด</th>
                          <th>ประวัติแพ้ยา</th>
                          <th>จำนวนครั้ง / หน่วยยา</th>
                          <th>รับยาล่าสุด</th>
                          <th>ประวัติรับยา</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPatients.map((pt) => (
                          <tr key={pt.patient_hn}>
                            <td>
                              <strong>{pt.patient_name}</strong>
                              <div className="mono" style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
                                {pt.patient_hn}
                              </div>
                            </td>
                            <td>
                              <span className="badge b-neutral">{pt.coverage_scheme}</span>{" "}
                              <span style={{ fontSize: "0.84rem", color: "var(--muted)" }}>
                                {pt.last_visit_type}
                                {pt.last_ward_code ? ` (${pt.last_ward_code})` : ""}
                              </span>
                            </td>
                            <td>
                              {pt.allergies.length === 0 ? (
                                <span style={{ color: "var(--muted)", fontSize: "0.84rem" }}>
                                  ไม่มีประวัติแพ้ยา
                                </span>
                              ) : (
                                pt.allergies.map((a) => (
                                  <span key={a} className="badge b-danger" style={{ marginRight: 4 }}>
                                    {a}
                                  </span>
                                ))
                              )}
                            </td>
                            <td>
                              <strong>{pt.total_prescriptions}</strong> ครั้ง •{" "}
                              <strong>{pt.total_units_dispensed}</strong> หน่วย
                              {pt.has_controlled_or_had && (
                                <span className="badge b-warn" style={{ marginLeft: 6 }}>
                                  HAD/ควบคุม
                                </span>
                              )}
                            </td>
                            <td className="mono" style={{ fontSize: "0.82rem" }}>
                              {new Date(pt.last_visit_at).toLocaleString("th-TH")}
                            </td>
                            <td>
                              <button
                                className="btn btn-outline btn-sm"
                                onClick={() => setSelectedPatient(pt)}
                              >
                                ดูประวัติรับยา ({pt.dispense_history.length})
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "register" && (
            <>
              <div className="page-head">
                <div>
                  <h2>ลงทะเบียนและจัดการข้อมูลผู้ป่วย / บุคลากร</h2>
                  <p>
                    ลงทะเบียนผู้ป่วยใหม่ แก้ไขประวัติแพ้ยา-โรคประจำตัว (เข้ารหัส AES-256-GCM) และจัดการบัญชีบุคลากรตามสิทธิ์ RBAC
                  </p>
                </div>
                <div className="chip-row">
                  <button
                    className={`chip ${regSubTab === "patient" ? "active" : ""}`}
                    onClick={() => setRegSubTab("patient")}
                  >
                    ลงทะเบียนผู้ป่วย ({patients.length})
                  </button>
                  <button
                    className={`chip ${regSubTab === "staff" ? "active" : ""}`}
                    onClick={() => setRegSubTab("staff")}
                  >
                    ลงทะเบียนบุคลากร RBAC ({staffUsers.length})
                  </button>
                </div>
              </div>

              {regSubTab === "patient" ? (
                <>
                  <div className="sheet" style={{ marginBottom: 16 }}>
                    <div className="sheet-head">
                      <h3>ลงทะเบียนผู้ป่วยใหม่ / อัปเดตประวัติผู้ป่วย</h3>
                    </div>
                    <form onSubmit={(e) => void handleSavePatient(e)}>
                      <div className="field-row">
                        <div className="field">
                          <label>เลขประจำตัวผู้ป่วย (HN)</label>
                          <input
                            className="input"
                            value={patientForm.patient_hn}
                            onChange={(e) =>
                              setPatientForm({ ...patientForm, patient_hn: e.target.value })
                            }
                            placeholder="เช่น HN6908888"
                            required
                          />
                        </div>
                        <div className="field">
                          <label>ชื่อ-นามสกุลผู้ป่วย</label>
                          <input
                            className="input"
                            value={patientForm.patient_name}
                            onChange={(e) =>
                              setPatientForm({ ...patientForm, patient_name: e.target.value })
                            }
                            placeholder="เช่น นางสาวพิมพ์ชนก สดใส"
                            required
                          />
                        </div>
                        <div className="field">
                          <label>สิทธิ์การรักษา</label>
                          <select
                            className="select"
                            value={patientForm.coverage_scheme}
                            onChange={(e) =>
                              setPatientForm({ ...patientForm, coverage_scheme: e.target.value })
                            }
                          >
                            <option value="UC">UC (บัตรทอง)</option>
                            <option value="SSS">SSS (ประกันสังคม)</option>
                            <option value="OFC">OFC (ข้าราชการ)</option>
                            <option value="SELF">SELF (ชำระเงินเอง)</option>
                          </select>
                        </div>
                      </div>

                      <div className="field-row">
                        <div className="field">
                          <label>เบอร์โทรศัพท์ (เข้ารหัส AES-256-GCM)</label>
                          <input
                            className="input"
                            value={patientForm.phone}
                            onChange={(e) =>
                              setPatientForm({ ...patientForm, phone: e.target.value })
                            }
                            placeholder="เช่น 081-234-5678"
                          />
                        </div>
                        <div className="field">
                          <label>วันเดือนปีเกิด</label>
                          <input
                            className="input"
                            type="date"
                            value={patientForm.date_of_birth}
                            onChange={(e) =>
                              setPatientForm({ ...patientForm, date_of_birth: e.target.value })
                            }
                          />
                        </div>
                      </div>

                      <div className="field-row">
                        <div className="field">
                          <label>ประวัติแพ้ยา (คั่นด้วยจุลภาค)</label>
                          <input
                            className="input"
                            value={patientForm.allergies}
                            onChange={(e) =>
                              setPatientForm({ ...patientForm, allergies: e.target.value })
                            }
                            placeholder="เช่น Penicillin, Aspirin"
                          />
                        </div>
                        <div className="field">
                          <label>โรคประจำตัว (คั่นด้วยจุลภาค)</label>
                          <input
                            className="input"
                            value={patientForm.chronic_conditions}
                            onChange={(e) =>
                              setPatientForm({
                                ...patientForm,
                                chronic_conditions: e.target.value,
                              })
                            }
                            placeholder="เช่น เบาหวาน, ความดันโลหิตสูง"
                          />
                        </div>
                      </div>

                      <div className="field">
                        <label>ที่อยู่ปัจจุบัน / ที่อยู่จัดส่งยา (เข้ารหัส AES-256-GCM • บังคับกรอกเพื่อติดตาม) *</label>
                        <input
                          className="input"
                          value={patientForm.address}
                          onChange={(e) =>
                            setPatientForm({ ...patientForm, address: e.target.value })
                          }
                          placeholder="เช่น 123 ถ.สีลม แขวงสุริยวงศ์ เขตบางรัก กรุงเทพฯ 10500"
                          required
                        />
                      </div>

                      <div className="gps-capture-box">
                        <LocationPickerMap
                          address={patientForm.address}
                          latitude={
                            patientForm.latitude.trim() && !Number.isNaN(Number(patientForm.latitude))
                              ? Number(patientForm.latitude)
                              : null
                          }
                          longitude={
                            patientForm.longitude.trim() && !Number.isNaN(Number(patientForm.longitude))
                              ? Number(patientForm.longitude)
                              : null
                          }
                          onChange={({ latitude, longitude, resolvedAddress }) =>
                            setPatientForm((prev) => ({
                              ...prev,
                              latitude: latitude !== null ? String(latitude) : "",
                              longitude: longitude !== null ? String(longitude) : "",
                              address:
                                !prev.address.trim() && resolvedAddress
                                  ? resolvedAddress
                                  : prev.address,
                              location_consent:
                                latitude !== null ? true : prev.location_consent,
                              pdpa_consent:
                                latitude !== null ? true : prev.pdpa_consent,
                            }))
                          }
                          height={250}
                        />

                        <label className="pdpa-check-item" style={{ marginTop: 10 }}>
                          <input
                            type="checkbox"
                            checked={patientForm.location_consent}
                            onChange={(e) =>
                              setPatientForm({
                                ...patientForm,
                                location_consent: e.target.checked,
                                pdpa_consent: e.target.checked ? true : patientForm.pdpa_consent,
                              })
                            }
                          />
                          <span>
                            ผู้ป่วยยินยอมตาม พ.ร.บ. PDPA และอนุญาตให้แสดงที่อยู่/พิกัดบน <strong>แผนที่ติดตามยา</strong>
                          </span>
                        </label>
                      </div>

                      <button className="btn btn-primary" style={{ marginTop: 4 }}>
                        <UserPlus size={15} /> บันทึกข้อมูลผู้ป่วย
                      </button>
                    </form>
                  </div>

                  <div className="sheet">
                    <div className="sheet-head">
                      <h3>รายชื่อผู้ป่วยที่ลงทะเบียนในระบบ ({patients.length} ราย)</h3>
                    </div>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>HN / ชื่อผู้ป่วย</th>
                            <th>สิทธิ์ / เบอร์โทร</th>
                            <th>ที่อยู่ / การติดตามแผนที่</th>
                            <th>ประวัติแพ้ยา / โรคประจำตัว</th>
                            <th>จัดการ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {patients.map((pt) => (
                            <tr key={pt.patient_hn}>
                              <td>
                                <strong>{pt.patient_name}</strong>
                                <div className="mono" style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                                  {pt.patient_hn}
                                  {pt.date_of_birth ? ` • เกิด ${pt.date_of_birth}` : ""}
                                </div>
                              </td>
                              <td>
                                <span className="badge b-neutral">{pt.coverage_scheme}</span>
                                {pt.phone && (
                                  <div className="mono" style={{ fontSize: "0.8rem", marginTop: 2 }}>
                                    {pt.phone}
                                  </div>
                                )}
                              </td>
                              <td>
                                {pt.address ? (
                                  <div style={{ fontSize: "0.83rem", maxWidth: 260 }}>
                                    {pt.address}
                                  </div>
                                ) : (
                                  <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
                                    ยังไม่ได้ระบุที่อยู่
                                  </span>
                                )}
                                <div style={{ marginTop: 4 }}>
                                  {pt.location_consent && pt.latitude !== null && pt.longitude !== null ? (
                                    <button
                                      type="button"
                                      className="badge b-ok"
                                      style={{ border: 0, cursor: "pointer" }}
                                      onClick={() => setTab("map")}
                                    >
                                      <MapPin size={11} style={{ verticalAlign: "-1px" }} /> ติดตามบนแผนที่
                                    </button>
                                  ) : (
                                    <span className="badge b-neutral">ยังไม่แชร์พิกัด GPS</span>
                                  )}
                                </div>
                              </td>
                              <td>
                                {pt.allergies.map((a) => (
                                  <span key={a} className="badge b-danger" style={{ marginRight: 4 }}>
                                    แพ้: {a}
                                  </span>
                                ))}
                                {pt.chronic_conditions.map((c) => (
                                  <span key={c} className="badge b-warn" style={{ marginRight: 4 }}>
                                    {c}
                                  </span>
                                ))}
                                {pt.allergies.length === 0 && pt.chronic_conditions.length === 0 && (
                                  <span style={{ color: "var(--muted)", fontSize: "0.84rem" }}>-</span>
                                )}
                              </td>
                              <td>
                                <div style={{ display: "flex", gap: 6 }}>
                                  {!pt.patient_hn.includes("***") && (
                                    <button
                                      className="btn btn-outline btn-sm"
                                      onClick={() =>
                                        setPatientForm({
                                          patient_hn: pt.patient_hn,
                                          patient_name: pt.patient_name,
                                          phone: pt.phone,
                                          date_of_birth: pt.date_of_birth,
                                          coverage_scheme: pt.coverage_scheme,
                                          allergies: pt.allergies.join(", "),
                                          chronic_conditions: pt.chronic_conditions.join(", "),
                                          address: pt.address || "",
                                          latitude: pt.latitude !== null ? String(pt.latitude) : "",
                                          longitude: pt.longitude !== null ? String(pt.longitude) : "",
                                          pdpa_consent: pt.pdpa_consent,
                                          location_consent: pt.location_consent,
                                        })
                                      }
                                    >
                                      แก้ไข
                                    </button>
                                  )}
                                  {user.role === "admin" && pt.total_prescriptions === 0 && (
                                    <button
                                      className="btn btn-danger btn-sm"
                                      onClick={() => void handleDeletePatient(pt.patient_hn)}
                                    >
                                      <Trash2 size={13} /> ลบ
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {user.role === "admin" ? (
                    <div className="sheet" style={{ marginBottom: 16 }}>
                      <div className="sheet-head">
                        <h3>ลงทะเบียนบุคลากรใหม่ (แพทย์ / เภสัชกร / พยาบาล / คลังยา)</h3>
                      </div>
                      <form onSubmit={(e) => void handleCreateStaff(e)}>
                        <div className="field-row">
                          <div className="field">
                            <label>ชื่อผู้ใช้งาน (Username)</label>
                            <input
                              className="input"
                              value={staffForm.username}
                              onChange={(e) =>
                                setStaffForm({ ...staffForm, username: e.target.value })
                              }
                              placeholder="เช่น doctor2"
                              required
                            />
                          </div>
                          <div className="field">
                            <label>รหัสผ่านเริ่มต้น (อย่างน้อย 6 ตัวอักษร)</label>
                            <input
                              className="input"
                              type="password"
                              value={staffForm.password}
                              onChange={(e) =>
                                setStaffForm({ ...staffForm, password: e.target.value })
                              }
                              placeholder="••••••"
                              required
                            />
                          </div>
                          <div className="field">
                            <label>บทบาท (RBAC Role)</label>
                            <select
                              className="select"
                              value={staffForm.role}
                              onChange={(e) =>
                                setStaffForm({ ...staffForm, role: e.target.value as UserRole })
                              }
                            >
                              <option value="doctor">แพทย์ (Doctor)</option>
                              <option value="pharmacist">เภสัชกร (Pharmacist)</option>
                              <option value="nurse">พยาบาล (Nurse)</option>
                              <option value="storekeeper">เจ้าหน้าที่คลังยา (Storekeeper)</option>
                              <option value="admin">ผู้ดูแลระบบ (Admin)</option>
                            </select>
                          </div>
                        </div>
                        <div className="field-row">
                          <div className="field">
                            <label>ชื่อ-นามสกุลบุคลากร</label>
                            <input
                              className="input"
                              value={staffForm.full_name}
                              onChange={(e) =>
                                setStaffForm({ ...staffForm, full_name: e.target.value })
                              }
                              placeholder="เช่น นพ.ภาคิน ใจเย็น"
                              required
                            />
                          </div>
                          <div className="field">
                            <label>แผนก / หน่วยงาน</label>
                            <input
                              className="input"
                              value={staffForm.department}
                              onChange={(e) =>
                                setStaffForm({ ...staffForm, department: e.target.value })
                              }
                              placeholder="เช่น อายุรกรรม, ห้องยา OPD"
                              required
                            />
                          </div>
                        </div>
                        <button className="btn btn-primary" style={{ marginTop: 4 }}>
                          <UserPlus size={15} /> ลงทะเบียนบุคลากร
                        </button>
                      </form>
                    </div>
                  ) : (
                    <div className="sheet" style={{ marginBottom: 16 }}>
                      <div className="empty-state">
                        การเพิ่มหรือลบบัญชีบุคลากรสงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เพื่อความปลอดภัยตามมาตรฐาน RBAC
                      </div>
                    </div>
                  )}

                  <div className="sheet">
                    <div className="sheet-head">
                      <h3>รายชื่อบุคลากรในระบบ ({staffUsers.length} บัญชี)</h3>
                    </div>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>ชื่อผู้ใช้</th>
                            <th>ชื่อ-นามสกุล</th>
                            <th>บทบาท (Role)</th>
                            <th>แผนก</th>
                            {user.role === "admin" && <th>จัดการ</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {staffUsers.map((u) => (
                            <tr key={u.id}>
                              <td className="mono">{u.username}</td>
                              <td><strong>{u.full_name}</strong></td>
                              <td>
                                <span className="badge b-ok">{u.role}</span>
                              </td>
                              <td>{u.department}</td>
                              {user.role === "admin" && (
                                <td>
                                  {u.id !== user.id ? (
                                    <button
                                      className="btn btn-danger btn-sm"
                                      onClick={() => void handleDeleteStaff(u)}
                                    >
                                      <Trash2 size={13} /> ลบ
                                    </button>
                                  ) : (
                                    <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                                      บัญชีปัจจุบัน
                                    </span>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {tab === "transfers" && (
            <>
              <div className="page-head">
                <div>
                  <h2>เบิก-โอนยาระหว่างคลังและหอผู้ป่วย</h2>
                  <p>ตัดสต็อกตาม FEFO อัตโนมัติตอนจัดยา และโอนยอดเข้าหอผู้ป่วยเมื่อยืนยันรับ</p>
                </div>
                <button className="btn btn-primary" onClick={() => setDrawer("new-transfer")}>
                  <Plus size={16} /> สร้างใบเบิกยา
                </button>
              </div>

              <div className="sheet">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>เลขที่ใบเบิก</th>
                        <th>รายการยา</th>
                        <th>เส้นทาง</th>
                        <th>จำนวน / Lot</th>
                        <th>ความคืบหน้า</th>
                        <th>ดำเนินการ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transfers.map((tr) => {
                        const idx = TRF_STEPS.findIndex((s) => s.key === tr.status);
                        const nextLabel = TRF_STEPS[idx]?.nextAction ?? "";
                        return (
                          <tr key={tr.id}>
                            <td className="mono">{tr.transfer_no}</td>
                            <td><strong>{tr.drug_name}</strong></td>
                            <td>
                              {tr.from_location} → <strong>{tr.to_location}</strong>
                            </td>
                            <td>
                              {tr.quantity}{" "}
                              {tr.lot_number && <span className="mono">({tr.lot_number})</span>}
                            </td>
                            <td>
                              <div className="stepper">
                                {TRF_STEPS.map((st, i) => (
                                  <span
                                    key={st.key}
                                    className={`step-dot ${
                                      i < idx ? "done" : i === idx ? "current" : ""
                                    }`}
                                  >
                                    {st.label}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td>
                              {nextLabel && (
                                <button
                                  className="btn btn-primary btn-sm"
                                  onClick={() => void handleAdvanceTransfer(tr)}
                                >
                                  {nextLabel}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {tab === "drugs" && (
            <>
              <div className="page-head">
                <div>
                  <h2>ทะเบียนยาโรงพยาบาล (Hospital Drug Master)</h2>
                  <p>รหัสมาตรฐาน 24 หลัก, รหัส TMT, บัญชียาหลักแห่งชาติ และแท็กความปลอดภัยทางคลินิก</p>
                </div>
                {canManageDrugs && (
                  <button className="btn btn-primary" onClick={() => setDrawer("new-drug")}>
                    <Plus size={16} /> เพิ่มรายการยา
                  </button>
                )}
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <div className="filter-row">
                    {[
                      { id: "all", label: "ทั้งหมด" },
                      { id: "had", label: "HAD" },
                      { id: "lasa", label: "LASA" },
                      { id: "cold", label: "Cold Chain" },
                      { id: "ctrl", label: "ยาควบคุมพิเศษ" },
                    ].map((c) => (
                      <button
                        key={c.id}
                        className={`chip ${drugTag === c.id ? "active" : ""}`}
                        onClick={() =>
                          setDrugTag(c.id as "all" | "had" | "lasa" | "cold" | "ctrl")
                        }
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                  <input
                    className="input"
                    style={{ maxWidth: 280 }}
                    value={drugFilter}
                    onChange={(e) => setDrugFilter(e.target.value)}
                    placeholder="ค้นหาชื่อยา, TMT หรือรหัส 24 หลัก"
                  />
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>รหัส TMT / 24 หลัก</th>
                        <th>ชื่อสามัญ / ชื่อการค้า</th>
                        <th>ความแรง</th>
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
                            <div style={{ color: "var(--muted)", fontSize: "0.8rem" }}>
                              {d.brand_name}
                            </div>
                          </td>
                          <td>
                            {d.dosage_form} {d.strength}
                          </td>
                          <td>
                            {d.min_stock}–{d.max_stock} {d.base_unit} (฿{d.unit_cost_thb})
                          </td>
                          <td>
                            {d.is_had && <span className="badge b-danger">HAD</span>}
                            {d.is_lasa && <span className="badge b-warn">LASA</span>}
                            {d.is_cold_chain && <span className="badge b-neutral">Cold Chain</span>}
                            {d.controlled_schedule !== "none" && (
                              <span className="badge b-danger">
                                {d.controlled_schedule === "narcotic_ys2" ? "ย.ส.2" : "ว.จ.2"}
                              </span>
                            )}
                            <span className="badge b-ok">บัญชี {d.nlem_category}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {tab === "lots" && (
            <>
              <div className="page-head">
                <div>
                  <h2>รับยาเข้าคลัง (GRN) และเรียกคืนยา (Drug Recall)</h2>
                  <p>ตรวจสอบย้อนกลับได้จากเลข Lot เดียวว่ายาเหลือที่คลังไหนและจ่ายให้ผู้ป่วย HN ใดแล้ว</p>
                </div>
                {canReceiveLot && (
                  <button className="btn btn-primary" onClick={() => setDrawer("new-lot")}>
                    <Plus size={16} /> รับยาเข้าคลัง (GRN)
                  </button>
                )}
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <h3>ตรวจสอบและสั่งกักกัน Lot ที่มีปัญหา (Drug Recall)</h3>
                </div>
                <div className="filter-row" style={{ marginBottom: 12 }}>
                  <input
                    className="input"
                    style={{ maxWidth: 230 }}
                    value={recallQuery}
                    onChange={(e) => setRecallQuery(e.target.value)}
                    placeholder="เลข Lot เช่น AMOX-2026-B7"
                  />
                  <input
                    className="input"
                    style={{ maxWidth: 260 }}
                    value={recallReason}
                    onChange={(e) => setRecallReason(e.target.value)}
                    placeholder="เหตุผลการเรียกคืน"
                  />
                  <button className="btn btn-primary" onClick={() => void handleRecallSearch()}>
                    <Search size={15} /> ตรวจสอบย้อนกลับ
                  </button>
                  {canManageDrugs && (
                    <button
                      className="btn btn-danger"
                      onClick={() => void handleQuarantineRecall()}
                    >
                      <AlertTriangle size={15} /> กักกัน / ระงับการจ่าย Lot นี้
                    </button>
                  )}
                </div>

                {recallResult && (
                  <div>
                    <p style={{ fontSize: "0.9rem" }}>
                      คงเหลือในคลัง <strong>{recallResult.total_remaining_units}</strong> หน่วย •
                      จ่ายให้ผู้ป่วยแล้ว <strong>{recallResult.total_dispensed_units}</strong> หน่วย
                    </p>
                    {recallResult.dispensed_patients.length > 0 && (
                      <div className="table-wrap">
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
                                  <span className="badge b-warn">{pt.status}</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <h3>สต็อกตาม Lot ทั้งหมด (เรียงตาม FEFO)</h3>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>ยา</th>
                        <th>Lot / Barcode</th>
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
                          <td><strong>{drugNameById(l.drug_id)}</strong></td>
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
                                  ? "b-ok"
                                  : l.status === "recalled"
                                  ? "b-danger"
                                  : "b-neutral"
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
              </div>
            </>
          )}

          {tab === "reports" && compliance && (
            <>
              <div className="page-head">
                <div>
                  <h2>รายงาน อย. และประมวลผลสั่งซื้ออัตโนมัติ (PO)</h2>
                  <p>ส่งออกเป็นไฟล์ CSV (UTF-8 BOM) เปิดใช้งานใน Excel ภาษาไทยได้ทันที</p>
                </div>
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <h3>รายงานยาเสพติด / วัตถุออกฤทธิ์ (ย.ส.2 / ว.จ.2)</h3>
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() =>
                      void handleExportCsv(
                        "FDA Controlled Drugs (YS2/WJ2)",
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
                    <Download size={14} /> ส่งออก CSV (อย.)
                  </button>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Rx / HN</th>
                        <th>ผู้ป่วย</th>
                        <th>ยา / Lot</th>
                        <th>จำนวน</th>
                        <th>ผู้จ่าย + ผู้ร่วมลงนาม</th>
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
                            <span className="badge b-ok">{r.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="sheet">
                <div className="sheet-head">
                  <h3>
                    รายการแนะนำสั่งซื้อ (ต่ำกว่า Min-Stock) • มูลค่าคลังรวม ฿
                    {compliance.total_inventory_value_thb.toLocaleString()}
                  </h3>
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() =>
                      void handleExportCsv(
                        "PO Reorder Suggestions",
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
                    <Download size={14} /> ส่งออก CSV (PO)
                  </button>
                </div>
                {compliance.reorder_suggestions.length === 0 ? (
                  <div className="empty-state">สต็อกยาทุกรายการอยู่ในเกณฑ์ Min-Max ปกติ</div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>รหัส 24 หลัก</th>
                          <th>ชื่อยา</th>
                          <th>คงเหลือ / Min–Max</th>
                          <th>แนะนำสั่งซื้อ</th>
                          <th>งบประมาณประมาณการ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {compliance.reorder_suggestions.map((r) => (
                          <tr key={r.drug_id}>
                            <td className="mono">{r.code_24}</td>
                            <td><strong>{r.drug_name}</strong></td>
                            <td>
                              <strong style={{ color: "var(--critical)" }}>{r.on_hand}</strong> /{" "}
                              {r.min_stock}–{r.max_stock}
                            </td>
                            <td><strong>{r.suggested_order_qty}</strong></td>
                            <td>฿{r.estimated_cost_thb.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "audit" && audit && (
            <>
              <div className="page-head">
                <div>
                  <h2>ประวัติการตรวจสอบย้อนหลัง (Immutable Audit Log)</h2>
                  <p>เชื่อมโยงทุกธุรกรรมด้วย SHA-256 Hash Chain เพื่อป้องกันการแก้ไขย้อนหลัง</p>
                </div>
                <span className={`badge ${audit.chain_valid ? "b-ok" : "b-danger"}`}>
                  {audit.chain_valid ? "Hash Chain ถูกต้องสมบูรณ์" : "พบการแก้ไขข้อมูล"}
                </span>
              </div>

              {dlpStatus && (
                <div className="sheet" style={{ marginBottom: 16 }}>
                  <div className="sheet-head" style={{ marginBottom: 12 }}>
                    <div>
                      <h3 style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <Lock size={16} color="var(--brand)" /> ศูนย์ป้องกันข้อมูลรั่วไหล (DLP &amp; PDPA)
                      </h3>
                      <p style={{ fontSize: "0.82rem", color: "var(--muted)", marginTop: 2 }}>
                        เข้ารหัสข้อมูลผู้ป่วยใน SQLite • ปกปิดชื่อ/HN ตามบทบาท • ลายน้ำ CSV + จำกัดโควต้าส่งออก • ล็อกอัตโนมัติเมื่อไม่ได้ใช้งาน 15 นาที
                      </p>
                    </div>
                    <span className="badge b-ok">DLP Active</span>
                  </div>
                  <div className="kpi-grid" style={{ marginBottom: 0 }}>
                    <div className="kpi">
                      <div className="kpi-label">การเข้ารหัสข้อมูลผู้ป่วย (At-Rest)</div>
                      <div className="kpi-value" style={{ fontSize: "1.05rem" }}>
                        {dlpStatus.phi_encryption_at_rest}
                      </div>
                      <div className="kpi-sub">96-bit Random Nonce แยกทุกรายการ</div>
                    </div>
                    <div className="kpi">
                      <div className="kpi-label">PDPA Role Masking</div>
                      <div className="kpi-value" style={{ fontSize: "1.05rem" }}>
                        {dlpStatus.pdpa_role_masking_enabled ? "เปิดใช้งาน" : "ปิด"}
                      </div>
                      <div className="kpi-sub">
                        {dlpStatus.cache_control_no_store
                          ? "Cache-Control: no-store + X-Frame-Options: DENY"
                          : "มาตรฐาน"}
                      </div>
                    </div>
                    <div className="kpi">
                      <div className="kpi-label">โควต้าส่งออก CSV / Brute-Force</div>
                      <div className="kpi-value" style={{ fontSize: "1.05rem" }}>
                        {dlpStatus.max_exports_per_10m} ครั้ง / 10 นาที
                      </div>
                      <div className="kpi-sub">
                        ล็อกบัญชีอัตโนมัติเมื่อผิด {dlpStatus.max_failed_logins} ครั้ง
                      </div>
                    </div>
                    <div className="kpi">
                      <div className="kpi-label">เหตุการณ์ที่ถูกบล็อก / บัญชีถูกล็อก</div>
                      <div
                        className="kpi-value"
                        style={{
                          fontSize: "1.05rem",
                          color:
                            dlpStatus.blocked_exfiltration_attempts > 0 ||
                            dlpStatus.active_lockouts > 0
                              ? "var(--critical)"
                              : "var(--ink)",
                        }}
                      >
                        {dlpStatus.blocked_exfiltration_attempts} ครั้ง / {dlpStatus.active_lockouts} บัญชี
                      </div>
                      <div className="kpi-sub">บันทึกทุกเหตุการณ์ลง SHA-256 Audit Chain</div>
                    </div>
                  </div>
                </div>
              )}

              <div className="sheet">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>วันเวลา</th>
                        <th>ผู้ดำเนินการ / Co-signer</th>
                        <th>เหตุการณ์</th>
                        <th>รายละเอียด</th>
                        <th>Hash</th>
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
                            <span className="badge b-neutral">{entry.action}</span>
                          </td>
                          <td>{entry.details}</td>
                          <td className="mono">{entry.entry_hash.slice(0, 12)}…</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {tab === "packages" && (
            <>
              <div className="page-head">
                <div>
                  <h2>โครงสร้างแพ็กเกจ GJSoftware</h2>
                  <p>ต่อยอดจากโมเดลไม่จำกัดจำนวนเครื่อง อัปเกรดจ่ายเฉพาะส่วนต่างสำหรับสถานพยาบาลทุกระดับ</p>
                </div>
              </div>
              <div className="pkg-grid">
                {packages.map((pkg) => (
                  <div className="pkg-card" key={pkg.code}>
                    <span className="badge b-ok">{pkg.comparable_cw}</span>
                    <h3 style={{ margin: "6px 0 4px" }}>{pkg.name}</h3>
                    <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                      {pkg.target_facility}
                    </div>
                    <div style={{ fontSize: "0.82rem", fontWeight: 600, marginTop: 4 }}>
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
            </>
          )}
        </main>
      </div>

      {/* Slide-over drawer for Patient Medication History */}
      {selectedPatient && (
        <div className="drawer-backdrop no-print" onClick={() => setSelectedPatient(null)}>
          <div className="drawer" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <h3>{selectedPatient.patient_name}</h3>
                <div className="mono" style={{ fontSize: "0.84rem", color: "var(--muted)" }}>
                  {selectedPatient.patient_hn} • สิทธิ์ {selectedPatient.coverage_scheme} •{" "}
                  {selectedPatient.last_visit_type}
                  {selectedPatient.last_ward_code ? ` (${selectedPatient.last_ward_code})` : ""}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setSelectedPatient(null)}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: "0.82rem", color: "var(--muted)", marginBottom: 4 }}>
                ประวัติแพ้ยา (Allergy Profile)
              </div>
              {selectedPatient.allergies.length === 0 ? (
                <span className="badge b-ok">ไม่พบประวัติแพ้ยา</span>
              ) : (
                selectedPatient.allergies.map((a) => (
                  <span key={a} className="badge b-danger" style={{ marginRight: 6 }}>
                    แพ้ยา: {a}
                  </span>
                ))
              )}
            </div>

            {canPrescribe && !selectedPatient.patient_hn.includes("***") && (
              <button
                className="btn btn-primary"
                style={{ width: "100%", marginBottom: 16 }}
                onClick={() => {
                  setRxForm((prev) => ({
                    ...prev,
                    patient_hn: selectedPatient.patient_hn,
                    patient_name: selectedPatient.patient_name,
                    coverage_scheme: selectedPatient.coverage_scheme,
                    visit_type: selectedPatient.last_visit_type,
                    ward_code: selectedPatient.last_ward_code ?? "",
                    allergies: selectedPatient.allergies.join(", "),
                  }));
                  setSelectedPatient(null);
                  setDrawer("new-rx");
                }}
              >
                <Plus size={15} /> สั่งจ่ายยาใหม่ให้ผู้ป่วยรายนี้
              </button>
            )}

            <h4 style={{ marginBottom: 10 }}>
              ประวัติการรับยาย้อนหลัง ({selectedPatient.dispense_history.length} รายการ)
            </h4>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {selectedPatient.dispense_history.map((h, idx) => (
                <div
                  key={`${h.rx_id}-${idx}`}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: "10px 12px",
                    background: "var(--surface-alt)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong>{h.drug_name}</strong>
                    <span className="badge b-ok">{h.status}</span>
                  </div>
                  <div className="mono" style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: 2 }}>
                    {h.rx_no} • {new Date(h.created_at).toLocaleString("th-TH")} • Lot:{" "}
                    {h.lot_number ?? "รอจัดสรร FEFO"}
                  </div>
                  <div style={{ fontSize: "0.86rem", marginTop: 6 }}>
                    จำนวน <strong>{h.quantity}</strong> หน่วย • วิธีใช้: {h.dosage_instruction}
                  </div>
                  {(h.dispensed_by || h.co_signer) && (
                    <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: 4 }}>
                      ผู้จ่าย: {h.dispensed_by ?? "-"}
                      {h.co_signer ? ` • ผู้ร่วมลงนาม: ${h.co_signer}` : ""}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Slide-over drawers for clean, focused data entry */}
      {drawer && (
        <div className="drawer-backdrop no-print" onClick={() => setDrawer(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            {drawer === "new-rx" && (
              <form onSubmit={(e) => void handleCreateRx(e)}>
                <div className="drawer-head">
                  <h3>สั่งจ่ายยาใหม่ (e-Prescription)</h3>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setDrawer(null)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>HN ผู้ป่วย</label>
                    <input
                      className="input"
                      value={rxForm.patient_hn}
                      onChange={(e) => setRxForm({ ...rxForm, patient_hn: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>ชื่อ-นามสกุลผู้ป่วย</label>
                    <input
                      className="input"
                      value={rxForm.patient_name}
                      onChange={(e) => setRxForm({ ...rxForm, patient_name: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>แผนก</label>
                    <select
                      className="select"
                      value={rxForm.visit_type}
                      onChange={(e) => setRxForm({ ...rxForm, visit_type: e.target.value })}
                    >
                      <option value="OPD">OPD (ผู้ป่วยนอก)</option>
                      <option value="IPD">IPD (ผู้ป่วยใน)</option>
                      <option value="ER">ER (ฉุกเฉิน)</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>สิทธิ์การรักษา</label>
                    <select
                      className="select"
                      value={rxForm.coverage_scheme}
                      onChange={(e) => setRxForm({ ...rxForm, coverage_scheme: e.target.value })}
                    >
                      <option value="UC">UC (บัตรทอง)</option>
                      <option value="SSS">SSS (ประกันสังคม)</option>
                      <option value="OFC">OFC (ข้าราชการ)</option>
                      <option value="SELF">ชำระเงินเอง</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label>ประวัติแพ้ยา (คั่นด้วยจุลภาค)</label>
                  <input
                    className="input"
                    value={rxForm.allergies}
                    onChange={(e) => setRxForm({ ...rxForm, allergies: e.target.value })}
                    placeholder="เช่น Penicillin, Sulfa"
                  />
                </div>
                <div className="field">
                  <label>รายการยา</label>
                  <select
                    className="select"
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
                <div className="field-row">
                  <div className="field">
                    <label>จำนวน</label>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      value={rxForm.quantity}
                      onChange={(e) =>
                        setRxForm({ ...rxForm, quantity: Number(e.target.value) || 1 })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>หอผู้ป่วย (ถ้าเป็น IPD)</label>
                    <input
                      className="input"
                      value={rxForm.ward_code}
                      onChange={(e) => setRxForm({ ...rxForm, ward_code: e.target.value })}
                      placeholder="เช่น WARD-ICU"
                    />
                  </div>
                </div>
                <div className="field">
                  <label>วิธีใช้ยา (Sig)</label>
                  <input
                    className="input"
                    value={rxForm.dosage_instruction}
                    onChange={(e) => setRxForm({ ...rxForm, dosage_instruction: e.target.value })}
                    required
                  />
                </div>
                <button className="btn btn-primary" style={{ width: "100%", marginTop: 8 }}>
                  ส่งใบสั่งยาเข้าห้องยา
                </button>
              </form>
            )}

            {drawer === "new-lot" && (
              <form onSubmit={(e) => void handleReceiveLot(e)}>
                <div className="drawer-head">
                  <h3>รับยาเข้าคลัง (GRN)</h3>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setDrawer(null)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="field">
                  <label>รายการยา</label>
                  <select
                    className="select"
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
                <div className="field-row">
                  <div className="field">
                    <label>คลังปลายทาง</label>
                    <input
                      className="input"
                      value={grnForm.location_code}
                      onChange={(e) => setGrnForm({ ...grnForm, location_code: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>จำนวน (หน่วยย่อย)</label>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      value={grnForm.qty_on_hand}
                      onChange={(e) =>
                        setGrnForm({ ...grnForm, qty_on_hand: Number(e.target.value) || 1 })
                      }
                      required
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>เลข Lot</label>
                    <input
                      className="input"
                      value={grnForm.lot_number}
                      onChange={(e) => setGrnForm({ ...grnForm, lot_number: e.target.value })}
                      placeholder="LOT-2026-Z1"
                      required
                    />
                  </div>
                  <div className="field">
                    <label>วันหมดอายุ</label>
                    <input
                      className="input"
                      type="date"
                      value={grnForm.expiry_date}
                      onChange={(e) => setGrnForm({ ...grnForm, expiry_date: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div className="field">
                  <label>บริษัทผู้จำหน่าย</label>
                  <input
                    className="input"
                    value={grnForm.vendor}
                    onChange={(e) => setGrnForm({ ...grnForm, vendor: e.target.value })}
                    required
                  />
                </div>
                <div className="field">
                  <label>Unit Barcode</label>
                  <input
                    className="input"
                    value={grnForm.unit_barcode}
                    onChange={(e) => setGrnForm({ ...grnForm, unit_barcode: e.target.value })}
                    placeholder="GJ-LOT-..."
                    required
                  />
                </div>
                <button className="btn btn-primary" style={{ width: "100%", marginTop: 8 }}>
                  บันทึกรับยาเข้าคลัง
                </button>
              </form>
            )}

            {drawer === "new-transfer" && (
              <form onSubmit={(e) => void handleCreateTransfer(e)}>
                <div className="drawer-head">
                  <h3>สร้างใบเบิกยาระหว่างแผนก</h3>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setDrawer(null)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="field">
                  <label>รายการยา</label>
                  <select
                    className="select"
                    value={transferForm.drug_id}
                    onChange={(e) => setTransferForm({ ...transferForm, drug_id: e.target.value })}
                  >
                    {drugs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.generic_name} {d.strength}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>จากคลัง</label>
                    <input
                      className="input"
                      value={transferForm.from_location}
                      onChange={(e) =>
                        setTransferForm({ ...transferForm, from_location: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="field">
                    <label>ไปยังหอผู้ป่วย / ห้องยา</label>
                    <input
                      className="input"
                      value={transferForm.to_location}
                      onChange={(e) =>
                        setTransferForm({ ...transferForm, to_location: e.target.value })
                      }
                      required
                    />
                  </div>
                </div>
                <div className="field">
                  <label>จำนวนที่เบิก</label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    value={transferForm.quantity}
                    onChange={(e) =>
                      setTransferForm({ ...transferForm, quantity: Number(e.target.value) || 1 })
                    }
                    required
                  />
                </div>
                <button className="btn btn-primary" style={{ width: "100%", marginTop: 8 }}>
                  ส่งคำขอเบิกยา
                </button>
              </form>
            )}

            {drawer === "new-drug" && (
              <form onSubmit={(e) => void handleCreateDrug(e)}>
                <div className="drawer-head">
                  <h3>เพิ่มรายการยาใหม่</h3>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setDrawer(null)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>รหัส 24 หลัก</label>
                    <input
                      className="input"
                      value={newDrug.code_24}
                      onChange={(e) => setNewDrug({ ...newDrug, code_24: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>รหัส TMT</label>
                    <input
                      className="input"
                      value={newDrug.tmt_code}
                      onChange={(e) => setNewDrug({ ...newDrug, tmt_code: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>Generic Name</label>
                    <input
                      className="input"
                      value={newDrug.generic_name}
                      onChange={(e) => setNewDrug({ ...newDrug, generic_name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Brand Name</label>
                    <input
                      className="input"
                      value={newDrug.brand_name}
                      onChange={(e) => setNewDrug({ ...newDrug, brand_name: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>ความแรง</label>
                    <input
                      className="input"
                      value={newDrug.strength}
                      onChange={(e) => setNewDrug({ ...newDrug, strength: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>บาร์โค้ด</label>
                    <input
                      className="input"
                      value={newDrug.barcode}
                      onChange={(e) => setNewDrug({ ...newDrug, barcode: e.target.value })}
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>Min Stock</label>
                    <input
                      className="input"
                      type="number"
                      value={newDrug.min_stock}
                      onChange={(e) =>
                        setNewDrug({ ...newDrug, min_stock: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Max Stock</label>
                    <input
                      className="input"
                      type="number"
                      value={newDrug.max_stock}
                      onChange={(e) =>
                        setNewDrug({ ...newDrug, max_stock: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                </div>
                <div className="field">
                  <label>กลุ่มยาควบคุม</label>
                  <select
                    className="select"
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
                <div className="filter-row" style={{ marginBottom: 14 }}>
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
                </div>
                <button className="btn btn-primary" style={{ width: "100%" }}>
                  บันทึกรายการยา
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {printRx && (
        <div className="modal-backdrop" onClick={() => setPrintRx(null)}>
          <div className="label-sheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>โรงพยาบาล GJSoftware — ฉลากยา</strong>
              <span className="mono">{printRx.rx_no}</span>
            </div>
            <div
              style={{
                fontSize: "0.86rem",
                margin: "8px 0",
                borderBottom: "1px dashed #94a3b8",
                paddingBottom: 8,
              }}
            >
              <div>
                <strong>ผู้ป่วย:</strong> {printRx.patient_name} ({printRx.patient_hn})
              </div>
              <div>
                <strong>สิทธิ์:</strong> {printRx.coverage_scheme} • <strong>แผนก:</strong>{" "}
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
                  <div className="badge b-danger" style={{ marginTop: 4 }}>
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
                  fill="#102027"
                />
              ))}
              <text x="140" y="42" textAnchor="middle" fontSize="10" fontFamily="monospace">
                {printRx.rx_no} | {printRx.patient_hn}
              </text>
            </svg>
            <div className="filter-row no-print" style={{ marginTop: 14 }}>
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

      {toast && (
        <div className={`toast no-print ${toast.kind === "ok" ? "toast-ok" : "toast-err"}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
