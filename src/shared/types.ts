export type UnitSystem = "metric" | "imperial";

export interface DiveLocation {
  diveSite: string;
  locationName: string;
  city: string;
  province: string;
  country: string;
  displayName: string;
  gps: { lat: number; lng: number } | null;
  airTempC: number | null;
  surfaceTempC: number | null;
  minTempC: number | null;
  visibilityM: number | null;
  altitudeM: number | null;
  current: string;
  surge: string;
  swell: string;
  surf: string;
  tide: string;
  resort: string;
  operator: string;
  diveBoat: string;
  diveTypes: string[];
  highlight: string;
  directions: string;
}

export interface DiveGear {
  name: string;
  weightUnit: "kg" | "lbs";
  weightBeltKg: number | null;
  integratedWeightKg: number | null;
  otherWeightKg: number | null;
  totalWeightKg: number | null;
  regulator: string;
  altAirSource: string;
  bc: string;
  gauges: string;
  suit: string;
  boots: string;
  gloves: string;
  hood: string;
  mask: string;
  snorkel: string;
  fins: string;
  accessories: string[];
}

export interface DiveTank {
  number: number;
  transmitterId: string;
  active: boolean;
  cylinderName: string;
  cylinderSizeRaw: string;
  workingPressureRaw: string;
  startPressureBar: number | null;
  endPressureBar: number | null;
  pressureUsedBar: number | null;
  fo2Raw: number;
  /** Effective O2 percentage (21 for Air when computer records 0 or 20). */
  o2Percent: number;
  isNitrox: boolean;
  avgDepthM: number | null;
  diveTimeMin: number | null;
  sacReported: number | null;
  /** Surface-equivalent pressure consumption in bar/min. */
  sacBarPerMin: number | null;
  /** Maximum Operating Depth at 1.4 ATA PO2 (meters). */
  mod14M: number;
}

export interface DiveProfileSample {
  index: number;
  timeMin: number;
  timeSec: number;
  depthM: number;
  tempC: number | null;
  pressureBar: number | null;
  po2: number | null;
  decoStopDepthM: number | null;
  ascentWarning: boolean;
  /** Computed instantaneous ascent rate in m/min (positive = ascending). */
  ascentRateMPerMin: number;
  /** Ascent Rate Bar Graph (0-5) from <ARBG>. */
  arbg: number | null;
  /** Tissue Loading Bar Graph (0-5) from <TLBG>. */
  tlbg: number | null;
  /** O2 Toxicity Bar Graph (0-5) from <O2BG>. */
  o2bg: number | null;
  /** Air Time Remaining (minutes) from <ATR>. */
  atrMin: number | null;
  /** Dive Time Remaining / NDL (minutes) from <DTR>. */
  dtrMin: number | null;
  /** Decompression time (minutes) from <DECOTIME>. */
  decoTimeMin: number | null;
  /** Tank number decoded from <LINKED> or gas switch. */
  tankNumber: number | null;
  /** True when wireless transmitter link was lost (<LINKED> ends in 0). */
  lostLink: boolean;
  /** Violation status bitmask from <VSTATUS>. */
  vStatus: number | null;
  /** Alarm bitmask from <V_ALARMS>. */
  vAlarms: number | null;
  /** Optional bookmark note at this sample. */
  bookmark: string | null;
}

export interface DiveGasSwitch {
  sampleIndex: number;
  timeMin: number;
  tankNumber: number;
  fo2Percent: number;
}

export interface ParsedDive {
  duid: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  backedUpAt: string;
  sourceUnits: UnitSystem;
  app: string;
  title: string;
  diveDateTime: string; // ISO-like "YYYY-MM-DD HH:MM:SS"
  diveEndDateTime: string | null;
  fileDateTime: string;
  diveNumber: number;
  diveMode: number;
  diveModeLabel: string;
  computerModel: string;
  computerSerial: string;
  manufacturer: string;
  firmware: string;
  diverName: string;
  rating: number;
  memo: string;
  signatureFile: string | null;
  mediaFiles: string[];
  deco: boolean;
  violation: boolean;
  manualDive: boolean;
  durationSec: number;
  durationMin: number;
  surfaceIntervalSec: number;
  maxDepthM: number;
  avgDepthM: number;
  minTempC: number | null;
  maxTempC: number | null;
  peakAscentRateMPerMin: number;
  safetyStopDetected: boolean;
  lostLinkSamples: number;
  peakTlbg: number;
  peakO2bg: number;
  peakArbg: number;
  alarmCount: number;
  location: DiveLocation;
  gear: DiveGear;
  tanks: DiveTank[];
  gasSwitches: DiveGasSwitch[];
  bookmarks: Array<{ sampleIndex: number; timeMin: number; depthM: number; note: string }>;
  samples: DiveProfileSample[];
  manifestLocation: string;
  manifestSummary: string;
  dateTimeModified: string;
}

export interface DiveSummary {
  duid: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  backedUpAt: string;
  dateTimeModified: string;
  diveDateTime: string;
  diveNumber: number;
  title: string;
  locationName: string;
  country: string;
  gps: { lat: number; lng: number } | null;
  computerModel: string;
  computerSerial: string;
  durationSec: number;
  durationMin: number;
  surfaceIntervalSec: number;
  maxDepthM: number;
  avgDepthM: number;
  minTempC: number | null;
  startPressureBar: number | null;
  endPressureBar: number | null;
  sacBarPerMin: number | null;
  o2Percent: number;
  isNitrox: boolean;
  deco: boolean;
  violation: boolean;
  rating: number;
  gearName: string;
  memoSnippet: string;
  hasMedia: boolean;
  bookmarkCount: number;
  lostLinkSamples: number;
  safetyStopDetected: boolean;
  peakTlbg: number;
}

export interface CareerStats {
  totalDives: number;
  totalDurationSec: number;
  deepestDiveM: number;
  deepestDiveDuid: string | null;
  avgMaxDepthM: number;
  avgDurationMin: number;
  minTempC: number | null;
  maxTempC: number | null;
  nitroxDives: number;
  airDives: number;
  uniqueSites: number;
  uniqueCountries: number;
  avgSacBarPerMin: number | null;
  computers: string[];
  years: string[];
  firstDiveDate: string | null;
  lastDiveDate: string | null;
}

export interface DivesListResponse {
  stats: CareerStats;
  dives: DiveSummary[];
  manifestUpdatedAt: string;
}

export interface DiscoveredDevice {
  name: string;
  host: string;
  port: number;
  addresses: string[];
}

export interface SyncJobStatus {
  id: string;
  state: "idle" | "connecting" | "syncing" | "completed" | "error";
  host?: string;
  port?: number;
  serverName?: string;
  startedAt?: string;
  finishedAt?: string;
  totalRemote: number;
  processed: number;
  downloaded: string[];
  skipped: string[];
  failed: Array<{ duid: string; error: string }>;
  currentDuid?: string;
  error?: string;
}
