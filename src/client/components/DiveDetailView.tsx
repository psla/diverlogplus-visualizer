import {
  ArrowLeft,
  Bookmark,
  Clock,
  Cpu,
  Download,
  Gauge,
  MapPin,
  ShieldCheck,
  Star,
  Thermometer,
  Waves,
  Wind,
} from "lucide-react";
import type { ParsedDive, UnitSystem } from "../../shared/types";
import {
  formatBytes,
  formatDepth,
  formatDurationMin,
  formatPressure,
  formatSac,
  formatSurfaceInterval,
  formatTemp,
  formatTimeMmSs,
  formatWeight,
} from "../utils/format";
import { DiveProfileChart } from "./DiveProfileChart";

interface DiveDetailViewProps {
  dive: ParsedDive;
  units: UnitSystem;
  onBack: () => void;
}

export function DiveDetailView({ dive, units, onBack }: DiveDetailViewProps) {
  const primaryTank = dive.tanks[0];

  return (
    <div className="space-y-6" data-testid="dive-detail-view">
      {/* Header bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Dive Log
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              {dive.title || dive.location.displayName}
            </h2>
            <span
              className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                primaryTank?.isNitrox
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
              }`}
            >
              {primaryTank?.isNitrox ? `Nitrox ${primaryTank.o2Percent}%` : "Air 21%"}
            </span>
            {dive.safetyStopDetected && (
              <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300">
                <ShieldCheck className="w-3.5 h-3.5" /> Safety Stop
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" /> {dive.location.displayName}
            </span>
            <span>{dive.diveDateTime}</span>
            <span className="inline-flex items-center gap-1">
              <Cpu className="w-3.5 h-3.5" /> {dive.manufacturer} {dive.computerModel} (#{dive.computerSerial}, FW {dive.firmware || "—"})
            </span>
            {dive.rating > 0 && (
              <span className="inline-flex items-center gap-0.5 text-amber-500">
                {Array.from({ length: Math.min(5, dive.rating) }).map((_, i) => (
                  <Star key={i} className="w-3.5 h-3.5 fill-current" />
                ))}
              </span>
            )}
          </div>
        </div>

        <a
          href={`/api/dives/${encodeURIComponent(dive.duid)}/download`}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold shadow-sm transition"
        >
          <Download className="w-4 h-4" /> Download .zip ({formatBytes(dive.sizeBytes)})
        </a>
      </div>

      {/* Primary KPI row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <MetricCard
          icon={<Waves className="w-4 h-4 text-cyan-500" />}
          label="Max / Avg Depth"
          value={formatDepth(dive.maxDepthM, units)}
          sub={`Avg ${formatDepth(dive.avgDepthM, units)}`}
        />
        <MetricCard
          icon={<Clock className="w-4 h-4 text-sky-500" />}
          label="Bottom Time"
          value={formatDurationMin(dive.durationSec)}
          sub={`SI ${formatSurfaceInterval(dive.surfaceIntervalSec)}`}
        />
        <MetricCard
          icon={<Thermometer className="w-4 h-4 text-rose-500" />}
          label="Water Temp"
          value={formatTemp(dive.minTempC, units)}
          sub={dive.maxTempC !== null ? `Max ${formatTemp(dive.maxTempC, units)}` : "Min recorded"}
        />
        <MetricCard
          icon={<Gauge className="w-4 h-4 text-amber-500" />}
          label="Gas Used"
          value={
            primaryTank?.startPressureBar !== null && primaryTank?.endPressureBar !== null
              ? `${formatPressure(primaryTank.startPressureBar, units)} → ${formatPressure(primaryTank.endPressureBar, units)}`
              : "—"
          }
          sub={
            primaryTank?.pressureUsedBar !== null
              ? `Used ${formatPressure(primaryTank.pressureUsedBar, units)}`
              : "No AI transmitter"
          }
        />
        <MetricCard
          icon={<Wind className="w-4 h-4 text-emerald-500" />}
          label="Surface Air Rate"
          value={formatSac(primaryTank?.sacBarPerMin ?? null, units)}
          sub={primaryTank ? `MOD 1.4: ${formatDepth(primaryTank.mod14M, units)}` : "—"}
        />
        <MetricCard
          icon={<ShieldCheck className="w-4 h-4 text-violet-500" />}
          label="Peak Ascent / TLBG"
          value={`${dive.peakAscentRateMPerMin.toFixed(1)} m/min`}
          sub={`TLBG ${dive.peakTlbg}/5 · ${dive.lostLinkSamples} link drops`}
        />
      </div>

      {/* Interactive Profile Chart */}
      <DiveProfileChart dive={dive} units={units} />

      {/* Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Conditions & Location */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Site & Conditions</h3>
          <dl className="grid grid-cols-2 gap-y-2 text-xs">
            <dt className="text-slate-500">Location</dt>
            <dd className="text-slate-900 dark:text-slate-100 font-medium text-right">{dive.location.displayName}</dd>
            <dt className="text-slate-500">GPS</dt>
            <dd className="text-slate-900 dark:text-slate-100 font-mono text-right">
              {dive.location.gps
                ? `${dive.location.gps.lat.toFixed(4)}, ${dive.location.gps.lng.toFixed(4)}`
                : "—"}
            </dd>
            <dt className="text-slate-500">Air / Surface Temp</dt>
            <dd className="text-slate-900 dark:text-slate-100 text-right">
              {formatTemp(dive.location.airTempC, units)} / {formatTemp(dive.location.surfaceTempC, units)}
            </dd>
            <dt className="text-slate-500">Operator / Boat</dt>
            <dd className="text-slate-900 dark:text-slate-100 text-right">
              {[dive.location.operator, dive.location.diveBoat].filter(Boolean).join(" · ") || "—"}
            </dd>
            <dt className="text-slate-500">Dive Mode</dt>
            <dd className="text-slate-900 dark:text-slate-100 text-right">{dive.diveModeLabel}</dd>
            <dt className="text-slate-500">DUID</dt>
            <dd className="text-slate-500 dark:text-slate-400 font-mono text-[11px] text-right truncate" title={dive.duid}>
              {dive.duid}
            </dd>
          </dl>
          {dive.location.diveTypes.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {dive.location.diveTypes.map((t) => (
                <span
                  key={t}
                  className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Gear Kit */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Gear Configuration</h3>
            {dive.gear.name && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-700 dark:text-cyan-300">
                {dive.gear.name}
              </span>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-y-2 text-xs">
            <dt className="text-slate-500">Total Weight</dt>
            <dd className="text-slate-900 dark:text-slate-100 font-medium text-right">
              {formatWeight(dive.gear.totalWeightKg, units)}
            </dd>
            <dt className="text-slate-500">Exposure Suit</dt>
            <dd className="text-slate-900 dark:text-slate-100 text-right">{dive.gear.suit || "—"}</dd>
            <dt className="text-slate-500">BCD</dt>
            <dd className="text-slate-900 dark:text-slate-100 text-right">{dive.gear.bc || "—"}</dd>
            <dt className="text-slate-500">Regulator</dt>
            <dd className="text-slate-900 dark:text-slate-100 text-right">{dive.gear.regulator || "—"}</dd>
            <dt className="text-slate-500">Fins</dt>
            <dd className="text-slate-900 dark:text-slate-100 text-right">{dive.gear.fins || "—"}</dd>
            <dt className="text-slate-500">Boots / Hood</dt>
            <dd className="text-slate-900 dark:text-slate-100 text-right">
              {[dive.gear.boots, dive.gear.hood].filter(Boolean).join(" / ") || "—"}
            </dd>
          </dl>
        </div>

        {/* Notes, Bookmarks & Attachments */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Dive Notes & Attachments</h3>
          {dive.memo ? (
            <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed bg-slate-50 dark:bg-slate-950/70 rounded-xl p-3 border border-slate-200/70 dark:border-slate-800">
              {dive.memo}
            </p>
          ) : (
            <p className="text-xs text-slate-400 italic">No dive memo recorded.</p>
          )}

          {dive.bookmarks.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Bookmark className="w-3 h-3 text-purple-500" /> Profile Bookmarks
              </div>
              <ul className="space-y-1">
                {dive.bookmarks.map((bm) => (
                  <li
                    key={bm.sampleIndex}
                    className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-purple-500/10 text-purple-800 dark:text-purple-200"
                  >
                    <span>{bm.note}</span>
                    <span className="font-mono text-[11px] opacity-80">
                      {formatTimeMmSs(Math.round(bm.timeMin * 60))} · {formatDepth(bm.depthM, units)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {dive.mediaFiles.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Attached Media / Signature
              </div>
              <div className="grid grid-cols-1 gap-2">
                {dive.mediaFiles.map((file) => (
                  <div
                    key={file}
                    className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 p-2"
                  >
                    <img
                      src={`/api/dives/${encodeURIComponent(dive.duid)}/media/${encodeURIComponent(file)}`}
                      alt={file}
                      className="max-h-36 w-auto mx-auto rounded-lg"
                    />
                    <div className="text-[10px] text-center text-slate-400 mt-1 truncate">{file}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5 shadow-sm">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
        {icon} {label}
      </div>
      <div className="text-base font-bold text-slate-900 dark:text-white truncate">{value}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{sub}</div>
    </div>
  );
}
