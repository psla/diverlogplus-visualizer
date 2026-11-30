import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import type { CareerStats, DiveSummary, ParsedDive } from "../../shared/types.js";
import { parseZxu, toDiveSummary } from "../../shared/zxuParser.js";
import type { DiveMetadata } from "../sync/protocol.js";

export interface StoredDiveRecord {
  duid: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  backedUpAt: string;
  metadata: DiveMetadata;
}

export interface BackupManifest {
  schemaVersion: 1;
  updatedAt: string;
  dives: Record<string, StoredDiveRecord>;
}

export function sanitizeDuid(raw: string): string {
  const trimmed = raw.trim().replace(/\.zip$/i, "");
  if (!trimmed || trimmed === "." || trimmed === "..") {
    throw new Error(`Invalid DUID: "${raw}"`);
  }
  if (/[/\\:\0]/.test(trimmed) || trimmed.includes("..")) {
    throw new Error(`Unsafe characters in DUID: "${raw}"`);
  }
  return trimmed;
}

export function sanitizeMediaName(raw: string): string {
  const base = path.basename(raw);
  if (!base || base !== raw || base.includes("..") || /[/\\:\0]/.test(base)) {
    throw new Error(`Invalid media filename: "${raw}"`);
  }
  return base;
}

export function sha256Hex(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

interface CacheEntry {
  mtimeMs: number;
  size: number;
  dive: ParsedDive;
}

/**
 * Manages a DiverLog+ backup directory (`manifest.json` + `dives/<DUID>.zip`),
 * parses `.zxu` archives with mtime caching, computes career statistics,
 * and creates incremental `.zip` backup bundles.
 */
export class DiveStore {
  readonly rootDir: string;
  readonly divesDir: string;
  readonly manifestPath: string;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
    this.divesDir = path.join(this.rootDir, "dives");
    this.manifestPath = path.join(this.rootDir, "manifest.json");
  }

  async init(): Promise<void> {
    await fs.mkdir(this.divesDir, { recursive: true });
  }

  async loadManifest(): Promise<BackupManifest> {
    try {
      const content = await fs.readFile(this.manifestPath, "utf8");
      const parsed = JSON.parse(content) as BackupManifest;
      if (parsed && parsed.schemaVersion === 1 && parsed.dives && typeof parsed.dives === "object") {
        return parsed;
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
    }
    return {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      dives: {},
    };
  }

  async saveManifest(manifest: BackupManifest): Promise<void> {
    await this.init();
    manifest.updatedAt = new Date().toISOString();
    const tmpPath = `${this.manifestPath}.tmp.${process.pid}.${Date.now()}`;
    await fs.writeFile(tmpPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    await fs.rename(tmpPath, this.manifestPath);
  }

  diveZipPath(duid: string): string {
    return path.join(this.divesDir, `${sanitizeDuid(duid)}.zip`);
  }

  async needsBackup(remote: DiveMetadata): Promise<boolean> {
    const safeDuid = sanitizeDuid(remote.duid);
    const manifest = await this.loadManifest();
    const existing = manifest.dives[safeDuid];
    if (!existing) return true;
    try {
      const stat = await fs.stat(this.diveZipPath(safeDuid));
      if (stat.size !== existing.sizeBytes) return true;
    } catch {
      return true;
    }
    if (
      remote.dateTimeModified &&
      existing.metadata.dateTimeModified &&
      remote.dateTimeModified !== existing.metadata.dateTimeModified
    ) {
      return true;
    }
    return false;
  }

  async saveDiveZip(
    duidHint: string | null,
    zipBytes: Buffer,
    metadata?: DiveMetadata,
  ): Promise<{ record: StoredDiveRecord; parsed: ParsedDive }> {
    await this.init();

    // Validate ZIP and extract .zxu to confirm DUID and metadata
    const zip = new AdmZip(zipBytes);
    const entries = zip.getEntries();
    const zxuEntry = entries.find((e) => !e.isDirectory && e.entryName.toLowerCase().endsWith(".zxu"));
    if (!zxuEntry) {
      throw new Error("Uploaded archive does not contain a .zxu dive file");
    }
    const zxuText = zxuEntry.getData().toString("utf8");
    const mediaFiles = entries
      .filter((e) => !e.isDirectory && !e.entryName.toLowerCase().endsWith(".zxu"))
      .map((e) => path.basename(e.entryName));

    const tempParsed = parseZxu(zxuText, { mediaFiles });
    const safeDuid = sanitizeDuid(duidHint || tempParsed.duid);
    const fileName = `${safeDuid}.zip`;
    const targetPath = path.join(this.divesDir, fileName);
    const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;

    await fs.writeFile(tmpPath, zipBytes);
    await fs.rename(tmpPath, targetPath);

    const backedUpAt = new Date().toISOString();
    const sha256 = sha256Hex(zipBytes);

    const record: StoredDiveRecord = {
      duid: safeDuid,
      fileName,
      sha256,
      sizeBytes: zipBytes.length,
      backedUpAt,
      metadata: metadata ?? {
        duid: safeDuid,
        location: tempParsed.location.displayName || "---",
        diveDateTime: tempParsed.diveDateTime,
        summary: `[${tempParsed.tanks[0]?.isNitrox ? `${tempParsed.tanks[0].o2Percent}% Nitrox` : "Air"}] BT: ${Math.round(tempParsed.durationMin)} min MD: ${tempParsed.maxDepthM.toFixed(2)} M`,
        dateTimeModified: tempParsed.fileDateTime || backedUpAt.replace("T", " ").slice(0, 19),
        iconName: tempParsed.deco ? "deco_icon.png" : "no_deco_icon.png",
        photoPaths: mediaFiles,
        flag: "0",
        diveId: String(tempParsed.diveNumber),
      },
    };

    const manifest = await this.loadManifest();
    manifest.dives[safeDuid] = record;
    await this.saveManifest(manifest);

    this.cache.delete(safeDuid);
    const parsed = await this.getDive(safeDuid);
    return { record, parsed: parsed! };
  }

  /**
   * Lists all dive DUIDs present either in `manifest.json` or as `.zip` files in `dives/`.
   */
  private async discoverAllRecords(): Promise<{ manifest: BackupManifest; records: StoredDiveRecord[] }> {
    const manifest = await this.loadManifest();
    const byDuid = new Map<string, StoredDiveRecord>();

    for (const [duid, rec] of Object.entries(manifest.dives)) {
      byDuid.set(duid, rec);
    }

    // Also scan dives/ directory for any .zip not yet listed in manifest.json
    try {
      const files = await fs.readdir(this.divesDir);
      for (const file of files) {
        if (!file.toLowerCase().endsWith(".zip")) continue;
        const duid = file.slice(0, -4);
        if (byDuid.has(duid)) continue;
        const fullPath = path.join(this.divesDir, file);
        const stat = await fs.stat(fullPath);
        if (!stat.isFile()) continue;
        byDuid.set(duid, {
          duid,
          fileName: file,
          sha256: "",
          sizeBytes: stat.size,
          backedUpAt: stat.mtime.toISOString(),
          metadata: {
            duid,
            location: "---",
            diveDateTime: "",
            summary: "",
            dateTimeModified: stat.mtime.toISOString().replace("T", " ").slice(0, 19),
            iconName: "no_deco_icon.png",
            photoPaths: [],
            flag: "0",
            diveId: "-1",
          },
        });
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
    }

    return { manifest, records: Array.from(byDuid.values()) };
  }

  private async parseDiveRecord(record: StoredDiveRecord): Promise<ParsedDive | null> {
    const zipPath = this.diveZipPath(record.duid);
    let stat;
    try {
      stat = await fs.stat(zipPath);
    } catch {
      return null;
    }

    const cached = this.cache.get(record.duid);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.dive;
    }

    const zipBytes = await fs.readFile(zipPath);
    const zip = new AdmZip(zipBytes);
    const entries = zip.getEntries();
    const zxuEntry = entries.find((e) => !e.isDirectory && e.entryName.toLowerCase().endsWith(".zxu"));
    if (!zxuEntry) return null;

    const zxuText = zxuEntry.getData().toString("utf8");
    const mediaFiles = entries
      .filter((e) => !e.isDirectory && !e.entryName.toLowerCase().endsWith(".zxu"))
      .map((e) => path.basename(e.entryName));

    const dive = parseZxu(zxuText, {
      fileName: record.fileName,
      sha256: record.sha256 || sha256Hex(zipBytes),
      sizeBytes: stat.size,
      backedUpAt: record.backedUpAt,
      mediaFiles,
      manifestLocation: record.metadata.location,
      manifestSummary: record.metadata.summary,
      dateTimeModified: record.metadata.dateTimeModified,
    });

    this.cache.set(record.duid, { mtimeMs: stat.mtimeMs, size: stat.size, dive });
    return dive;
  }

  async listDives(): Promise<{ stats: CareerStats; dives: DiveSummary[]; manifestUpdatedAt: string }> {
    const { manifest, records } = await this.discoverAllRecords();
    const parsedList: ParsedDive[] = [];

    for (const rec of records) {
      try {
        const parsed = await this.parseDiveRecord(rec);
        if (parsed) parsedList.push(parsed);
      } catch {
        // Skip corrupted archive without crashing the whole logbook
      }
    }

    // Sort newest first
    parsedList.sort((a, b) => (b.diveDateTime || b.duid).localeCompare(a.diveDateTime || a.duid));

    const summaries = parsedList.map(toDiveSummary);
    const stats = computeCareerStats(summaries);

    return {
      stats,
      dives: summaries,
      manifestUpdatedAt: manifest.updatedAt,
    };
  }

  async getDive(duid: string): Promise<ParsedDive | null> {
    const safeDuid = sanitizeDuid(duid);
    const { records } = await this.discoverAllRecords();
    const rec = records.find((r) => r.duid === safeDuid);
    if (!rec) return null;
    return this.parseDiveRecord(rec);
  }

  async readDiveZip(duid: string): Promise<Buffer> {
    return fs.readFile(this.diveZipPath(duid));
  }

  async readDiveMedia(duid: string, mediaFileName: string): Promise<{ data: Buffer; contentType: string } | null> {
    const safeName = sanitizeMediaName(mediaFileName);
    const zipBytes = await this.readDiveZip(duid);
    const zip = new AdmZip(zipBytes);
    const entry = zip
      .getEntries()
      .find((e) => !e.isDirectory && path.basename(e.entryName) === safeName);
    if (!entry) return null;

    const ext = path.extname(safeName).toLowerCase();
    const contentType =
      ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".png"
          ? "image/png"
          : ext === ".webp"
            ? "image/webp"
            : ext === ".svg"
              ? "image/svg+xml"
              : "application/octet-stream";

    return { data: entry.getData(), contentType };
  }

  /**
   * Builds an incremental (or full) backup `.zip` bundle containing:
   *   - `manifest.json` (containing the included dives)
   *   - `dives/<DUID>.zip` for every matching dive
   *
   * Supports filtering by `since` (ISO timestamp compared against `backedUpAt` / `dateTimeModified`)
   * and/or explicit `duids` list.
   */
  async buildExportBundle(opts: { since?: string; duids?: string[] } = {}): Promise<{
    zipBuffer: Buffer;
    includedDuids: string[];
    totalDivesInStore: number;
  }> {
    const { records } = await this.discoverAllRecords();
    const duidSet = opts.duids && opts.duids.length > 0 ? new Set(opts.duids.map(sanitizeDuid)) : null;
    const sinceMs = opts.since ? Date.parse(opts.since) : NaN;

    const selected = records.filter((rec) => {
      if (duidSet && !duidSet.has(rec.duid)) return false;
      if (Number.isFinite(sinceMs)) {
        const backedMs = Date.parse(rec.backedUpAt);
        const modMs = Date.parse(rec.metadata.dateTimeModified.replace(" ", "T") + "Z");
        const newestMs = Math.max(Number.isFinite(backedMs) ? backedMs : 0, Number.isFinite(modMs) ? modMs : 0);
        if (newestMs <= sinceMs) return false;
      }
      return true;
    });

    const outZip = new AdmZip();
    const subsetManifest: BackupManifest = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      dives: {},
    };

    const includedDuids: string[] = [];
    for (const rec of selected) {
      try {
        const bytes = await this.readDiveZip(rec.duid);
        outZip.addFile(`dives/${rec.fileName}`, bytes);
        subsetManifest.dives[rec.duid] = {
          ...rec,
          sha256: rec.sha256 || sha256Hex(bytes),
          sizeBytes: bytes.length,
        };
        includedDuids.push(rec.duid);
      } catch {
        // skip missing file
      }
    }

    outZip.addFile("manifest.json", Buffer.from(`${JSON.stringify(subsetManifest, null, 2)}\n`, "utf8"));
    return {
      zipBuffer: outZip.toBuffer(),
      includedDuids,
      totalDivesInStore: records.length,
    };
  }
}

export function computeCareerStats(dives: DiveSummary[]): CareerStats {
  if (dives.length === 0) {
    return {
      totalDives: 0,
      totalDurationSec: 0,
      deepestDiveM: 0,
      deepestDiveDuid: null,
      avgMaxDepthM: 0,
      avgDurationMin: 0,
      minTempC: null,
      maxTempC: null,
      nitroxDives: 0,
      airDives: 0,
      uniqueSites: 0,
      uniqueCountries: 0,
      avgSacBarPerMin: null,
      computers: [],
      years: [],
      firstDiveDate: null,
      lastDiveDate: null,
    };
  }

  let totalDurationSec = 0;
  let deepestDiveM = 0;
  let deepestDiveDuid: string | null = null;
  let maxDepthSum = 0;
  let nitroxDives = 0;
  let airDives = 0;
  const temps: number[] = [];
  const sacs: number[] = [];
  const sites = new Set<string>();
  const countries = new Set<string>();
  const computers = new Set<string>();
  const years = new Set<string>();
  const dates: string[] = [];

  for (const d of dives) {
    totalDurationSec += d.durationSec;
    maxDepthSum += d.maxDepthM;
    if (d.maxDepthM > deepestDiveM) {
      deepestDiveM = d.maxDepthM;
      deepestDiveDuid = d.duid;
    }
    if (d.isNitrox) nitroxDives++;
    else airDives++;
    if (d.minTempC !== null) temps.push(d.minTempC);
    if (d.sacBarPerMin !== null && d.sacBarPerMin > 0.1 && d.sacBarPerMin < 10) {
      sacs.push(d.sacBarPerMin);
    }
    if (d.locationName && d.locationName !== "Unassigned Site") sites.add(d.locationName);
    if (d.country) countries.add(d.country);
    if (d.computerModel) computers.add(`${d.computerModel} (#${d.computerSerial})`);
    if (d.diveDateTime && d.diveDateTime.length >= 4) {
      years.add(d.diveDateTime.slice(0, 4));
      dates.push(d.diveDateTime);
    }
  }

  dates.sort();

  return {
    totalDives: dives.length,
    totalDurationSec,
    deepestDiveM: Number(deepestDiveM.toFixed(2)),
    deepestDiveDuid,
    avgMaxDepthM: Number((maxDepthSum / dives.length).toFixed(1)),
    avgDurationMin: Number((totalDurationSec / 60 / dives.length).toFixed(1)),
    minTempC: temps.length > 0 ? Number(Math.min(...temps).toFixed(1)) : null,
    maxTempC: temps.length > 0 ? Number(Math.max(...temps).toFixed(1)) : null,
    nitroxDives,
    airDives,
    uniqueSites: sites.size,
    uniqueCountries: countries.size,
    avgSacBarPerMin:
      sacs.length > 0 ? Number((sacs.reduce((a, b) => a + b, 0) / sacs.length).toFixed(2)) : null,
    computers: Array.from(computers).sort(),
    years: Array.from(years).sort().reverse(),
    firstDiveDate: dates[0] ?? null,
    lastDiveDate: dates[dates.length - 1] ?? null,
  };
}
