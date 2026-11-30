import type {
  DiveGasSwitch,
  DiveGear,
  DiveLocation,
  DiveProfileSample,
  DiveSummary,
  DiveTank,
  ParsedDive,
  UnitSystem,
} from "./types.js";

const FT_TO_M = 0.3048;
const PSI_TO_BAR = 0.0689475729;
const LBS_TO_KG = 0.45359237;

export function fToC(f: number): number {
  return (f - 32) * (5 / 9);
}

export function cToF(c: number): number {
  return c * (9 / 5) + 32;
}

export function mToFt(m: number): number {
  return m / FT_TO_M;
}

export function barToPsi(bar: number): number {
  return bar / PSI_TO_BAR;
}

export function kgToLbs(kg: number): number {
  return kg / LBS_TO_KG;
}

function parseFinite(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parses DiverLog+ key=value lists where values may be wrapped in `[...]` and contain commas.
 * Example: `GPS=[12.42,-64.81],AIRTEMP=29.5,REGULATOR=[Sample Reg, Pro]`
 */
export function parseBracketedKeyValues(input: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!input.trim()) return result;

  let i = 0;
  const len = input.length;

  while (i < len) {
    while (i < len && (input[i] === "," || input[i] === " " || input[i] === "\t")) {
      i++;
    }
    if (i >= len) break;

    const eqIdx = input.indexOf("=", i);
    if (eqIdx === -1) break;

    const key = input.slice(i, eqIdx).trim();
    i = eqIdx + 1;

    let value = "";
    if (i < len && input[i] === "[") {
      i++; // skip '['
      const closeIdx = input.indexOf("]", i);
      if (closeIdx === -1) {
        value = input.slice(i);
        i = len;
      } else {
        value = input.slice(i, closeIdx);
        i = closeIdx + 1;
      }
      // advance to next comma
      while (i < len && input[i] !== ",") i++;
      if (i < len && input[i] === ",") i++;
    } else {
      const commaIdx = input.indexOf(",", i);
      if (commaIdx === -1) {
        value = input.slice(i).trim();
        i = len;
      } else {
        value = input.slice(i, commaIdx).trim();
        i = commaIdx + 1;
      }
    }

    if (key) {
      result[key] = value.replace(/↲/g, "\n");
    }
  }

  return result;
}

/**
 * Extracts all occurrences of `<TAG>...</TAG>` from the non-strict `<OCEANIC>` block.
 */
function extractAllTags(oceanicBlock: string, tagName: string): string[] {
  const results: string[] = [];
  const open = `<${tagName}>`;
  const close = `</${tagName}>`;
  let pos = 0;
  while (pos < oceanicBlock.length) {
    const start = oceanicBlock.indexOf(open, pos);
    if (start === -1) break;
    const end = oceanicBlock.indexOf(close, start + open.length);
    if (end === -1) break;
    results.push(oceanicBlock.slice(start + open.length, end));
    pos = end + close.length;
  }
  return results;
}

function extractTag(oceanicBlock: string, tagName: string): string {
  return extractAllTags(oceanicBlock, tagName)[0] ?? "";
}

/**
 * Formats compact `YYYYMMDDHHMMSS` into `YYYY-MM-DD HH:MM:SS`.
 */
