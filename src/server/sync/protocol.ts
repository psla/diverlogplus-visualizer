import net from "node:net";
import os from "node:os";
import { Bonjour } from "bonjour-service";
import type { DiscoveredDevice } from "../../shared/types.js";

export const MDNS_SERVICE_TYPE = "diverlog";
export const MAX_FRAME_BYTES = 16 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 60_000;

export const SyncCommand = {
  FAIL: "0x00000000",
  CHECK: "0x00000001",
  DONE: "0x00000010",
  EXIT: "0x00000100",
  HANDSHAKE: "0x00001000",
  GET_LIST_OF_DIVE: "0x00010000",
  DISCONNECT: "0x99999999",
  I_AM_COMPRESSING_THE_DIVES: "CMD_I_AM_COMPRESSING_THE_DIVES",
  I_WANT_RECEIVE_THIS_DIVE: "CMD_I_WANT_RECEIVE_THIS_DIVE",
  I_WANT_SEND_YOU_LIST_OF_DIVE: "CMD_I_WANT_SEND_YOU_LIST_OF_DIVE",
  I_WANT_SEND_YOU_THIS_DIVE: "CMD_I_WANT_SEND_YOU_THIS_DIVE",
} as const;

export interface DiveMetadata {
  duid: string;
  location: string;
  diveDateTime: string;
  summary: string;
  dateTimeModified: string;
  iconName: string;
  photoPaths: string[];
  flag: string;
  diveId: string;
}

export interface WireEnvelope {
  from: string;
  message: Record<string, unknown>;
}

export function encodeFrame(jsonPayload: string): Buffer {
  const body = Buffer.from(jsonPayload, "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

export class FrameDecoder {
  private buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);

  push(chunk: Buffer): string[] {
    if (chunk.length === 0) return [];
    this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);
    const frames: string[] = [];

    while (this.buffer.length >= 4) {
      const length = this.buffer.readUInt32LE(0);
      if (length > MAX_FRAME_BYTES) {
        this.buffer = Buffer.alloc(0);
        throw new Error(`Frame length ${length} exceeds limit ${MAX_FRAME_BYTES}`);
      }
      if (this.buffer.length < 4 + length) break;
      frames.push(this.buffer.subarray(4, 4 + length).toString("utf8"));
      this.buffer = this.buffer.subarray(4 + length);
    }
    return frames;
  }

  reset(): void {
    this.buffer = Buffer.alloc(0);
  }
}

export function decodeHexChunk(hex: string): Buffer {
  const clean = hex.trim();
  if (clean.length % 2 !== 0) {
    throw new Error(`Invalid hex chunk length: ${clean.length}`);
  }
  return Buffer.from(clean, "hex");
}

function buildEnvelope(from: string, message: Record<string, unknown>): string {
  return JSON.stringify({ FROM: from, MESSAGE: message });
}

function parseEnvelope(raw: string): WireEnvelope {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (!parsed || typeof parsed["FROM"] !== "string" || typeof parsed["MESSAGE"] !== "object" || !parsed["MESSAGE"]) {
    throw new Error("Malformed DiverLog+ wire envelope");
  }
  return { from: parsed["FROM"], message: parsed["MESSAGE"] as Record<string, unknown> };
}

function parseDiveListData(data: unknown): Map<string, DiveMetadata> {
  const map = new Map<string, DiveMetadata>();
  if (!data || typeof data !== "object") return map;
  for (const [duid, val] of Object.entries(data as Record<string, unknown>)) {
    if (!Array.isArray(val)) continue;
    const rawPhotos = val[5];
    const photoPaths = Array.isArray(rawPhotos)
      ? rawPhotos.map(String)
      : typeof rawPhotos === "string" && rawPhotos.trim()
        ? [rawPhotos]
        : [];
    map.set(duid, {
      duid,
      location: String(val[0] ?? "---"),
      diveDateTime: String(val[1] ?? ""),
      summary: String(val[2] ?? ""),
      dateTimeModified: String(val[3] ?? ""),
      iconName: String(val[4] ?? "no_deco_icon.png"),
      photoPaths,
      flag: String(val[6] ?? "0"),
      diveId: String(val[7] ?? "-1"),
    });
  }
  return map;
}

