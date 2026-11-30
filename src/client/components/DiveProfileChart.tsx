import { useMemo, useState } from "react";
import type { DiveProfileSample, ParsedDive, UnitSystem } from "../../shared/types";
import { formatDepth, formatPressure, formatTemp, formatTimeMmSs } from "../utils/format";

interface DiveProfileChartProps {
  dive: ParsedDive;
  units: UnitSystem;
}

const TLBG_COLORS = [
  "#10b981", // 0 - emerald
  "#22c55e", // 1 - green
  "#eab308", // 2 - yellow
  "#f97316", // 3 - orange
  "#ef4444", // 4 - red
  "#dc2626", // 5 - deep red
];

export function DiveProfileChart({ dive, units }: DiveProfileChartProps) {
  const [showPressure, setShowPressure] = useState(true);
  const [showTemp, setShowTemp] = useState(true);
  const [showDtr, setShowDtr] = useState(false);
  const [showAscent, setShowAscent] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const samples = dive.samples;
  const width = 920;
  const height = 380;
  const padL = 56;
  const padR = 56;
  const padT = 20;
  const padB = 52;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const scales = useMemo(() => {
    const maxTime = Math.max(1, samples[samples.length - 1]?.timeMin ?? dive.durationMin);
    const maxDepth = Math.max(5, Math.ceil((Math.max(dive.maxDepthM, ...samples.map((s) => s.depthM)) * 1.12) / 5) * 5);

    const pressures = samples.map((s) => s.pressureBar).filter((v): v is number => v !== null);
    const maxPressure = pressures.length > 0 ? Math.max(200, Math.ceil(Math.max(...pressures) / 25) * 25) : 220;

    const temps = samples.map((s) => s.tempC).filter((v): v is number => v !== null);
    const minTemp = temps.length > 0 ? Math.floor(Math.min(...temps) - 1) : 15;
    const maxTemp = temps.length > 0 ? Math.ceil(Math.max(...temps) + 1) : 32;

    const dtrs = samples.map((s) => s.dtrMin).filter((v): v is number => v !== null && v < 599);
    const maxDtr = dtrs.length > 0 ? Math.max(60, Math.max(...dtrs)) : 100;

    return {
      maxTime,
      maxDepth,
      maxPressure,
      minTemp,
      maxTemp: Math.max(minTemp + 2, maxTemp),
      maxDtr,
      hasPressure: pressures.length > 0,
      hasTemp: temps.length > 0,
      hasDtr: dtrs.length > 0,
    };
  }, [samples, dive.durationMin, dive.maxDepthM]);

  const xOf = (timeMin: number) => padL + (timeMin / scales.maxTime) * plotW;
  const yDepth = (depthM: number) => padT + (depthM / scales.maxDepth) * plotH;
  const yPressure = (bar: number) => padT + (1 - Math.min(1, Math.max(0, bar / scales.maxPressure))) * plotH;
  const yTemp = (c: number) =>
    padT + (1 - (c - scales.minTemp) / (scales.maxTemp - scales.minTemp)) * plotH;
  const yDtr = (min: number) => padT + (1 - Math.min(1, min / scales.maxDtr)) * plotH;
  const yAscent = (rate: number) => padT + (1 - Math.min(1, Math.max(0, rate / 18))) * plotH;

  const depthPath = useMemo(() => {
    if (samples.length === 0) return "";
    return samples
      .map((s, idx) => `${idx === 0 ? "M" : "L"}${xOf(s.timeMin).toFixed(1)},${yDepth(s.depthM).toFixed(1)}`)
      .join(" ");
  }, [samples, scales]);

  const depthAreaPath = useMemo(() => {
    if (samples.length === 0) return "";
    const firstX = xOf(samples[0]!.timeMin).toFixed(1);
    const lastX = xOf(samples[samples.length - 1]!.timeMin).toFixed(1);
    return `${depthPath} L${lastX},${padT} L${firstX},${padT} Z`;
  }, [depthPath, samples, scales]);

  const buildOptionalPath = (
    extractor: (s: DiveProfileSample) => number | null,
    yMap: (v: number) => number,
  ) => {
    const parts: string[] = [];
    let drawing = false;
    for (const s of samples) {
      const val = extractor(s);
      if (val === null) {
        drawing = false;
        continue;
      }
      parts.push(`${drawing ? "L" : "M"}${xOf(s.timeMin).toFixed(1)},${yMap(val).toFixed(1)}`);
      drawing = true;
    }
    return parts.join(" ");
  };

  const pressurePath = useMemo(
    () => buildOptionalPath((s) => s.pressureBar, yPressure),
    [samples, scales],
  );
  const tempPath = useMemo(
    () => buildOptionalPath((s) => s.tempC, yTemp),
    [samples, scales],
  );
  const dtrPath = useMemo(
    () => buildOptionalPath((s) => (s.dtrMin !== null && s.dtrMin < 599 ? s.dtrMin : null), yDtr),
    [samples, scales],
  );
  const ascentPath = useMemo(
    () => buildOptionalPath((s) => Math.max(0, s.ascentRateMPerMin), yAscent),
    [samples, scales],
  );

  const activeSample: DiveProfileSample | null =
    hoverIdx !== null ? samples[hoverIdx] ?? null : samples[Math.floor(samples.length / 2)] ?? null;

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (samples.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(padL, Math.min(width - padR, relX));
    const targetTime = ((clampedX - padL) / plotW) * scales.maxTime;
    // Binary search nearest sample
    let lo = 0;
    let hi = samples.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid]!.timeMin < targetTime) lo = mid + 1;
      else hi = mid;
    }
    setHoverIdx(lo);
  };

  const depthTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * scales.maxDepth);
  const timeTicks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => f * scales.maxTime);
  const safetyTopY = yDepth(3);
  const safetyBotY = yDepth(6);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Dive Profile & Telemetry</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {samples.length} samples · Move pointer over chart to inspect 15-second readings
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {scales.hasPressure && (
            <button
              type="button"
              onClick={() => setShowPressure((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border transition ${
                showPressure
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300"
                  : "border-slate-200 dark:border-slate-700 text-slate-500"
              }`}
            >
              Tank Pressure
            </button>
          )}
          {scales.hasTemp && (
            <button
              type="button"
              onClick={() => setShowTemp((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border transition ${
                showTemp
                  ? "bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300"
                  : "border-slate-200 dark:border-slate-700 text-slate-500"
              }`}
            >
              Temperature
            </button>
          )}
          {scales.hasDtr && (
            <button
              type="button"
              onClick={() => setShowDtr((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border transition ${
                showDtr
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                  : "border-slate-200 dark:border-slate-700 text-slate-500"
              }`}
            >
              NDL / DTR
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAscent((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border transition ${
              showAscent
                ? "bg-violet-500/15 border-violet-500/40 text-violet-700 dark:text-violet-300"
                : "border-slate-200 dark:border-slate-700 text-slate-500"
            }`}
          >
            Ascent Rate
          </button>
        </div>
      </div>

      {/* Live synchronized telemetry bar */}
      {activeSample && (
        <div
          className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 mb-3 p-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-950/90 border border-slate-200 dark:border-slate-800 text-xs"
          data-testid="profile-telemetry-readout"
        >
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Time</div>
            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {formatTimeMmSs(activeSample.timeSec)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Depth</div>
            <div className="font-mono font-semibold text-cyan-600 dark:text-cyan-400">
              {formatDepth(activeSample.depthM, units)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Pressure</div>
            <div className="font-mono font-semibold text-amber-600 dark:text-amber-400">
              {formatPressure(activeSample.pressureBar, units)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Temp</div>
            <div className="font-mono font-semibold text-rose-600 dark:text-rose-400">
              {formatTemp(activeSample.tempC, units)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">NDL / ATR</div>
            <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
              {activeSample.dtrMin !== null && activeSample.dtrMin < 599 ? `${activeSample.dtrMin}m` : "—"} /{" "}
              {activeSample.atrMin !== null ? `${activeSample.atrMin}m` : "—"}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Ascent</div>
            <div className="font-mono font-semibold text-violet-600 dark:text-violet-400">
              {activeSample.ascentRateMPerMin > 0 ? `+${activeSample.ascentRateMPerMin.toFixed(1)}` : activeSample.ascentRateMPerMin.toFixed(1)} m/m
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Tissue (TLBG)</div>
            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {activeSample.tlbg !== null ? `${activeSample.tlbg}/5` : "—"}
              {activeSample.lostLink && (
                <span className="ml-1.5 text-[10px] px-1 py-0.5 rounded bg-red-500/20 text-red-500">NO LINK</span>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block select-none cursor-crosshair"
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label="Interactive dive profile chart"
        >
          <defs>
            <linearGradient id="depthGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#0284c7" stopOpacity="0.06" />
            </linearGradient>
          </defs>

          {/* Safety stop band (3m - 6m) */}
          {scales.maxDepth >= 10 && (
            <g>
              <rect
                x={padL}
                y={safetyTopY}
                width={plotW}
                height={Math.max(2, safetyBotY - safetyTopY)}
                className="fill-emerald-500/10"
              />
              <text
                x={width - padR - 4}
                y={safetyTopY + 10}
                textAnchor="end"
                className="fill-emerald-600/70 dark:fill-emerald-400/70 text-[9px]"
              >
                Safety Stop Zone (3–6m)
              </text>
            </g>
          )}

          {/* Horizontal depth gridlines */}
          {depthTicks.map((dVal, i) => {
            const y = yDepth(dVal);
            return (
              <g key={`d-${i}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <text x={padL - 8} y={y + 3.5} textAnchor="end" className="fill-cyan-600 dark:fill-cyan-400 text-[10px]">
                  {formatDepth(dVal, units, 0)}
                </text>
              </g>
            );
          })}

          {/* Right axis labels for Pressure */}
          {showPressure && scales.hasPressure && (
            <>
              {[0, 0.5, 1].map((f, i) => {
                const pVal = f * scales.maxPressure;
                const y = yPressure(pVal);
                return (
                  <text
                    key={`p-${i}`}
                    x={width - padR + 8}
                    y={y + 3.5}
                    textAnchor="start"
                    className="fill-amber-600 dark:fill-amber-400 text-[10px]"
                  >
                    {formatPressure(pVal, units)}
                  </text>
                );
              })}
            </>
          )}

          {/* Vertical time gridlines */}
          {timeTicks.map((tVal, i) => {
            const x = xOf(tVal);
            return (
              <g key={`t-${i}`}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={padT + plotH}
                  className="stroke-slate-200/70 dark:stroke-slate-800/60"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={padT + plotH + 28}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px]"
                >
                  {Math.round(tVal)}m
                </text>
              </g>
            );
          })}

          {/* Depth filled area & line */}
          {depthAreaPath && <path d={depthAreaPath} fill="url(#depthGrad)" />}
          {depthPath && (
            <path d={depthPath} fill="none" stroke="#06b6d4" strokeWidth={2.4} strokeLinejoin="round" />
          )}

          {/* Optional overlay curves */}
          {showPressure && pressurePath && (
            <path d={pressurePath} fill="none" stroke="#f59e0b" strokeWidth={1.8} strokeOpacity={0.9} />
          )}
          {showTemp && tempPath && (
            <path d={tempPath} fill="none" stroke="#f43f5e" strokeWidth={1.6} strokeDasharray="4 2" />
          )}
          {showDtr && dtrPath && (
            <path d={dtrPath} fill="none" stroke="#10b981" strokeWidth={1.6} strokeOpacity={0.85} />
          )}
          {showAscent && ascentPath && (
            <path d={ascentPath} fill="none" stroke="#8b5cf6" strokeWidth={1.5} strokeOpacity={0.85} />
          )}

          {/* Bookmark pins */}
          {dive.bookmarks.map((bm) => {
            const cx = xOf(bm.timeMin);
            const cy = yDepth(bm.depthM);
            return (
              <g key={`bm-${bm.sampleIndex}`}>
                <line x1={cx} y1={padT} x2={cx} y2={cy} stroke="#a855f7" strokeWidth={1} strokeDasharray="2 2" />
                <circle cx={cx} cy={cy} r={4.5} fill="#a855f7" stroke="#ffffff" strokeWidth={1.5} />
              </g>
            );
          })}

          {/* Tissue Loading (TLBG) color strip below chart */}
          <g transform={`translate(0, ${padT + plotH + 6})`}>
            <text x={padL - 8} y={8} textAnchor="end" className="fill-slate-500 dark:fill-slate-400 text-[9px]">
              TLBG
            </text>
            {samples.map((s, idx) => {
              const segW = Math.max(1.5, plotW / Math.max(1, samples.length));
              const x = xOf(s.timeMin);
              const lvl = Math.max(0, Math.min(5, s.tlbg ?? 0));
              return (
                <rect
                  key={`tlbg-${idx}`}
                  x={x}
                  y={0}
                  width={segW + 0.5}
                  height={8}
                  fill={TLBG_COLORS[lvl]}
                  fillOpacity={0.85}
                />
              );
            })}
          </g>

          {/* Active hover crosshair */}
          {hoverIdx !== null && activeSample && (
            <g>
              <line
                x1={xOf(activeSample.timeMin)}
                y1={padT}
                x2={xOf(activeSample.timeMin)}
                y2={padT + plotH}
                className="stroke-slate-400 dark:stroke-slate-300"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <circle
                cx={xOf(activeSample.timeMin)}
                cy={yDepth(activeSample.depthM)}
                r={5}
                fill="#06b6d4"
                stroke="#ffffff"
                strokeWidth={2}
              />
              {showPressure && activeSample.pressureBar !== null && (
                <circle
                  cx={xOf(activeSample.timeMin)}
                  cy={yPressure(activeSample.pressureBar)}
                  r={4}
                  fill="#f59e0b"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
              )}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
