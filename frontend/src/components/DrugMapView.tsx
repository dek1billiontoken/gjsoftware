import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  ClipboardList,
  ExternalLink,
  Globe,
  MapPin,
  Package,
  Search,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Users,
} from "lucide-react";
import type {
  DrugLot,
  DrugMaster,
  PatientRegistryEntry,
  Prescription,
  TransferStatus,
  WardTransfer,
} from "../types";

type MapMode = "geo" | "patients" | "floor";
type MapFilter = "all" | "alert" | "controlled" | "transfer" | "patients";

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface LocationMeta {
  code: string;
  name: string;
  subtitle: string;
  zoneType: "main" | "vault" | "cold" | "opd" | "ward" | "clinic";
  lat: number;
  lng: number;
  floorX: number;
  floorY: number;
  floorW: number;
  floorH: number;
  badgeNote?: string;
}

const KNOWN_LOCATIONS: Record<string, LocationMeta> = {
  "MAIN-PHARM": {
    code: "MAIN-PHARM",
    name: "คลังยาใหญ่ (Main Pharmacy)",
    subtitle: "อาคารเวชกรรม ชั้น 1 • ศูนย์กลางรับ-จ่าย FEFO",
    zoneType: "main",
    lat: 13.7652,
    lng: 100.5382,
    floorX: 40,
    floorY: 45,
    floorW: 250,
    floorH: 145,
    badgeNote: "คลังหลัก",
  },
  "NARC-VAULT": {
    code: "NARC-VAULT",
    name: "ห้องนิรภัยยาเสพติด (ย.ส.2 / ว.จ.2)",
    subtitle: "โซนควบคุมพิเศษ • Dual Sign-off 24 ชม.",
    zoneType: "vault",
    lat: 13.7664,
    lng: 100.5364,
    floorX: 330,
    floorY: 45,
    floorW: 215,
    floorH: 110,
    badgeNote: "ควบคุมพิเศษ",
  },
  "COLD-ROOM-1": {
    code: "COLD-ROOM-1",
    name: "ห้องเย็น Cold-Chain (2–8 °C)",
    subtitle: "คลังวัคซีน & Insulin • เซนเซอร์อุณหภูมิเรียลไทม์",
    zoneType: "cold",
    lat: 13.7641,
    lng: 100.5361,
    floorX: 585,
    floorY: 45,
    floorW: 215,
    floorH: 110,
    badgeNote: "2–8 °C",
  },
  "OPD-ROOM-1": {
    code: "OPD-ROOM-1",
    name: "ห้องจ่ายยาผู้ป่วยนอก (OPD 1)",
    subtitle: "อาคารผู้ป่วยนอก ชั้น 1 • จ่ายยา & พิมพ์ฉลาก",
    zoneType: "opd",
    lat: 13.7634,
    lng: 100.5405,
    floorX: 40,
    floorY: 245,
    floorW: 250,
    floorH: 130,
    badgeNote: "จ่ายยา OPD",
  },
  "WARD-ICU": {
    code: "WARD-ICU",
    name: "หอผู้ป่วยวิกฤต (ICU Ward)",
    subtitle: "อาคารผู้ป่วยใน ชั้น 4 • Closed-Loop BCMA",
    zoneType: "ward",
    lat: 13.7675,
    lng: 100.5414,
    floorX: 330,
    floorY: 225,
    floorW: 235,
    floorH: 150,
    badgeNote: "IPD / ICU",
  },
  "CLINIC-NORTH": {
    code: "CLINIC-NORTH",
    name: "รพ.สต. เครือข่ายโซนเหนือ (Telepharmacy)",
    subtitle: "จุดกระจายยาและรับส่งยาผู้ป่วยเรื้อรัง",
    zoneType: "clinic",
    lat: 13.7768,
    lng: 100.5458,
    floorX: 605,
    floorY: 225,
    floorW: 195,
    floorH: 150,
    badgeNote: "เครือข่าย",
  },
};

const TRANSFER_STATUS_TH: Record<TransferStatus, string> = {
  requested: "สั่งเบิก",
  approved: "อนุมัติแล้ว",
  picking: "กำลังจัดยา",
  in_transit: "กำลังขนส่ง",
  received: "รับยาแล้ว",
};