/**
 * Discovers DiverLog+ Wi-Fi Sync servers (`_diverlog._tcp.`) on the local network via mDNS.
 */
export async function discoverDiverLogDevices(timeoutMs = 3000): Promise<DiscoveredDevice[]> {
  return new Promise((resolve) => {
    const bonjour = new Bonjour();
    const seen = new Map<string, DiscoveredDevice>();
    const browser = bonjour.find({ type: MDNS_SERVICE_TYPE, protocol: "tcp" }, (service) => {
      const addresses = (service.addresses ?? []).filter((a) => !a.includes(":"));
      const host = addresses[0] ?? service.host ?? "";
      if (!host || !service.port) return;
      const key = `${host}:${service.port}`;
      seen.set(key, {
        name: service.name || "DiverLog+ Device",
        host,
        port: service.port,
        addresses: service.addresses ?? [host],
      });
    });

    const timer = setTimeout(() => {
      browser.stop();
      bonjour.destroy();
      resolve(Array.from(seen.values()));
    }, timeoutMs);
    timer.unref?.();
  });
}

interface PendingWaiter {
  resolve: (env: WireEnvelope) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * DiverLog+ Wi-Fi Sync TCP client (wire-compatible with DiverLog+ Android Mobile Server & diverlogplus-backuper).
 */
export class DiverLogSyncClient {
  private readonly host: string;
  private readonly port: number;
  private readonly passcode: string;
  private readonly deviceName: string;
  private readonly timeoutMs: number;
  private socket: net.Socket | null = null;
  private readonly decoder = new FrameDecoder();
  private readonly queue: WireEnvelope[] = [];
  private waiter: PendingWaiter | null = null;
  private closedError: Error | null = null;

  constructor(opts: { host: string; port: number; passcode: string; deviceName?: string; timeoutMs?: number }) {
    this.host = opts.host;
    this.port = opts.port;
    this.passcode = opts.passcode;
    this.deviceName = opts.deviceName ?? os.hostname();
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async connect(): Promise<string> {
    this.closedError = null;
    this.decoder.reset();
    this.queue.length = 0;

    await new Promise<void>((resolve, reject) => {
      const sock = net.createConnection({ host: this.host, port: this.port });
      const t = setTimeout(() => {
        sock.destroy();
        reject(new Error(`Connection to ${this.host}:${this.port} timed out`));
      }, this.timeoutMs);

      sock.once("connect", () => {
        clearTimeout(t);
        this.socket = sock;
        sock.setNoDelay(true);
        sock.on("data", (chunk: Buffer) => {
          try {
            for (const frame of this.decoder.push(chunk)) {
              if (!frame) continue;
              const env = parseEnvelope(frame);
              if (this.waiter) {
                const w = this.waiter;
                this.waiter = null;
                clearTimeout(w.timer);
                w.resolve(env);
              } else {
                this.queue.push(env);
              }
            }
          } catch (err) {
            this.failPending(err instanceof Error ? err : new Error(String(err)));
          }
        });
        sock.on("error", (err) => {
          this.closedError = err;
          this.failPending(err);
        });
        sock.on("close", () => {
          const err = this.closedError ?? new Error("Connection closed by peer");
          this.closedError = err;
          this.socket = null;
          this.failPending(err);
        });
        resolve();
      });

      sock.once("error", (err) => {
        clearTimeout(t);
        reject(new Error(`Could not connect to ${this.host}:${this.port}: ${err.message}`));
      });
    });

    const resp = await this.sendAndReceive(
      buildEnvelope(this.deviceName, { [SyncCommand.HANDSHAKE]: this.passcode }),
    );
    if (resp.message[SyncCommand.FAIL] === SyncCommand.HANDSHAKE) {
      await this.disconnect();
      throw new Error("Handshake failed: invalid 6-digit passcode");
    }
    if (resp.message[SyncCommand.DONE] !== SyncCommand.HANDSHAKE) {
      await this.disconnect();
      throw new Error(`Unexpected handshake response: ${JSON.stringify(resp.message)}`);
    }
    return resp.from;
  }

  private failPending(err: Error): void {
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      clearTimeout(w.timer);
      w.reject(err);
    }
  }

