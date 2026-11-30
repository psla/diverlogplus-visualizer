import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Download,
  HardDriveDownload,
  RefreshCw,
  RotateCcw,
  Upload,
  Wifi,
} from "lucide-react";
import type { DiscoveredDevice, DiveSummary, SyncJobStatus } from "../../shared/types";

const CHECKPOINT_STORAGE_KEY = "diverlogplus_last_incremental_download_iso";

interface BackupSyncViewProps {
  dives: DiveSummary[];
  onStoreChanged: () => void;
}

export function BackupSyncView({ dives, onStoreChanged }: BackupSyncViewProps) {
  const [checkpointIso, setCheckpointIso] = useState<string | null>(() => {
    try {
      return localStorage.getItem(CHECKPOINT_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);

  // Wi-Fi Sync state
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [passcode, setPasscode] = useState("");
  const [forceFull, setForceFull] = useState(false);
  const [syncJob, setSyncJob] = useState<SyncJobStatus | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Upload state
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const newDivesSinceCheckpoint = useMemo(() => {
    if (!checkpointIso) return dives;
    const sinceMs = Date.parse(checkpointIso);
    if (!Number.isFinite(sinceMs)) return dives;
    return dives.filter((d) => {
      const backedMs = Date.parse(d.backedUpAt);
      const modMs = Date.parse(d.dateTimeModified.replace(" ", "T") + "Z");
      return Math.max(Number.isFinite(backedMs) ? backedMs : 0, Number.isFinite(modMs) ? modMs : 0) > sinceMs;
    });
  }, [dives, checkpointIso]);

  useEffect(() => {
    if (!syncJob || (syncJob.state !== "connecting" && syncJob.state !== "syncing")) return;
    const id = setInterval(async () => {
      try {
        const res = await fetch("/api/sync/status");
        if (!res.ok) return;
        const next = (await res.json()) as SyncJobStatus;
        setSyncJob(next);
        if (next.state === "completed") {
          onStoreChanged();
        }
      } catch {
        // ignore transient poll error
      }
    }, 1000);
    return () => clearInterval(id);
  }, [syncJob?.state, onStoreChanged]);

  const handleDownloadBundle = async (incremental: boolean) => {
    setDownloadStatus(null);
    const params = new URLSearchParams();
    if (incremental && checkpointIso) {
      params.set("since", checkpointIso);
    }
    const url = `/api/export/bundle${params.toString() ? `?${params.toString()}` : ""}`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const included = Number(res.headers.get("X-Included-Dives") ?? "0");
      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") ?? "";
      const match = disp.match(/filename="([^"]+)"/);
      const fileName = match?.[1] ?? "diverlog-backup.zip";

      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);

      const nowIso = new Date().toISOString();
      try {
        localStorage.setItem(CHECKPOINT_STORAGE_KEY, nowIso);
      } catch {
        // ignore
      }
      setCheckpointIso(nowIso);
      setDownloadStatus(`Downloaded ${fileName} containing ${included} dive${included === 1 ? "" : "s"}.`);
    } catch (err) {
      setDownloadStatus(err instanceof Error ? err.message : "Download failed");
    }
  };

  const handleResetCheckpoint = () => {
    try {
      localStorage.removeItem(CHECKPOINT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setCheckpointIso(null);
    setDownloadStatus("Incremental backup checkpoint cleared.");
  };

  const handleScanDevices = async () => {
    setScanning(true);
    setSyncError(null);
    try {
      const res = await fetch("/api/sync/discover?timeoutMs=2500");
      const data = (await res.json()) as { devices: DiscoveredDevice[] };
      setDevices(data.devices ?? []);
      if (data.devices && data.devices.length > 0 && !host) {
        setHost(data.devices[0]!.host);
        setPort(String(data.devices[0]!.port));
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "mDNS discovery failed");
    } finally {
      setScanning(false);
    }
  };

  const handleStartWifiSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncError(null);
    try {
      const res = await fetch("/api/sync/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: host.trim(),
          port: Number(port),
          passcode: passcode.trim(),
          force: forceFull,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSyncError(data.error || `Sync failed (${res.status})`);
        return;
      }
      setSyncJob(data as SyncJobStatus);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Could not start Wi-Fi sync");
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadMsg(null);
    let imported = 0;
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const buf = await file.arrayBuffer();
        const res = await fetch("/api/dives/import", {
          method: "POST",
          headers: { "Content-Type": "application/zip" },
          body: buf,
        });
        const data = await res.json();
        if (!res.ok) {
          errors.push(`${file.name}: ${data.error || res.status}`);
        } else {
          imported++;
        }
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : "upload error"}`);
      }
    }
    setUploading(false);
    if (imported > 0) onStoreChanged();
    setUploadMsg(
      `Imported ${imported} dive archive${imported === 1 ? "" : "s"}.${errors.length > 0 ? ` Errors: ${errors.join("; ")}` : ""}`,
    );
  };

  return (
    <div className="space-y-6" data-testid="backup-sync-view">
      {/* Section 1: Incremental Backup Download */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <HardDriveDownload className="w-4 h-4 text-cyan-500" /> Incremental Backup Download
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Download a portable <code className="font-mono">.zip</code> backup containing{" "}
              <code className="font-mono">manifest.json</code> and only the dives added or modified since your last
              incremental download. Compatible with <code className="font-mono">diverlogplus-backuper</code>.
            </p>
          </div>

          <div className="text-right text-xs">
            <div className="text-slate-500 dark:text-slate-400">New / Updated Since Last Backup</div>
            <div className="text-xl font-bold text-cyan-600 dark:text-cyan-400" data-testid="incremental-pending-count">
              {newDivesSinceCheckpoint.length} / {dives.length} dives
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => handleDownloadBundle(true)}
            disabled={newDivesSinceCheckpoint.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition"
          >
            <Download className="w-4 h-4" />
            Download Incremental Backup ({newDivesSinceCheckpoint.length})
          </button>

          <button
            type="button"
            onClick={() => handleDownloadBundle(false)}
            disabled={dives.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold transition"
          >
            <Archive className="w-4 h-4" />
            Download Full Archive ({dives.length})
          </button>

          {checkpointIso && (
            <button
              type="button"
              onClick={handleResetCheckpoint}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Checkpoint
            </button>
          )}
        </div>

        <div className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
          Last backup checkpoint: {checkpointIso ? new Date(checkpointIso).toLocaleString() : "Never (next download includes all dives)"}
        </div>

        {downloadStatus && (
          <div className="mt-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {downloadStatus}
          </div>
        )}
      </div>

      {/* Section 2: Self-Hosted Wi-Fi Sync from DiverLog+ Phone */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Wifi className="w-4 h-4 text-emerald-500" /> Wi-Fi Sync from DiverLog+ Phone
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                On your phone, open <strong>Wi-Fi Sync → Sync with Mobile → Server</strong> to display the 6-digit passcode.
              </p>
            </div>
            <button
              type="button"
              onClick={handleScanDevices}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? "animate-spin" : ""}`} />
              {scanning ? "Scanning…" : "Scan LAN"}
            </button>
          </div>

          {devices.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500">Discovered Devices (_diverlog._tcp.)</div>
              <div className="flex flex-wrap gap-2">
                {devices.map((dev) => (
                  <button
                    key={`${dev.host}:${dev.port}`}
                    type="button"
                    onClick={() => {
                      setHost(dev.host);
                      setPort(String(dev.port));
                    }}
                    className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                  >
                    {dev.name} ({dev.host}:{dev.port})
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleStartWifiSync} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block sm:col-span-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Phone Host / IP</span>
                <input
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="192.0.2.42"
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">TCP Port</span>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder="45123"
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">6-Digit Passcode</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="123456"
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 pb-2">
                <input
                  type="checkbox"
                  checked={forceFull}
                  onChange={(e) => setForceFull(e.target.checked)}
                  className="rounded border-slate-400"
                />
                Force re-download unchanged dives
              </label>
            </div>

            <button
              type="submit"
              disabled={syncJob?.state === "connecting" || syncJob?.state === "syncing"}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition"
            >
              <Wifi className="w-4 h-4" />
              {syncJob?.state === "syncing" || syncJob?.state === "connecting"
                ? "Syncing with DiverLog+…"
                : "Start Incremental Wi-Fi Sync"}
            </button>
          </form>

          {syncError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {syncError}
            </div>
          )}

          {syncJob && syncJob.state !== "idle" && (
            <div className="rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between font-semibold">
                <span className="capitalize">Status: {syncJob.state}</span>
                <span>
                  {syncJob.processed} / {syncJob.totalRemote}
                </span>
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                Downloaded: {syncJob.downloaded.length} · Skipped (unchanged): {syncJob.skipped.length} · Failed:{" "}
                {syncJob.failed.length}
              </div>
              {syncJob.error && <div className="text-rose-500">{syncJob.error}</div>}
            </div>
          )}
        </div>

        {/* Section 3: Direct Upload / Import */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-5 shadow-sm space-y-4">
          <div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Upload className="w-4 h-4 text-sky-500" /> Import Local Dive Archives
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Upload one or more <code className="font-mono">&lt;DUID&gt;.zip</code> files exported by DiverLog+ or{" "}
              <code className="font-mono">diverlogplus-backuper</code> to add them to this self-hosted visualizer.
            </p>
          </div>

          <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-cyan-500 dark:hover:border-cyan-400 bg-slate-50/70 dark:bg-slate-950/60 p-8 cursor-pointer transition">
            <Upload className="w-7 h-7 text-cyan-500 mb-2" />
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {uploading ? "Uploading…" : "Choose DiverLog+ .zip file(s)"}
            </span>
            <span className="text-[11px] text-slate-500 mt-1">Each archive must contain a .zxu dive record</span>
            <input
              type="file"
              accept=".zip"
              multiple
              disabled={uploading}
              onChange={(e) => handleUploadFiles(e.target.files)}
              className="hidden"
            />
          </label>

          {uploadMsg && (
            <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
              {uploadMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
