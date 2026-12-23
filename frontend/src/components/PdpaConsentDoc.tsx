import { FileText, Lock, ShieldCheck } from "lucide-react";

export const PDPA_CONSENT_VERSION = "PDPA-2562-v1.0";

interface PdpaConsentDocProps {
  pdpaAccepted: boolean;
  onPdpaChange: (checked: boolean) => void;
  locationAccepted: boolean;
  onLocationChange: (checked: boolean) => void;
  compact?: boolean;
}

export function PdpaConsentDoc({
  pdpaAccepted,
  onPdpaChange,
  locationAccepted,
  onLocationChange,
  compact = false,
}: PdpaConsentDocProps) {
  return (
    <div className="pdpa-box">
      <div className="pdpa-header">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <ShieldCheck size={18} color="#0c7c72" />
          <strong>
            ประกาศความเป็นส่วนตัวและหนังสือให้ความยินยอม (พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562)
          </strong>
        </div>
        <span className="badge b-ok">{PDPA_CONSENT_VERSION}</span>
      </div>

      <div className={`pdpa-scroll ${compact ? "compact" : ""}`}>
        <p style={{ marginTop: 0 }}>
          <strong>
            <FileText size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
            1. วัตถุประสงค์ในการเก็บรวบรวม ใช้ และเปิดเผยข้อมูลส่วนบุคคล
          </strong>
          <br />
          โรงพยาบาลและระบบบริหารคลังยา GJSoftware มีความจำเป็นต้องเก็บรวบรวมข้อมูลส่วนบุคคลของท่าน
          ได้แก่ ชื่อ-นามสกุล, เลขประจำตัวผู้ป่วย (HN), วันเดือนปีเกิด, หมายเลขโทรศัพท์,
          สิทธิ์การรักษา, <strong>ข้อมูลสุขภาพอ่อนไหว (มาตรา 26)</strong> เช่น ประวัติการแพ้ยา
          รายการยาที่ได้รับ และ<strong>ข้อมูลที่อยู่ / พิกัดตำแหน่งที่ตั้ง (GPS)</strong>{" "}
          เพื่อวัตถุประสงค์ดังต่อไปนี้:
        </p>
        <ul>
          <li>ตรวจสอบความปลอดภัยจากการใช้ยา ป้องกันการแพ้ยาซ้ำ และปฏิกิริยาระหว่างยา (DDI)</li>
          <li>
            จัดส่งยาทางไปรษณีย์ / Telepharmacy และติดตามตำแหน่งที่อยู่เพื่อยืนยันการส่งมอบยาถึงผู้ป่วยอย่างถูกต้อง
          </li>
          <li>
            ติดต่อและติดตามผู้ป่วยอย่างเร่งด่วนในกรณีมีการเรียกคืนยา (Drug Recall) หรือแจ้งเตือนยาใกล้หมดอายุ/ยาควบคุมพิเศษ
          </li>
        </ul>

        <p>
          <strong>
            <Lock size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
            2. มาตรการความมั่นคงปลอดภัยและระยะเวลาการจัดเก็บ
          </strong>
          <br />
          ข้อมูลส่วนบุคคลและที่อยู่ของท่านจะถูก<strong>เข้ารหัสระดับฟิลด์ด้วย AES-256-GCM</strong>{" "}
          ในฐานข้อมูลโรงพยาบาล จำกัดสิทธิ์การเข้าถึงตามบทบาท (RBAC) ปกปิดข้อมูลอัตโนมัติสำหรับเจ้าหน้าที่ที่ไม่มีส่วนเกี่ยวข้อง
          (PDPA Masking) และบันทึกประวัติการเข้าถึงทุกครั้งลงในระบบ Audit Chain ที่ตรวจสอบย้อนหลังได้
          โดยจะจัดเก็บข้อมูลเท่าที่จำเป็นตามกฎหมายสถานพยาบาลและระยะเวลาการรักษา
        </p>

        <p style={{ marginBottom: 0 }}>
          <strong>3. สิทธิของเจ้าของข้อมูลส่วนบุคคล (มาตรา 19, 30–36 แห่ง พ.ร.บ. PDPA)</strong>
          <br />
          ท่านมีสิทธิขอเข้าถึง ขอรับสำเนา ขอแก้ไขข้อมูลให้ถูกต้อง ขอให้ลบหรือระงับการใช้ข้อมูล
          และ<strong>มีสิทธิเพิกถอนความยินยอมในการติดตามพิกัดตำแหน่งที่ตั้ง (GPS) ได้ทุกเมื่อ</strong>{" "}
          ผ่านหน้าโปรไฟล์ผู้ป่วยในแอปนี้ โดยเมื่อท่านเพิกถอนความยินยอม ระบบจะลบพิกัดออกจากแผนที่ติดตามทันที
          และจะไม่กระทบต่อสิทธิในการรับบริการทางการแพทย์ตามปกติของท่าน
        </p>
      </div>

      <div className="pdpa-checks">
        <label className="pdpa-check-item">
          <input
            type="checkbox"
            checked={pdpaAccepted}
            onChange={(e) => onPdpaChange(e.target.checked)}
          />
          <span>
            <strong>(จำเป็น)</strong> ข้าพเจ้าได้อ่านและเข้าใจประกาศความเป็นส่วนตัวข้างต้นแล้ว
            และ<strong>ยินยอม</strong>ให้โรงพยาบาลเก็บรวบรวมและใช้ข้อมูลทะเบียนผู้ป่วยและประวัติการใช้ยาตาม
            พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562
          </span>
        </label>

        <label className="pdpa-check-item">
          <input
            type="checkbox"
            checked={locationAccepted}
            onChange={(e) => onLocationChange(e.target.checked)}
          />
          <span>
            <strong>(ยินยอมการติดตามที่อยู่/พิกัด)</strong> ข้าพเจ้ายินยอมให้ระบบบันทึกที่อยู่และพิกัด
            GPS เมื่อสมัครใช้งานหรือเช็กอินผ่านแอป เพื่อให้โรงพยาบาลติดตามการจัดส่งยาและดูแลความปลอดภัยได้
            (สามารถกดหยุดแชร์/เพิกถอนได้ตลอดเวลา)
          </span>
        </label>
      </div>
    </div>
  );
}
