import { useState } from "react";
import type { DiveSummary, UnitSystem } from "../../shared/types";
import { formatDepth, formatDurationMin, formatShortDate } from "../utils/format";

interface DepthTimelineChartProps {
  dives: DiveSummary[];
  units: UnitSystem;
  onSelectDive: (duid: string) => void;
}

export function DepthTimelineChart({ dives, units, onSelectDive }: DepthTimelineChartProps) {
  const [hovered, setHovered] = useState<DiveSummary | null>(null);

  // Chronological order (oldest -> newest)
  const ordered = [...dives].reverse();
  const maxDepth = Math.max(10, ...ordered.map((d) => d.maxDepthM));
  const width = 760;
  const height = 240;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const barGap = ordered.length > 40 ? 2 : 5;
  const barW = Math.max(4, Math.min(28, (plotW - barGap * Math.max(0, ordered.length - 1)) / Math.max(1, ordered.length)));

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxDepth);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Dive Depth History</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Chronological max depth · Click any bar to inspect the full profile
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Nitrox
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500" /> Air
          </span>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto block" role="img" aria-label="Dive depth history chart">
          {yTicks.map((val, idx) => {
            const y = padT + (val / maxDepth) * plotH;
            return (
              <g key={idx}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px]"
                >
                  {formatDepth(val, units, 0)}
                </text>
              </g>
            );
          })}

          {ordered.map((dive, idx) => {
            const totalStep = plotW / Math.max(1, ordered.length);
            const x = padL + idx * totalStep + (totalStep - barW) / 2;
            const barH = Math.max(4, (dive.maxDepthM / maxDepth) * plotH);
            const isHovered = hovered?.duid === dive.duid;
            return (
              <g
                key={dive.duid}
                className="cursor-pointer"
                onMouseEnter={() => setHovered(dive)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelectDive(dive.duid)}
              >
                <rect
                  x={x}
                  y={padT}
                  width={barW}
                  height={barH}
                  rx={3}
                  className={
                    dive.isNitrox
                      ? isHovered
                        ? "fill-emerald-400"
                        : "fill-emerald-500/85"
                      : isHovered
                        ? "fill-cyan-400"
                        : "fill-cyan-500/85"
                  }
                />
              </g>
            );
          })}

          {ordered.length > 0 && (
            <>
              <text x={padL} y={height - 10} className="fill-slate-500 dark:fill-slate-400 text-[10px]">
                {formatShortDate(ordered[0]!.diveDateTime)}
              </text>
              <text
                x={width - padR}
                y={height - 10}
                textAnchor="end"
                className="fill-slate-500 dark:fill-slate-400 text-[10px]"
              >
                {formatShortDate(ordered[ordered.length - 1]!.diveDateTime)}
              </text>
            </>
          )}
        </svg>

        {hovered && (
          <div className="absolute bottom-2.5 right-2.5 rounded-lg bg-slate-900/95 text-slate-100 px-3 py-2 text-xs shadow-lg border border-slate-700 pointer-events-none">
            <div className="font-semibold text-cyan-300">{hovered.locationName}</div>
            <div className="text-slate-300">
              {formatShortDate(hovered.diveDateTime)} · Max {formatDepth(hovered.maxDepthM, units)} ·{" "}
              {formatDurationMin(hovered.durationSec)}
            </div>
            <div className="text-[11px] text-slate-400">
              {hovered.isNitrox ? `Nitrox ${hovered.o2Percent}%` : "Air"}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
