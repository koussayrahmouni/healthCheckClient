// app/page.tsx
"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Cpu,
  HardDrive,
  MemoryStick,
  AlertCircle,
  CheckCircle2,
  Monitor,
  Activity,
  LayoutGrid,
  Loader2,
  XCircle,
  PauseCircle,
  Clock,
  Ban,
  SkipForward,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

const TIMEFRAMES = [
  { label: "1h", value: 3600 },
  { label: "6h", value: 21600 },
  { label: "12h", value: 43200 },
  { label: "24h", value: 86400 },
  { label: "3d", value: 259200 },
  { label: "7d", value: 604800 },
];

// ─── Session state config (mirrors sessions/page.tsx) ────────────────────────
const STATE_CONFIG: Record<string, { label: string; color: string; icon: React.FC<any>; priority: number }> = {
  INCIDENTE:            { label: "Incident",        color: "#ef4444", icon: XCircle,      priority: 0 },
  HORAIRE_DEPASSE:      { label: "Dépassé",         color: "#f97316", icon: AlertCircle,  priority: 1 },
  EXECUTION_EN_COURS:   { label: "En cours",        color: "#10b981", icon: Loader2,      priority: 2 },
  EXECUTING:            { label: "Executing",       color: "#10b981", icon: Loader2,      priority: 2 },
  ATTENTE_EXECUTION:    { label: "Attente exec.",   color: "#6366f1", icon: PauseCircle,  priority: 3 },
  "ATTENTE LANCEMENT":  { label: "Att. lancement",  color: "#8b5cf6", icon: PauseCircle,  priority: 3 },
  "LAUNCH WAIT":        { label: "Launch wait",     color: "#8b5cf6", icon: PauseCircle,  priority: 3 },
  ATTENTE_EVENEMENT:    { label: "Att. événement",  color: "#0ea5e9", icon: Clock,        priority: 4 },
  REFUSE_AU_PILOTAGE:   { label: "Refusé",          color: "#f59e0b", icon: Ban,          priority: 5 },
  DESACTIVE:            { label: "Désactivé",       color: "#6b7280", icon: SkipForward,  priority: 6 },
  TERMINE:              { label: "Terminé",         color: "#374151", icon: CheckCircle2, priority: 7 },
};
const DEFAULT_STATE = { label: "Inconnu", color: "#9ca3af", icon: Activity, priority: 99 };

// ─── Types ────────────────────────────────────────────────────────────────────

type Host = {
  hostid: string;
  name: string;
  available: string;
  description?: string;
  groups: { groupid: string; name: string }[];
};

type Item = {
  itemid: string;
  name: string;
  key_: string;
  lastvalue: string;
  units?: string;
  value_type: string;
};

type Problem = {
  eventid: string;
  name: string;
  severity: string;
  clock: string;
};

type Client = {
  name: string;
  hosts: Host[];
};

type Job = {
  id: string;
  session: string | null;
  uproc: string;
  state: string;
  start: string;
  startAt: string;
  end: string;
  endAt: string;
  nom: string;
  label: string;
};

