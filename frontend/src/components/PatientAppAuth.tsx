import { useState } from "react";
import { LogIn, UserPlus } from "lucide-react";
import { api } from "../api";
import type { PatientPortalView } from "../types";
import { LocationPickerMap } from "./LocationPickerMap";
import { PDPA_CONSENT_VERSION, PdpaConsentDoc } from "./PdpaConsentDoc";

interface PatientAppAuthProps {
  onSuccess: (view: PatientPortalView, message: string) => void;
  onError: (message: string) => void;
  onModeChange?: (isRegister: boolean) => void;
}

export function PatientAppAuth({
  onSuccess,
  onError,
  onModeChange,
}: PatientAppAuthProps) {
  const [subMode, setSubMode] = useState<"login" | "register">("login");

  // Login state
  const [portalHn, setPortalHn] = useState("HN6901042");
  const [portalName, setPortalName] = useState("นายสมชาย วัฒนากูล");

  // Register state
  const [regHn, setRegHn] = useState("");
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regDob, setRegDob] = useState("");
  const [regScheme, setRegScheme] = useState("UC");
  const [regAllergies, setRegAllergies] = useState("");
  const [regAddress, setRegAddress] = useState("");
  const [regLat, setRegLat] = useState<number | null>(null);
  const [regLng, setRegLng] = useState<number | null>(null);
  const [pdpaAccepted, setPdpaAccepted] = useState(false);
  const [locationAccepted, setLocationAccepted] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: "login" | "register") => {
    setSubMode(next);
    onModeChange?.(next === "register");
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const view = await api.patientPortalLookup(portalHn, portalName);
      onSuccess(view, `เข้าสู่ระบบผู้ป่วย ${view.patient_name} (${view.patient_hn}) เรียบร้อยแล้ว`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "ไม่พบข้อมูลผู้ป่วย");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdpaAccepted) {
      onError("กรุณาอ่านและติ๊กยืนยันความยินยอมตาม พ.ร.บ. PDPA พ.ศ. 2562 ก่อนสมัครใช้งาน");
      return;
    }
    setSubmitting(true);
    try {
      const allergies = regAllergies
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const view = await api.patientPortalRegister({
        patient_hn: regHn.trim() || null,
        patient_name: regName.trim(),
        phone: regPhone.trim(),
        date_of_birth: regDob.trim(),
        coverage_scheme: regScheme,
        allergies,
        address: regAddress.trim(),
        latitude: locationAccepted ? regLat : null,
        longitude: locationAccepted ? regLng : null,
        pdpa_consent: pdpaAccepted,
        pdpa_consent_version: PDPA_CONSENT_VERSION,
        location_consent: locationAccepted,
      });
      onSuccess(
        view,
        `สมัครใช้งานแอปผู้ป่วยสำเร็จ! เลข HN ของท่านคือ ${view.patient_hn} (บันทึกความยินยอม PDPA แล้ว)`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "สมัครใช้งานไม่สำเร็จ");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="patient-subtabs">
        <button
          type="button"
          className={`chip ${subMode === "login" ? "active" : ""}`}
          onClick={() => switchMode("login")}
        >
          <LogIn size={13} style={{ marginRight: 4, verticalAlign: "-2px" }} />
          ลงชื่อเข้าใช้งาน (ลงทะเบียนไว้แล้ว)
        </button>
        <button
          type="button"
          className={`chip ${subMode === "register" ? "active" : ""}`}
          onClick={() => switchMode("register")}
        >
          <UserPlus size={13} style={{ marginRight: 4, verticalAlign: "-2px" }} />
          สมัครใช้งานแอปผู้ป่วยใหม่
        </button>
      </div>

      {subMode === "login" ? (
        <form onSubmit={(e) => void handleLogin(e)}>
          <div className="field">
            <label>เลขประจำตัวผู้ป่วย (HN)</label>
            <input
              className="input"
              value={portalHn}
              onChange={(e) => setPortalHn(e.target.value)}
              placeholder="เช่น HN6901042"
              required
            />
          </div>
          <div className="field">
            <label>ชื่อผู้ป่วยที่ลงทะเบียนไว้ (เพื่อยืนยันตัวตน)</label>
            <input
              className="input"
              value={portalName}
              onChange={(e) => setPortalName(e.target.value)}
              placeholder="เช่น นายสมชาย วัฒนากูล"
              required
            />
          </div>
          <button
            className="btn btn-primary"
            style={{ width: "100%", marginTop: 4 }}
            disabled={submitting}
          >
            {submitting ? "กำลังตรวจสอบ..." : "เข้าสู่แอปผู้ป่วย & จัดการพิกัด/รายการยา"}
          </button>
          <div style={{ marginTop: 12, fontSize: "0.78rem", color: "var(--muted)" }}>
            เมื่อเข้าสู่ระบบแล้ว ท่านสามารถดูรายการยา ตรวจสอบความยินยอม PDPA
            และกดอัปเดตพิกัดที่อยู่จัดส่งยาได้ทันที
          </div>
        </form>
      ) : (
        <form onSubmit={(e) => void handleRegister(e)}>
          <div className="field-row">
            <div className="field">
              <label>ชื่อ-นามสกุลผู้ป่วย *</label>
              <input
                className="input"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="เช่น นางสาวกานดา ใจสุข"
                required
              />
            </div>
            <div className="field">
              <label>เลข HN (ถ้ามี / เว้นว่างเพื่อออกใหม่)</label>
              <input
                className="input"
                value={regHn}
                onChange={(e) => setRegHn(e.target.value)}
                placeholder="เว้นว่าง = ออก HN อัตโนมัติ"
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label>เบอร์โทรศัพท์ติดต่อ *</label>
              <input
                className="input"
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                placeholder="08x-xxx-xxxx"
                required
              />
            </div>
            <div className="field">
              <label>สิทธิ์การรักษา</label>
              <select
                className="select"
                value={regScheme}
                onChange={(e) => setRegScheme(e.target.value)}
              >
                <option value="UC">บัตรทอง (UC)</option>
                <option value="SSS">ประกันสังคม (SSS)</option>
                <option value="OFC">ข้าราชการ (OFC)</option>
                <option value="SELF">ชำระเงินเอง (SELF)</option>
              </select>
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label>วันเดือนปีเกิด</label>
              <input
                className="input"
                type="date"
                value={regDob}
                onChange={(e) => setRegDob(e.target.value)}
              />
            </div>
            <div className="field">
              <label>ประวัติแพ้ยา (คั่นด้วยจุลภาค)</label>
              <input
                className="input"
                value={regAllergies}
                onChange={(e) => setRegAllergies(e.target.value)}
                placeholder="เช่น Penicillin, Sulfa (ถ้าไม่มีเว้นว่าง)"
              />
            </div>
          </div>

          <div className="field">
            <label>ที่อยู่ปัจจุบัน / ที่อยู่จัดส่งยา *</label>
            <input
              className="input"
              value={regAddress}
              onChange={(e) => setRegAddress(e.target.value)}
              placeholder="บ้านเลขที่ ถนน แขวง/ตำบล เขต/อำเภอ จังหวัด รหัสไปรษณีย์"
              required
            />
          </div>

          <div className="gps-capture-box">
            <LocationPickerMap
              address={regAddress}
              latitude={regLat}
              longitude={regLng}
              onChange={({ latitude, longitude, resolvedAddress }) => {
                setRegLat(latitude);
                setRegLng(longitude);
                if (latitude !== null) setLocationAccepted(true);
                if (!regAddress.trim() && resolvedAddress) {
                  setRegAddress(resolvedAddress);
                }
              }}
              height={210}
            />
          </div>

          <PdpaConsentDoc
            pdpaAccepted={pdpaAccepted}
            onPdpaChange={setPdpaAccepted}
            locationAccepted={locationAccepted}
            onLocationChange={setLocationAccepted}
            compact
          />

          <button
            className="btn btn-primary"
            style={{ width: "100%", marginTop: 12 }}
            disabled={submitting || !pdpaAccepted}
          >
            {submitting
              ? "กำลังลงทะเบียน..."
              : "ยืนยันความยินยอม PDPA และสมัครใช้งานแอปผู้ป่วย"}
          </button>
        </form>
      )}
    </div>
  );
}