  private async sendRaw(payload: string): Promise<void> {
    if (!this.socket || this.socket.destroyed) {
      throw new Error("Not connected");
    }
    const frame = encodeFrame(payload);
    await new Promise<void>((resolve, reject) => {
      this.socket!.write(frame, (err) => (err ? reject(err) : resolve()));
    });
  }

  private async receiveNext(): Promise<WireEnvelope> {
    if (this.queue.length > 0) return this.queue.shift()!;
    if (this.closedError) throw this.closedError;
    if (!this.socket || this.socket.destroyed) throw new Error("Connection closed");
    return new Promise<WireEnvelope>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new Error(`Timed out waiting for peer response after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
      this.waiter = { resolve, reject, timer };
    });
  }

  private async sendAndReceive(payload: string): Promise<WireEnvelope> {
    await this.sendRaw(payload);
    while (true) {
      const env = await this.receiveNext();
      if (env.message[SyncCommand.DONE] === SyncCommand.I_AM_COMPRESSING_THE_DIVES) {
        continue;
      }
      if (SyncCommand.EXIT in env.message) {
        throw new Error(`Peer (${env.from}) requested disconnect`);
      }
      return env;
    }
  }

  async listDives(): Promise<Map<string, DiveMetadata>> {
    const resp = await this.sendAndReceive(
      buildEnvelope(this.deviceName, { [SyncCommand.GET_LIST_OF_DIVE]: "" }),
    );
    if (resp.message[SyncCommand.DONE] !== SyncCommand.GET_LIST_OF_DIVE) {
      throw new Error(`Unexpected dive list response: ${JSON.stringify(resp.message)}`);
    }
    return parseDiveListData(resp.message["DATA"]);
  }

  async downloadDive(duid: string): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let receivedBytes = 0;
    let expectedTotalBytes: number | null = null;

    while (true) {
      const resp = await this.sendAndReceive(
        buildEnvelope(this.deviceName, {
          [SyncCommand.I_WANT_RECEIVE_THIS_DIVE]: duid,
        }),
      );
      if (resp.message[SyncCommand.FAIL] !== undefined) {
        throw new Error(`Peer failed exporting dive ${duid}`);
      }
      const data = resp.message["DATA"];
      if (!Array.isArray(data) || data.length < 3) {
        throw new Error(`Malformed dive chunk for ${duid}`);
      }
      const hex = String(data[0] ?? "");
      const isLast = String(data[1] ?? "0") === "1";
      const totalBytes = Number(data[2] ?? 0);
      const bytes = decodeHexChunk(hex);
      if (expectedTotalBytes === null && totalBytes > 0) {
        expectedTotalBytes = totalBytes;
      }
      chunks.push(bytes);
      receivedBytes += bytes.length;
      if (isLast) break;
    }

    const fullZip = Buffer.concat(chunks, receivedBytes);
    if (expectedTotalBytes !== null && fullZip.length !== expectedTotalBytes) {
      throw new Error(`Size mismatch for ${duid}: expected ${expectedTotalBytes}, got ${fullZip.length}`);
    }
    return fullZip;
  }

  async disconnect(): Promise<void> {
    if (this.socket && !this.socket.destroyed) {
      try {
        await this.sendRaw(buildEnvelope(this.deviceName, { [SyncCommand.EXIT]: "" }));
      } catch {
        // ignore
      }
      const sock = this.socket;
      this.socket = null;
      sock.end();
    }
  }
}
