import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import AdmZip from "adm-zip";
import type { DivesListResponse, ParsedDive, SyncJobStatus } from "../../src/shared/types.js";
import { createAppServer } from "../../src/server/app.js";
import { encodeFrame, FrameDecoder, SyncCommand } from "../../src/server/sync/protocol.js";

const FIXTURES_DIR = path.resolve(process.cwd(), "fixtures/obfuscated-dives");

async function copyDir(src: string, dst: string): Promise<void> {
  await fs.mkdir(dst, { recursive: true });
  for (const entry of await fs.readdir(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else await fs.copyFile(s, d);
  }
}

describe("Visualizer HTTP API & Incremental Sync", () => {
  let tmpDir: string;
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "dlv-api-test-"));
    await copyDir(FIXTURES_DIR, tmpDir);
    const { server } = createAppServer({ dataDir: tmpDir });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as net.AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () => new Promise((resolve) => server.close(() => resolve()));
  });

  after(async () => {
    await closeServer();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("serves health, dive list, single dive detail, media, and raw zip download", async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { status: string; diveCount: number };
    assert.equal(health.status, "ok");
    assert.equal(health.diveCount, 12);

    const listRes = await fetch(`${baseUrl}/api/dives`);
    assert.equal(listRes.status, 200);
    const list = (await listRes.json()) as DivesListResponse;
    assert.equal(list.dives.length, 12);
    assert.equal(list.stats.totalDives, 12);
    assert.ok(list.stats.deepestDiveM > 0);

    const first = list.dives[0]!;
    const detailRes = await fetch(`${baseUrl}/api/dives/${encodeURIComponent(first.duid)}`);
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()) as ParsedDive;
    assert.equal(detail.duid, first.duid);
    assert.ok(detail.samples.length > 10);

    // Download individual zip
    const dlRes = await fetch(`${baseUrl}/api/dives/${encodeURIComponent(first.duid)}/download`);
    assert.equal(dlRes.status, 200);
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    const dlZip = new AdmZip(dlBuf);
    assert.ok(dlZip.getEntries().some((e) => e.entryName.endsWith(".zxu")));

    // Media endpoint on dive with synthetic signature
    const diveWithMedia = list.dives.find((d) => d.hasMedia);
    assert.ok(diveWithMedia, "Expected at least one dive with attached media");
    const detailWithMedia = (await (
      await fetch(`${baseUrl}/api/dives/${encodeURIComponent(diveWithMedia.duid)}`)
    ).json()) as ParsedDive;
    const mediaRes = await fetch(
      `${baseUrl}/api/dives/${encodeURIComponent(diveWithMedia.duid)}/media/${encodeURIComponent(detailWithMedia.mediaFiles[0]!)}`,
    );
    assert.equal(mediaRes.status, 200);
    assert.ok((mediaRes.headers.get("content-type") ?? "").includes("image/svg+xml"));

    // Path traversal rejection
    const badRes1 = await fetch(`${baseUrl}/api/dives/..%2Fmanifest.json`);
    assert.ok(badRes1.status === 400 || badRes1.status === 404);
    const badRes2 = await fetch(`${baseUrl}/api/dives/bad..duid`);
    assert.equal(badRes2.status, 400);
  });

  it("builds full and incremental export bundles with manifest.json", async () => {
    // Full bundle
    const fullRes = await fetch(`${baseUrl}/api/export/bundle`);
    assert.equal(fullRes.status, 200);
    assert.equal(fullRes.headers.get("x-included-dives"), "12");
    const fullZip = new AdmZip(Buffer.from(await fullRes.arrayBuffer()));
    assert.ok(fullZip.getEntry("manifest.json"));
    assert.equal(
      fullZip.getEntries().filter((e) => e.entryName.startsWith("dives/") && e.entryName.endsWith(".zip")).length,
      12,
    );

    // Incremental bundle since 2026-01-08T00:00:00Z (backedUpAt spans 2026-01-01..2026-01-12)
    const incRes = await fetch(`${baseUrl}/api/export/bundle?since=2026-01-08T00:00:00.000Z`);
    assert.equal(incRes.status, 200);
    const included = Number(incRes.headers.get("x-included-dives"));
    assert.equal(included, 5, `Expected 5 dives backed up after Jan 8, got ${included}`);
    const incZip = new AdmZip(Buffer.from(await incRes.arrayBuffer()));
    assert.equal(
      incZip.getEntries().filter((e) => e.entryName.startsWith("dives/") && e.entryName.endsWith(".zip")).length,
      5,
    );
  });

  it("performs incremental Wi-Fi Sync against a mock DiverLog+ TCP server", async () => {
    // Create a fresh target server with an empty data dir
    const syncDir = await fs.mkdtemp(path.join(os.tmpdir(), "dlv-sync-test-"));
    const { server: apiServer } = createAppServer({ dataDir: syncDir });
    await new Promise<void>((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
    const apiPort = (apiServer.address() as net.AddressInfo).port;
    const apiUrl = `http://127.0.0.1:${apiPort}`;

    // Load 2 fixture zips to serve over mock DiverLog+ TCP protocol
    const fixtureFiles = (await fs.readdir(path.join(FIXTURES_DIR, "dives"))).filter((f) => f.endsWith(".zip")).sort().slice(0, 2);
    const zipMap = new Map<string, Buffer>();
    for (const f of fixtureFiles) {
      zipMap.set(f.replace(/\.zip$/, ""), await fs.readFile(path.join(FIXTURES_DIR, "dives", f)));
    }

    const passcode = "654321";
    const mockPhone = net.createServer((sock) => {
      const decoder = new FrameDecoder();
      sock.on("data", (chunk: Buffer) => {
        for (const raw of decoder.push(chunk)) {
          const env = JSON.parse(raw) as { FROM: string; MESSAGE: Record<string, unknown> };
          const msg = env.MESSAGE;
          if (SyncCommand.HANDSHAKE in msg) {
            const ok = msg[SyncCommand.HANDSHAKE] === passcode;
            sock.write(
              encodeFrame(
                JSON.stringify({
                  FROM: "MockPhone",
                  MESSAGE: ok
                    ? { [SyncCommand.DONE]: SyncCommand.HANDSHAKE }
                    : { [SyncCommand.FAIL]: SyncCommand.HANDSHAKE },
                }),
              ),
            );
          } else if (SyncCommand.GET_LIST_OF_DIVE in msg) {
            const data: Record<string, unknown[]> = {};
            for (const duid of zipMap.keys()) {
              data[duid] = ["Synthetic Site", "2024-04-05 10:15:00", "[32% Nitrox]", "2024-04-05 11:45:00", "no_deco_icon.png", [], "0", "1"];
            }
            sock.write(
              encodeFrame(
                JSON.stringify({
                  FROM: "MockPhone",
                  MESSAGE: { [SyncCommand.DONE]: SyncCommand.GET_LIST_OF_DIVE, DATA: data },
                }),
              ),
            );
          } else if (SyncCommand.I_WANT_RECEIVE_THIS_DIVE in msg) {
            const duid = String(msg[SyncCommand.I_WANT_RECEIVE_THIS_DIVE]);
            const bytes = zipMap.get(duid)!;
            sock.write(
              encodeFrame(
                JSON.stringify({
                  FROM: "MockPhone",
                  MESSAGE: {
                    [SyncCommand.DONE]: SyncCommand.I_WANT_RECEIVE_THIS_DIVE,
                    DATA: [bytes.toString("hex"), "1", String(bytes.length)],
                  },
                }),
              ),
            );
          } else if (SyncCommand.EXIT in msg) {
            sock.end();
          }
        }
      });
    });

    await new Promise<void>((resolve) => mockPhone.listen(0, "127.0.0.1", resolve));
    const phonePort = (mockPhone.address() as net.AddressInfo).port;

    const runSyncAndWait = async (): Promise<SyncJobStatus> => {
      const startRes = await fetch(`${apiUrl}/api/sync/backup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ host: "127.0.0.1", port: phonePort, passcode }),
      });
      assert.equal(startRes.status, 202);
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 50));
        const st = (await (await fetch(`${apiUrl}/api/sync/status`)).json()) as SyncJobStatus;
        if (st.state === "completed" || st.state === "error") return st;
      }
      throw new Error("Sync job timed out");
    };

    try {
      // First sync: downloads both dives
      const firstRun = await runSyncAndWait();
      assert.equal(firstRun.state, "completed", firstRun.error);
      assert.equal(firstRun.downloaded.length, 2);
      assert.equal(firstRun.skipped.length, 0);

      // Second sync: incremental -> skips both unchanged dives!
      const secondRun = await runSyncAndWait();
      assert.equal(secondRun.state, "completed", secondRun.error);
      assert.equal(secondRun.downloaded.length, 0);
      assert.equal(secondRun.skipped.length, 2);
    } finally {
      await new Promise<void>((resolve) => mockPhone.close(() => resolve()));
      await new Promise<void>((resolve) => apiServer.close(() => resolve()));
      await fs.rm(syncDir, { recursive: true, force: true });
    }
  });
});
