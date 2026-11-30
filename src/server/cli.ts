import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAppServer } from "./app.js";

function parseArgs(argv: string[]): { dataDir: string; host: string; port: number } {
  let dataDir = process.env["DIVE_DATA_DIR"] || path.resolve(process.cwd(), "data");
  let host = process.env["HOST"] || "127.0.0.1";
  let port = Number(process.env["PORT"] || "8787");

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === "--dir" || arg === "-d") && argv[i + 1]) {
      dataDir = path.resolve(argv[++i]!);
    } else if ((arg === "--port" || arg === "-p") && argv[i + 1]) {
      port = Number(argv[++i]!);
    } else if ((arg === "--host" || arg === "-H") && argv[i + 1]) {
      host = argv[++i]!;
    } else if (arg === "--help" || arg === "-h") {
      console.log(`DiverLog+ Visualizer Server

Usage:
  node dist/server/server/cli.js [--dir <backup-dir>] [--host <ip>] [--port <port>]

Environment variables:
  DIVE_DATA_DIR   Path to DiverLog+ backup directory (manifest.json + dives/*.zip)
  HOST            Bind address (default: 127.0.0.1)
  PORT            Listen port (default: 8787)
`);
      process.exit(0);
    }
  }

  return { dataDir, host, port };
}

const { dataDir, host, port } = parseArgs(process.argv.slice(2));
const thisDir = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.resolve(thisDir, "../../../client");

const { server } = createAppServer({ dataDir, staticDir });

server.listen(port, host, () => {
  console.log(`DiverLog+ Visualizer listening at http://${host}:${port}`);
  console.log(`Dive data directory: ${dataDir}`);
});