export function formatCompactDateTime(compact: string): string {
  const clean = compact.trim();
  if (/^\d{14}$/.test(clean)) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)} ${clean.slice(8, 10)}:${clean.slice(10, 12)}:${clean.slice(12, 14)}`;
  }
  return clean;
}

/**
 * Parses DiverLog+ `HHMMSS` duration (e.g., `005800` -> 3480 sec, `011700` -> 4620 sec).
 */
export function parseHhMmSsToSec(raw: string | undefined): number {
  if (!raw) return 0;
  const clean = raw.trim();
  if (/^\d{6}$/.test(clean)) {
    const hh = Number(clean.slice(0, 2));
    const mm = Number(clean.slice(2, 4));
    const ss = Number(clean.slice(4, 6));
    return hh * 3600 + mm * 60 + ss;
  }
  if (/^\d{4}$/.test(clean)) {
    const hh = Number(clean.slice(0, 2));
    const mm = Number(clean.slice(2, 4));
    return hh * 3600 + mm * 60;
  }
  return 0;
}

function parseIntArray(raw: string): Array<number | null> {
  if (!raw.trim()) return [];
  return raw.split(",").map((part) => {
    const n = parseFinite(part);
    return n === null ? null : Math.trunc(n);
  });
}

function parseLinkedArray(raw: string): Array<{ tankNumber: number | null; lostLink: boolean }> {
  if (!raw.trim()) return [];
  return raw.split(",").map((part) => {
    const trimmed = part.trim();
    if (trimmed.length === 2 && /^\d{2}$/.test(trimmed)) {
      const tankNumber = Number(trimmed[0]);
      const linkedBit = Number(trimmed[1]);
      return { tankNumber, lostLink: linkedBit === 0 };
    }
    if (trimmed === "0") {
      return { tankNumber: null, lostLink: true };
    }
    if (trimmed === "1") {
      return { tankNumber: null, lostLink: false };
    }
    return { tankNumber: null, lostLink: false };
  });
}

function parseBookmarkArray(raw: string): Array<string | null> {
  if (!raw.trim()) return [];
  // Entries are `[...],[...],...`
  return raw.split(",").map((part) => {
    let val = part.trim();
    if (!val || val === "[]" || val === "<null>") return null;
    if (val.startsWith("[") && val.endsWith("]")) {
      val = val.slice(1, -1);
    }
    val = val.replace(/↲/g, "\n").replace(/\|/g, ",").trim();
    return val.length > 0 ? val : null;
  });
}

function diveModeLabel(mode: number): string {
  switch (mode) {
    case 0:
      return "SCUBA";
    case 1:
      return "Gauge";
    case 2:
      return "Freedive";
    case 3:
      return "CCR";
    default:
      return `Mode ${mode}`;
  }
}

export interface ParseZxuOptions {
  fileName?: string;
  sha256?: string;
  sizeBytes?: number;
  backedUpAt?: string;
  mediaFiles?: string[];
  manifestLocation?: string;
  manifestSummary?: string;
  dateTimeModified?: string;
}

/**
 * Parses a DiverLog+ `.zxu` (DAN DL7 + Oceanic ZAR) text payload into a strongly typed `ParsedDive`.
 * All physical measurements are normalized to SI Metric (`m`, `°C`, `bar`, `kg`) while preserving `sourceUnits`.
 */
export function parseZxu(zxuText: string, opts: ParseZxuOptions = {}): ParsedDive {
  const normalized = zxuText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");

  // 1. Parse ZRH for unit system
  let sourceUnits: UnitSystem = "metric";
  let zrhSerial = "";
  for (const line of lines) {
    if (line.startsWith("ZRH|")) {
      const parts = line.split("|");
      zrhSerial = parts[3] ?? "";
      const unitSig = `${parts[4] ?? ""}|${parts[5] ?? ""}|${parts[6] ?? ""}|${parts[7] ?? ""}`;
      sourceUnits = unitSig === "FSWG|ThFt|F|PSIA" ? "imperial" : "metric";
      break;
    }
  }

  const toMeters = (val: number | null): number | null => {
    if (val === null) return null;
    return sourceUnits === "imperial" ? val * FT_TO_M : val;
  };
  const toCelsius = (val: number | null): number | null => {
    if (val === null) return null;
    return sourceUnits === "imperial" ? fToC(val) : val;
  };
  const toBar = (val: number | null): number | null => {
    if (val === null) return null;
    return sourceUnits === "imperial" ? val * PSI_TO_BAR : val;
  };

  // 2. Extract <OCEANIC>...</OCEANIC> block
  const oceanicStart = normalized.indexOf("<OCEANIC>");
  const oceanicEnd = normalized.indexOf("</OCEANIC>");
  const oceanicBlock =
    oceanicStart !== -1 && oceanicEnd !== -1
      ? normalized.slice(oceanicStart + "<OCEANIC>".length, oceanicEnd)
      : "";

  const duid = extractTag(oceanicBlock, "DUID").trim() || (opts.fileName ?? "unknown").replace(/\.zip$/i, "");
  const app = extractTag(oceanicBlock, "APP").trim() || "DiverLog+";
  const title = extractTag(oceanicBlock, "TITLE").trim();
  const diveDtRaw = extractTag(oceanicBlock, "DIVE_DT").trim();
  const fileDtRaw = extractTag(oceanicBlock, "FILE_DT").trim();
  const diveMode = parseFinite(extractTag(oceanicBlock, "DIVE_MODE")) ?? 0;
  const computerModel = extractTag(oceanicBlock, "PDC_MODEL").trim() || "Unknown Computer";
  const computerSerial = extractTag(oceanicBlock, "PDC_SERIAL").trim() || zrhSerial;
  const manufacturer = extractTag(oceanicBlock, "MANUFACTURER").trim();
  const firmware = extractTag(oceanicBlock, "PDC_FIRMWARE").trim();
  const diverName = extractTag(oceanicBlock, "DIVER_NAME").trim();
  const rating = parseFinite(extractTag(oceanicBlock, "RATING")) ?? 0;
  const memo = extractTag(oceanicBlock, "DIVEMEMO").trim();
  const signatureFile = extractTag(oceanicBlock, "SIGNATURE").trim() || null;

  // 3. Parse <LOCATION>
  const locKv = parseBracketedKeyValues(extractTag(oceanicBlock, "LOCATION"));
  let gps: { lat: number; lng: number } | null = null;
  if (locKv["GPS"]) {
    const coords = locKv["GPS"].split(",").map((s) => parseFinite(s));
    if (
      coords.length === 2 &&
      coords[0] !== null &&
      coords[1] !== null &&
      !(coords[0] === 0 && coords[1] === 0) &&
      Math.abs(coords[0]) <= 90 &&
      Math.abs(coords[1]) <= 180
    ) {
      gps = { lat: coords[0], lng: coords[1] };
    }
  }

  const diveSite = locKv["DIVESITE"] ?? "";
  const locationName = locKv["LOCNAME"] ?? "";
  const city = locKv["CITY"] ?? "";
  const province = locKv["STATE/PROVINCE"] ?? "";
  const country = locKv["COUNTRY"] ?? "";

  const displayNameParts = [diveSite || locationName, city, province, country].filter(
    (v, idx, arr) => v.length > 0 && arr.indexOf(v) === idx,
  );
  const displayName =
    displayNameParts.join(", ") ||
    (opts.manifestLocation && opts.manifestLocation !== "---" ? opts.manifestLocation : "Unassigned Site");

  const location: DiveLocation = {
    diveSite,
    locationName,
    city,
    province,
    country,
    displayName,
    gps,
    airTempC: toCelsius(parseFinite(locKv["AIRTEMP"])),
    surfaceTempC: toCelsius(parseFinite(locKv["SURFACETEMP"])),
    minTempC: toCelsius(parseFinite(locKv["MINTEMP"])),
    visibilityM: toMeters(parseFinite(locKv["VISIBILITY"])),
    altitudeM: toMeters(parseFinite(locKv["ALTITUDE"])),
    current: locKv["CURRENT"] ?? "",
    surge: locKv["SURGE"] ?? "",
    swell: locKv["SWELL"] ?? "",
    surf: locKv["SURF"] ?? "",
    tide: locKv["TIDE"] ?? "",
    resort: locKv["RESORT"] ?? "",
    operator: locKv["OPERATOR"] ?? "",
    diveBoat: locKv["DIVEBOAT"] ?? "",
    diveTypes: (locKv["DIVETYPE"] ?? "")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean),
    highlight: locKv["HIGHLIGHT"] ?? "",
    directions: locKv["DIRECTIONS"] ?? "",
  };

  // 4. Parse <GEAR>
  const gearKv = parseBracketedKeyValues(extractTag(oceanicBlock, "GEAR"));
  const gearUnit: "kg" | "lbs" = gearKv["GEAR_UNITS"] === "0" ? "lbs" : "kg";
  const toKg = (val: number | null): number | null => {
    if (val === null) return null;
    return gearUnit === "lbs" ? val * LBS_TO_KG : val;
  };
  const weightBeltKg = toKg(parseFinite(gearKv["WEIGHTBELT"]));
  const integratedWeightKg = toKg(
    parseFinite(gearKv["INTERGRATEDWEIGHT"] ?? gearKv["INTEGRATEDWEIGHT"]),
  );
  const otherWeightKg = toKg(parseFinite(gearKv["OTHERWEIGHT"]));
  const weightComponents = [weightBeltKg, integratedWeightKg, otherWeightKg].filter(
    (v): v is number => v !== null,
  );
  const totalWeightKg =
    weightComponents.length > 0 ? weightComponents.reduce((a, b) => a + b, 0) : null;

  const gear: DiveGear = {
    name: gearKv["NAME"] ?? "",
    weightUnit: gearUnit,
    weightBeltKg,
    integratedWeightKg,
    otherWeightKg,
    totalWeightKg,
    regulator: gearKv["REGULATOR"] ?? "",
    altAirSource: gearKv["ALT_AIR_SOURCE"] ?? "",
    bc: gearKv["BC"] ?? "",
    gauges: gearKv["GAUGES"] ?? "",
    suit: gearKv["SUIT"] ?? "",
    boots: gearKv["BOOTS"] ?? "",
    gloves: gearKv["GLOVES"] ?? "",
    hood: gearKv["HOOD"] ?? "",
    mask: gearKv["MASK"] ?? "",
    snorkel: gearKv["SNORKEL"] ?? "",
    fins: gearKv["FINS"] ?? "",
    accessories: (gearKv["ACCESSORIES"] ?? "")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean),
  };

  // 5. Parse <DIVESTATS>
  const statsKv = parseBracketedKeyValues(extractTag(oceanicBlock, "DIVESTATS"));
  const diveNumber = parseFinite(statsKv["DIVENO"]) ?? 1;
  const deco = (statsKv["DECO"] ?? "").toUpperCase() === "Y";
  const violation = (statsKv["VIOL"] ?? "").toUpperCase() === "Y";
  const manualDive = statsKv["MANUALDIVE"] === "1";
  const edtSec = parseHhMmSsToSec(statsKv["EDT"]);
  const surfaceIntervalSec = parseHhMmSsToSec(statsKv["SI"]);
  const statsMaxDepthM = toMeters(parseFinite(statsKv["MAXDEPTH"]));
  const statsMinTempC = toCelsius(parseFinite(statsKv["MINTEMP"]));

  // 6. Parse <TANK> tags
  const tankRawList = extractAllTags(oceanicBlock, "TANK");
  const tanks: DiveTank[] = tankRawList.map((raw, idx) => {
    const kv = parseBracketedKeyValues(raw);
    const startBar = toBar(parseFinite(kv["STARTPRESSURE"]));
    const endBar = toBar(parseFinite(kv["ENDPRESSURE"]));
    const pressureUsedBar =
      startBar !== null && endBar !== null && startBar >= endBar ? startBar - endBar : null;
    const fo2Raw = parseFinite(kv["FO2"]) ?? 21;
    // DiverLog+ encodes Air as 0, 20, or 21
    const o2Percent = fo2Raw <= 21 ? 21 : fo2Raw;
    const isNitrox = o2Percent > 21;
    const avgDepthM = toMeters(parseFinite(kv["AVGDEPTH"]));
    const diveTimeMin = parseFinite(kv["DIVETIME"]);
    const sacReported = parseFinite(kv["SAC"]);

    let sacBarPerMin: number | null = null;
    if (
      pressureUsedBar !== null &&
      pressureUsedBar > 0 &&
      diveTimeMin !== null &&
      diveTimeMin > 1 &&
      avgDepthM !== null &&
      avgDepthM >= 0
    ) {
      const ata = avgDepthM / 10 + 1;
      sacBarPerMin = Number((pressureUsedBar / diveTimeMin / ata).toFixed(2));
    }

    const mod14M = Number((((1.4 / (o2Percent / 100)) - 1) * 10).toFixed(1));

    return {
      number: parseFinite(kv["NUMBER"]) ?? idx + 1,
      transmitterId: kv["TID"] ?? "",
      active: (kv["ON"] ?? "Y").toUpperCase() !== "N",
      cylinderName: kv["CYLNAME"] ?? "",
      cylinderSizeRaw: kv["CYLSIZE"] ?? "",
      workingPressureRaw: kv["WORKINGPRESSURE"] ?? "",
      startPressureBar: startBar !== null ? Number(startBar.toFixed(1)) : null,
      endPressureBar: endBar !== null ? Number(endBar.toFixed(1)) : null,
      pressureUsedBar: pressureUsedBar !== null ? Number(pressureUsedBar.toFixed(1)) : null,
      fo2Raw,
      o2Percent,
      isNitrox,
      avgDepthM: avgDepthM !== null ? Number(avgDepthM.toFixed(2)) : null,
      diveTimeMin: diveTimeMin !== null ? Number(diveTimeMin.toFixed(2)) : null,
      sacReported,
      sacBarPerMin,
      mod14M,
    };
  });

  // 7. Parse per-sample telemetry arrays from <OCEANIC>
  const arbgArr = parseIntArray(extractTag(oceanicBlock, "ARBG"));
  const tlbgArr = parseIntArray(extractTag(oceanicBlock, "TLBG"));
  const o2bgArr = parseIntArray(extractTag(oceanicBlock, "O2BG"));
  const atrArr = parseIntArray(extractTag(oceanicBlock, "ATR"));
  const dtrArr = parseIntArray(extractTag(oceanicBlock, "DTR"));
  const decoTimeArr = parseIntArray(extractTag(oceanicBlock, "DECOTIME"));
  const linkedArr = parseLinkedArray(extractTag(oceanicBlock, "LINKED"));
  const vStatusArr = parseIntArray(extractTag(oceanicBlock, "VSTATUS"));
  const vAlarmsArr = parseIntArray(extractTag(oceanicBlock, "V_ALARMS"));
  const bookmarkArr = parseBookmarkArray(extractTag(oceanicBlock, "BOOKMARK"));

  // 8. Parse ZDH, ZDP, ZDT
  let zdhDateTime = "";
  let zdtMaxDepthM: number | null = null;
  let zdtEndDateTime: string | null = null;
  let zdtMinTempC: number | null = null;

  const samples: DiveProfileSample[] = [];
  const gasSwitches: DiveGasSwitch[] = [];
  let inZdp = false;
  let activeTankNo = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("ZDH|")) {
      const parts = line.split("|");
      zdhDateTime = parts[5] ?? "";
      continue;
    }
    if (line === "ZDP{") {
      inZdp = true;
      continue;
    }
    if (line === "ZDP}") {
      inZdp = false;
      continue;
    }
    if (line.startsWith("ZDT|")) {
      const parts = line.split("|");
      zdtMaxDepthM = toMeters(parseFinite(parts[3]));
      zdtEndDateTime = parts[4] ? formatCompactDateTime(parts[4]) : null;
      zdtMinTempC = toCelsius(parseFinite(parts[5]));
      continue;
    }

    if (inZdp && line.startsWith("|")) {
      const cols = line.split("|").slice(1, -1);
      if (cols.length <= 3) {
        // Initial gas / gas switch row: |0|0|1.32|
        const gasToken = cols[2]?.trim();
        if (gasToken && gasToken.includes(".")) {
          const [tPart, o2Part] = gasToken.split(".");
          const tankNo = Number(tPart) || activeTankNo;
          const fo2 = Number(o2Part) || 21;
          activeTankNo = tankNo;
          gasSwitches.push({
            sampleIndex: samples.length,
            timeMin: parseFinite(cols[0]) ?? 0,
            tankNumber: tankNo,
            fo2Percent: fo2 <= 21 ? 21 : fo2,
          });
        }
        continue;
      }

      const idx = samples.length;
      const timeMin = parseFinite(cols[0]) ?? 0;
      const depthM = Math.max(0, toMeters(parseFinite(cols[1])) ?? 0);
      const gasSwitchCol = cols[2]?.trim() ?? "";
      if (gasSwitchCol && gasSwitchCol.includes(".")) {
        const [tPart, o2Part] = gasSwitchCol.split(".");
        const tankNo = Number(tPart) || activeTankNo;
        const fo2 = Number(o2Part) || 21;
        activeTankNo = tankNo;
        gasSwitches.push({
          sampleIndex: idx,
          timeMin,
          tankNumber: tankNo,
          fo2Percent: fo2 <= 21 ? 21 : fo2,
        });
      }

      const po2 = parseFinite(cols[3]);
      const ascentWarning = (cols[4] ?? "").includes("T");
      const decoStopDepthM = toMeters(parseFinite(cols[6]));
      const tempC = toCelsius(parseFinite(cols[7]));
      const pressureBar = toBar(parseFinite(cols[9]));

      const linked = linkedArr[idx];
      const prevSample = samples[idx - 1];
      let ascentRateMPerMin = 0;
      if (prevSample) {
        const dtMin = timeMin - prevSample.timeMin;
        if (dtMin > 0) {
          // Positive = ascending (depth decreasing)
          ascentRateMPerMin = Number(((prevSample.depthM - depthM) / dtMin).toFixed(2));
        }
      }

      samples.push({
        index: idx,
        timeMin: Number(timeMin.toFixed(4)),
        timeSec: Math.round(timeMin * 60),
        depthM: Number(depthM.toFixed(2)),
        tempC: tempC !== null ? Number(tempC.toFixed(1)) : null,
        pressureBar: pressureBar !== null ? Number(pressureBar.toFixed(1)) : null,
        po2: po2 !== null ? Number(po2.toFixed(2)) : null,
        decoStopDepthM: decoStopDepthM !== null ? Number(decoStopDepthM.toFixed(2)) : null,
        ascentWarning,
        ascentRateMPerMin,
        arbg: arbgArr[idx] ?? null,
        tlbg: tlbgArr[idx] ?? null,
        o2bg: o2bgArr[idx] ?? null,
        atrMin: atrArr[idx] ?? null,
        dtrMin: dtrArr[idx] ?? null,
        decoTimeMin: decoTimeArr[idx] ?? null,
        tankNumber: linked?.tankNumber ?? activeTankNo,
        lostLink: linked?.lostLink ?? false,
        vStatus: vStatusArr[idx] ?? null,
        vAlarms: vAlarmsArr[idx] ?? null,
        bookmark: bookmarkArr[idx] ?? null,
      });
    }
  }

  // 9. Derived summary metrics
  const sampleMaxDepth = samples.reduce((m, s) => Math.max(m, s.depthM), 0);
  const maxDepthM = Number((statsMaxDepthM ?? zdtMaxDepthM ?? sampleMaxDepth).toFixed(2));
  const sampleAvgDepth =
    samples.length > 0 ? samples.reduce((acc, s) => acc + s.depthM, 0) / samples.length : 0;
  const avgDepthM = Number((tanks[0]?.avgDepthM ?? sampleAvgDepth).toFixed(2));

  const lastSampleSec = samples.length > 0 ? samples[samples.length - 1]!.timeSec : 0;
  const durationSec = edtSec > 0 ? edtSec : lastSampleSec;
  const durationMin = Number((durationSec / 60).toFixed(1));

  const temps = samples.map((s) => s.tempC).filter((t): t is number => t !== null);
  const sampleMinTemp = temps.length > 0 ? Math.min(...temps) : null;
  const sampleMaxTemp = temps.length > 0 ? Math.max(...temps) : null;
  const minTempC =
    statsMinTempC !== null
      ? Number(statsMinTempC.toFixed(1))
      : sampleMinTemp !== null
        ? Number(sampleMinTemp.toFixed(1))
        : zdtMinTempC !== null
          ? Number(zdtMinTempC.toFixed(1))
          : location.minTempC !== null
            ? Number(location.minTempC.toFixed(1))
            : null;
  const maxTempC =
    sampleMaxTemp !== null
      ? Number(sampleMaxTemp.toFixed(1))
      : location.surfaceTempC !== null
        ? Number(location.surfaceTempC.toFixed(1))
        : minTempC;

  const peakAscentRateMPerMin = Number(
    samples.reduce((m, s) => Math.max(m, s.ascentRateMPerMin), 0).toFixed(1),
  );

  // Detect safety stop: >= 120 seconds continuously between 3.0m and 6.5m during the final 35% of the dive
  let safetyStopDetected = false;
  if (samples.length >= 6 && maxDepthM >= 10) {
    const startIdx = Math.floor(samples.length * 0.6);
    let stopStartSec: number | null = null;
    for (let i = startIdx; i < samples.length; i++) {
      const s = samples[i]!;
      if (s.depthM >= 3.0 && s.depthM <= 6.5) {
        if (stopStartSec === null) stopStartSec = s.timeSec;
        if (s.timeSec - stopStartSec >= 120) {
          safetyStopDetected = true;
          break;
        }
      } else {
        stopStartSec = null;
      }
    }
  }

  const lostLinkSamples = samples.filter((s) => s.lostLink).length;
  const peakTlbg = samples.reduce((m, s) => Math.max(m, s.tlbg ?? 0), 0);
  const peakO2bg = samples.reduce((m, s) => Math.max(m, s.o2bg ?? 0), 0);
  const peakArbg = samples.reduce((m, s) => Math.max(m, s.arbg ?? 0), 0);
  const alarmCount = samples.filter(
    (s) => s.ascentWarning || (s.vAlarms !== null && s.vAlarms > 0) || (s.vStatus !== null && s.vStatus > 0),
  ).length;

  const bookmarks = samples
    .filter((s) => s.bookmark !== null)
    .map((s) => ({
      sampleIndex: s.index,
      timeMin: s.timeMin,
      depthM: s.depthM,
      note: s.bookmark!,
    }));

  const diveDateTime = formatCompactDateTime(diveDtRaw || zdhDateTime);
  const fileDateTime = fileDtRaw || diveDateTime;

  return {
    duid,
    fileName: opts.fileName ?? `${duid}.zip`,
    sha256: opts.sha256 ?? "",
    sizeBytes: opts.sizeBytes ?? 0,
    backedUpAt: opts.backedUpAt ?? new Date().toISOString(),
    sourceUnits,
    app,
    title,
    diveDateTime,
    diveEndDateTime: zdtEndDateTime,
    fileDateTime,
    diveNumber,
    diveMode,
    diveModeLabel: diveModeLabel(diveMode),
    computerModel,
    computerSerial,
    manufacturer,
    firmware,
    diverName,
    rating,
    memo,
    signatureFile,
    mediaFiles: opts.mediaFiles ?? (signatureFile ? [signatureFile] : []),
    deco,
    violation,
    manualDive,
    durationSec,
    durationMin,
    surfaceIntervalSec,
    maxDepthM,
    avgDepthM,
    minTempC,
    maxTempC,
    peakAscentRateMPerMin,
    safetyStopDetected,
    lostLinkSamples,
    peakTlbg,
    peakO2bg,
    peakArbg,
    alarmCount,
    location,
    gear,
    tanks,
    gasSwitches,
    bookmarks,
    samples,
    manifestLocation: opts.manifestLocation ?? location.displayName,
    manifestSummary: opts.manifestSummary ?? "",
    dateTimeModified: opts.dateTimeModified ?? fileDateTime,
  };
}

export function toDiveSummary(dive: ParsedDive): DiveSummary {
  const primaryTank = dive.tanks[0];
  return {
    duid: dive.duid,
    fileName: dive.fileName,
    sha256: dive.sha256,
    sizeBytes: dive.sizeBytes,
    backedUpAt: dive.backedUpAt,
    dateTimeModified: dive.dateTimeModified,
    diveDateTime: dive.diveDateTime,
    diveNumber: dive.diveNumber,
    title: dive.title,
    locationName: dive.location.displayName,
    country: dive.location.country,
    gps: dive.location.gps,
    computerModel: dive.computerModel,
    computerSerial: dive.computerSerial,
    durationSec: dive.durationSec,
    durationMin: dive.durationMin,
    surfaceIntervalSec: dive.surfaceIntervalSec,
    maxDepthM: dive.maxDepthM,
    avgDepthM: dive.avgDepthM,
    minTempC: dive.minTempC,
    startPressureBar: primaryTank?.startPressureBar ?? null,
    endPressureBar: primaryTank?.endPressureBar ?? null,
    sacBarPerMin: primaryTank?.sacBarPerMin ?? null,
    o2Percent: primaryTank?.o2Percent ?? 21,
    isNitrox: primaryTank?.isNitrox ?? false,
    deco: dive.deco,
    violation: dive.violation,
    rating: dive.rating,
    gearName: dive.gear.name,
    memoSnippet: dive.memo.split("\n")[0]?.slice(0, 110) ?? "",
    hasMedia: dive.mediaFiles.length > 0,
    bookmarkCount: dive.bookmarks.length,
    lostLinkSamples: dive.lostLinkSamples,
    safetyStopDetected: dive.safetyStopDetected,
    peakTlbg: dive.peakTlbg,
  };
}