function daysUntil(dateStr: string): number {
  const d = new Date(dateStr);
  const now = new Date();
  return Math.ceil((d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function getOrCreateMeta(code: string, dynamicIndex: number): LocationMeta {
  if (KNOWN_LOCATIONS[code]) return KNOWN_LOCATIONS[code];
  const angle = (dynamicIndex * 1.1 + 0.6) % (Math.PI * 2);
  return {
    code,
    name: code.startsWith("WARD-") ? `หอผู้ป่วย ${code.replace("WARD-", "")}` : `จุดเก็บยา ${code}`,
    subtitle: "ตำแหน่งในระบบติดตามยา",
    zoneType: code.startsWith("WARD-") ? "ward" : "clinic",
    lat: 13.7652 + Math.sin(angle) * 0.009,
    lng: 100.5382 + Math.cos(angle) * 0.011,
    floorX: 605,
    floorY: 225 + (dynamicIndex % 2) * 80,
    floorW: 195,
    floorH: 72,
  };
}

interface LocationSummary {
  meta: LocationMeta;
  lots: Array<DrugLot & { drug?: DrugMaster; daysLeft: number }>;
  totalQty: number;
  nearExpiryCount: number;
  recalledCount: number;
  hasControlledOrCold: boolean;
  transfersIn: WardTransfer[];
  transfersOut: WardTransfer[];
  activeTransferCount: number;
  prescriptions: Prescription[];
  severity: "critical" | "warn" | "ok";
  matchesSearch: boolean;
}

interface DrugMapViewProps {
  drugs: DrugMaster[];
  lots: DrugLot[];
  transfers: WardTransfer[];
  prescriptions: Prescription[];
  patients: PatientRegistryEntry[];
  onGoTransfers: () => void;
  onGoDispensing: () => void;
  onGoLots: () => void;
}

export function DrugMapView({
  drugs,
  lots,
  transfers,
  prescriptions,
  patients,
  onGoTransfers,
  onGoDispensing,
  onGoLots,
}: DrugMapViewProps) {
  const [mode, setMode] = useState<MapMode>("geo");
  const [filter, setFilter] = useState<MapFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedCode, setSelectedCode] = useState<string>("MAIN-PHARM");
  const [selectedPatientHn, setSelectedPatientHn] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<L.Map | null>(null);

  const drugById = useMemo(() => {
    const map = new Map<string, DrugMaster>();
    for (const d of drugs) map.set(d.id, d);
    return map;
  }, [drugs]);

  const locations = useMemo<LocationSummary[]>(() => {
    const codes = new Set<string>(Object.keys(KNOWN_LOCATIONS));
    for (const l of lots) if (l.location_code) codes.add(l.location_code);
    for (const t of transfers) {
      if (t.from_location) codes.add(t.from_location);
      if (t.to_location) codes.add(t.to_location);
    }
    for (const p of prescriptions) {
      if (p.ward_code) codes.add(p.ward_code);
    }

    const q = search.trim().toLowerCase();
    let dynIdx = 0;

    return Array.from(codes).map((code) => {
      const meta = KNOWN_LOCATIONS[code]
        ? KNOWN_LOCATIONS[code]
        : getOrCreateMeta(code, dynIdx++);

      const locLots = lots
        .filter((l) => l.location_code === code)
        .map((l) => ({
          ...l,
          drug: drugById.get(l.drug_id),
          daysLeft: daysUntil(l.expiry_date),
        }));

      const totalQty = locLots.reduce((acc, l) => acc + l.qty_on_hand, 0);
      const nearExpiryCount = locLots.filter(
        (l) => l.status === "active" && l.daysLeft <= 30 && l.qty_on_hand > 0
      ).length;
      const recalledCount = locLots.filter(
        (l) => l.status === "recalled" || l.status === "quarantined"
      ).length;

      const hasControlledOrCold =
        meta.zoneType === "vault" ||
        meta.zoneType === "cold" ||
        locLots.some(
          (l) =>
            l.drug?.is_cold_chain ||
            (l.drug?.controlled_schedule && l.drug.controlled_schedule !== "none")
        );

      const transfersIn = transfers.filter((t) => t.to_location === code);
      const transfersOut = transfers.filter((t) => t.from_location === code);
      const activeTransferCount = [...transfersIn, ...transfersOut].filter(
        (t) => t.status !== "received"
      ).length;

      const locRx = prescriptions.filter(
        (p) =>
          p.ward_code === code ||
          (code === "OPD-ROOM-1" && p.visit_type === "OPD")
      );

      const hasCriticalRx = locRx.some(
        (r) =>
          r.status !== "administered" &&
          r.safety_alerts.some((a) => a.severity === "critical")
      );

      const severity: "critical" | "warn" | "ok" =
        recalledCount > 0 || nearExpiryCount > 0 || hasCriticalRx
          ? "critical"
          : activeTransferCount > 0 || locRx.some((r) => r.status === "ordered")
            ? "warn"
            : "ok";

      const matchesSearch =
        !q ||
        meta.code.toLowerCase().includes(q) ||
        meta.name.toLowerCase().includes(q) ||
        locLots.some(
          (l) =>
            l.lot_number.toLowerCase().includes(q) ||
            (l.drug?.generic_name.toLowerCase().includes(q) ?? false) ||
            (l.drug?.brand_name.toLowerCase().includes(q) ?? false)
        ) ||
        locRx.some(
          (r) =>
            r.rx_no.toLowerCase().includes(q) ||
            r.patient_hn.toLowerCase().includes(q) ||
            r.patient_name.toLowerCase().includes(q)
        );

      return {
        meta,
        lots: locLots,
        totalQty,
        nearExpiryCount,
        recalledCount,
        hasControlledOrCold,
        transfersIn,
        transfersOut,
        activeTransferCount,
        prescriptions: locRx,
        severity,
        matchesSearch,
      };
    });
  }, [lots, transfers, prescriptions, drugById, search]);

  const trackedPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (!p.location_consent || p.latitude === null || p.longitude === null) {
        return false;
      }
      if (!q) return true;
      return (
        p.patient_hn.toLowerCase().includes(q) ||
        p.patient_name.toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q)
      );
    });
  }, [patients, search]);

  const filteredLocations = useMemo(() => {
    if (filter === "patients") return [];
    return locations.filter((loc) => {
      if (!loc.matchesSearch) return false;
      if (filter === "alert") return loc.severity === "critical";
      if (filter === "controlled") return loc.hasControlledOrCold;
      if (filter === "transfer") return loc.activeTransferCount > 0;
      return true;
    });
  }, [locations, filter]);

  const locationByCode = useMemo(() => {
    const m = new Map<string, LocationSummary>();
    for (const l of locations) m.set(l.meta.code, l);
    return m;
  }, [locations]);

  const selectedPatient = useMemo(
    () =>
      selectedPatientHn
        ? trackedPatients.find((p) => p.patient_hn === selectedPatientHn) ?? null
        : null,
    [trackedPatients, selectedPatientHn]
  );

  const selected =
    locationByCode.get(selectedCode) ?? filteredLocations[0] ?? locations[0];

  const totalUnitsOnMap = useMemo(
    () => locations.reduce((acc, l) => acc + l.totalQty, 0),
    [locations]
  );
  const activeTransfers = useMemo(
    () => transfers.filter((t) => t.status !== "received"),
    [transfers]
  );
  const alertLocationsCount = useMemo(
    () => locations.filter((l) => l.severity === "critical").length,
    [locations]
  );

  // Render Leaflet Geographic Map when mode === "geo" or mode === "patients"
  useEffect(() => {
    if ((mode !== "geo" && mode !== "patients") || !mapContainerRef.current) return;

    if (leafletMapRef.current) {
      leafletMapRef.current.remove();
      leafletMapRef.current = null;
    }

    const map = L.map(mapContainerRef.current, {
      center: [13.7672, 100.5402],
      zoom: 14,
      zoomControl: true,
    });
    leafletMapRef.current = map;

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const bounds: L.LatLngExpression[] = [];

    if (mode === "geo") {
      // Draw transfer polylines
      for (const t of transfers) {
        const from = locationByCode.get(t.from_location);
        const to = locationByCode.get(t.to_location);
        if (!from || !to) continue;
        const isDone = t.status === "received";
        const line = L.polyline(
          [
            [from.meta.lat, from.meta.lng],
            [to.meta.lat, to.meta.lng],
          ],
          {
            color: isDone ? "#047857" : "#0c7c72",
            weight: isDone ? 2 : 3.5,
            dashArray: isDone ? undefined : "8 8",
            opacity: isDone ? 0.5 : 0.9,
          }
        ).addTo(map);
        line.bindTooltip(
          `${t.transfer_no}: ${t.drug_name} × ${t.quantity} (${TRANSFER_STATUS_TH[t.status]})`,
          { sticky: true }
        );
      }

      // Draw custom markers for filtered hospital locations
      for (const loc of filteredLocations) {
        const isSelected = !selectedPatientHn && selected?.meta.code === loc.meta.code;
        const color =
          loc.severity === "critical"
            ? "#c81e1e"
            : loc.severity === "warn"
              ? "#b45309"
              : "#0c7c72";

        const icon = L.divIcon({
          className: "gj-map-pin-wrap",
          html: `
            <div class="gj-map-pin ${isSelected ? "selected" : ""}" style="--pin-color:${color}">
              <span class="gj-map-pin-dot"></span>
              <span class="gj-map-pin-code">${loc.meta.code}</span>
              <span class="gj-map-pin-qty">${loc.totalQty.toLocaleString()}</span>
            </div>
          `,
          iconSize: [120, 32],
          iconAnchor: [60, 16],
        });

        const marker = L.marker([loc.meta.lat, loc.meta.lng], { icon }).addTo(map);
        marker.on("click", () => {
          setSelectedPatientHn(null);
          setSelectedCode(loc.meta.code);
        });
        marker.bindTooltip(
          `<strong>${loc.meta.name}</strong><br/>สต็อก: ${loc.totalQty.toLocaleString()} หน่วย • ${loc.lots.length} Lot`,
          { direction: "top", offset: [0, -14] }
        );
        bounds.push([loc.meta.lat, loc.meta.lng]);
      }
    } else {
      // Patient Tracking Mode: show only Hospital OPD Hub pin
      const hub = locationByCode.get("OPD-ROOM-1") ?? locationByCode.get("MAIN-PHARM");
      if (hub) {
        const hubIcon = L.divIcon({
          className: "gj-map-pin-wrap",
          html: `
            <div class="gj-map-pin" style="--pin-color:#0c7c72">
              <span class="gj-map-pin-dot"></span>
              <span class="gj-map-pin-code">รพ. / ห้องจ่ายยา OPD</span>
            </div>
          `,
          iconSize: [150, 32],
          iconAnchor: [75, 16],
        });
        L.marker([hub.meta.lat, hub.meta.lng], { icon: hubIcon })
          .addTo(map)
          .on("click", () => {
            setSelectedPatientHn(null);
            setSelectedCode(hub.meta.code);
          });
        bounds.push([hub.meta.lat, hub.meta.lng]);
      }
    }

    // Draw consented patient GPS pins & delivery line from OPD-ROOM-1
    const opdLoc = locationByCode.get("OPD-ROOM-1") ?? locationByCode.get("MAIN-PHARM");
    for (const pt of trackedPatients) {
      if (pt.latitude === null || pt.longitude === null) continue;
      if (opdLoc) {
        const dist = haversineKm(opdLoc.meta.lat, opdLoc.meta.lng, pt.latitude, pt.longitude);
        const line = L.polyline(
          [
            [opdLoc.meta.lat, opdLoc.meta.lng],
            [pt.latitude, pt.longitude],
          ],
          {
            color: "#6366f1",
            weight: 2.5,
            dashArray: "6 7",
            opacity: 0.85,
          }
        ).addTo(map);
        line.bindTooltip(
          `เส้นทางจัดส่ง/ติดตาม: ${pt.patient_name} (~${dist.toFixed(1)} กม.)`,
          { sticky: true }
        );
      }
      const isSelPt = selectedPatientHn === pt.patient_hn;
      const pIcon = L.divIcon({
        className: "gj-map-pin-wrap",
        html: `
          <div class="gj-map-pin ${isSelPt ? "selected" : ""}" style="--pin-color:#6366f1">
            <span class="gj-map-pin-dot"></span>
            <span class="gj-map-pin-code">${pt.patient_name} (${pt.patient_hn})</span>
          </div>
        `,
        iconSize: [190, 32],
        iconAnchor: [95, 16],
      });
      const pm = L.marker([pt.latitude, pt.longitude], { icon: pIcon }).addTo(map);
      pm.on("click", () => setSelectedPatientHn(pt.patient_hn));
      pm.bindTooltip(
        `<strong>${pt.patient_name} (${pt.patient_hn})</strong><br/>${pt.address || "แชร์พิกัด GPS (ยินยอม PDPA)"}`,
        { direction: "top", offset: [0, -14] }
      );
      bounds.push([pt.latitude, pt.longitude]);
    }

    if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds).pad(0.24), { maxZoom: 15 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    }

    return () => {
      map.remove();
      leafletMapRef.current = null;
    };
  }, [
    mode,
    filteredLocations,
    trackedPatients,
    transfers,
    locationByCode,
    selected?.meta.code,
    selectedPatientHn,
  ]);

  return (
    <>
      <div className="page-head">
        <div>
          <h2>แผนที่ติดตามคลังยา &amp; หอผู้ป่วย (Drug Tracking Map)</h2>
          <p>
            ตรวจสอบตำแหน่งสต็อกยา เส้นทางเบิก-โอนยา และจุดแจ้งเตือนยาใกล้หมดอายุแบบเรียลไทม์
            รองรับทั้งแผนที่ภูมิศาสตร์จริงและแผนผังภายในโรงพยาบาล
          </p>
        </div>
        <div className="map-mode-switch">
          <button
            className={`btn ${mode === "patients" ? "btn-primary" : "btn-outline"}`}
            onClick={() => {
              setMode("patients");
              if (trackedPatients.length > 0 && !selectedPatientHn) {
                setSelectedPatientHn(trackedPatients[0].patient_hn);
              }
            }}
          >
            <Users size={15} /> แผนที่ติดตามผู้ป่วย ({trackedPatients.length})
          </button>
          <button
            className={`btn ${mode === "geo" ? "btn-primary" : "btn-outline"}`}
            onClick={() => setMode("geo")}
          >
            <Globe size={15} /> แผนที่รวม (คลังยา + ผู้ป่วย)
          </button>
          <button
            className={`btn ${mode === "floor" ? "btn-primary" : "btn-outline"}`}
            onClick={() => setMode("floor")}
          >
            <Building2 size={15} /> แผนผังโรงพยาบาล (Floor Map)
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi">
          <div className="kpi-label">จุดเก็บยา / หอผู้ป่วยบนแผนที่</div>
          <div className="kpi-value" style={{ color: "var(--brand)" }}>
            {locations.length}
          </div>
          <div className="kpi-sub">คลังใหญ่ ห้องเย็น ห้องนิรภัย OPD และ Ward</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">สต็อกยารวมทุกจุด</div>
          <div className="kpi-value">{totalUnitsOnMap.toLocaleString()}</div>
          <div className="kpi-sub">หน่วยย่อยจาก {lots.length} Lot ที่ติดตาม</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">เส้นทางเบิก-โอนยาที่กำลังดำเนินการ</div>
          <div className="kpi-value" style={{ color: "var(--warn)" }}>
            {activeTransfers.length}
          </div>
          <div className="kpi-sub">แสดงเส้นทางเคลื่อนย้ายยาแบบ Live</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">ผู้ป่วยที่แชร์พิกัด (ยินยอม PDPA)</div>
          <div className="kpi-value" style={{ color: "#6366f1" }}>
            {trackedPatients.length}
          </div>
          <div className="kpi-sub">สมัครผ่านแอปผู้ป่วยและยินยอมติดตาม</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">จุดที่มีแจ้งเตือนวิกฤต</div>
          <div className="kpi-value" style={{ color: "var(--critical)" }}>
            {alertLocationsCount}
          </div>
          <div className="kpi-sub">ยาใกล้หมดอายุ ≤ 30 วัน / Recall / แพ้ยา</div>
        </div>
      </div>

      <div className="sheet" style={{ padding: 14, marginBottom: 16 }}>
        <div className="map-toolbar">
          <div className="scan-bar" style={{ maxWidth: 380 }}>
            <Search size={15} color="#5a6b73" />
            <input
              placeholder="ค้นหาชื่อยา, Lot, HN หรือรหัสห้องบนแผนที่..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="chip-row">
            {(
              [
                { id: "all", label: "ทั้งหมด" },
                { id: "patients", label: `ผู้ป่วยที่ติดตามพิกัด (${trackedPatients.length})` },
                { id: "alert", label: "แจ้งเตือน / ใกล้หมดอายุ" },
                { id: "controlled", label: "ยาควบคุม / Cold-Chain" },
                { id: "transfer", label: "มีใบเบิก-โอนยา" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                className={`chip ${filter === f.id ? "active" : ""}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="map-layout">
        <div className="sheet map-canvas-card">
          <div className="sheet-head" style={{ marginBottom: 10 }}>
            <h3>
              {mode === "patients"
                ? "แผนที่ติดตามที่อยู่ผู้ป่วย & เส้นทางจัดส่งยา (Telepharmacy / PDPA)"
                : mode === "geo"
                  ? "แผนที่พิกัดโรงพยาบาล & เครือข่ายกระจายยา"
                  : "แผนผังอาคารคลังยา & หอผู้ป่วย (Interactive Blueprint)"}
            </h3>
            <div className="map-legend">
              <span>
                <i className="legend-dot ok" /> ปกติ
              </span>
              <span>
                <i className="legend-dot warn" /> กำลังโอน/รอตรวจ
              </span>
              <span>
                <i className="legend-dot critical" /> แจ้งเตือนวิกฤต
              </span>
              <span>
                <i className="legend-dot patient" /> ผู้ป่วย (PDPA GPS)
              </span>
            </div>
          </div>

          {mode === "geo" || mode === "patients" ? (
            <div ref={mapContainerRef} className="leaflet-host" />
          ) : (
            <div className="floor-map-wrap">
              <svg
                viewBox="0 0 840 420"
                className="floor-svg"
                role="img"
                aria-label="แผนผังคลังยาและหอผู้ป่วย"
              >
                <defs>
                  <pattern
                    id="gj-grid"
                    width="24"
                    height="24"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 24 0 L 0 0 0 24"
                      fill="none"
                      stroke="#e6eeec"
                      strokeWidth="1"
                    />
                  </pattern>
                  <marker
                    id="gj-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#0c7c72" />
                  </marker>
                </defs>

                <rect width="840" height="420" rx="12" fill="url(#gj-grid)" />
                <rect
                  x="16"
                  y="16"
                  width="808"
                  height="388"
                  rx="10"
                  fill="none"
                  stroke="#cbd9d5"
                  strokeWidth="2"
                  strokeDasharray="6 4"
                />
                <text x="30" y="34" fontSize="11" fill="#5a6b73" fontWeight="600">
                  BUILDING A — CENTRAL PHARMACY &amp; CONTROLLED STORAGE
                </text>
                <text x="30" y="212" fontSize="11" fill="#5a6b73" fontWeight="600">
                  BUILDING B — OPD DISPENSING, IPD WARDS &amp; SATELLITE NETWORK
                </text>

                {/* Transfer lines */}
                {transfers.map((t) => {
                  const from = locationByCode.get(t.from_location);
                  const to = locationByCode.get(t.to_location);
                  if (!from || !to) return null;
                  const x1 = from.meta.floorX + from.meta.floorW / 2;
                  const y1 = from.meta.floorY + from.meta.floorH / 2;
                  const x2 = to.meta.floorX + to.meta.floorW / 2;
                  const y2 = to.meta.floorY + to.meta.floorH / 2;
                  const mx = (x1 + x2) / 2;
                  const my = (y1 + y2) / 2;
                  return (
                    <g key={t.id}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#0c7c72"
                        strokeWidth="3"
                        strokeDasharray="7 5"
                        markerEnd="url(#gj-arrow)"
                        className="flow-line"
                      />
                      <rect
                        x={mx - 58}
                        y={my - 12}
                        width="116"
                        height="22"
                        rx="11"
                        fill="#0c7c72"
                      />
                      <text
                        x={mx}
                        y={my + 3}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#ffffff"
                        fontWeight="600"
                      >
                        {t.transfer_no} • {TRANSFER_STATUS_TH[t.status]}
                      </text>
                    </g>
                  );
                })}

                {/* Room zones */}
                {filteredLocations.map((loc) => {
                  const { floorX: x, floorY: y, floorW: w, floorH: h } = loc.meta;
                  const isSel = selected?.meta.code === loc.meta.code;
                  const stroke =
                    loc.severity === "critical"
                      ? "#c81e1e"
                      : loc.severity === "warn"
                        ? "#b45309"
                        : "#0c7c72";
                  const fill = isSel
                    ? "#e6f4f2"
                    : loc.severity === "critical"
                      ? "#fef2f2"
                      : loc.severity === "warn"
                        ? "#fffbeb"
                        : "#ffffff";

                  return (
                    <g
                      key={loc.meta.code}
                      className="floor-room"
                      onClick={() => setSelectedCode(loc.meta.code)}
                    >
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        rx="12"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSel ? 3 : 1.75}
                      />
                      <circle cx={x + 18} cy={y + 22} r="5.5" fill={stroke} />
                      <text
                        x={x + 30}
                        y={y + 26}
                        fontSize="12"
                        fontWeight="700"
                        fill="#102027"
                      >
                        {loc.meta.code}
                      </text>
                      {loc.meta.badgeNote && (
                        <text
                          x={x + w - 12}
                          y={y + 25}
                          textAnchor="end"
                          fontSize="10"
                          fontWeight="600"
                          fill={stroke}
                        >
                          {loc.meta.badgeNote}
                        </text>
                      )}
                      <text x={x + 14} y={y + 48} fontSize="11.5" fill="#364952">
                        {loc.meta.name.length > 26
                          ? loc.meta.name.slice(0, 26) + "…"
                          : loc.meta.name}
                      </text>
                      <text
                        x={x + 14}
                        y={y + h - 30}
                        fontSize="17"
                        fontWeight="700"
                        fill="#102027"
                      >
                        {loc.totalQty.toLocaleString()} หน่วย
                      </text>
                      <text x={x + 14} y={y + h - 12} fontSize="10.5" fill="#5a6b73">
                        {loc.lots.length} Lot
                        {loc.nearExpiryCount > 0
                          ? ` • ใกล้หมดอายุ ${loc.nearExpiryCount}`
                          : ""}
                        {loc.prescriptions.length > 0
                          ? ` • Rx ${loc.prescriptions.length}`
                          : ""}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* Quick location & tracked patient pills below map */}
          <div className="chip-row" style={{ marginTop: 12 }}>
            {filteredLocations.map((loc) => (
              <button
                key={loc.meta.code}
                className={`chip ${!selectedPatient && selected?.meta.code === loc.meta.code ? "active" : ""}`}
                onClick={() => {
                  setSelectedPatientHn(null);
                  setSelectedCode(loc.meta.code);
                }}
              >
                <MapPin size={12} style={{ marginRight: 4, verticalAlign: "-2px" }} />
                {loc.meta.code} ({loc.totalQty.toLocaleString()})
              </button>
            ))}
            {trackedPatients.map((pt) => (
              <button
                key={pt.patient_hn}
                className={`chip ${selectedPatient?.patient_hn === pt.patient_hn ? "active" : ""}`}
                onClick={() => {
                  setMode("geo");
                  setSelectedPatientHn(pt.patient_hn);
                }}
              >
                <Users size={12} style={{ marginRight: 4, verticalAlign: "-2px" }} />
                {pt.patient_name} ({pt.patient_hn})
              </button>
            ))}
          </div>
        </div>

        {/* Right inspector panel */}
        {selectedPatient ? (
          <div className="sheet map-inspector">
            <div className="map-inspector-head">
              <div>
                <span className="mono" style={{ color: "#6366f1", fontWeight: 700 }}>
                  ผู้ป่วย • {selectedPatient.patient_hn}
                </span>
                <h3 style={{ margin: "4px 0 2px" }}>{selectedPatient.patient_name}</h3>
                <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--muted)" }}>
                  สิทธิ์: {selectedPatient.coverage_scheme}
                  {selectedPatient.phone ? ` • โทร: ${selectedPatient.phone}` : ""}
                </p>
              </div>
              <span className="badge b-ok">
                <ShieldCheck size={12} style={{ verticalAlign: "-2px" }} /> PDPA ยินยอมแล้ว
              </span>
            </div>

            <div className="map-section">
              <div className="map-section-title">
                <MapPin size={15} /> ที่อยู่และพิกัด GPS ล่าสุด
              </div>
              <div className="map-list-item" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                <div style={{ fontSize: "0.86rem", fontWeight: 600 }}>
                  {selectedPatient.address || "ไม่ได้ระบุรายละเอียดที่อยู่"}
                </div>
                <div className="mono" style={{ color: "var(--muted)" }}>
                  GPS: {selectedPatient.latitude}, {selectedPatient.longitude}
                  {selectedPatient.latitude !== null && selectedPatient.longitude !== null
                    ? ` • ห่างจาก รพ. ~${haversineKm(13.7634, 100.5405, selectedPatient.latitude, selectedPatient.longitude).toFixed(1)} กม.`
                    : ""}
                </div>
                {selectedPatient.location_updated_at && (
                  <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                    อัปเดตล่าสุด:{" "}
                    {new Date(selectedPatient.location_updated_at).toLocaleString("th-TH")}
                  </div>
                )}
                {selectedPatient.latitude !== null && selectedPatient.longitude !== null && (
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${selectedPatient.latitude},${selectedPatient.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-primary btn-sm"
                    style={{ marginTop: 8, textDecoration: "none" }}
                  >
                    <ExternalLink size={13} /> เปิดนำทางใน Google Maps
                  </a>
                )}
              </div>
            </div>

            <div className="map-section">
              <div className="map-section-title">
                <ClipboardList size={15} /> ประวัติการจ่ายยา ({selectedPatient.dispense_history.length})
              </div>
              {selectedPatient.dispense_history.length === 0 ? (
                <div className="map-empty">ยังไม่มีประวัติการจ่ายยา</div>
              ) : (
                <div className="map-list">
                  {selectedPatient.dispense_history.map((h, idx) => (
                    <div key={`${h.rx_id}-${idx}`} className="map-list-item">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                          {h.drug_name} × {h.quantity}
                        </div>
                        <div className="mono" style={{ color: "var(--muted)" }}>
                          {h.rx_no}
                        </div>
                      </div>
                      <span className="badge b-ok">{h.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : selected && (
          <div className="sheet map-inspector">
            <div className="map-inspector-head">
              <div>
                <span className="mono" style={{ color: "var(--brand)", fontWeight: 700 }}>
                  {selected.meta.code}
                </span>
                <h3 style={{ margin: "4px 0 2px" }}>{selected.meta.name}</h3>
                <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--muted)" }}>
                  {selected.meta.subtitle}
                </p>
              </div>
              {selected.meta.zoneType === "cold" && (
                <span className="badge b-ok">
                  <Snowflake size={12} style={{ verticalAlign: "-2px" }} /> 2–8 °C
                </span>
              )}
              {selected.meta.zoneType === "vault" && (
                <span className="badge b-danger">
                  <ShieldAlert size={12} style={{ verticalAlign: "-2px" }} /> ย.ส.2
                </span>
              )}
            </div>

            <div className="map-mini-stats">
              <div>
                <span>สต็อกคงเหลือ</span>
                <strong>{selected.totalQty.toLocaleString()}</strong>
              </div>
              <div>
                <span>จำนวน Lot</span>
                <strong>{selected.lots.length}</strong>
              </div>
              <div>
                <span>ใกล้หมดอายุ</span>
                <strong
                  style={{
                    color:
                      selected.nearExpiryCount > 0 ? "var(--critical)" : "var(--ok)",
                  }}
                >
                  {selected.nearExpiryCount}
                </strong>
              </div>
            </div>

            <div className="map-section">
              <div className="map-section-title">
                <Package size={15} /> รายการ Lot ยาในตำแหน่งนี้
              </div>
              {selected.lots.length === 0 ? (
                <div className="map-empty">ยังไม่มีสต็อกยาในตำแหน่งนี้</div>
              ) : (
                <div className="map-list">
                  {selected.lots.map((l) => (
                    <div key={l.id} className="map-list-item">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>
                          {l.drug
                            ? `${l.drug.generic_name} ${l.drug.strength}`
                            : l.lot_number}
                        </div>
                        <div className="mono" style={{ color: "var(--muted)" }}>
                          Lot: {l.lot_number} • EXP {l.expiry_date}
                        </div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontWeight: 700 }}>
                          {l.qty_on_hand.toLocaleString()} {l.drug?.base_unit ?? ""}
                        </div>
                        {l.daysLeft <= 30 ? (
                          <span className="badge b-danger">
                            <AlertTriangle size={11} style={{ verticalAlign: "-1px" }} />{" "}
                            เหลือ {l.daysLeft} วัน
                          </span>
                        ) : (
                          <span className="badge b-ok">ปกติ</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="map-section">
              <div className="map-section-title">
                <ArrowLeftRight size={15} /> เส้นทางเบิก-โอนยาที่เกี่ยวข้อง
              </div>
              {selected.transfersIn.length + selected.transfersOut.length === 0 ? (
                <div className="map-empty">ไม่มีใบเบิก-โอนยาเข้า/ออก</div>
              ) : (
                <div className="map-list">
                  {[...selected.transfersOut, ...selected.transfersIn].map((t) => (
                    <div key={t.id} className="map-list-item">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                          {t.drug_name} × {t.quantity}
                        </div>
                        <div className="mono" style={{ color: "var(--muted)" }}>
                          {t.from_location} → {t.to_location}
                        </div>
                      </div>
                      <span
                        className={`badge ${t.status === "received" ? "b-ok" : "b-warn"}`}
                      >
                        {TRANSFER_STATUS_TH[t.status]}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="map-section">
              <div className="map-section-title">
                <ClipboardList size={15} /> ใบสั่งยา (Rx) ในจุดนี้
              </div>
              {selected.prescriptions.length === 0 ? (
                <div className="map-empty">ไม่มีใบสั่งยาค้างในจุดนี้</div>
              ) : (
                <div className="map-list">
                  {selected.prescriptions.map((rx) => (
                    <div key={rx.id} className="map-list-item">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                          {rx.patient_name}
                        </div>
                        <div className="mono" style={{ color: "var(--muted)" }}>
                          {rx.patient_hn} • {rx.rx_no}
                        </div>
                      </div>
                      <span
                        className={`badge ${
                          rx.safety_alerts.some((a) => a.severity === "critical")
                            ? "b-danger"
                            : "b-ok"
                        }`}
                      >
                        {rx.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
              <button className="btn btn-outline btn-sm" onClick={onGoTransfers}>
                จัดการเบิก-โอนยา
              </button>
              <button className="btn btn-outline btn-sm" onClick={onGoDispensing}>
                ไปหน้าจ่ายยา
              </button>
              <button className="btn btn-outline btn-sm" onClick={onGoLots}>
                คลังยา / Recall
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
