import { useMemo, useState } from "react";
import type { DiveSummary, UnitSystem } from "../../shared/types";
import { formatDepth } from "../utils/format";

interface DiveSitesMapProps {
  dives: DiveSummary[];
  units: UnitSystem;
  selectedSite: string | null;
  onSelectSite: (siteName: string | null) => void;
}

interface SiteCluster {
  siteName: string;
  country: string;
  lat: number;
  lng: number;
  count: number;
  maxDepthM: number;
}

// Simplified lightweight continent polygons (lon, lat) for 100% offline/self-hosted world map
const CONTINENTS: Array<Array<[number, number]>> = [
  // North America
  [[-168, 66], [-140, 70], [-95, 70], [-60, 52], [-66, 44], [-80, 25], [-97, 26], [-105, 20], [-84, 9], [-78, 8], [-92, 15], [-110, 24], [-124, 48], [-152, 60]],
  // South America
  [[-78, 9], [-62, 11], [-35, -6], [-40, -22], [-58, -38], [-68, -55], [-74, -50], [-71, -18], [-81, -5]],
  // Europe
  [[-10, 36], [-9, 43], [-2, 48], [10, 55], [20, 65], [32, 70], [60, 68], [55, 50], [38, 45], [26, 40], [16, 38], [5, 43]],
  // Africa
  [[-17, 15], [-6, 35], [10, 37], [32, 31], [43, 12], [51, 12], [40, -10], [33, -26], [20, -35], [12, -16], [8, 4], [-15, 11]],
  // Asia
  [[36, 42], [60, 68], [105, 74], [142, 70], [170, 66], [156, 51], [135, 42], [122, 31], [108, 12], [100, 2], [92, 22], [78, 8], [68, 24], [56, 26], [42, 20], [35, 31]],
  // Australia
  [[114, -22], [130, -12], [142, -11], [153, -28], [148, -38], [136, -35], [115, -34]],
  // Greenland
  [[-52, 60], [-42, 60], [-18, 72], [-25, 82], [-55, 80], [-60, 70]],
  // Indonesia / SE Asia islands
  [[96, 5], [106, -6], [120, -9], [128, -4], [116, 4]],
];

function project(lng: number, lat: number, width: number, height: number): [number, number] {
  const x = ((lng + 180) / 360) * width;
  const y = ((90 - lat) / 180) * height;
  return [x, y];
}

export function DiveSitesMap({ dives, units, selectedSite, onSelectSite }: DiveSitesMapProps) {
  const [hovered, setHovered] = useState<SiteCluster | null>(null);
  const width = 760;
  const height = 340;

  const clusters = useMemo<SiteCluster[]>(() => {
    const map = new Map<string, { latSum: number; lngSum: number; count: number; maxDepthM: number; country: string }>();
    for (const d of dives) {
      if (!d.gps) continue;
      const key = d.locationName || "Unknown Site";
      const prev = map.get(key);
      if (prev) {
        prev.latSum += d.gps.lat;
        prev.lngSum += d.gps.lng;
        prev.count += 1;
        prev.maxDepthM = Math.max(prev.maxDepthM, d.maxDepthM);
      } else {
        map.set(key, {
          latSum: d.gps.lat,
          lngSum: d.gps.lng,
          count: 1,
          maxDepthM: d.maxDepthM,
          country: d.country,
        });
      }
    }
    return Array.from(map.entries()).map(([siteName, v]) => ({
      siteName,
      country: v.country,
      lat: v.latSum / v.count,
      lng: v.lngSum / v.count,
      count: v.count,
      maxDepthM: v.maxDepthM,
    }));
  }, [dives]);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Dive Sites Map</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {clusters.length} GPS-tagged site{clusters.length === 1 ? "" : "s"} · Click a marker to filter dives
          </p>
        </div>
        {selectedSite && (
          <button
            type="button"
            onClick={() => onSelectSite(null)}
            className="text-xs px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/25 transition"
          >
            Clear site filter
          </button>
        )}
      </div>

      <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-sky-50/70 dark:bg-slate-950">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto block" role="img" aria-label="World map of dive sites">
          {/* Latitude / longitude graticule */}
          {[-60, -30, 0, 30, 60].map((lat) => {
            const [, y] = project(0, lat, width, height);
            return (
              <line
                key={`lat-${lat}`}
                x1={0}
                y1={y}
                x2={width}
                y2={y}
                className="stroke-slate-300/60 dark:stroke-slate-800/80"
                strokeWidth={lat === 0 ? 1 : 0.6}
                strokeDasharray={lat === 0 ? "4 4" : undefined}
              />
            );
          })}
          {[-120, -60, 0, 60, 120].map((lng) => {
            const [x] = project(lng, 0, width, height);
            return (
              <line
                key={`lng-${lng}`}
                x1={x}
                y1={0}
                x2={x}
                y2={height}
                className="stroke-slate-300/60 dark:stroke-slate-800/80"
                strokeWidth={0.6}
              />
            );
          })}

          {/* Continents */}
          {CONTINENTS.map((poly, idx) => {
            const pts = poly.map(([lng, lat]) => project(lng, lat, width, height).join(",")).join(" ");
            return (
              <polygon
                key={idx}
                points={pts}
                className="fill-slate-200 dark:fill-slate-800/90 stroke-slate-300 dark:stroke-slate-700"
                strokeWidth={1}
                strokeLinejoin="round"
              />
            );
          })}

          {/* Dive site markers */}
          {clusters.map((c) => {
            const [cx, cy] = project(c.lng, c.lat, width, height);
            const isSelected = selectedSite === c.siteName;
            const r = Math.min(13, 5 + c.count * 1.4);
            return (
              <g
                key={c.siteName}
                className="cursor-pointer"
                onMouseEnter={() => setHovered(c)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelectSite(isSelected ? null : c.siteName)}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 5}
                  className={isSelected ? "fill-amber-400/30" : "fill-cyan-500/20"}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={r}
                  className={
                    isSelected
                      ? "fill-amber-500 stroke-white dark:stroke-slate-950"
                      : "fill-cyan-500 hover:fill-cyan-400 stroke-white dark:stroke-slate-950"
                  }
                  strokeWidth={1.8}
                />
                <text
                  x={cx}
                  y={cy + 3.5}
                  textAnchor="middle"
                  className="fill-white text-[9px] font-bold pointer-events-none select-none"
                >
                  {c.count}
                </text>
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="absolute bottom-2.5 left-2.5 rounded-lg bg-slate-900/95 text-slate-100 px-3 py-2 text-xs shadow-lg border border-slate-700 pointer-events-none">
            <div className="font-semibold text-cyan-300">{hovered.siteName}</div>
            <div className="text-slate-300">
              {hovered.count} dive{hovered.count === 1 ? "" : "s"} · Max {formatDepth(hovered.maxDepthM, units)}
            </div>
            <div className="text-[11px] text-slate-400">
              GPS: {hovered.lat.toFixed(3)}, {hovered.lng.toFixed(3)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
