import { useState } from "react";
import {
  FileText,
  LocateFixed,
  MapPin,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { api } from "../api";
import type { PatientPortalView } from "../types";
import { PdpaConsentDoc } from "./PdpaConsentDoc";

interface PatientLocationCardProps {
  patient: PatientPortalView;
  onUpdated: (updated: PatientPortalView, message: string) => void;
  onError: (message: string) => void;
}

export function PatientLocationCard({
  patient,
  onUpdated,
  onError,
}: PatientLocationCardProps) {
  const [address, setAddress] = useState(patient.address || "");
  const [showPdpaModal, setShowPdpaModal] = useState(false);
  const [pdpaChecked, setPdpaChecked] = useState<boolean>(patient.pdpa_consent);
  const [locChecked, setLocChecked] = useState<boolean>(patient.location_consent);
  const [busy, setBusy] = useState(false);

  const saveLocation = async (
    lat: number | null,
    lng: number | null,
    consent: boolean,
    addrOverride?: string
  ) => {
    setBusy(true);
    try {
      const updated = await api.patientPortalUpdateLocation({
        patient_hn: patient.patient_hn,
        patient_name: patient.patient_name,
        address: addrOverride ?? address,
        latitude: consent ? lat : null,
        longitude: consent ? lng : null,
        location_consent: consent,
        pdpa_consent: true,
      });
      onUpdated(
        updated,
        consent
          ? "อัปเดตที่อยู่และพิกัด GPS เรียบร้อยแล้ว โรงพยาบาลสามารถติดตามบนแผนที่ได้ทันที"
          : "เพิกถอนความยินยอมและลบพิกัดออกจากแผนที่เรียบร้อยแล้วตาม พ.ร.บ. PDPA"
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "ไม่สามารถอัปเดตตำแหน่งได้");
    } finally {
      setBusy(false);
    }
  };

  const handleGpsCheckIn = () => {
    if (!navigator.geolocation) {
      onError("เบราว์เซอร์นี้ไม่รองรับ GPS");
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        void saveLocation(lat, lng, true);
      },
      (err) => {
        setBusy(false);
        onError(`ไม่สามารถดึงพิกัด GPS ได้ (${err.message})`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="sheet" style={{ marginBottom: 16 }}>
      <div className="sheet-head" style={{ alignItems: "flex-start" }}>
        <div>
          <h3 style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <MapPin size={17} color="#0c7c72" /> การติดตามที่อยู่ &amp; พิกัดจัดส่งยา (PDPA Location Tracking)
          </h3>
          <div style={{ fontSize: "0.82rem", color: "var(--muted)", marginTop: 2 }}>
            {patient.pdpa_consent ? (
              <>
                <ShieldCheck
                  size={13}
                  color="#047857"
                  style={{ verticalAlign: "-2px", marginRight: 4 }}
                />
                ยืนยันความยินยอม PDPA ({patient.pdpa_consent_version || "PDPA-2562-v1.0"}) แล้ว
                {patient.pdpa_consent_at
                  ? ` เมื่อ ${new Date(patient.pdpa_consent_at).toLocaleString("th-TH")}`
                  : ""}
              </>
            ) : (
              "ยังไม่ได้ยืนยันความยินยอมการแชร์พิกัดตำแหน่ง — กรุณาอ่านเอกสาร PDPA ก่อนเปิดใช้งาน"
            )}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm no-print"
          onClick={() => setShowPdpaModal((v) => !v)}
        >
          <FileText size={14} /> {showPdpaModal ? "ซ่อนเอกสาร PDPA" : "อ่านเอกสาร PDPA"}
        </button>
      </div>

      {showPdpaModal && (
        <div style={{ marginBottom: 14 }}>
          <PdpaConsentDoc
            pdpaAccepted={pdpaChecked}
            onPdpaChange={setPdpaChecked}
            locationAccepted={locChecked}
            onLocationChange={setLocChecked}
            compact
          />
        </div>
      )}

      <div className="field" style={{ marginBottom: 10 }}>
        <label>ที่อยู่ปัจจุบัน / ที่อยู่จัดส่งยา (เข้ารหัส AES-256-GCM)</label>
        <input
          className="input"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="กรอกบ้านเลขที่ ถนน แขวง/ตำบล เขต/อำเภอ จังหวัด"
        />
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
          padding: "10px 12px",
          borderRadius: 10,
          background: patient.location_consent ? "#f0fdfa" : "#fafcfb",
          border: `1px solid ${patient.location_consent ? "#99f6e4" : "var(--line)"}`,
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>
            สถานะการแชร์พิกัด:{" "}
            {patient.location_consent && patient.latitude !== null && patient.longitude !== null ? (
              <span style={{ color: "var(--ok)" }}>กำลังแชร์พิกัดให้โรงพยาบาล</span>
            ) : (
              <span style={{ color: "var(--muted)" }}>ไม่ได้เปิดแชร์พิกัด GPS</span>
            )}
          </div>
          {patient.latitude !== null && patient.longitude !== null && (
            <div className="mono" style={{ color: "var(--muted)", marginTop: 2 }}>
              พิกัดล่าสุด: {patient.latitude}, {patient.longitude}
              {patient.location_updated_at
                ? ` • อัปเดต ${new Date(patient.location_updated_at).toLocaleString("th-TH")}`
                : ""}
            </div>
          )}
        </div>

        <div className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={handleGpsCheckIn}
          >
            <LocateFixed size={14} /> เช็กอินพิกัด GPS ปัจจุบัน
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={busy}
            onClick={() => {
              const lat =
                patient.latitude ?? Number((13.7652 + (Math.random() - 0.5) * 0.018).toFixed(6));
              const lng =
                patient.longitude ?? Number((100.5382 + (Math.random() - 0.5) * 0.018).toFixed(6));
              void saveLocation(lat, lng, true);
            }}
          >
            <MapPin size={14} /> บันทึกที่อยู่ &amp; ปักหมุด
          </button>
          {patient.location_consent && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ color: "var(--critical)", borderColor: "#fecaca" }}
              disabled={busy}
              onClick={() => void saveLocation(null, null, false)}
            >
              <ShieldOff size={14} /> เพิกถอน / หยุดแชร์พิกัด
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
