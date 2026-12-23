import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Search } from "lucide-react";

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

interface Props {
  onDetected: (code: string) => void;
}

export function CameraScanner({ onDetected }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("กดเปิดกล้องเพื่อสแกนบาร์โค้ดยา / QR Lot");
  const [manual, setManual] = useState("GJ-LOT-MORP-YS2");

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        if (window.BarcodeDetector) {
          const detector = new window.BarcodeDetector({
            formats: ["qr_code", "code_128", "ean_13", "code_39"],
          });
          setStatus("กำลังสแกน... เล็งกรอบไปที่บาร์โค้ดยา");
          const tick = async () => {
            if (cancelled || !videoRef.current) return;
            try {
              const codes = await detector.detect(videoRef.current);
              const hit = codes.find((c) => c.rawValue)?.rawValue;
              if (hit) {
                setManual(hit);
                onDetected(hit);
                setActive(false);
                return;
              }
            } catch {
              // ignore frame read error
            }
            rafId = requestAnimationFrame(() => void tick());
          };
          rafId = requestAnimationFrame(() => void tick());
        } else {
          setStatus("เปิดกล้องแล้ว (เบราว์เซอร์นี้ไม่รองรับ Auto-Decode — กรอกรหัสด้านล่างได้)");
        }
      } catch {
        setStatus("ไม่สามารถเข้าถึงกล้องได้ — ใช้ช่องกรอกรหัสด้านล่างแทน");
        setActive(false);
      }
    };

    void start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [active, onDetected]);

  return (
    <div className="m-card">
      <div className="scanner-box">
        {active ? (
          <video ref={videoRef} playsInline muted className="scanner-video" />
        ) : (
          <div className="scanner-placeholder">
            <Camera size={36} color="#2dd4bf" />
            <p>{status}</p>
          </div>
        )}
        <div className="scanner-reticle" />
      </div>

      <div className="m-row" style={{ marginTop: 12 }}>
        <button
          className={`m-btn ${active ? "m-btn-danger" : "m-btn-primary"}`}
          style={{ flex: 1 }}
          onClick={() => setActive((v) => !v)}
        >
          {active ? <CameraOff size={16} /> : <Camera size={16} />}
          {active ? "ปิดกล้อง" : "เปิดกล้องสแกน"}
        </button>
      </div>

      <div className="m-row" style={{ marginTop: 10 }}>
        <input
          className="m-input"
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder="รหัสบาร์โค้ดยา / Lot No."
          style={{ flex: 1 }}
        />
        <button
          className="m-btn m-btn-outline"
          onClick={() => {
            if (manual.trim()) onDetected(manual.trim());
          }}
        >
          <Search size={16} /> ค้นหา
        </button>
      </div>
    </div>
  );
}
