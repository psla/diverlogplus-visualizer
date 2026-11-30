import type { UnitSystem } from "../../shared/types";
import { barToPsi, cToF, kgToLbs, mToFt } from "../../shared/zxuParser";

export function formatDepth(meters: number | null, units: UnitSystem, decimals = 1): string {
  if (meters === null || !Number.isFinite(meters)) return "—";
  if (units === "imperial") {
    return `${mToFt(meters).toFixed(decimals)} ft`;
  }
  return `${meters.toFixed(decimals)} m`;
}

export function formatTemp(celsius: number | null, units: UnitSystem): string {
  if (celsius === null || !Number.isFinite(celsius)) return "—";
  if (units === "imperial") {
    return `${cToF(celsius).toFixed(1)} °F`;
  }
  return `${celsius.toFixed(1)} °C`;
}

export function formatPressure(bar: number | null, units: UnitSystem): string {
  if (bar === null || !Number.isFinite(bar)) return "—";
  if (units === "imperial") {
    return `${Math.round(barToPsi(bar))} psi`;
  }
  return `${Math.round(bar)} bar`;
}

export function formatSac(barPerMin: number | null, units: UnitSystem): string {
  if (barPerMin === null || !Number.isFinite(barPerMin)) return "—";
  if (units === "imperial") {
    return `${barToPsi(barPerMin).toFixed(1)} psi/min`;
  }
  return `${barPerMin.toFixed(2)} bar/min`;
}

export function formatWeight(kg: number | null, units: UnitSystem): string {
  if (kg === null || !Number.isFinite(kg)) return "—";
  if (units === "imperial") {
    return `${kgToLbs(kg).toFixed(1)} lbs`;
  }
  return `${kg.toFixed(1)} kg`;
}

export function formatDurationMin(totalSec: number): string {
  const mins = Math.round(totalSec / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

export function formatTotalHours(totalSec: number): string {
  const hours = totalSec / 3600;
  if (hours < 1) return `${Math.round(totalSec / 60)} min`;
  return `${hours.toFixed(1)} hrs`;
}

export function formatSurfaceInterval(sec: number): string {
  if (sec <= 0) return "—";
  const totalMin = Math.floor(sec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

export function formatTimeMmSs(timeSec: number): string {
  const m = Math.floor(timeSec / 60);
  const s = Math.floor(timeSec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatShortDate(dateTime: string): string {
  if (!dateTime) return "—";
  return dateTime.slice(0, 10);
}
