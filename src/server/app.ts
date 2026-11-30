import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import http from "node:http";
import path from "node:path";
import type { SyncJobStatus } from "../shared/types.js";
import { DiveStore, sanitizeDuid } from "./store/diveStore.js";
import { discoverDiverLogDevices, DiverLogSyncClient } from "./sync/protocol.js";

export interface AppServerOptions {
  dataDir: string;
  staticDir?: string;
}

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MiB

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function readBodyBuffer(req: http.IncomingMessage, maxBytes = MAX_UPLOAD_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error(`Request body exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks, total)));
    req.on("error", reject);
  });
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const buf = await readBodyBuffer(req, 1024 * 1024);
  if (buf.length === 0) return {} as T;
  return JSON.parse(buf.toString("utf8")) as T;
}

export function createAppServer(options: AppServerOptions): {
  server: http.Server;
  store: DiveStore;
} {
  const store = new DiveStore(options.dataDir);
  const staticDir = options.staticDir ? path.resolve(options.staticDir) : null;

  let syncJob: SyncJobStatus = {
    id: "none",
    state: "idle",
    totalRemote: 0,
    processed: 0,
    downloaded: [],
    skipped: [],
    failed: [],
  };

  async function runWifiSyncJob(params: {
    host: string;
    port: number;
    passcode: string;
    force?: boolean;
  }): Promise<void> {
    const jobId = randomUUID();
    syncJob = {
      id: jobId,
      state: "connecting",
      host: params.host,
      port: params.port,
      startedAt: new Date().toISOString(),
      totalRemote: 0,
      processed: 0,
      downloaded: [],
      skipped: [],
      failed: [],
    };

    const client = new DiverLogSyncClient({
      host: params.host,
      port: params.port,
      passcode: params.passcode,
    });

    try {
      const serverName = await client.connect();
      syncJob.serverName = serverName;
      syncJob.state = "syncing";

      const remoteMap = await client.listDives();
      const entries = Array.from(remoteMap.values());
      syncJob.totalRemote = entries.length;

      for (const meta of entries) {
        syncJob.currentDuid = meta.duid;
        const needs = params.force ? true : await store.needsBackup(meta);
        if (!needs) {
          syncJob.skipped.push(meta.duid);
          syncJob.processed++;
          continue;
        }
        try {
          const zipBytes = await client.downloadDive(meta.duid);
          await store.saveDiveZip(meta.duid, zipBytes, meta);
          syncJob.downloaded.push(meta.duid);
        } catch (err) {
          syncJob.failed.push({
            duid: meta.duid,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        syncJob.processed++;
      }

      syncJob.currentDuid = undefined;
      syncJob.state = "completed";
      syncJob.finishedAt = new Date().toISOString();
    } catch (err) {
      syncJob.state = "error";
      syncJob.error = err instanceof Error ? err.message : String(err);
      syncJob.finishedAt = new Date().toISOString();
    } finally {
      await client.disconnect();
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
      const pathname = decodeURIComponent(url.pathname);

      // Health check
      if (method === "GET" && pathname === "/api/health") {
        const { dives } = await store.listDives();
        sendJson(res, 200, {
          status: "ok",
          diveCount: dives.length,
        });
        return;
      }

      // List all dives + career stats
      if (method === "GET" && pathname === "/api/dives") {
        const result = await store.listDives();
        sendJson(res, 200, result);
        return;
      }

      // Import a dive .zip archive (raw application/zip or octet-stream body)
      if (method === "POST" && pathname === "/api/dives/import") {
        const body = await readBodyBuffer(req);
        if (body.length === 0) {
          sendJson(res, 400, { error: "Empty upload body" });
          return;
        }
        const duidHint = url.searchParams.get("duid");
        const { record, parsed } = await store.saveDiveZip(duidHint, body);
        sendJson(res, 201, {
          duid: record.duid,
          sizeBytes: record.sizeBytes,
          sha256: record.sha256,
          location: parsed.location.displayName,
          diveDateTime: parsed.diveDateTime,
        });
        return;
      }

      // Incremental / full export bundle (.zip)
      if (method === "GET" && pathname === "/api/export/bundle") {
        const since = url.searchParams.get("since") ?? undefined;
        const duidsParam = url.searchParams.get("duids");
        const duids = duidsParam
          ? duidsParam
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
        const { zipBuffer, includedDuids, totalDivesInStore } = await store.buildExportBundle({
          since,
          duids,
        });
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const mode = since ? "incremental" : duids ? "selected" : "full";
        const filename = `diverlog-backup-${mode}-${stamp}.zip`;
        res.writeHead(200, {
          "Content-Type": "application/zip",
          "Content-Length": zipBuffer.length,
          "Content-Disposition": `attachment; filename="${filename}"`,
          "X-Included-Dives": String(includedDuids.length),
          "X-Total-Dives": String(totalDivesInStore),
          "Cache-Control": "no-store",
        });
        res.end(zipBuffer);
        return;
      }

      // Wi-Fi Sync: discover mDNS devices
      if (method === "GET" && pathname === "/api/sync/discover") {
        const timeoutMs = Math.min(10_000, Math.max(500, Number(url.searchParams.get("timeoutMs")) || 2500));
        const devices = await discoverDiverLogDevices(timeoutMs);
        sendJson(res, 200, { devices });
        return;
      }

      // Wi-Fi Sync: status
      if (method === "GET" && pathname === "/api/sync/status") {
        sendJson(res, 200, syncJob);
        return;
      }

      // Wi-Fi Sync: start incremental backup from phone
      if (method === "POST" && pathname === "/api/sync/backup") {
        if (syncJob.state === "connecting" || syncJob.state === "syncing") {
          sendJson(res, 409, { error: "A sync job is already running", job: syncJob });
          return;
        }
        const body = await readJsonBody<{
          host?: string;
          port?: number;
          passcode?: string;
          force?: boolean;
        }>(req);

        const host = (body.host ?? "").trim();
        const port = Number(body.port);
        const passcode = String(body.passcode ?? "").trim();

        if (!host) {
          sendJson(res, 400, { error: "Host is required (discover a device or enter IP address)" });
          return;
        }
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          sendJson(res, 400, { error: "Valid TCP port (1-65535) is required" });
          return;
        }
        if (!/^\d{4,8}$/.test(passcode)) {
          sendJson(res, 400, { error: "Passcode must be the numeric code displayed on DiverLog+" });
          return;
        }

        // Launch asynchronously so client can poll /api/sync/status
        void runWifiSyncJob({ host, port, passcode, force: Boolean(body.force) });
        sendJson(res, 202, syncJob);
        return;
      }

      // Single dive routes: /api/dives/:duid[/download | /media/:file]
      const diveMatch = pathname.match(/^\/api\/dives\/([^/]+)(?:\/(download|media)(?:\/(.+))?)?$/);
      if (method === "GET" && diveMatch) {
        const duid = sanitizeDuid(diveMatch[1]!);
        const subAction = diveMatch[2];
        const mediaFile = diveMatch[3];

        if (!subAction) {
          const dive = await store.getDive(duid);
          if (!dive) {
            sendJson(res, 404, { error: `Dive "${duid}" not found` });
            return;
          }
          sendJson(res, 200, dive);
          return;
        }

        if (subAction === "download") {
          try {
            const bytes = await store.readDiveZip(duid);
            res.writeHead(200, {
              "Content-Type": "application/zip",
              "Content-Length": bytes.length,
              "Content-Disposition": `attachment; filename="${duid}.zip"`,
            });
            res.end(bytes);
          } catch {
            sendJson(res, 404, { error: `Dive archive "${duid}" not found` });
          }
          return;
        }

        if (subAction === "media" && mediaFile) {
          try {
            const media = await store.readDiveMedia(duid, mediaFile);
            if (!media) {
              sendJson(res, 404, { error: "Media file not found in dive archive" });
              return;
            }
            res.writeHead(200, {
              "Content-Type": media.contentType,
              "Content-Length": media.data.length,
              "Cache-Control": "private, max-age=3600",
            });
            res.end(media.data);
          } catch {
            sendJson(res, 404, { error: "Media file not found" });
          }
          return;
        }
      }

      if (pathname.startsWith("/api/")) {
        sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
        return;
      }

      // Static SPA serving
      if (staticDir && (method === "GET" || method === "HEAD")) {
        const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        const candidate = path.resolve(staticDir, relPath);
        if (!candidate.startsWith(staticDir)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        let target = candidate;
        try {
          const stat = await fs.stat(target);
          if (stat.isDirectory()) target = path.join(target, "index.html");
        } catch {
          // SPA fallback to index.html
          target = path.join(staticDir, "index.html");
        }
        try {
          const content = await fs.readFile(target);
          const ext = path.extname(target).toLowerCase();
          res.writeHead(200, {
            "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream",
            "Content-Length": content.length,
          });
          res.end(method === "HEAD" ? undefined : content);
          return;
        } catch {
          res.writeHead(404);
          res.end("Not Found (run `npm run build` to compile the web UI)");
          return;
        }
      }

      res.writeHead(404);
      res.end("Not Found");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes("Invalid DUID") || msg.includes("Unsafe characters") ? 400 : 500;
      sendJson(res, status, { error: msg });
    }
  });

  return { server, store };
}
