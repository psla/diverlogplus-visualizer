import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Compass,
  HardDriveDownload,
  List,
  MapPin,
  Moon,
  Search,
  Sun,
  Thermometer,
  Timer,
  Waves,
  Wind,
} from "lucide-react";
import type { DivesListResponse, DiveSummary, ParsedDive, UnitSystem } from "../shared/types";
import { BackupSyncView } from "./components/BackupSyncView";
import { DepthTimelineChart } from "./components/DepthTimelineChart";
import { DiveDetailView } from "./components/DiveDetailView";
import { DiveSitesMap } from "./components/DiveSitesMap";
import {
  formatDepth,
  formatDurationMin,
  formatPressure,
  formatSac,
  formatShortDate,
  formatTemp,
  formatTotalHours,
} from "./utils/format";

type TabId = "overview" | "backup";
type GasFilter = "all" | "nitrox" | "air";
type SortField = "date" | "depth" | "duration" | "temp";

export function App() {
  const [data, setData] = useState<DivesListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [selectedDive, setSelectedDive] = useState<ParsedDive | null>(null);
  const [loadingDive, setLoadingDive] = useState(false);

  const [units, setUnits] = useState<UnitSystem>("metric");
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  // Filters
  const [search, setSearch] = useState("");
  const [gasFilter, setGasFilter] = useState<GasFilter>("all");
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [selectedSite, setSelectedSite] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortField>("date");

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [theme]);

  const fetchDives = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/dives");
      if (!res.ok) throw new Error(`Failed to load dives (${res.status})`);
      const json = (await res.json()) as DivesListResponse;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dive log");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDives();
  }, [fetchDives]);

  const openDive = useCallback(async (duid: string) => {
    setLoadingDive(true);
    try {
      const res = await fetch(`/api/dives/${encodeURIComponent(duid)}`);
      if (!res.ok) throw new Error(`Could not load dive ${duid}`);
      const parsed = (await res.json()) as ParsedDive;
      setSelectedDive(parsed);
      setActiveTab("overview");
      window.scrollTo({ top: 0, behavior: "instant" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dive details");
    } finally {
      setLoadingDive(false);
    }
  }, []);

  const filteredDives = useMemo<DiveSummary[]>(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const list = data.dives.filter((d) => {
      if (gasFilter === "nitrox" && !d.isNitrox) return false;
      if (gasFilter === "air" && d.isNitrox) return false;
      if (yearFilter !== "all" && !d.diveDateTime.startsWith(yearFilter)) return false;
      if (selectedSite && d.locationName !== selectedSite) return false;
      if (q) {
        const hay = `${d.locationName} ${d.country} ${d.title} ${d.memoSnippet} ${d.gearName} ${d.computerModel} ${d.diveDateTime}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case "depth":
          return b.maxDepthM - a.maxDepthM;
        case "duration":
          return b.durationSec - a.durationSec;
        case "temp":
          return (a.minTempC ?? 99) - (b.minTempC ?? 99);
        case "date":
        default:
          return b.diveDateTime.localeCompare(a.diveDateTime);
      }
    });
  }, [data, search, gasFilter, yearFilter, selectedSite, sortBy]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/90 bg-white/90 dark:bg-slate-950/90 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => {
              setSelectedDive(null);
              setActiveTab("overview");
            }}
            className="flex items-center gap-2.5 text-left shrink-0"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white shadow-sm">
              <Waves className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                DiverLog+ Visualizer
              </div>
              <div className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                Self-Hosted Dive Log &amp; Incremental Sync
              </div>
            </div>
          </button>

          <nav className="order-3 sm:order-2 w-full sm:w-auto flex items-center justify-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setSelectedDive(null);
                setActiveTab("overview");
              }}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                activeTab === "overview"
                  ? "bg-white dark:bg-slate-800 text-cyan-600 dark:text-cyan-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <List className="w-3.5 h-3.5" /> Logbook
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedDive(null);
                setActiveTab("backup");
              }}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                activeTab === "backup"
                  ? "bg-white dark:bg-slate-800 text-cyan-600 dark:text-cyan-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <HardDriveDownload className="w-3.5 h-3.5" /> Backup &amp; Sync
            </button>
          </nav>

          <div className="order-2 sm:order-3 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setUnits((u) => (u === "metric" ? "imperial" : "metric"))}
              data-testid="unit-toggle"
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500 transition whitespace-nowrap"
              title="Toggle Metric / Imperial units"
            >
              <span className="sm:hidden">{units === "metric" ? "Metric" : "Imperial"}</span>
              <span className="hidden sm:inline">
                {units === "metric" ? "Metric (m/°C/bar)" : "Imperial (ft/°F/psi)"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              data-testid="theme-toggle"
              aria-label="Toggle color theme"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-cyan-500 transition"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {error && (
          <div className="mb-4 rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="py-20 text-center text-sm text-slate-500">Loading dive logs…</div>
        ) : loadingDive ? (
          <div className="py-20 text-center text-sm text-slate-500">Loading dive telemetry…</div>
        ) : selectedDive ? (
          <DiveDetailView dive={selectedDive} units={units} onBack={() => setSelectedDive(null)} />
        ) : activeTab === "backup" ? (
          <BackupSyncView dives={data?.dives ?? []} onStoreChanged={() => void fetchDives()} />
        ) : (
          <div className="space-y-6" data-testid="overview-dashboard">
            {/* Career KPI Cards */}
            {data && (
              <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <KpiCard
                  icon={<Activity className="w-4 h-4 text-cyan-500" />}
                  label="Total Dives"
                  value={String(data.stats.totalDives)}
                  sub={`${data.stats.nitroxDives} Nitrox · ${data.stats.airDives} Air`}
                />
                <KpiCard
                  icon={<Timer className="w-4 h-4 text-sky-500" />}
                  label="Underwater Time"
                  value={formatTotalHours(data.stats.totalDurationSec)}
                  sub={`Avg ${data.stats.avgDurationMin} min/dive`}
                />
                <KpiCard
                  icon={<Waves className="w-4 h-4 text-blue-500" />}
                  label="Deepest Dive"
                  value={formatDepth(data.stats.deepestDiveM, units)}
                  sub={`Avg max ${formatDepth(data.stats.avgMaxDepthM, units)}`}
                />
                <KpiCard
                  icon={<Thermometer className="w-4 h-4 text-rose-500" />}
                  label="Water Temp Range"
                  value={
                    data.stats.minTempC !== null
                      ? `${formatTemp(data.stats.minTempC, units)}`
                      : "—"
                  }
                  sub={
                    data.stats.maxTempC !== null ? `Up to ${formatTemp(data.stats.maxTempC, units)}` : "No temp data"
                  }
                />
                <KpiCard
                  icon={<Wind className="w-4 h-4 text-emerald-500" />}
                  label="Avg Surface Rate"
                  value={formatSac(data.stats.avgSacBarPerMin, units)}
                  sub="Surface-equivalent"
                />
                <KpiCard
                  icon={<Compass className="w-4 h-4 text-amber-500" />}
                  label="Dive Sites"
                  value={String(data.stats.uniqueSites)}
                  sub={`${data.stats.uniqueCountries} region${data.stats.uniqueCountries === 1 ? "" : "s"}`}
                />
              </section>
            )}

            {/* Charts Row */}
            {data && data.dives.length > 0 && (
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <DiveSitesMap
                  dives={data.dives}
                  units={units}
                  selectedSite={selectedSite}
                  onSelectSite={setSelectedSite}
                />
                <DepthTimelineChart dives={filteredDives} units={units} onSelectDive={(duid) => void openDive(duid)} />
              </section>
            )}

            {/* Filter & Search Bar */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search dive sites, notes, gear, computer…"
                    data-testid="dive-search-input"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    aria-label="Filter by gas mix"
                    value={gasFilter}
                    onChange={(e) => setGasFilter(e.target.value as GasFilter)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="all">All Gases</option>
                    <option value="nitrox">Nitrox Only</option>
                    <option value="air">Air Only</option>
                  </select>

                  <select
                    aria-label="Filter by year"
                    value={yearFilter}
                    onChange={(e) => setYearFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="all">All Years</option>
                    {(data?.stats.years ?? []).map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Sort dives"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortField)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="date">Newest First</option>
                    <option value="depth">Deepest First</option>
                    <option value="duration">Longest First</option>
                    <option value="temp">Coldest First</option>
                  </select>
                </div>
              </div>

              {/* Dive Log Table */}
              {filteredDives.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No dives match your filters. Try clearing search or import dives in the Backup &amp; Sync tab.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse" data-testid="dive-log-table">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 pr-3">Date</th>
                        <th className="py-2.5 px-3">Dive Site</th>
                        <th className="py-2.5 px-3">Max Depth</th>
                        <th className="py-2.5 px-3">Duration</th>
                        <th className="py-2.5 px-3">Temp</th>
                        <th className="py-2.5 px-3">Gas</th>
                        <th className="py-2.5 px-3">Pressure</th>
                        <th className="py-2.5 pl-3 text-right">SAC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {filteredDives.map((dive) => (
                        <tr
                          key={dive.duid}
                          onClick={() => void openDive(dive.duid)}
                          data-testid={`dive-row-${dive.duid}`}
                          className="cursor-pointer hover:bg-cyan-50/70 dark:hover:bg-slate-800/60 transition"
                        >
                          <td className="py-3 pr-3 whitespace-nowrap font-mono text-slate-600 dark:text-slate-300">
                            {formatShortDate(dive.diveDateTime)}
                            <span className="block text-[10px] text-slate-400">
                              {dive.diveDateTime.slice(11, 16)}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                              <span>{dive.locationName}</span>
                            </div>
                            {dive.memoSnippet && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-xs mt-0.5">
                                {dive.memoSnippet}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono font-semibold text-cyan-600 dark:text-cyan-400">
                            {formatDepth(dive.maxDepthM, units)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono text-slate-700 dark:text-slate-200">
                            {formatDurationMin(dive.durationSec)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono text-slate-700 dark:text-slate-200">
                            {formatTemp(dive.minTempC, units)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                dive.isNitrox
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                              }`}
                            >
                              {dive.isNitrox ? `EAN${dive.o2Percent}` : "Air"}
                            </span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono text-slate-600 dark:text-slate-300">
                            {dive.startPressureBar !== null && dive.endPressureBar !== null
                              ? `${formatPressure(dive.startPressureBar, units)} → ${formatPressure(dive.endPressureBar, units)}`
                              : "—"}
                          </td>
                          <td className="py-3 pl-3 whitespace-nowrap font-mono text-right text-slate-600 dark:text-slate-300">
                            {formatSac(dive.sacBarPerMin, units)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
        {icon} {label}
      </div>
      <div className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">{value}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{sub}</div>
    </div>
  );
}
