import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import type { BackupManifest } from "../server/store/diveStore.js";

/**
 * Deterministic PRNG (Mulberry32) so obfuscated test fixtures are reproducible
 * and contain zero real PII, real GPS locations, or real biometric/health telemetry.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SyntheticSite {
  diveSite: string;
  locName: string;
  city: string;
  province: string;
  country: string;
  lat: number;
  lng: number;
  memo: string;
  gearName: string;
  suit: string;
}

const SYNTHETIC_SITES: SyntheticSite[] = [
  {
    diveSite: "Coral Arch",
    locName: "Atoll Alpha",
    city: "Port Pelagic",
    province: "North Shoal",
    country: "Oceania Testland",
    lat: 12.4215,
    lng: -64.8124,
    memo: "Clear visibility along the outer coral ridge. Spotted schools of reef fish and a calm drift.",
    gearName: "TROPICAL",
    suit: "Synthetic 3mm Shorty",
  },
  {
    diveSite: "Kelp Canyon",
    locName: "Azure Bay",
    city: "Harbor Point",
    province: "West Coast",
    country: "Pacifica",
    lat: 34.1842,
    lng: -120.4519,
    memo: "Gentle surge through the kelp forest. Great buoyancy practice along the sandy channel.",
    gearName: "TEMPERATE",
    suit: "Synthetic 5mm Full",
  },
  {
    diveSite: "Sunken Lighthouse",
    locName: "Meridian Reef",
    city: "Coralton",
    province: "South Basin",
    country: "Aqualonia",
    lat: -18.7421,
    lng: 147.6285,
    memo: "Explored the artificial reef structure and sandy terrace. Smooth safety stop at 5 meters.",
    gearName: "TROPICAL",
    suit: "Synthetic 3mm Full",
  },
  {
    diveSite: "Blue Shelf",
    locName: "Pelagic Cove",
    city: "Cove Village",
    province: "East Strait",
    country: "Marinia",
    lat: 27.6194,
    lng: 34.1152,
    memo: "Wall dive along the sunlit drop-off with mild current and abundant soft corals.",
    gearName: "WARM",
    suit: "Synthetic 3mm Full",
  },
  {
    diveSite: "Anchor Garden",
    locName: "Emerald Lagoon",
    city: "Lagoon City",
    province: "Central Isles",
    country: "Nautica",
    lat: -8.1245,
    lng: 115.8912,
    memo: "Relaxed shallow reef tour with macro life along the coral heads and bright visibility.",
    gearName: "WARM",
    suit: "Synthetic 3mm Full",
  },
  {
    diveSite: "Pinnacle Spire",
    locName: "Outer Atoll",
    city: "Reef Station",
    province: "Deep Channel",
    country: "Aqualonia",
    lat: -17.9821,
    lng: 146.9123,
    memo: "Multi-level dive spiraling up the limestone pinnacle. Nitrox mix kept NDL comfortable.",
    gearName: "TROPICAL",
    suit: "Synthetic 3mm Full",
  },
];

const SYNTHETIC_BOOKMARKS = [
  "Reef wall drop-off",
  "Turtle sighting",
  "Thermocline felt",
  "Safety stop start",
];

/**
 * Generates a tiny valid 1x1 JPEG placeholder (completely synthetic, zero real photo/signature bytes).
 */
function createPlaceholderSvgImage(label: string): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120">
  <rect width="320" height="120" rx="12" fill="#0f172a"/>
  <path d="M28 78 Q 74 36, 118 68 T 206 58 T 288 72" fill="none" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round"/>
  <text x="160" y="102" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="12">${label}</text>
