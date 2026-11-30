import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import AdmZip from "adm-zip";
import { parseBracketedKeyValues, parseHhMmSsToSec, parseZxu } from "../../src/shared/zxuParser.js";
import { obfuscateZxuText } from "../../src/tools/obfuscateFixtures.js";

const FIXTURES_DIR = path.resolve(process.cwd(), "fixtures/obfuscated-dives/dives");

describe("ZXU Parser", () => {
  it("parses bracketed key=value pairs containing commas and escaped newlines", () => {
    const parsed = parseBracketedKeyValues(
      "DIVESITE=[Coral Arch, Outer],GPS=[12.4215,-64.8124],HIGHLIGHT=[Wall drop↲Soft corals],AIRTEMP=29.5",
    );
    assert.equal(parsed["DIVESITE"], "Coral Arch, Outer");
    assert.equal(parsed["GPS"], "12.4215,-64.8124");
    assert.equal(parsed["HIGHLIGHT"], "Wall drop\nSoft corals");
    assert.equal(parsed["AIRTEMP"], "29.5");
  });

  it("parses HHMMSS durations accurately", () => {
    assert.equal(parseHhMmSsToSec("005800"), 3480);
    assert.equal(parseHhMmSsToSec("011730"), 4650);
    assert.equal(parseHhMmSsToSec("000600"), 360);
    assert.equal(parseHhMmSsToSec(""), 0);
  });

  it("parses all 12 obfuscated fixture archives with valid telemetry", async () => {
    const files = (await fs.readdir(FIXTURES_DIR)).filter((f) => f.endsWith(".zip")).sort();
    assert.equal(files.length, 12);

    let totalBookmarks = 0;
    let totalSignatures = 0;

    for (const file of files) {
      const zip = new AdmZip(path.join(FIXTURES_DIR, file));
      const zxuEntry = zip.getEntries().find((e) => e.entryName.endsWith(".zxu"));
      assert.ok(zxuEntry, `Missing .zxu in ${file}`);
      const dive = parseZxu(zxuEntry.getData().toString("utf8"), { fileName: file });

      assert.equal(dive.sourceUnits, "metric");
      assert.ok(dive.samples.length > 10, `Expected >10 samples in ${file}`);
      assert.ok(dive.maxDepthM > 0 && dive.maxDepthM < 50);
      assert.ok(dive.location.gps !== null);
      assert.ok(dive.tanks.length >= 1);
      assert.ok(dive.tanks[0]!.sacBarPerMin !== null && dive.tanks[0]!.sacBarPerMin > 0);
      assert.equal(dive.diverName, "Alex Diver");

      totalBookmarks += dive.bookmarks.length;
      if (dive.signatureFile) totalSignatures++;
    }

    assert.ok(totalBookmarks >= 3, "Expected synthetic bookmarks in fixtures");
    assert.ok(totalSignatures >= 1, "Expected synthetic signature in fixtures");
  });

  it("normalizes Imperial (FSWG|ThFt|F|PSIA) ZXU files to canonical SI Metric", () => {
    const imperialZxu = [
      "FSH|^~<>{}|OCI201^^|ZXU|20260101120000|",
      "ZRH|^~<>{}|OCEGK|2001|FSWG|ThFt|F|PSIA|CF|",
      "ZAR{",
      "<OCEANIC>",
      "<APP>DiverLog+</APP>",
      "<DUID>7175_2001_20260101100000_1</DUID>",
      "<DIVE_DT>20260101100000</DIVE_DT>",
      "<PDC_MODEL>GEO AIR</PDC_MODEL>",
      "<PDC_SERIAL>2001</PDC_SERIAL>",
      "<LOCATION>DIVESITE=[Imperial Reef],GPS=[24.5,-81.8],AIRTEMP=86.0,MINTEMP=77.0</LOCATION>",
      "<GEAR>NAME=[WARM],INTERGRATEDWEIGHT=10,GEAR_UNITS=0</GEAR>",
      "<DIVESTATS>DIVENO=1,DECO=N,VIOL=N,EDT=004000,SI=010000,MAXDEPTH=65.6168,MINTEMP=77.0</DIVESTATS>",
      "<TANK>NUMBER=1,ON=Y,STARTPRESSURE=3000,ENDPRESSURE=1500,FO2=32,AVGDEPTH=32.8084,DIVETIME=40.0</TANK>",
      "<ARBG>0, 1, 2</ARBG>",
      "<TLBG>0, 1, 2</TLBG>",
      "<O2BG>0, 0, 1</O2BG>",
      "<ATR>60, 50, 40</ATR>",
      "<DTR>99, 65, 55</DTR>",
      "<DECOTIME>0, 0, 0</DECOTIME>",
      "<LINKED>11,10,11</LINKED>",
      "<VSTATUS>0, 0, 0</VSTATUS>",
      "<V_ALARMS>0, 0, 0</V_ALARMS>",
      "</OCEANIC>",
      "}",
      "ZDH|1|1|I|Q2S|20260101100000|77.0||FO2|",
      "ZDP{",
      "|0|0|1.32|",
      "|0.25|32.8084||||||77.0||3000|",
      "|20.0|65.6168||||||77.0||2250|",
      "|40.0|16.4042|||T|||77.0||1500|",
      "ZDP}",
      "ZDT|1|1|65.6168|20260101104000|77.0|1500|",
    ].join("\n");

    const dive = parseZxu(imperialZxu);
    assert.equal(dive.sourceUnits, "imperial");
    assert.ok(Math.abs(dive.maxDepthM - 20.0) < 0.05);
    assert.ok(Math.abs((dive.minTempC ?? 0) - 25.0) < 0.1);
    assert.ok(Math.abs((dive.tanks[0]!.startPressureBar ?? 0) - 206.8) < 0.5);
    assert.ok(Math.abs((dive.gear.integratedWeightKg ?? 0) - 4.5359) < 0.05);
    assert.equal(dive.lostLinkSamples, 1);
    assert.equal(dive.samples[1]!.lostLink, true);
    assert.equal(dive.samples[2]!.ascentWarning, true);
    assert.equal(dive.tanks[0]!.isNitrox, true);
    assert.equal(dive.tanks[0]!.o2Percent, 32);
  });

  it("obfuscates PII, locations, serials, and telemetry deterministically", () => {
    const raw = [
      "FSH|^~<>{}|OCI201^^|ZXU|20250101120000|",
      "ZRH|^~<>{}|OCEGK|9999|MSWG|ThM|C|BAR|L|",
      "ZAR{",
      "<OCEANIC>",
      "<DUID>7175_9999_20250101100000_1</DUID>",
      "<TITLE>Secret Beach</TITLE>",
      "<DIVE_DT>20250101100000</DIVE_DT>",
      "<FILE_DT>2025-01-01 12:00:00</FILE_DT>",
      "<PDC_SERIAL>9999</PDC_SERIAL>",
      "<DIVER_NAME>Jane Private</DIVER_NAME>",
      "<LOCATION>DIVESITE=[Secret Site],GPS=[48.8566,2.3522],AIRTEMP=25.0,MINTEMP=21.0</LOCATION>",
      "<GEAR>NAME=[PRIVATE],INTERGRATEDWEIGHT=6,REGULATOR=[Personal Reg],GEAR_UNITS=1</GEAR>",
      "<DIVESTATS>DIVENO=1,DECO=N,VIOL=N,EDT=003000,SI=003000,MAXDEPTH=20.0,MINTEMP=21.0</DIVESTATS>",
      "<TANK>NUMBER=1,TID=8888,ON=Y,STARTPRESSURE=200,ENDPRESSURE=100,FO2=21,AVGDEPTH=12,DIVETIME=30</TANK>",
      "<DIVEMEMO>My personal health note</DIVEMEMO>",
      "</OCEANIC>",
      "}",
      "ZDH|1|1|I|Q2S|20250101100000|69.8||FO2|",
      "ZDP{",
      "|0|0|1.21|",
      "|1.0|10.0||||||21.0||200|",
      "|15.0|20.0||||||21.0||150|",
      "|30.0|2.0||||||21.0||100|",
      "ZDP}",
      "ZDT|1|1|20.0|20250101103000|21.0|100|",
    ].join("\n");

    const obf = obfuscateZxuText(raw, 0);
    assert.ok(!obf.obfuscatedZxu.includes("Jane Private"));
    assert.ok(!obf.obfuscatedZxu.includes("Secret Site"));
    assert.ok(!obf.obfuscatedZxu.includes("9999"));
    assert.ok(!obf.obfuscatedZxu.includes("48.8566"));
    assert.ok(!obf.obfuscatedZxu.includes("personal health note"));
    assert.ok(obf.obfuscatedZxu.includes("Alex Diver"));
  });
});
