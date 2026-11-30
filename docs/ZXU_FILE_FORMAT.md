# DiverLog+ Dive File Format Specification (`.zip` / `.zxu`)

This document specifies the archive and dive log file format used by **DiverLog+** during Wi-Fi Sync and dive exports. Every section, delimiter, field, unit conversion, and quirk below is documented from observed dive exports for interoperability.

---

## 1. Archive & Backup Store Layout

When `diverlogplus-backuper` (or this visualizer's built-in incremental Wi-Fi Sync) downloads dives from DiverLog+, the backup directory has the following structure:

```text
<backup-dir>/
├── manifest.json            # Index of backed-up dives, sync metadata, and SHA-256 digests
└── dives/
    ├── <DUID_1>.zip         # Original DiverLog+ dive archive
    ├── <DUID_2>.zip
    └── ...
```

### 1.1 Dive Unique Identifier (`DUID`)

Each dive is uniquely identified by a `DUID` string of the form:

```text
<MODELID>_<MODELSERNO>_<YYYYMMDDHHMMSS>_<DIVENO>
```

Example: `7175_1001_20250412093000_1`

| Component | Description |
| :--- | :--- |
| `MODELID` | Numeric Pelagic/Oceanic dive computer model identifier (e.g., `7175` = Oceanic Geo Air). |
| `MODELSERNO` | Dive computer serial number. |
| `YYYYMMDDHHMMSS` | Dive start date and local time (`DIVEDATE` + `DIVETIME`). |
| `DIVENO` | Dive number within that day / computer log sequence. |

### 1.2 Per-Dive `.zip` Archive Contents

Each `<DUID>.zip` archive contains:

1. **`<DUID>.zxu`** (required): Plain-text UTF-8 dive record in Pelagic/Oceanic's **DAN DL7 / ZXU** format.
2. **Attached media files** (optional):
   - Photos attached to the dive (referenced by `<PHOTO>` tags or `metadata.photoPaths`).
   - Instructor / buddy signature image (JPEG, referenced by `<SIGNATURE>filename.jpg</SIGNATURE>`).

---

## 2. `.zxu` File Structure (DAN DL7 + Oceanic ZAR Extension)

A `.zxu` file is a line-oriented text file (LF `\n` or CRLF `\r\n`, normalized to `\n` on import). It consists of **six sequential sections**:

```text
FSH|^~<>{}|OCI201^^|ZXU|20261129192558|        ← 1. File Segment Header (FSH)
ZRH|^~<>{}|OCEGK|1001|MSWG|ThM|C|BAR|L|        ← 2. Z-Record Header (ZRH) — device & units
ZAR{                                           ← 3. Z-Application Record (ZAR) — Oceanic XML metadata & telemetry arrays
<OCEANIC>
  ...
</OCEANIC>
}
ZDH|1|1|I|Q2S|20250412093000|82.40||FO2|       ← 4. Z-Dive Header (ZDH)
ZDP{                                           ← 5. Z-Dive Profile (ZDP) — time-series samples
|0|0|1.32|
|0.250000|4.20||||||27.5||205|
...
ZDP}
ZDT|1|1|24.50|20250412102400|27.500000|112|    ← 6. Z-Dive Trailer (ZDT) — summary
```

> **Note:** If the `ZAR{ ... }` section is absent, the file follows generic third-party DAN DL7 conventions.

---

## 3. Section-by-Section Specification

### 3.1 `FSH` — File Segment Header

```text
FSH|<encodingChars>|<softwareId>|<messageType>|<exportTimestamp>|
```

| Index | Example | Meaning |
| :---: | :--- | :--- |
| 0 | `FSH` | Segment identifier |
| 1 | `^~<>{}` | DL7 encoding characters |
| 2 | `OCI201^^` | Originating software / protocol identifier |
| 3 | `ZXU` | Message / file type |
| 4 | `20261129192558` | Export timestamp (`YYYYMMDDHHMMSS`) |

---

### 3.2 `ZRH` — Z-Record Header (Device & Unit System)

```text
ZRH|<encodingChars>|<dcrId>|<serialNo>|<depthUnit>|<altitudeUnit>|<tempUnit>|<pressureUnit>|<volumeUnit>|[dcxThermoUnit]
```

| Index | Metric Example | Imperial Example | Meaning |
| :---: | :--- | :--- | :--- |
| 0 | `ZRH` | `ZRH` | Segment identifier |
| 1 | `^~<>{}` | `^~<>{}` | Encoding characters |
| 2 | `OCEGK` | `OCEGK` | Dive Computer Recorder ID (`DCRID`, e.g., `OCEGK`, `AQUDCX`) |
| 3 | `1001` | `1001` | Dive computer serial number (`MODELSERNO`) |
| 4 | `MSWG` | `FSWG` | Depth unit (`MSWG` = Meters Sea Water Gauge, `FSWG` = Feet Sea Water Gauge) |
| 5 | `ThM` | `ThFt` | Altitude / elevation unit (`ThM` = thousands of meters, `ThFt` = thousands of feet) |
| 6 | `C` | `F` | Temperature unit (`C` = Celsius, `F` = Fahrenheit) |
| 7 | `BAR` | `PSIA` | Pressure unit (`BAR` = bar, `PSIA` = psi) |
| 8 | `L` | `CF` | Tank volume unit (`L` = liters, `CF` = cubic feet) |
| 9 | *(optional)* | *(optional)* | For `AQUDCX` computers only: `DCX_THERMOMETER_UNIT` |

**Unit System Rule:**
- If `fields[4..7]` equals `FSWG|ThFt|F|PSIA`, the file is **Imperial** (`UNITS = 0`).
- Otherwise (e.g. `MSWG|ThM|C|BAR`), the file is **Metric** (`UNITS = 1`).
- In the `.zxu` file itself, profile and header measurements are stored in the unit system declared by `ZRH`, with one notable quirk in `ZDH` (see §3.4).

---

### 3.3 `ZAR{ ... }` — Oceanic XML Metadata & Per-Sample Telemetry Arrays

Enclosed between `ZAR{` and `}` on its own line, containing a root `<OCEANIC>...</OCEANIC>` block. Note that this is a custom line-oriented XML-like format (not strict XML — free-text fields may contain unescaped `&` or `<`).

#### 3.3.1 Scalar Header Tags

| Tag | Example | Description |
| :--- | :--- | :--- |
| `<APP>` | `DiverLog+` | Exporting application name |
| `<DUID>` | `7175_1001_20250412093000_1` | Unique dive identifier |
| `<TITLE>` | *(often empty)* | Custom dive title |
| `<DIVE_DT>` | `20250412093000` | Dive start date/time (`YYYYMMDDHHMMSS`) |
| `<FILE_DT>` | `2025-04-12 11:15:00` | File / last-modified timestamp (`YYYY-MM-DD HH:MM:SS`) |
| `<DIVE_MODE>` | `0` | Dive mode (`0` = NORM/SCUBA, `1` = GAUGE, `2` = FREE/Apnea, `3` = OC/CC depending on computer) |
| `<PDC_MODEL>` | `GEO AIR` | Dive computer model name |
| `<PDC_SERIAL>` | `1001` | Dive computer serial number |
| `<MANUFACTURER>` | `OCEANIC` | Manufacturer name |
| `<PDC_FIRMWARE>` | `1C` | Dive computer firmware revision |
| `<DIVER_NAME>` | *(optional)* | Diver name |
| `<RATING>` | `1` | Star rating (`0`–`5`) |
| `<DIVEMEMO>` | *(multi-line text)* | Free-form dive notes / memo (may span multiple lines) |
| `<SIGNATURE>` | `20250412-103000-12345.jpg` | Filename of signature image inside the `.zip` archive |
| `<SETPOINTS>` | *(optional)* | Key-value dive computer setpoints / alarms |

#### 3.3.2 `<LOCATION>` Tag

Comma-separated `KEY=VALUE` pairs; string values containing spaces or commas are wrapped in square brackets `[...]`. Newlines inside `HIGHLIGHT` and `DIRECTIONS` are encoded as `↲` (`U+21B2`).

Supported keys:

| Key | Format / Units | Description |
| :--- | :--- | :--- |
| `DIVESITE` | `[name]` | Dive site name |
| `LOCNAME` | `[name]` | Location / area name |
| `CITY` | `[name]` | City |
| `STATE/PROVINCE` | `[name]` | State or province |
| `COUNTRY` | `[name]` | Country |
| `GPS` | `[lat,lng]` | Decimal latitude and longitude (e.g., `[12.42150,-64.81240]`) |
| `AIRTEMP` | number (°C or °F) | Air temperature |
| `SURFACETEMP` | number (°C or °F) | Surface water temperature |
| `MINTEMP` | number (°C or °F) | Minimum water temperature |
| `VISIBILITY` | number | Underwater visibility |
| `ALTITUDE` | number | Dive site altitude |
| `CURRENT`, `CURRENTVAL` | `[label]`, number | Current description and speed |
| `SURGE`, `SURGEVAL` | `[label]`, number | Surge description and magnitude |
| `SWELL`, `SWELLVAL` | `[label]`, number | Swell description and height |
| `SURF`, `SURFVAL` | `[label]`, number | Surface conditions and height |
| `TIDE`, `TIDEVAL` | `[label]`, number | Tide description and height |
| `RESORT`, `OPERATOR`, `DIVEBOAT` | `[name]` | Dive shop, operator, and boat names |
| `DIVETYPE` | `[type1\|type2]` | Pipe-delimited dive type tags (e.g., Boat, Drift, Night, Wreck) |
| `HIGHLIGHT`, `DIRECTIONS` | `[text]` | Site highlights and directions (`↲` = newline) |

#### 3.3.3 `<GEAR>` Tag

Supported keys:

| Key | Format | Description |
| :--- | :--- | :--- |
| `NAME` | `[name]` | Gear configuration profile name (e.g., `[WARM]`, `[COLD]`) |
| `GEAR_UNITS` | `0` or `1` | Weight units (`0` = lbs, `1` = kg) |
| `WEIGHTBELT` | number | Weight belt mass |
| `INTERGRATEDWEIGHT` | number | Integrated BCD weight mass *(note: spelled `INTERGRATEDWEIGHT` in exported files)* |
| `OTHERWEIGHT` | number | Additional weight mass |
| `REGULATOR`, `ALT_AIR_SOURCE`, `BC`, `GAUGES`, `SUIT`, `BOOTS`, `GLOVES`, `HOOD`, `MASK`, `SNORKEL`, `FINS` | `[name]` | Equipment item names |
| `ACCESSORIES` | `[a\|b\|c]` | Pipe-delimited accessory names |

#### 3.3.4 `<DIVESTATS>` Tag

Comma-separated `KEY=VALUE` summary statistics:

| Key | Example | Description |
| :--- | :--- | :--- |
| `DIVENO` | `1` | Dive number |
| `DATATYPE` | `8` | Internal computer data format identifier |
| `DECO` | `N` / `Y` | Whether the dive entered decompression |
| `VIOL` | `N` / `Y` | Whether a dive computer violation occurred |
| `MODE` | `0` | Dive mode (`0` = NORM) |
| `MANUALDIVE` | `0` / `1` | `1` if manually logged rather than downloaded from a computer |
| `EDT` | `005800` | Elapsed Dive Time (`HHMMSS` — e.g. `005800` = 58 min 00 sec) |
| `SI` | `000600` | Surface Interval before dive (`HHMMSS` — e.g. `000600` = 6 min; `011700` = 1h 17m) |
| `MAXDEPTH` | `24.69` | Maximum depth (in `ZRH` depth units: meters if Metric, feet if Imperial) |
| `MAXO2` | `0` | Peak O2% / CNS% |
| `PO2` | `0.00` | Peak / setpoint PO2 (ATA) |
| `MINTEMP` | `28.9` | Minimum water temperature (in `ZRH` temperature units) |

#### 3.3.5 `<TANK>` Tag (repeatable for multi-tank dives)

| Key | Example | Description |
| :--- | :--- | :--- |
| `NUMBER` | `1` | Tank index (`1`–`4`) |
| `TID` | `6730` | Wireless transmitter ID (`0` if non-AI) |
| `ON` | `Y` / `N` | Whether tank is active |
| `CYLNAME` | `[AL80]` | Cylinder label |
| `CYLSIZE` | `12.0L` / `80.0CU FT` | Cylinder volume |
| `WORKINGPRESSURE` | `200.0BAR` / `3000.0PSI` | Cylinder working pressure |
| `STARTPRESSURE` | `207.815` | Starting tank pressure (in `ZRH` pressure units) |
| `ENDPRESSURE` | `108.941` | Ending tank pressure (in `ZRH` pressure units) |
| `FO2` | `32` | Oxygen percentage (`20`/`21` = Air, `22`–`99` = Nitrox) |
| `AVGDEPTH` | `14.2` | Average depth on this tank (in `ZRH` depth units) |
| `DIVETIME` | `57.750000` | Time spent on this tank (decimal minutes) |
| `SAC` | `0` or number | Surface Air Consumption rate (often `0` if cylinder size was unset in app) |

#### 3.3.6 `<BUDDY>`, `<CAPTAIN>`, `<CREW>` Tags (optional)

Encoded as comma-separated bracketed fields (`FIRSTNAME=[...]`, `LASTNAME=[...]`, etc.).

#### 3.3.7 Per-Sample Telemetry Arrays

These comma-separated arrays align 1-to-1 by index with the profile sample rows in `ZDP{ ... }`:

| Tag | Element Format | Meaning |
| :--- | :--- | :--- |
| `<ARBG>` | integer (`0`–`5`) | **Ascent Rate Bar Graph** level at each sample |
| `<TLBG>` | integer (`0`–`5`) | **Tissue Loading Bar Graph** (nitrogen / NDL loading) at each sample |
| `<O2BG>` | integer (`0`–`5`) | **Oxygen Toxicity Bar Graph** at each sample |
| `<ATR>` | integer (minutes) | **Air Time Remaining** computed by AI dive computer |
| `<DTR>` | integer (minutes) | **Dive Time Remaining** (No-Decompression Limit / NDL) |
| `<DECOTIME>` | integer (minutes) | Required **Decompression Stop Time** |
| `<LINKED>` | 2-digit `<tank><bit>` | Wireless transmitter link state: digit 0 = tank number (`1`–`4`), digit 1 = linked flag (`1` = linked, `0` = lost link). Example: `11` = tank 1 linked, `10` = tank 1 lost link. |
| `<VSTATUS>` | integer bitmask | Violation status flags per sample |
| `<V_ALARMS>` | integer bitmask | Alarm flags per sample |
| `<BOOKMARK>` | `[text]` or `[]` | User bookmark / note at sample index (`↲` = newline, `\|` = comma) |

---

### 3.4 `ZDH` — Z-Dive Header

```text
ZDH|<seq>|<diveNo>|<entryType>|<sampleIntervalCode>|<diveStartYYYYMMDDHHMMSS>|<minTemp>||<gasMode>|
```

| Index | Example | Meaning |
| :---: | :--- | :--- |
| 0 | `ZDH` | Segment identifier |
| 1 | `1` | Record sequence number |
| 2 | `1` | Dive number (`DIVENO`) |
| 3 | `I` | Dive record type (`I` = Internal/computer) |
| 4 | `Q2S` | Sampling interval code (e.g., `Q2S` = 15s / quarter-minute; actual timestamps come from `ZDP` col 0) |
| 5 | `20250412093000` | Dive start timestamp (`YYYYMMDDHHMMSS`) |
| 6 | `89.06` | Minimum temperature *(Quirk: DiverLog+ often exports this field in °F even in Metric files! Always prefer `<LOCATION>`/`<DIVESTATS>` `MINTEMP` or `ZDP` sample temperatures.)* |
| 7 | *(empty)* | Reserved |
| 8 | `FO2` / `PO2` | Gas/oxygen display mode |

---

### 3.5 `ZDP{ ... ZDP}` — Z-Dive Profile (Time-Series Samples)

Each line between `ZDP{` and `ZDP}` is enclosed in leading and trailing pipes `|...|`.

#### Initial / Gas-Switch Rows (`<= 3` fields)

```text
|0|0|1.32|
```

When a row has `<= 3` pipe-separated fields, field 2 encodes `<tankNo>.<FO2%>` (e.g. `1.20` = Tank 1, 20% O2 / Air; `1.32` = Tank 1, 32% Nitrox).

#### Profile Sample Rows (`10` fields)

```text
|<timeMin>|<depth>|<gasSwitch>|<po2>|<ascentWarn>|<reserved5>|<decoStopDepth>|<temp>|<reserved8>|<tankPressure>|
```

Example: `|47.250000|8.53||||||31.7||125|`

| Column | Example | Unit (Metric / Imperial) | Description |
| :---: | :--- | :--- | :--- |
| 0 | `47.250000` | decimal minutes | Elapsed dive time (`BTIME = round(minutes * 60)` seconds) |
| 1 | `8.53` | `m` / `ft` | Depth (`DEPTH`) |
| 2 | *(empty or `1.32`)* | `<tank>.<FO2>` | Mid-dive gas switch (optional) |
| 3 | *(empty or number)* | ATA | Measured/calculated PO2 (optional) |
| 4 | *(empty or `T`)* | flag | `T` = ascent rate warning (`VARI = MAXVARI`) |
| 5 | *(empty)* | — | Reserved |
| 6 | *(empty or number)* | `m` / `ft` | Required decompression stop depth (`SDEPTH`) |
| 7 | `31.7` | `°C` / `°F` | Water temperature (`TEMP`) |
| 8 | *(empty)* | — | Reserved |
| 9 | `125` | `BAR` / `PSI` | Wireless tank pressure (`NEWSPSI`) |

---

### 3.6 `ZDT` — Z-Dive Trailer

```text
ZDT|<seq>|<diveNo>|<maxDepth>|<diveEndYYYYMMDDHHMMSS>|<minTemp>|<endPressure>|
```

| Index | Example | Meaning |
| :---: | :--- | :--- |
| 0 | `ZDT` | Segment identifier |
| 1 | `1` | Record sequence number |
| 2 | `1` | Dive number |
| 3 | `13.41` | Maximum depth (in `ZRH` depth units) |
| 4 | `20250412102800` | Dive end timestamp (`YYYYMMDDHHMMSS`) |
| 5 | `31.666667` | Minimum water temperature (in `ZRH` temperature units) |
| 6 | `99` | Ending tank pressure (or pressure delta, depending on firmware) |

---

## 4. Notable Implementation Quirks Observed

1. **`ZDH` temperature unit mismatch:** In Metric (`MSWG|...|C|BAR|L`) files exported by DiverLog+ v1.4.10, `ZDH` field 6 may contain °F (e.g., `89.06` when water temperature is `31.7°C`). Always read water temperature from `ZDP` column 7, `<DIVESTATS> MINTEMP`, or `ZDT` field 5.
2. **Typos in upstream tag keys:** DiverLog+ spells integrated weight as `INTERGRATEDWEIGHT` (with an extra `R`). Parsers must accept `INTERGRATEDWEIGHT`.
3. **Air vs. Nitrox `FO2`:** Oceanic computers sometimes record Air as `FO2=20` or `FO2=0` (and manifest summary `[0% Nitrox]` means Air / 21% O2). Visualizers should treat `FO2 === 0` or `FO2 === 20` or `FO2 === 21` as Air (21% O2) when computing MOD/EAD, while preserving the raw value for display/inspection.
4. **Non-strict XML in `ZAR`:** Free-text fields like `<DIVEMEMO>` can span multiple lines and contain unescaped characters (`&`, `<`, `>`). Parse `<OCEANIC>` by matching known `<TAG>...</TAG>` boundaries rather than a strict XML parser.
5. **SAC rate calculation:** When `<TANK>` has `SAC=0` (because cylinder volume wasn't set on the computer), an effective pressure consumption rate (bar/min at surface, i.e. RMV-equivalent bar/min: `(startBar - endBar) / durationMin / (avgDepthM / 10 + 1)`) can still be computed cleanly from `STARTPRESSURE`, `ENDPRESSURE`, `AVGDEPTH`, and `DIVETIME`.