</svg>`;
  return Buffer.from(svg, "utf8");
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

function formatCompactDate(d: Date): string {
  return (
    String(d.getUTCFullYear()) +
    pad2(d.getUTCMonth() + 1) +
    pad2(d.getUTCDate()) +
    pad2(d.getUTCHours()) +
    pad2(d.getUTCMinutes()) +
    pad2(d.getUTCSeconds())
  );
}

function formatSqlDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

/**
 * Obfuscates a single `.zxu` file:
 * - Replaces serials, DUID, dates, diver/site/gear/memo strings, GPS coords
 * - Perturbs depth, temperature, pressure, ATR, DTR, TLBG curves so no real biometric/health telemetry remains
 * - Preserves 100% authentic DiverLog+ ZXU syntax & structure
 */
export function obfuscateZxuText(
  rawZxu: string,
  index: number,
  seed = 20260401,
): {
  newDuid: string;
  newDiveDateTime: string;
  newModifiedDateTime: string;
  site: SyntheticSite;
  obfuscatedZxu: string;
  signatureFileName: string | null;
  summaryText: string;
} {
  const rand = mulberry32(seed + index * 7919);
  const site = SYNTHETIC_SITES[index % SYNTHETIC_SITES.length]!;
  const serial = index % 3 === 0 ? "1001" : index % 3 === 1 ? "1002" : "1003";
  const diveNo = (index % 3) + 1;

  // Synthetic date spaced across 2024-2025
  const baseDate = new Date(Date.UTC(2024, 3 + (index % 14), 5 + (index % 20), 8 + diveNo * 2, 15, 0));
  const compactStart = formatCompactDate(baseDate);
  const newDuid = `7175_${serial}_${compactStart}_${diveNo}`;
  const newDiveDateTime = formatSqlDate(baseDate);
  const modDate = new Date(baseDate.getTime() + 90 * 60_000);
  const newModifiedDateTime = formatSqlDate(modDate);

  // Perturbation factors (preserve realistic scuba physics while altering all real levels)
  const depthScale = 0.78 + rand() * 0.42; // 0.78x .. 1.20x
  const tempOffset = -3.5 + rand() * 5.0; // -3.5°C .. +1.5°C
  const startBarDelta = -12 + rand() * 20;
  const consumptionScale = 0.85 + rand() * 0.35;
  const syntheticFo2 = index % 2 === 0 ? 32 : index % 5 === 0 ? 30 : 21;
  const syntheticTid = String(4100 + (index % 4));
  const latJitter = (rand() - 0.5) * 0.08;
  const lngJitter = (rand() - 0.5) * 0.08;
  const syntheticLat = Number((site.lat + latJitter).toFixed(5));
  const syntheticLng = Number((site.lng + lngJitter).toFixed(5));

  const lines = rawZxu.replace(/\r\n/g, "\n").split("\n");
  const outLines: string[] = [];
  let inZdp = false;
  let maxDepth = 0;
  let minTemp = 99;
  let lastTimeMin = 0;
  let firstPressure: number | null = null;
  let lastPressure: number | null = null;
  let depthSum = 0;
  let sampleCount = 0;
  let hasSignature = false;

  // First pass: transform ZDP rows to compute consistent summary stats
  const transformedZdpRows: string[] = [];
  for (const line of lines) {
    if (line.trim() === "ZDP{") {
      inZdp = true;
      continue;
    }
    if (line.trim() === "ZDP}") {
      inZdp = false;
      continue;
    }
    if (!inZdp) continue;
    if (!line.startsWith("|")) continue;

    const cols = line.split("|").slice(1, -1);
    if (cols.length <= 3) {
      transformedZdpRows.push(`|0|0|1.${syntheticFo2}|`);
      continue;
    }

    const timeMin = Number(cols[0]) || 0;
    const rawDepth = Number(cols[1]) || 0;
    const newDepth = Math.max(0, Math.min(38.5, Number((rawDepth * depthScale).toFixed(2))));
    const rawTemp = cols[7] ? Number(cols[7]) : null;
    const newTemp =
      rawTemp !== null && Number.isFinite(rawTemp)
        ? Math.max(14.0, Math.min(31.5, Number((rawTemp + tempOffset).toFixed(1))))
        : null;

    const rawBar = cols[9] ? Number(cols[9]) : null;
    let newBar: number | null = null;
    if (rawBar !== null && Number.isFinite(rawBar)) {
      if (firstPressure === null) {
        firstPressure = Math.max(185, Math.min(220, Math.round(rawBar + startBarDelta)));
        newBar = firstPressure;
      } else {
        const prevRawStart = 205;
        const used = Math.max(0, prevRawStart - rawBar) * consumptionScale;
        newBar = Math.max(45, Math.round(firstPressure - used));
      }
      lastPressure = newBar;
    }

    maxDepth = Math.max(maxDepth, newDepth);
    if (newTemp !== null) minTemp = Math.min(minTemp, newTemp);
    lastTimeMin = Math.max(lastTimeMin, timeMin);
    depthSum += newDepth;
    sampleCount++;

    const nextCols = [...cols];
    nextCols[1] = newDepth.toFixed(2);
    if (newTemp !== null) nextCols[7] = newTemp.toFixed(1);
    if (newBar !== null) nextCols[9] = String(newBar);
    transformedZdpRows.push(`|${nextCols.join("|")}|`);
  }

  if (minTemp === 99) minTemp = 26.5;
  const avgDepth = sampleCount > 0 ? depthSum / sampleCount : maxDepth * 0.6;
  const durationSec = Math.round(lastTimeMin * 60);
  const endDate = new Date(baseDate.getTime() + durationSec * 1000);
  const edtHh = pad2(Math.floor(durationSec / 3600));
  const edtMm = pad2(Math.floor((durationSec % 3600) / 60));
  const edtSs = pad2(durationSec % 60);
  const siHh = pad2(1 + (index % 4));
  const siMm = pad2(10 + ((index * 13) % 45));

  // Include a synthetic signature attachment on dive index 0
  if (index === 0) hasSignature = true;
  const signatureFileName = hasSignature ? `synthetic-sig-${index + 1}.svg` : null;

  // Build synthetic bookmark array on dive index 1
  const addBookmarks = index === 1 && sampleCount > 30;
  const bookmarkTokens = Array.from({ length: sampleCount }, (_, i) => {
    if (!addBookmarks) return "[]";
    if (i === 12) return `[${SYNTHETIC_BOOKMARKS[0]}]`;
    if (i === Math.floor(sampleCount * 0.45)) return `[${SYNTHETIC_BOOKMARKS[1]}]`;
    if (i === Math.floor(sampleCount * 0.85)) return `[${SYNTHETIC_BOOKMARKS[3]}]`;
    return "[]";
  });

  // Perturb telemetry arrays slightly
  const perturbIntCsv = (raw: string, maxVal: number, jitter: number): string => {
    return raw
      .split(",")
      .map((tok) => {
        const n = Number(tok.trim());
        if (!Number.isFinite(n)) return "0";
        const shifted = Math.max(0, Math.min(maxVal, Math.round(n + (rand() - 0.5) * jitter)));
        return String(shifted);
      })
      .join(", ");
  };

  let skippingMemo = false;
  let skippingZdp = false;
  let wroteMemo = false;
  let wroteBookmark = false;
  let wroteSignature = false;

  for (const line of lines) {
    if (skippingMemo) {
      if (line.includes("</DIVEMEMO>")) {
        skippingMemo = false;
      }
      continue;
    }
    if (skippingZdp) {
      if (line.trim() === "ZDP}") {
        skippingZdp = false;
        outLines.push("ZDP}");
      }
      continue;
    }

    if (line.startsWith("FSH|")) {
      outLines.push(`FSH|^~<>{}|OCI201^^|ZXU|${formatCompactDate(modDate)}|`);
    } else if (line.startsWith("ZRH|")) {
      outLines.push(`ZRH|^~<>{}|OCEGK|${serial}|MSWG|ThM|C|BAR|L|`);
    } else if (line.startsWith("<DUID>")) {
      outLines.push(`<DUID>${newDuid}</DUID>`);
    } else if (line.startsWith("<TITLE>")) {
      outLines.push(`<TITLE>${site.diveSite} #${index + 1}</TITLE>`);
    } else if (line.startsWith("<DIVE_DT>")) {
      outLines.push(`<DIVE_DT>${compactStart}</DIVE_DT>`);
    } else if (line.startsWith("<FILE_DT>")) {
      outLines.push(`<FILE_DT>${newModifiedDateTime}</FILE_DT>`);
    } else if (line.startsWith("<PDC_SERIAL>")) {
      outLines.push(`<PDC_SERIAL>${serial}</PDC_SERIAL>`);
    } else if (line.startsWith("<DIVER_NAME>")) {
      outLines.push(`<DIVER_NAME>Alex Diver</DIVER_NAME>`);
    } else if (line.startsWith("<LOCATION>")) {
      const airT = (minTemp + 2.4).toFixed(1);
      const surfT = (minTemp + 1.1).toFixed(1);
      outLines.push(
        `<LOCATION>DIVESITE=[${site.diveSite}],LOCNAME=[${site.locName}],CITY=[${site.city}],STATE/PROVINCE=[${site.province}],COUNTRY=[${site.country}],GPS=[${syntheticLat},${syntheticLng}],AIRTEMP=${airT},SURFACETEMP=${surfT},MINTEMP=${minTemp.toFixed(1)},OPERATOR=[Synthetic Dive Center],DIVEBOAT=[MV Pelagic],DIVETYPE=[Boat|Reef]</LOCATION>`,
      );
    } else if (line.startsWith("<GEAR>")) {
      const wt = site.gearName === "TEMPERATE" ? 8 : 5;
      outLines.push(
        `<GEAR>NAME=[${site.gearName}],INTERGRATEDWEIGHT=${wt},REGULATOR=[Sample Reg Pro],BC=[Sample Wing BCD],SUIT=[${site.suit}],BOOTS=[3mm],HOOD=[3mm],FINS=[Sample Jet Fins],GEAR_UNITS=1</GEAR>`,
      );
    } else if (line.startsWith("<DIVESTATS>")) {
      outLines.push(
        `<DIVESTATS>DIVENO=${diveNo},DATATYPE=8,DECO=N,VIOL=N,MODE=0,MANUALDIVE=0,EDT=${edtHh}${edtMm}${edtSs},SI=${siHh}${siMm}00,MAXDEPTH=${maxDepth.toFixed(2)},MAXO2=0,PO2=0.00,MINTEMP=${minTemp.toFixed(1)}</DIVESTATS>`,
      );
    } else if (line.startsWith("<TANK>")) {
      const sp = firstPressure ?? 205;
      const ep = lastPressure ?? 95;
      outLines.push(
        `<TANK>NUMBER=1,TID=${syntheticTid},ON=Y,CYLNAME=[AL80],CYLSIZE=11.1L,WORKINGPRESSURE=207.0BAR,STARTPRESSURE=${sp.toFixed(1)},ENDPRESSURE=${ep.toFixed(1)},FO2=${syntheticFo2},AVGDEPTH=${avgDepth.toFixed(2)},DIVETIME=${lastTimeMin.toFixed(6)},SAC=0</TANK>`,
      );
    } else if (line.startsWith("<DIVEMEMO>")) {
      outLines.push(`<DIVEMEMO>${site.memo}</DIVEMEMO>`);
      wroteMemo = true;
      if (!line.includes("</DIVEMEMO>")) {
        skippingMemo = true;
      }
    } else if (line.startsWith("<ATR>")) {
      const inner = line.slice(5, -6);
      outLines.push(`<ATR>${perturbIntCsv(inner, 400, 12)}</ATR>`);
    } else if (line.startsWith("<DTR>")) {
      const inner = line.slice(5, -6);
      outLines.push(`<DTR>${perturbIntCsv(inner, 599, 10)}</DTR>`);
    } else if (line.startsWith("<TLBG>")) {
      const inner = line.slice(6, -7);
      outLines.push(`<TLBG>${perturbIntCsv(inner, 5, 1)}</TLBG>`);
    } else if (line.startsWith("<BOOKMARK>")) {
      outLines.push(`<BOOKMARK>${bookmarkTokens.join(",")}</BOOKMARK>`);
      wroteBookmark = true;
    } else if (line.startsWith("<SIGNATURE>")) {
      if (signatureFileName) {
        outLines.push(`<SIGNATURE>${signatureFileName}</SIGNATURE>`);
        wroteSignature = true;
      }
    } else if (line.trim() === "</OCEANIC>") {
      if (!wroteMemo) outLines.push(`<DIVEMEMO>${site.memo}</DIVEMEMO>`);
      if (addBookmarks && !wroteBookmark) {
        outLines.push(`<BOOKMARK>${bookmarkTokens.join(",")}</BOOKMARK>`);
      }
      if (signatureFileName && !wroteSignature) {
        outLines.push(`<SIGNATURE>${signatureFileName}</SIGNATURE>`);
      }
      outLines.push("</OCEANIC>");
    } else if (line.startsWith("ZDH|")) {
      outLines.push(`ZDH|1|${diveNo}|I|Q2S|${compactStart}|${(minTemp * 1.8 + 32).toFixed(2)}||FO2|`);
    } else if (line.trim() === "ZDP{") {
      skippingZdp = true;
      outLines.push("ZDP{");
      for (const row of transformedZdpRows) {
        outLines.push(row);
      }
    } else if (line.startsWith("ZDT|")) {
      outLines.push(
        `ZDT|1|${diveNo}|${maxDepth.toFixed(2)}|${formatCompactDate(endDate)}|${minTemp.toFixed(6)}|${lastPressure ?? 95}|`,
      );
    } else {
      outLines.push(line);
    }
  }

  const gasLabel = syntheticFo2 > 21 ? `${syntheticFo2}% Nitrox` : "Air";
  const summaryText = `[${gasLabel}] SI: ${siHh}:${siMm}, BT: ${Math.round(lastTimeMin)} min MD: ${maxDepth.toFixed(2)} M`;

  return {
    newDuid,
    newDiveDateTime,
    newModifiedDateTime,
    site,
    obfuscatedZxu: outLines.join("\n"),
    signatureFileName,
    summaryText,
  };
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2);
  let inputDir = "";
  let outputDir = "";
  let limit = 12;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--in" && args[i + 1]) inputDir = path.resolve(args[++i]!);
    else if (args[i] === "--out" && args[i + 1]) outputDir = path.resolve(args[++i]!);
    else if (args[i] === "--limit" && args[i + 1]) limit = Number(args[++i]!);
  }

  if (!inputDir || !outputDir) {
    console.error("Usage: node dist/server/tools/obfuscateFixtures.js --in <source-dives-dir> --out <target-dir> [--limit 12]");
    process.exit(1);
  }

  const sourceDivesDir = path.join(inputDir, "dives");
  const allFiles = (await fs.readdir(sourceDivesDir))
    .filter((f) => f.endsWith(".zip"))
    .sort();

  // Sample evenly across the source dataset to capture diverse dive profiles
  const selected: string[] = [];
  const step = Math.max(1, Math.floor(allFiles.length / limit));
  for (let i = 0; i < allFiles.length && selected.length < limit; i += step) {
    selected.push(allFiles[i]!);
  }

  const outDivesDir = path.join(outputDir, "dives");
  await fs.mkdir(outDivesDir, { recursive: true });

  const manifest: BackupManifest = {
    schemaVersion: 1,
    updatedAt: "2026-01-15T12:00:00.000Z",
    dives: {},
  };

  for (let i = 0; i < selected.length; i++) {
    const file = selected[i]!;
    const rawZipBytes = await fs.readFile(path.join(sourceDivesDir, file));
    const inZip = new AdmZip(rawZipBytes);
    const zxuEntry = inZip.getEntries().find((e) => e.entryName.toLowerCase().endsWith(".zxu"));
    if (!zxuEntry) continue;

    const rawZxu = zxuEntry.getData().toString("utf8");
    const result = obfuscateZxuText(rawZxu, i);

    const outZip = new AdmZip();
    outZip.addFile(`${result.newDuid}.zxu`, Buffer.from(result.obfuscatedZxu, "utf8"));
    const photoPaths: string[] = [];
    if (result.signatureFileName) {
      outZip.addFile(
        result.signatureFileName,
        createPlaceholderSvgImage(`Synthetic Dive Verification #${i + 1}`),
      );
      photoPaths.push(result.signatureFileName);
    }

    const outZipBytes = outZip.toBuffer();
    const outFileName = `${result.newDuid}.zip`;
    await fs.writeFile(path.join(outDivesDir, outFileName), outZipBytes);

    manifest.dives[result.newDuid] = {
      duid: result.newDuid,
      fileName: outFileName,
      sha256: createHash("sha256").update(outZipBytes).digest("hex"),
      sizeBytes: outZipBytes.length,
      backedUpAt: `2026-01-${pad2(1 + i)}T10:00:00.000Z`,
      metadata: {
        duid: result.newDuid,
        location: `${result.site.diveSite}, ${result.site.locName}`,
        diveDateTime: result.newDiveDateTime,
        summary: result.summaryText,
        dateTimeModified: result.newModifiedDateTime,
        iconName: "no_deco_icon.png",
        photoPaths,
        flag: "0",
        diveId: String(i + 1),
      },
    };
  }

  await fs.writeFile(
    path.join(outputDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
  console.log(`Generated ${Object.keys(manifest.dives).length} obfuscated dive fixtures in ${outputDir}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith("obfuscateFixtures.js");
if (isMain) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