type SessionGroup = {
  sessionId: string;
  label: string;
  dominantState: string;
  jobCount: number;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function dominantState(jobs: Job[]): string {
  const priority = (s: string) => STATE_CONFIG[s]?.priority ?? 99;
  return jobs.reduce(
    (best, job) => (priority(job.state) < priority(best) ? job.state : best),
    jobs[0]?.state ?? "TERMINE"
  );
}

function SessionStateDot({ state }: { state: string }) {
  const cfg = STATE_CONFIG[state] ?? DEFAULT_STATE;
  const Icon = cfg.icon;
  const isSpinning = state === "EXECUTION_EN_COURS" || state === "EXECUTING";
  return (
    <Icon
      className={`w-3 h-3 flex-shrink-0 ${isSpinning ? "animate-spin" : ""}`}
      style={{ color: cfg.color }}
    />
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function ZabbixDashboard() {
  const router = useRouter();

  // Zabbix state
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [selectedHost, setSelectedHost] = useState<Host | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [cpuHistory, setCpuHistory] = useState<any[]>([]);
  const [ramHistory, setRamHistory] = useState<any[]>([]);
  const [diskHistory, setDiskHistory] = useState<any[]>([]);
  const [loadingHosts, setLoadingHosts] = useState(true);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [timeframe, setTimeframe] = useState(86400);

  // Sessions sidebar state
  const [sessions, setSessions] = useState<SessionGroup[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // ─── Zabbix API ─────────────────────────────────────────────────────────────

  const fetchZabbix = async (method: string, params: any = {}) => {
    try {
      const res = await fetch("/api/zabbix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method, params }),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = JSON.parse(text);
      if (json.error) throw new Error(json.error);
      return json.result;
    } catch (err: any) {
      console.error("❌ fetchZabbix failed:", err.message);
      alert(`Zabbix error:\n${err.message}`);
      throw err;
    }
  };

  const groupHostsByClient = (hosts: Host[]): Client[] => {
    const clientMap = new Map<string, Host[]>();
    hosts.forEach((host) => {
      let clientName = "Other";
      const clientGroup = host.groups.find(
        (g) =>
          g.name.includes("/") &&
          (g.name.startsWith("HRA/") || g.name.startsWith("PLE/"))
      );
      if (clientGroup) {
        const parts = clientGroup.name.split("/");
        if (parts.length > 1) clientName = parts[1];
      } else if (host.name.includes(" ")) {
        const firstWord = host.name.split(" ")[0];
        if (firstWord.length > 2 && firstWord === firstWord.toUpperCase())
          clientName = firstWord;
      }
      if (!clientMap.has(clientName)) clientMap.set(clientName, []);
      clientMap.get(clientName)!.push(host);
    });
    return Array.from(clientMap.entries())
      .map(([name, h]) => ({
        name,
        hosts: h.sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };

  useEffect(() => {
    const loadHosts = async () => {
      try {
        const data = await fetchZabbix("host.get", {
          output: ["hostid", "name", "available", "description"],
          selectGroups: ["groupid", "name"],
          sortfield: "name",
          filter: { status: "0" },
        });
        setClients(groupHostsByClient(data));
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingHosts(false);
      }
    };
    loadHosts();
  }, []);

  // ─── Sessions loader (fires when client changes) ─────────────────────────────

  useEffect(() => {
    if (!selectedClient) {
      setSessions([]);
      return;
    }
    const loadSessions = async () => {
      setLoadingSessions(true);
      setSessions([]);
      try {
const res = await fetch("/api/sessions");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const jobs: Job[] = await res.json();

        // Filter by client name (nom field) and group by session
        const clientJobs = jobs.filter(
          (j) =>
            j.nom?.toLowerCase() === selectedClient.name.toLowerCase() &&
            j.session
        );
        const sessMap = new Map<string, Job[]>();
        for (const job of clientJobs) {
          if (!sessMap.has(job.session!)) sessMap.set(job.session!, []);
          sessMap.get(job.session!)!.push(job);
        }

        const built: SessionGroup[] = Array.from(sessMap.entries())
          .map(([sessionId, sjobs]) => ({
            sessionId,
            label: sjobs[0]?.label || sessionId,
            dominantState: dominantState(sjobs),
            jobCount: sjobs.length,
          }))
          .sort(
            (a, b) =>
              (STATE_CONFIG[a.dominantState]?.priority ?? 99) -
              (STATE_CONFIG[b.dominantState]?.priority ?? 99)
          );

        setSessions(built);
      } catch (err: any) {
        console.error("Failed to load sessions:", err.message);
        // Non-blocking: sessions panel just stays empty
      } finally {
        setLoadingSessions(false);
      }
    };
    loadSessions();
  }, [selectedClient?.name]);

  // ─── Host details ────────────────────────────────────────────────────────────

  const selectHost = async (host: Host) => {
    setSelectedHost(host);
    setLoadingDetails(true);
    try {
      const itemsData: Item[] = await fetchZabbix("item.get", {
        output: ["itemid", "name", "key_", "lastvalue", "units", "value_type"],
        hostids: [host.hostid],
        filter: { status: "0" },
      });
      setItems(itemsData);
      const problemsData: Problem[] = await fetchZabbix("problem.get", {
        output: ["eventid", "name", "severity", "clock"],
        hostids: [host.hostid],
        sortfield: "eventid",
        sortorder: "DESC",
      });
      setProblems(
        problemsData.sort((a, b) => parseInt(b.clock) - parseInt(a.clock))
      );
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetails(false);
    }
  };

  // ─── Metrics history ─────────────────────────────────────────────────────────

  useEffect(() => {
    const loadMetricsHistory = async () => {
      if (!selectedHost || items.length === 0) {
        setCpuHistory([]);
        setRamHistory([]);
        setDiskHistory([]);
        return;
      }
      setLoadingHistory(true);
      try {
        const getHistory = async (keywords: string[]) => {
          let item = items.find(
            (i) =>
              (i.value_type === "0" || i.value_type === "3") &&
              (i.name.toLowerCase().includes("utilization") ||
                i.key_.toLowerCase().includes("pused") ||
                i.key_.toLowerCase().includes("util")) &&
              (keywords.some((k) => i.name.toLowerCase().includes(k)) ||
                keywords.some((k) => i.key_.toLowerCase().includes(k)))
          );
          let isInverted = false;
          if (!item) {
            item = items.find(
              (i) =>
                (i.value_type === "0" || i.value_type === "3") &&
                (i.name.toLowerCase().includes("available") ||
                  i.key_.toLowerCase().includes("pavailable") ||
                  i.key_.toLowerCase().includes("free")) &&
                (i.units === "%" || i.name.toLowerCase().includes("%")) &&
                (keywords.some((k) => i.name.toLowerCase().includes(k)) ||
                  keywords.some((k) => i.key_.toLowerCase().includes(k)))
            );
            if (item) isInverted = true;
          }
          if (!item) {
            item = items.find(
              (i) =>
                (i.value_type === "0" || i.value_type === "3") &&
                (keywords.some((k) => i.name.toLowerCase().includes(k)) ||
                  keywords.some((k) => i.key_.toLowerCase().includes(k)))
            );
          }
          if (!item) return [];
          const now = Math.floor(Date.now() / 1000);
          const history = await fetchZabbix("history.get", {
            itemids: [item.itemid],
            history: parseInt(item.value_type),
            time_from: now - timeframe,
            time_till: now,
            output: ["clock", "value"],
            sortfield: "clock",
            sortorder: "ASC",
            limit: timeframe > 86400 ? 1000 : 500,
          });
          return history.map((h: any) => {
            let val = parseFloat(h.value);
            if (isInverted) val = 100 - val;
            return {
              time: new Date(parseInt(h.clock) * 1000).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              }),
              value: val,
            };
          });
        };
        const [cpuData, ramData, diskData] = await Promise.all([
          getHistory(["cpu", "processor", "load"]),
          getHistory(["memory", "ram", "available", "utilization"]),
          getHistory(["disk", "vfs.fs", "space", "storage", "/"]),
        ]);
        setCpuHistory(cpuData);
        setRamHistory(ramData);
        setDiskHistory(diskData);
      } catch (err) {
        console.error("Failed to load metrics history:", err);
      } finally {
        setLoadingHistory(false);
      }
    };
    loadMetricsHistory();
  }, [selectedHost?.hostid, timeframe, items]);

  // ─── Metric helpers ───────────────────────────────────────────────────────────

  const getMetric = (keywords: string[]) =>
    items.find(
      (i) =>
        (i.value_type === "0" || i.value_type === "3") &&
        (i.name.toLowerCase().includes("utilization") ||
          i.key_.toLowerCase().includes("pused") ||
          i.key_.toLowerCase().includes("util")) &&
        (keywords.some((k) => i.name.toLowerCase().includes(k)) ||
          keywords.some((k) => i.key_.toLowerCase().includes(k)))
    ) ||
    items.find(
      (i) =>
        (i.value_type === "0" || i.value_type === "3") &&
        (keywords.some((k) => i.name.toLowerCase().includes(k)) ||
          keywords.some((k) => i.key_.toLowerCase().includes(k)))
    );

  const cpuMetric    = getMetric(["cpu", "processor", "load"]);
  const memoryMetric = getMetric(["memory", "ram"]);
  const diskMetric   = getMetric(["disk", "vfs.fs", "space", "storage", "/"]);

  // ─── Timeframe selector ───────────────────────────────────────────────────────

  const timeframeSelector = (
    <div className="flex bg-gray-950 p-1 rounded-2xl gap-1 shadow-inner border border-gray-800">
      {TIMEFRAMES.map((tf) => (
        <button
          key={tf.value}
          onClick={() => setTimeframe(tf.value)}
          className={`px-4 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
            timeframe === tf.value
              ? "bg-emerald-400 text-black shadow-lg shadow-emerald-400/20"
              : "text-gray-500 hover:text-white hover:bg-gray-800"
          }`}
        >
          {tf.label}
        </button>
      ))}
    </div>
  );

  // ─── Chart renderer ───────────────────────────────────────────────────────────

  const renderChart = (data: any[], color: string) => {
    if (loadingHistory) {
      return (
        <div className="h-[300px] flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <Activity className="w-10 h-10 text-emerald-400 animate-pulse" />
            <p className="text-gray-600 uppercase tracking-widest text-[9px] font-black">
              Syncing...
            </p>
          </div>
        </div>
      );
    }
    if (data.length === 0) {
      return (
        <div className="h-[300px] flex items-center justify-center bg-gray-950/30 rounded-2xl border border-dashed border-gray-800">
          <p className="text-gray-600 text-xs font-mono uppercase tracking-widest">
            No available data
          </p>
        </div>
      );
    }
    return (
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={data}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#1f2937"
            vertical={false}
          />
          <XAxis
            dataKey="time"
            stroke="#374151"
            fontSize={9}
            tickLine={false}
            axisLine={false}
            dy={10}
            fontFamily="monospace"
          />
          <YAxis
            stroke="#374151"
            fontSize={9}
            tickLine={false}
            axisLine={false}
            dx={-10}
            fontFamily="monospace"
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#030712",
              border: "1px solid #1f2937",
              borderRadius: "16px",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.5)",
              fontSize: "11px",
              padding: "12px",
              fontFamily: "monospace",
            }}
            itemStyle={{ color, fontWeight: "900" }}
            labelStyle={{ color: "#9ca3af", marginBottom: "4px" }}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={4}
            dot={false}
            activeDot={{ r: 6, fill: color, stroke: "#fff", strokeWidth: 2 }}
          />
        </LineChart>
      </ResponsiveContainer>
    );
  };

  // ─── Render ───────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">
      <div className="max-w-screen-2xl mx-auto p-8">

        {/* Header */}
        <div className="flex items-center justify-between mb-10">
          <div className="flex items-center gap-3">
            <Monitor className="w-10 h-10 text-emerald-400" />
            <h1 className="text-4xl font-bold tracking-tight">
              Services Dashboard
            </h1>
          </div>
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.push("/sessions")}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all bg-gray-800 hover:bg-emerald-900/40 hover:text-emerald-400 hover:ring-1 hover:ring-emerald-500/50 text-gray-400"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Sessions Monitor
            </button>
            <div className="text-sm text-gray-400">
              Connected to Sopra HR Zabbix • Live data
            </div>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-8">

          {/* ── LEFT SIDEBAR: 3 columns ── */}
          <div className="col-span-5 flex gap-3 h-[calc(100vh-200px)]">

            {/* Column 1 — Clients */}
            <div className="w-44 flex-shrink-0 bg-gray-900 rounded-3xl p-5 overflow-hidden flex flex-col">
              <div className="flex items-center gap-2 mb-4">
                <Monitor className="w-4 h-4 text-emerald-400" />
                <h2 className="font-semibold text-sm">Clients</h2>
              </div>
              {loadingHosts ? (
                <div className="flex-1 flex items-center justify-center">
                  <Activity className="w-6 h-6 text-gray-700 animate-spin" />
                </div>
              ) : (
                <div className="space-y-0.5 overflow-y-auto flex-1 pr-1 custom-scrollbar">
                  {clients.map((client) => (
                    <button
                      key={client.name}
                      onClick={() => {
                        setSelectedClient(client);
                        setSelectedHost(null);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl transition-all flex items-center justify-between hover:bg-gray-800 ${
                        selectedClient?.name === client.name
                          ? "bg-emerald-900/40 text-emerald-400 ring-1 ring-emerald-500/50"
                          : "text-gray-300"
                      }`}
                    >
                      <span className="font-medium text-xs truncate">
                        {client.name}
                      </span>
                      <span className="text-[9px] bg-gray-800 px-1.5 py-0.5 rounded-full text-gray-500 font-mono flex-shrink-0 ml-1">
                        {client.hosts.length}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Column 2 — Services */}
            <div className="flex-1 bg-gray-900 rounded-3xl p-5 overflow-hidden flex flex-col min-w-0">
              <div className="flex items-center gap-2 mb-4">
                <Activity className="w-4 h-4 text-sky-400" />
                <h2 className="font-semibold text-sm">Services</h2>
              </div>
              {!selectedClient ? (
                <div className="flex-1 flex items-center justify-center">
                  <p className="text-xs text-gray-600 italic text-center">
                    Select a client
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5 overflow-y-auto flex-1 pr-1 custom-scrollbar">
                  {selectedClient.hosts.map((host) => (
                    <button
                      key={host.hostid}
                      onClick={() => selectHost(host)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl transition-all flex items-center justify-between hover:bg-gray-800 ${
                        selectedHost?.hostid === host.hostid
                          ? "bg-sky-900/40 text-sky-400 ring-1 ring-sky-500/50"
                          : "text-gray-300"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-xs truncate">
                          {host.name}
                        </div>
                        {host.description && (
                          <div className="text-[9px] text-gray-500 truncate mt-0.5">
                            {host.description}
                          </div>
                        )}
                      </div>
                      <div
                        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ml-2 ${
                          host.available === "1"
                            ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.5)]"
                            : "bg-red-400 shadow-[0_0_6px_rgba(248,113,113,0.5)]"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Column 3 — Sessions */}
            <div className="flex-1 bg-gray-900 rounded-3xl p-5 overflow-hidden flex flex-col min-w-0">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <LayoutGrid className="w-4 h-4 text-violet-400" />
                  <h2 className="font-semibold text-sm">Sessions</h2>
                </div>
                {selectedClient && sessions.length > 0 && (
                  <button
                    onClick={() =>
                      router.push(
                        `/sessions?client=${encodeURIComponent(selectedClient.name)}`
                      )
                    }
                    className="text-[9px] font-black uppercase tracking-widest text-gray-600 hover:text-violet-400 transition-colors"
                  >
                    All →
                  </button>
                )}
              </div>

              {!selectedClient ? (
                <div className="flex-1 flex items-center justify-center">
                  <p className="text-xs text-gray-600 italic text-center">
                    Select a client
                  </p>
                </div>
              ) : loadingSessions ? (
                <div className="flex-1 flex items-center justify-center">
                  <Activity className="w-5 h-5 text-gray-700 animate-spin" />
                </div>
              ) : sessions.length === 0 ? (
                <div className="flex-1 flex items-center justify-center">
                  <p className="text-xs text-gray-600 italic text-center">
                    No sessions found
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5 overflow-y-auto flex-1 pr-1 custom-scrollbar">
                  {sessions.map((session) => {
                    const cfg =
                      STATE_CONFIG[session.dominantState] ?? DEFAULT_STATE;
                    return (
                      <button
                        key={session.sessionId}
                        onClick={() =>
                          router.push(
                            `/sessions?client=${encodeURIComponent(
                              selectedClient.name
                            )}`
                          )
                        }
                        className="w-full text-left px-3 py-2.5 rounded-xl transition-all hover:bg-gray-800 group"
                      >
                        <div className="flex items-start gap-2">
                          <SessionStateDot state={session.dominantState} />
                          <div className="min-w-0 flex-1">
                            <div className="text-[10px] font-mono text-gray-500 truncate">
                              {session.sessionId}
                            </div>
                            <div className="text-xs text-gray-300 group-hover:text-white transition-colors truncate mt-0.5 font-medium">
                              {session.label || "—"}
                            </div>
                          </div>
                          <span
                            className="text-[9px] font-mono flex-shrink-0 mt-0.5"
                            style={{ color: cfg.color }}
                          >
                            {session.jobCount}j
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* ── MAIN CONTENT ── */}
          <div className="col-span-7">
            {!selectedHost ? (
              <div className="h-full min-h-[600px] flex items-center justify-center border border-dashed border-gray-800 rounded-3xl bg-gray-900/20">
                <div className="text-center p-12">
                  <Monitor className="w-20 h-20 mx-auto text-gray-800 mb-6" />
                  <p className="text-xl font-light text-gray-500 max-w-sm mx-auto">
                    Select a client and service to view metrics
                  </p>
                  {selectedClient && (
                    <button
                      onClick={() =>
                        router.push(
                          `/sessions?client=${encodeURIComponent(
                            selectedClient.name
                          )}`
                        )
                      }
                      className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all bg-gray-800 hover:bg-emerald-900/40 hover:text-emerald-400 hover:ring-1 hover:ring-emerald-500/50 text-gray-400"
                    >
                      <LayoutGrid className="w-4 h-4" />
                      View {selectedClient.name} Sessions →
                    </button>
                  )}
                </div>
              </div>
            ) : loadingDetails ? (
              <div className="h-[600px] flex items-center justify-center bg-gray-900 rounded-3xl">
                <div className="flex flex-col items-center gap-4">
                  <Activity className="w-12 h-12 text-emerald-400 animate-spin" />
                  <p className="text-emerald-400 font-bold uppercase tracking-widest text-xs">
                    Fetching Data...
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-8 animate-in fade-in duration-500">

                {/* Host header */}
                <div className="flex items-center justify-between bg-gray-900 p-8 rounded-3xl shadow-2xl shadow-black/20 border border-gray-800">
                  <div>
                    <div className="text-emerald-400 text-xs font-black uppercase tracking-[0.2em] mb-2">
                      {selectedClient?.name}
                    </div>
                    <h2 className="text-4xl font-black tracking-tight">
                      {selectedHost.name}
                    </h2>
                    <div className="flex items-center gap-4 mt-4 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-2 px-5 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider shadow-lg ${
                          selectedHost.available === "1"
                            ? "bg-emerald-400 text-black shadow-emerald-400/20"
                            : "bg-red-500 text-white shadow-red-500/20"
                        }`}
                      >
                        {selectedHost.available === "1" ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> System Online
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-3 h-3" /> Connection Loss
                          </>
                        )}
                      </span>
                      <button
                        onClick={() =>
                          router.push(`/metrics/${selectedHost.hostid}`)
                        }
                        className="inline-flex items-center gap-2 px-5 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all bg-gray-800 hover:bg-sky-900/40 hover:text-sky-400 hover:ring-1 hover:ring-sky-500/50 text-gray-400"
                      >
                        <Activity className="w-3 h-3" />
                        View Service Metrics →
                      </button>
                      <button
                        onClick={() =>
                          router.push(
                            `/sessions?client=${encodeURIComponent(
                              selectedClient!.name
                            )}`
                          )
                        }
                        className="inline-flex items-center gap-2 px-5 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all bg-gray-800 hover:bg-violet-900/40 hover:text-violet-400 hover:ring-1 hover:ring-violet-500/50 text-gray-400"
                      >
                        <LayoutGrid className="w-3 h-3" />
                        View All Sessions →
                      </button>
                      {selectedHost.description && (
                        <span className="text-gray-500 text-xs font-medium">
                          {selectedHost.description}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Metrics cards */}
                <div className="grid grid-cols-3 gap-6">
                  <div className="bg-gray-900 rounded-3xl p-8 border border-gray-800 relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-20 transition-opacity">
                      <Cpu className="w-16 h-16" />
                    </div>
                    <div className="flex items-center gap-3 text-emerald-400 mb-6 font-black tracking-widest text-[10px] uppercase">
                      <Cpu className="w-4 h-4" />
                      <span>CPU Utilization</span>
                    </div>
                    {cpuMetric ? (
                      <div className="text-6xl font-mono font-black tracking-tighter relative z-10">
                        {parseFloat(cpuMetric.lastvalue).toFixed(1)}
                        <span className="text-xl text-gray-500 ml-1 font-bold uppercase tracking-normal">
                          {cpuMetric.units || "%"}
                        </span>
                      </div>
                    ) : (
                      <p className="text-gray-600 text-sm italic">
                        Metric Unavailable
                      </p>
                    )}
                  </div>

                  <div className="bg-gray-900 rounded-3xl p-8 border border-gray-800 relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-20 transition-opacity">
                      <MemoryStick className="w-16 h-16" />
                    </div>
                    <div className="flex items-center gap-3 text-sky-400 mb-6 font-black tracking-widest text-[10px] uppercase">
                      <MemoryStick className="w-4 h-4" />
                      <span>RAM Allocation</span>
                    </div>
                    {memoryMetric ? (
                      <div className="text-6xl font-mono font-black tracking-tighter relative z-10">
                        {parseFloat(memoryMetric.lastvalue).toFixed(1)}
                        <span className="text-xl text-gray-500 ml-1 font-bold uppercase tracking-normal">
                          {memoryMetric.units || "%"}
                        </span>
                      </div>
                    ) : (
                      <p className="text-gray-600 text-sm italic">
                        Metric Unavailable
                      </p>
                    )}
                  </div>

                  <div className="bg-gray-900 rounded-3xl p-8 border border-gray-800 relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-20 transition-opacity">
                      <HardDrive className="w-16 h-16" />
                    </div>
                    <div className="flex items-center gap-3 text-amber-400 mb-6 font-black tracking-widest text-[10px] uppercase">
                      <HardDrive className="w-4 h-4" />
                      <span>Disk Usage</span>
                    </div>
                    {diskMetric ? (
                      <div className="text-6xl font-mono font-black tracking-tighter relative z-10">
                        {parseFloat(diskMetric.lastvalue).toFixed(1)}
                        <span className="text-xl text-gray-500 ml-1 font-bold uppercase tracking-normal">
                          {diskMetric.units || "%"}
                        </span>
                      </div>
                    ) : (
                      <p className="text-gray-600 text-sm italic">
                        Metric Unavailable
                      </p>
                    )}
                  </div>
                </div>

                {/* Metrics Charts */}
                <div className="grid grid-cols-1 gap-8">
                  {[
                    {
                      title: "CPU Utilization Trend",
                      icon: <Cpu className="w-5 h-5 text-emerald-400" />,
                      data: cpuHistory,
                      color: "#10b981",
                    },
                    {
                      title: "RAM Allocation Trend",
                      icon: <MemoryStick className="w-5 h-5 text-sky-400" />,
                      data: ramHistory,
                      color: "#0ea5e9",
                    },
                    {
                      title: "Disk Usage Trend",
                      icon: <HardDrive className="w-5 h-5 text-amber-500" />,
                      data: diskHistory,
                      color: "#f59e0b",
                    },
                  ].map(({ title, icon, data, color }) => (
                    <div
                      key={title}
                      className="bg-gray-900 rounded-3xl p-8 shadow-xl shadow-black/10 border border-gray-800"
                    >
                      <div className="flex items-center justify-between mb-10">
                        <h3 className="font-black text-xs uppercase tracking-[0.2em] flex items-center gap-3">
                          {icon}
                          {title}
                        </h3>
                        {timeframeSelector}
                      </div>
                      {renderChart(data, color)}
                    </div>
                  ))}
                </div>

                {/* Incidents */}
                <div className="bg-gray-900 rounded-3xl p-8 shadow-xl shadow-black/10 border border-gray-800">
                  <h3 className="font-black text-xs uppercase tracking-[0.2em] mb-8 flex items-center gap-3">
                    <AlertCircle className="w-5 h-5 text-red-500" />
                    Active Incidents
                  </h3>
                  {problems.length === 0 ? (
                    <div className="py-16 text-center bg-emerald-950/10 rounded-3xl border border-emerald-900/20">
                      <CheckCircle2 className="w-12 h-12 text-emerald-400/30 mx-auto mb-4" />
                      <p className="text-emerald-400 font-black uppercase tracking-[0.1em] text-[10px]">
                        Operational Continuity Confirmed
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-gray-800 text-left">
                            <th className="pb-6 text-[9px] font-black text-gray-600 uppercase tracking-widest pl-4">
                              Timestamp
                            </th>
                            <th className="pb-6 text-[9px] font-black text-gray-600 uppercase tracking-widest">
                              Event Description
                            </th>
                            <th className="pb-6 text-[9px] font-black text-gray-600 uppercase tracking-widest text-right pr-4">
                              Severity
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-800/30">
                          {problems.map((problem) => (
                            <tr
                              key={problem.eventid}
                              className="group transition-colors hover:bg-gray-850/30"
                            >
                              <td className="py-5 text-[10px] text-gray-500 font-mono pl-4">
                                {new Date(
                                  parseInt(problem.clock) * 1000
                                ).toLocaleString("fr-FR", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  year: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </td>
                              <td className="py-5 pr-4">
                                <div className="font-bold text-sm text-gray-200 group-hover:text-emerald-400 transition-colors line-clamp-1">
                                  {problem.name}
                                </div>
                              </td>
                              <td className="py-5 text-right pr-4">
                                <span
                                  className={`px-3 py-1 text-[8px] rounded-full font-black uppercase tracking-tighter shadow-sm ${
                                    parseInt(problem.severity) >= 4
                                      ? "bg-red-500 text-white"
                                      : parseInt(problem.severity) === 3
                                      ? "bg-orange-500 text-black"
                                      : "bg-yellow-400 text-black"
                                  }`}
                                >
                                  {parseInt(problem.severity) >= 5
                                    ? "Critical"
                                    : parseInt(problem.severity) === 4
                                    ? "High"
                                    : parseInt(problem.severity) === 3
                                    ? "Average"
                                    : "Warning"}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #1f2937; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #374151; }
      `}</style>
    </div>
  );
}