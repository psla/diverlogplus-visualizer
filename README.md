# diverlogplus-visualizer

A self-hosted web application to visualize, analyze, and incrementally back up **DiverLog+** scuba dive logs (`.zip` / `.zxu` archives).

Built to pair seamlessly with `diverlogplus-backuper` — point `DIVE_DATA_DIR` at your existing backup folder, or trigger incremental **Wi-Fi Sync** directly from the browser.

## Features

- **Dive Logbook & Career Dashboard:** Career KPIs (total dives, underwater hours, deepest dive, temperature range, Nitrox/Air split, average surface air consumption), chronological depth history chart, and an offline/self-hosted world map of GPS-tagged dive sites.
- **Interactive Dive Profile Inspector:** Multi-axis SVG telemetry chart with hover crosshair showing depth, tank pressure, water temperature, NDL/DTR, Air Time Remaining (ATR), instantaneous ascent rate, safety-stop band (3–6 m), Tissue Loading Bar Graph (`TLBG`) strip, bookmarks, and wireless transmitter link dropouts (`<LINKED>`).
- **Incremental Backup Downloads:** Tracks your last backup checkpoint in the browser and downloads a portable `.zip` bundle (`manifest.json` + `dives/<DUID>.zip`) containing only new or updated dives since the last download (or a full archive on demand).
- **Built-In Wi-Fi Sync (Self-Hosted):** Discover DiverLog+ phones on your LAN via mDNS (`_diverlog._tcp.`), connect with the 6-digit passcode (Phone: *Wi-Fi Sync → Sync with Mobile → Server*), and run incremental backups directly into the server's data directory.
- **Direct Archive Import:** Upload one or more `<DUID>.zip` files through the web UI.
- **Metric & Imperial Units + Dark & Light Themes:** Instant switching between `m / °C / bar / kg` and `ft / °F / psi / lbs`, and between Dark and Light modes.

## Architecture & Tech Stack

- **Backend:** Node.js (`>= 20.19`), TypeScript (ESM), built-in `node:http` server, `adm-zip`, and `bonjour-service` for mDNS discovery — zero native C++ addons and 100% compatible with `diverlogplus-backuper`'s `manifest.json` + `dives/<DUID>.zip` layout.
- **Frontend:** Vite 8, React 19, TypeScript, Tailwind CSS v4, custom zero-dependency interactive SVG charts and offline world map (no external tile servers or cloud dependencies).
- **Documentation:** Complete `.zip` / `.zxu` file format specification in [docs/ZXU_FILE_FORMAT.md](docs/ZXU_FILE_FORMAT.md).

## Quick Start

```bash
npm ci
npm run build

# Start with your DiverLog+ backup directory (or try the obfuscated demo fixtures)
DIVE_DATA_DIR=./fixtures/obfuscated-dives npm start
```

Open `http://127.0.0.1:8787` in your browser.

### CLI & Environment Options

| Variable | CLI Flag | Default | Description |
| :--- | :--- | :--- | :--- |
| `DIVE_DATA_DIR` | `--dir`, `-d` | `./data` | Path to backup directory (`manifest.json` + `dives/*.zip`) |
| `HOST` | `--host`, `-H` | `127.0.0.1` | Bind address (set `0.0.0.0` to access from other LAN devices) |
| `PORT` | `--port`, `-p` | `8787` | HTTP listen port |

## Testing & Privacy-Safe Fixtures

All checked-in test fixtures under `fixtures/obfuscated-dives/` are deterministically obfuscated (synthetic diver names, fictional dive sites, shifted GPS coordinates, perturbed depths/temperatures/pressures, and synthetic SVG signature placeholders) so no personal or health telemetry is stored in Git.

```bash
# Typecheck server and client
npm run typecheck

# Unit & API/Wi-Fi Sync integration tests
npm run test:unit

# Playwright E2E & golden screenshot tests (requires built app)
npm run build && npm run test:e2e
```

To generate obfuscated fixtures from your own local backup directory:

```bash
npm run obfuscate -- --in /path/to/your-dives --out /path/to/obfuscated-output --limit 12
```

## Security Note

This server has **no built-in authentication** and binds to `127.0.0.1` by default. It is designed for local use or on a trusted home LAN. If you set `HOST=0.0.0.0` or expose it outside your local network, place it behind an authenticated reverse proxy — endpoints such as `POST /api/sync/backup` (outbound TCP connections to a supplied host/port) and `POST /api/dives/import` (file upload) should never be exposed unauthenticated to the public internet.

## Disclaimer

This is an unofficial, independent open-source project and is not affiliated with, endorsed by, or sponsored by Pelagic Pressure Systems, Oceanic, or Huish Outdoors. DiverLog+ and Oceanic are trademarks of their respective owners.

## License

MIT — see [LICENSE](LICENSE).
