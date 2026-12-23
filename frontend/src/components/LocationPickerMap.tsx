import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LocateFixed, MapPin, Search, X } from "lucide-react";

interface LocationPickerMapProps {
  address: string;
  latitude: number | null;
  longitude: number | null;
  onChange: (next: {
    latitude: number | null;
    longitude: number | null;
    resolvedAddress?: string;
  }) => void;
  height?: number;
}

interface NominatimItem {
  display_name: string;
  lat: string;
  lon: string;
}

function parseGoogleMapsCoords(input: string): { lat: number; lng: number } | null {
  const s = input.trim();
  // Match @13.7563,100.5018 or ?q=13.7563,100.5018 or plain "13.7563, 100.5018"
  const m =
    s.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) ||
    s.match(/[?&](?:q|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) ||
    s.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

export function LocationPickerMap({
  address,
  latitude,
  longitude,
  onChange,
  height = 240,
}: LocationPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<NominatimItem[]>([]);
  const [statusMsg, setStatusMsg] = useState("");

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&accept-language=th&lat=${lat}&lon=${lng}`
      );
      const data = (await res.json()) as { display_name?: string };
      return data.display_name || undefined;
    } catch {
      return undefined;
    }
  };

  const applyPin = async (lat: number, lng: number, resolvedAddress?: string) => {
    const fixedLat = Number(lat.toFixed(6));
    const fixedLng = Number(lng.toFixed(6));
    onChange({
      latitude: fixedLat,
      longitude: fixedLng,
      resolvedAddress,
    });
    if (!resolvedAddress && !address.trim()) {
      const addr = await reverseGeocode(fixedLat, fixedLng);
      if (addr) {
        onChange({
          latitude: fixedLat,
          longitude: fixedLng,
          resolvedAddress: addr,
        });
      }
    }
  };

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current) return;
    if (mapRef.current) return;

    const initLat = latitude ?? 13.7652;
    const initLng = longitude ?? 100.5382;

    const map = L.map(containerRef.current, {
      center: [initLat, initLng],
      zoom: latitude !== null ? 16 : 13,
      zoomControl: true,
    });
    mapRef.current = map;

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      setStatusMsg("ปักหมุดตามจุดที่คลิกบนแผนที่แล้ว (ลากหมุดเพื่อปรับตำแหน่งได้)");
      void applyPin(e.latlng.lat, e.latlng.lng);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync marker with latitude/longitude props
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (latitude === null || longitude === null) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    const icon = L.divIcon({
      className: "gj-map-pin-wrap",
      html: `<div class="gj-map-pin selected" style="--pin-color:#0c7c72"><span class="gj-map-pin-dot"></span><span>ตำแหน่งผู้ป่วย</span></div>`,
      iconSize: [120, 32],
      iconAnchor: [60, 16],
    });

    if (!markerRef.current) {
      const m = L.marker([latitude, longitude], { icon, draggable: true }).addTo(map);
      m.on("dragend", () => {
        const pos = m.getLatLng();
        setStatusMsg("ปรับตำแหน่งหมุดเรียบร้อยแล้ว");
        void applyPin(pos.lat, pos.lng);
      });
      markerRef.current = m;
    } else {
      markerRef.current.setLatLng([latitude, longitude]);
    }

    map.setView([latitude, longitude], Math.max(map.getZoom(), 15), {
      animate: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latitude, longitude]);

  const runSearch = async (rawText?: string) => {
    const q = (rawText ?? (query.trim() || address.trim())).trim();
    if (!q) {
      setStatusMsg("กรุณาพิมพ์ชื่อสถานที่/ที่อยู่ หรือวางลิงก์ Google Maps");
      return;
    }

    // Direct Google Maps link or coordinate string?
    const parsed = parseGoogleMapsCoords(q);
    if (parsed) {
      setResults([]);
      setStatusMsg("ดึงพิกัดจากลิงก์ Google Maps สำเร็จ!");
      await applyPin(parsed.lat, parsed.lng);
      return;
    }

    setSearching(true);
    setStatusMsg("กำลังค้นหาตำแหน่งบนแผนที่...");
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&accept-language=th&limit=5&countrycodes=th&q=${encodeURIComponent(q)}`
      );
      const data = (await res.json()) as NominatimItem[];
      setResults(data);
      if (data.length === 0) {
        setStatusMsg("ไม่พบสถานที่นี้ ลองพิมพ์ชื่อเขต/อำเภอ/จังหวัด หรือคลิกปักหมุดบนแผนที่ได้โดยตรง");
      } else if (data.length === 1) {
        setResults([]);
        setStatusMsg(`ปักหมุดที่: ${data[0].display_name}`);
        await applyPin(Number(data[0].lat), Number(data[0].lon), data[0].display_name);
      } else {
        setStatusMsg(`พบ ${data.length} สถานที่ เลือกรายการด้านล่างเพื่อปักหมุด`);
      }
    } catch {
      setStatusMsg("ค้นหาไม่สำเร็จ สามารถคลิกปักหมุดบนแผนที่ได้โดยตรง");
    } finally {
      setSearching(false);
    }
  };

  const handleUseMyGps = () => {
    if (!navigator.geolocation) {
      setStatusMsg("อุปกรณ์นี้ไม่รองรับ GPS — สามารถคลิกปักหมุดบนแผนที่ได้โดยตรง");
      return;
    }
    setStatusMsg("กำลังระบุตำแหน่งปัจจุบัน...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setStatusMsg("ปักหมุดตามตำแหน่ง GPS ปัจจุบันแล้ว");
        void applyPin(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        setStatusMsg(`ไม่สามารถดึง GPS ได้ (${err.message}) — คลิกปักหมุดบนแผนที่ได้โดยตรง`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="picker-box">
      <div className="picker-header">
        <div style={{ fontWeight: 700, fontSize: "0.85rem", display: "flex", alignItems: "center", gap: 6 }}>
          <MapPin size={15} color="#0c7c72" /> ปักหมุดตำแหน่งบนแผนที่ (ไม่ต้องกรอกตัวเลขพิกัดเอง)
        </div>
        {latitude !== null && longitude !== null && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              onChange({ latitude: null, longitude: null });
              setStatusMsg("ล้างหมุดแล้ว");
            }}
          >
            <X size={13} /> ล้างหมุด
          </button>
        )}
      </div>

      <div className="picker-controls">
        <div className="scan-bar" style={{ flex: 1, maxWidth: "none" }}>
          <Search size={14} color="#5a6b73" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void runSearch();
              }
            }}
            placeholder="ค้นหาชื่อสถานที่/เขต/จังหวัด หรือวางลิงก์ Google Maps..."
          />
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={searching}
          onClick={() => void runSearch()}
        >
          <Search size={13} /> {searching ? "กำลังค้นหา..." : "ค้นหา"}
        </button>
        {address.trim() && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={searching}
            onClick={() => void runSearch(address)}
          >
            ค้นหาจากที่อยู่ด้านบน
          </button>
        )}
        <button type="button" className="btn btn-outline btn-sm" onClick={handleUseMyGps}>
          <LocateFixed size={13} /> ตำแหน่งปัจจุบัน
        </button>
      </div>

      {results.length > 0 && (
        <div className="picker-results">
          {results.map((item, idx) => (
            <button
              key={`${item.lat}-${item.lon}-${idx}`}
              type="button"
              className="picker-result-item"
              onClick={() => {
                setResults([]);
                setQuery(item.display_name);
                setStatusMsg("ปักหมุดเรียบร้อยแล้ว (ลากหมุดเพื่อขยับได้)");
                void applyPin(Number(item.lat), Number(item.lon), item.display_name);
              }}
            >
              <MapPin size={13} color="#0c7c72" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{item.display_name}</span>
            </button>
          ))}
        </div>
      )}

      <div ref={containerRef} className="picker-map" style={{ height }} />

      <div className="picker-footer">
        {latitude !== null && longitude !== null ? (
          <span className="badge b-ok">
            <MapPin size={11} style={{ verticalAlign: "-1px" }} /> ปักหมุดแล้ว ({latitude}, {longitude})
          </span>
        ) : (
          <span className="badge b-neutral">คลิกบนแผนที่เพื่อปักหมุดตำแหน่งบ้าน/ที่อยู่ผู้ป่วย</span>
        )}
        {statusMsg && <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>{statusMsg}</span>}
      </div>
    </div>
  );
}
