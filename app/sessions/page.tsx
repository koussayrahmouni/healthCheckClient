// app/sessions/page.tsx
"use client";

import { useState, useEffect, useMemo, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
    ChevronRight,
    ChevronDown,
    Users,
    Layers,
    Clock,
    CheckCircle2,
    AlertCircle,
    Loader2,
    XCircle,
    PauseCircle,
    SkipForward,
    Ban,
    Activity,
    Filter,
    Search,
    SortAsc,
    SortDesc,
    LayoutGrid,
    ArrowLeft,
    Monitor,
} from "lucide-react";

// ─── Types ───────────────────────────────────────────────────────────────────

type Job = {
    id: string;
    type: string;
    session: string | null;
    uproc: string;
    procno: string | null;
    state: string;
    start: string;
    startAt: string;
    end: string;
    endAt: string;
    node: string;
    nseq: string;
    nom: string;
    sshLogin: string;
    label: string;
    createdAt: string;
    updatedAt: string;
};

type SessionGroup = {
    sessionId: string;
    label: string;
    jobs: Job[];
    dominantState: string;
    maxDuration: number;
    totalDuration: number;
    startDate: string;
};

type ClientGroup = {
    name: string;
    sessions: SessionGroup[];
};

// ─── Constants ────────────────────────────────────────────────────────────────

const STATE_CONFIG: Record<string, { label: string; color: string; bg: string; icon: React.FC<any>; priority: number }> = {
    INCIDENTE: { label: "Incident", color: "#ef4444", bg: "rgba(239,68,68,0.12)", icon: XCircle, priority: 0 },
    HORAIRE_DEPASSE: { label: "Horaire dépassé", color: "#f97316", bg: "rgba(249,115,22,0.12)", icon: AlertCircle, priority: 1 },
    EXECUTION_EN_COURS: { label: "En cours", color: "#10b981", bg: "rgba(16,185,129,0.12)", icon: Loader2, priority: 2 },
    EXECUTING: { label: "Executing", color: "#10b981", bg: "rgba(16,185,129,0.12)", icon: Loader2, priority: 2 },
    ATTENTE_EXECUTION: { label: "Attente exec.", color: "#6366f1", bg: "rgba(99,102,241,0.12)", icon: PauseCircle, priority: 3 },
    "ATTENTE LANCEMENT": { label: "Attente lancement", color: "#8b5cf6", bg: "rgba(139,92,246,0.12)", icon: PauseCircle, priority: 3 },
    "LAUNCH WAIT": { label: "Launch wait", color: "#8b5cf6", bg: "rgba(139,92,246,0.12)", icon: PauseCircle, priority: 3 },
    ATTENTE_EVENEMENT: { label: "Attente événement", color: "#0ea5e9", bg: "rgba(14,165,233,0.12)", icon: Clock, priority: 4 },
    REFUSE_AU_PILOTAGE: { label: "Refusé", color: "#f59e0b", bg: "rgba(245,158,11,0.12)", icon: Ban, priority: 5 },
    DESACTIVE: { label: "Désactivé", color: "#6b7280", bg: "rgba(107,114,128,0.12)", icon: SkipForward, priority: 6 },
    TERMINE: { label: "Terminé", color: "#374151", bg: "rgba(55,65,81,0.08)", icon: CheckCircle2, priority: 7 },
};

const DEFAULT_STATE = { label: "Inconnu", color: "#9ca3af", bg: "rgba(156,163,175,0.08)", icon: Activity, priority: 99 };

// ─── Helpers ─────────────────────────────────────────────────────────────────

function computeDuration(job: Job): number {
    try {
        if (!job.start || !job.end || !job.startAt || !job.endAt) return 0;
        const [ds, ms, ys] = job.start.split("/");
        const [de, me, ye] = job.end.split("/");
        const start = new Date(`20${ys}-${ms}-${ds}T${job.startAt}`);
        const end = new Date(`20${ye}-${me}-${de}T${job.endAt}`);
        const diff = (end.getTime() - start.getTime()) / 60000;
        return diff > 0 ? diff : 0;
    } catch { return 0; }
}

function dominantState(jobs: Job[]): string {
    const priority = (s: string) => (STATE_CONFIG[s]?.priority ?? 99);
    return jobs.reduce((best, job) =>
        priority(job.state) < priority(best) ? job.state : best,
        jobs[0]?.state ?? "TERMINE"
    );
}

function formatDuration(minutes: number): string {
    if (minutes <= 0) return "—";
    if (minutes < 60) return `${Math.round(minutes)}m`;
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StateBadge({ state }: { state: string }) {
    const cfg = STATE_CONFIG[state] ?? DEFAULT_STATE;
    const Icon = cfg.icon;
    const isAnimated = state === "EXECUTION_EN_COURS" || state === "EXECUTING";
    return (
        <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider whitespace-nowrap"
            style={{ color: cfg.color, background: cfg.bg, border: `1px solid ${cfg.color}25` }}
        >
            <Icon className={`w-3 h-3 flex-shrink-0 ${isAnimated ? "animate-spin" : ""}`} />
            {cfg.label}
        </span>
    );
}

function DurationBar({ value, max }: { value: number; max: number }) {
    const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
    if (value <= 0) return <span className="text-gray-700 text-xs font-mono">—</span>;
    return (
        <div className="flex items-center gap-2">
            <div className="w-16 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, background: "linear-gradient(90deg, #10b981, #0ea5e9)" }}
                />
            </div>
            <span className="text-[10px] font-mono text-gray-400">{formatDuration(value)}</span>
        </div>
    );
}

function JobRow({ job, maxDuration }: { job: Job; maxDuration: number }) {
    const duration = computeDuration(job);
    return (
        <tr className="border-t border-gray-800/40 hover:bg-gray-800/20 transition-colors">
            {/* Process ID */}
            <td className="pl-12 pr-4 py-2.5 text-[10px] font-mono text-gray-500">{job.uproc}</td>

            {/* Label */}
            <td className="px-4 py-2.5 text-[11px] text-gray-300">{job.label || "—"}</td>

            {/* Date */}
            <td className="px-4 py-2.5 text-[10px] font-mono text-gray-500 whitespace-nowrap">
                {job.start || "—"}
            </td>

            {/* Description: node · procno · nseq */}
            <td className="px-4 py-2.5 max-w-[180px]">
                <div className="flex flex-col gap-0.5">
                    {job.node && (
                        <span className="text-[10px] font-mono text-sky-400/70 truncate">
                            <span className="text-gray-600">node </span>{job.node}
                        </span>
                    )}
                    {(job.procno || job.nseq) && (
                        <span className="text-[10px] font-mono text-purple-400/70">
                            {job.procno && (
                                <><span className="text-gray-600">proc </span>{job.procno}</>
                            )}
                            {job.procno && job.nseq && (
                                <span className="text-gray-700"> · </span>
                            )}
                            {job.nseq && (
                                <><span className="text-gray-600">seq </span>{job.nseq}</>
                            )}
                        </span>
                    )}
                    {!job.node && !job.procno && !job.nseq && (
                        <span className="text-gray-700 text-[10px]">—</span>
                    )}
                </div>
            </td>

            {/* State */}
            <td className="px-4 py-2.5"><StateBadge state={job.state} /></td>

            {/* Duration */}
            <td className="px-4 py-2.5"><DurationBar value={duration} max={maxDuration} /></td>

            {/* Time range */}
            <td className="px-4 py-2.5 text-[10px] font-mono text-gray-600">
                {job.startAt} → {job.endAt || "…"}
            </td>
        </tr>
    );
}

function SessionRow({ session, globalMaxDuration }: { session: SessionGroup; globalMaxDuration: number }) {
    const [expanded, setExpanded] = useState(false);
    return (
        <>
            <tr
                className="border-t border-gray-800/50 cursor-pointer hover:bg-gray-800/30 transition-all group/sess"
                onClick={() => setExpanded(v => !v)}
            >
                <td className="pl-6 pr-2 py-3.5 w-8">
                    <div className="w-5 h-5 flex items-center justify-center rounded-md text-gray-600 group-hover/sess:text-gray-400 transition-colors">
                        {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </div>
                </td>
                <td className="px-3 py-3.5">
                    <span className="text-[10px] font-mono text-gray-500 bg-gray-800 px-2 py-0.5 rounded">{session.sessionId}</span>
                </td>
                <td className="px-3 py-3.5 max-w-xs">
                    <div className="text-sm font-semibold text-gray-100 truncate">{session.label || "—"}</div>
                    <div className="text-[10px] text-gray-600 mt-0.5">{session.startDate}</div>
                </td>
                {/* Spacers for date + description columns */}
                <td />
                <td />
                <td className="px-3 py-3.5"><StateBadge state={session.dominantState} /></td>
                <td className="px-3 py-3.5"><DurationBar value={session.totalDuration} max={globalMaxDuration} /></td>
                <td className="px-3 py-3.5 text-right pr-6">
                    <span className="text-[10px] bg-gray-800 px-2 py-0.5 rounded-full font-mono text-gray-400">
                        {session.jobs.length} jobs
                    </span>
                </td>
            </tr>
            {expanded && session.jobs.map(job => (
                <JobRow key={job.id} job={job} maxDuration={session.maxDuration} />
            ))}
        </>
    );
}

function ClientSection({
    client, globalMaxDuration, stateFilter, search, sortBy, sortDir, isActive, onSelect,
}: {
    client: ClientGroup;
    globalMaxDuration: number;
    stateFilter: string;
    search: string;
    sortBy: "duration" | "state" | "label";
    sortDir: 1 | -1;
    isActive: boolean;
    onSelect: () => void;
}) {
    const [collapsed, setCollapsed] = useState(!isActive);

    useEffect(() => {
        if (isActive) setCollapsed(false);
    }, [isActive]);

    const filtered = useMemo(() => {
        let sessions = client.sessions;
        if (stateFilter !== "all") sessions = sessions.filter(s => s.dominantState === stateFilter);
        if (search) sessions = sessions.filter(s =>
            s.label.toLowerCase().includes(search.toLowerCase()) ||
            s.sessionId.toLowerCase().includes(search.toLowerCase())
        );
        return [...sessions].sort((a, b) => {
            if (sortBy === "duration") return (b.totalDuration - a.totalDuration) * sortDir;
            if (sortBy === "state") return ((STATE_CONFIG[a.dominantState]?.priority ?? 99) - (STATE_CONFIG[b.dominantState]?.priority ?? 99)) * sortDir;
            return a.label.localeCompare(b.label) * sortDir;
        });
    }, [client.sessions, stateFilter, search, sortBy, sortDir]);

    if (filtered.length === 0) return null;

    const incident = filtered.filter(s => s.dominantState === "INCIDENTE").length;
    const running = filtered.filter(s => ["EXECUTION_EN_COURS", "EXECUTING"].includes(s.dominantState)).length;

    return (
        <div
            id={`client-${client.name}`}
            className={`mb-6 rounded-2xl overflow-hidden border transition-all ${isActive ? "border-emerald-500/40 shadow-lg shadow-emerald-500/5" : "border-gray-800"
                } bg-gray-900/50 backdrop-blur-sm`}
        >
            {/* Client header */}
            <div
                className={`flex items-center justify-between px-6 py-4 cursor-pointer transition-colors ${isActive ? "bg-emerald-900/10 hover:bg-emerald-900/20" : "hover:bg-gray-800/30"
                    }`}
                onClick={() => { onSelect(); setCollapsed(v => !v); }}
            >
                <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${isActive ? "bg-emerald-900/40" : "bg-gray-800"
                        }`}>
                        {collapsed
                            ? <ChevronRight className={`w-4 h-4 ${isActive ? "text-emerald-400" : "text-gray-400"}`} />
                            : <ChevronDown className={`w-4 h-4 ${isActive ? "text-emerald-400" : "text-gray-400"}`} />
                        }
                    </div>
                    <div>
                        <h2 className={`text-base font-black tracking-tight ${isActive ? "text-emerald-400" : "text-white"}`}>
                            {client.name}
                        </h2>
                        <p className="text-[10px] text-gray-500 font-mono">{filtered.length} sessions</p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    {incident > 0 && (
                        <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider text-red-400 bg-red-400/10 border border-red-400/20">
                            <XCircle className="w-3 h-3" /> {incident} incident{incident > 1 ? "s" : ""}
                        </span>
                    )}
                    {running > 0 && (
                        <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider text-emerald-400 bg-emerald-400/10 border border-emerald-400/20">
                            <Loader2 className="w-3 h-3 animate-spin" /> {running} en cours
                        </span>
                    )}
                </div>
            </div>

            {!collapsed && (
                <div className="overflow-x-auto border-t border-gray-800">
                    <table className="w-full min-w-[900px]">
                        <thead>
                            <tr className="bg-gray-900/80">
                                <th className="pl-6 pr-2 py-2 w-8" />
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Session</th>
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Libellé</th>
                                {/* Headers for the two new job-level columns */}
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Date</th>
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Détails</th>
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Statut</th>
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Durée</th>
                                <th className="pr-6 py-2 text-right text-[9px] font-black text-gray-600 uppercase tracking-widest">Jobs</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map(session => (
                                <SessionRow key={session.sessionId} session={session} globalMaxDuration={globalMaxDuration} />
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

// ─── Main Content ─────────────────────────────────────────────────────────────

function SessionsContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const preselected = searchParams.get("client");

    const [clients, setClients] = useState<ClientGroup[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [activeClient, setActiveClient] = useState<string | null>(preselected);

    const [search, setSearch] = useState("");
    const [clientFilter, setClientFilter] = useState(preselected ?? "all");
    const [stateFilter, setStateFilter] = useState("all");
    const [sortBy, setSortBy] = useState<"duration" | "state" | "label">("state");
    const [sortDir, setSortDir] = useState<1 | -1>(1);

    useEffect(() => {
        const load = async () => {
            try {
                setLoading(true);
                const res = await fetch("/api/sessions");
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data: Job[] = await res.json();
                const built = buildClients(data);
                setClients(built);

                if (preselected) {
                    setTimeout(() => {
                        document.getElementById(`client-${preselected}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 300);
                }
            } catch (e: any) {
                setError(e.message);
            } finally {
                setLoading(false);
            }
        };
        load();
    }, []);

    function buildClients(jobs: Job[]): ClientGroup[] {
        const map = new Map<string, Map<string, Job[]>>();
        for (const job of jobs) {
            if (!job.session) continue;
            const nom = job.nom || "Unknown";
            if (!map.has(nom)) map.set(nom, new Map());
            const sessMap = map.get(nom)!;
            if (!sessMap.has(job.session)) sessMap.set(job.session, []);
            sessMap.get(job.session)!.push(job);
        }
        const result: ClientGroup[] = [];
        for (const [nom, sessMap] of map.entries()) {
            const sessions: SessionGroup[] = [];
            for (const [sessionId, sjobs] of sessMap.entries()) {
                const durations = sjobs.map(computeDuration);
                sessions.push({
                    sessionId,
                    label: sjobs[0]?.label || "",
                    jobs: sjobs,
                    dominantState: dominantState(sjobs),
                    maxDuration: Math.max(...durations, 0),
                    totalDuration: durations.reduce((a, b) => a + b, 0),
                    startDate: sjobs[0]?.start || "",
                });
            }
            result.push({ name: nom, sessions });
        }
        return result.sort((a, b) => a.name.localeCompare(b.name));
    }

    const globalMaxDuration = useMemo(() => {
        let max = 0;
        for (const c of clients) for (const s of c.sessions) if (s.totalDuration > max) max = s.totalDuration;
        return max;
    }, [clients]);

    const allStates = useMemo(() => {
        const set = new Set<string>();
        for (const c of clients) for (const s of c.sessions) set.add(s.dominantState);
        return Array.from(set).sort((a, b) => (STATE_CONFIG[a]?.priority ?? 99) - (STATE_CONFIG[b]?.priority ?? 99));
    }, [clients]);

    const filteredClients = useMemo(() => {
        let list = clients;
        if (clientFilter !== "all") list = list.filter(c => c.name === clientFilter);
        return list;
    }, [clients, clientFilter]);

    const toggleSort = (col: typeof sortBy) => {
        if (sortBy === col) setSortDir(d => (d === 1 ? -1 : 1));
        else { setSortBy(col); setSortDir(1); }
    };

    const totalSessions = clients.reduce((n, c) => n + c.sessions.length, 0);
    const totalIncidents = clients.reduce((n, c) => n + c.sessions.filter(s => s.dominantState === "INCIDENTE").length, 0);
    const totalRunning = clients.reduce((n, c) => n + c.sessions.filter(s => ["EXECUTION_EN_COURS", "EXECUTING"].includes(s.dominantState)).length, 0);

    return (
        <div className="min-h-screen bg-gray-950 text-gray-100">
            <div className="max-w-screen-xl mx-auto px-8 py-8">

                {/* Header */}
                <div className="flex items-center justify-between mb-8">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={() => router.push("/")}
                            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white transition-all text-xs font-black uppercase tracking-widest"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            Dashboard
                        </button>
                        <div className="flex items-center gap-3">
                            <LayoutGrid className="w-9 h-9 text-emerald-400" />
                            <div>
                                <h1 className="text-3xl font-black tracking-tight">Sessions Monitor</h1>
                                <p className="text-xs text-gray-500 font-mono mt-0.5">
                                    Client → Sessions → Jobs
                                    {activeClient && <span className="ml-2 text-emerald-400">• {activeClient}</span>}
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-6 text-sm text-gray-400">
                        <div className="flex items-center gap-2">
                            <Users className="w-4 h-4 text-gray-600" />
                            <span className="font-mono text-white font-bold">{clients.length}</span> clients
                        </div>
                        <div className="flex items-center gap-2">
                            <Layers className="w-4 h-4 text-gray-600" />
                            <span className="font-mono text-white font-bold">{totalSessions}</span> sessions
                        </div>
                        {totalIncidents > 0 && (
                            <div className="flex items-center gap-2 text-red-400">
                                <XCircle className="w-4 h-4" />
                                <span className="font-mono font-bold">{totalIncidents}</span> incidents
                            </div>
                        )}
                        {totalRunning > 0 && (
                            <div className="flex items-center gap-2 text-emerald-400">
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span className="font-mono font-bold">{totalRunning}</span> en cours
                            </div>
                        )}
                    </div>
                </div>

                {/* Filters Bar */}
                <div className="flex flex-wrap items-center gap-3 mb-6 bg-gray-900/50 rounded-2xl p-4 border border-gray-800">
                    <div className="relative flex-1 min-w-48">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-600" />
                        <input
                            type="text"
                            placeholder="Rechercher session ou libellé…"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            className="w-full bg-gray-800 border border-gray-700 rounded-xl pl-8 pr-4 py-2 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-emerald-500/50 transition-colors"
                        />
                    </div>

                    <div className="flex items-center gap-2">
                        <Filter className="w-3.5 h-3.5 text-gray-600" />
                        <select
                            value={clientFilter}
                            onChange={e => {
                                setClientFilter(e.target.value);
                                setActiveClient(e.target.value === "all" ? null : e.target.value);
                                if (e.target.value !== "all") {
                                    setTimeout(() => {
                                        document.getElementById(`client-${e.target.value}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                                    }, 100);
                                }
                            }}
                            className="bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-sm text-gray-300 focus:outline-none focus:border-emerald-500/50 transition-colors"
                        >
                            <option value="all">Tous les clients</option>
                            {clients.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                        </select>
                    </div>

                    <select
                        value={stateFilter}
                        onChange={e => setStateFilter(e.target.value)}
                        className="bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-sm text-gray-300 focus:outline-none focus:border-emerald-500/50 transition-colors"
                    >
                        <option value="all">Tous les statuts</option>
                        {allStates.map(s => (
                            <option key={s} value={s}>{STATE_CONFIG[s]?.label ?? s}</option>
                        ))}
                    </select>

                    <div className="flex items-center gap-1 ml-auto">
                        <span className="text-[10px] text-gray-600 uppercase tracking-widest font-black mr-1">Trier par</span>
                        {(["state", "duration", "label"] as const).map(col => (
                            <button
                                key={col}
                                onClick={() => toggleSort(col)}
                                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest flex items-center gap-1 transition-all ${sortBy === col ? "bg-emerald-400 text-black" : "bg-gray-800 text-gray-500 hover:text-white"}`}
                            >
                                {col === "state" ? "Statut" : col === "duration" ? "Durée" : "Libellé"}
                                {sortBy === col && (sortDir === 1 ? <SortAsc className="w-3 h-3" /> : <SortDesc className="w-3 h-3" />)}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Content */}
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-32 gap-4">
                        <Activity className="w-12 h-12 text-emerald-400 animate-spin" />
                        <p className="text-emerald-400 font-black uppercase tracking-widest text-xs">Chargement des sessions…</p>
                    </div>
                ) : error ? (
                    <div className="flex flex-col items-center justify-center py-32 gap-4">
                        <XCircle className="w-12 h-12 text-red-500" />
                        <p className="text-red-400 font-semibold">{error}</p>
                    </div>
                ) : (
                    <div>
                        {filteredClients.map(client => (
                            <ClientSection
                                key={client.name}
                                client={client}
                                globalMaxDuration={globalMaxDuration}
                                stateFilter={stateFilter}
                                search={search}
                                sortBy={sortBy}
                                sortDir={sortDir}
                                isActive={activeClient === client.name}
                                onSelect={() => setActiveClient(client.name)}
                            />
                        ))}
                        {filteredClients.length === 0 && (
                            <div className="text-center py-24 text-gray-600">
                                <p className="text-lg">Aucun résultat</p>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function SessionsPage() {
    return (
        <Suspense fallback={
            <div className="flex items-center justify-center min-h-screen bg-gray-950">
                <Loader2 className="w-12 h-12 text-emerald-400 animate-spin" />
            </div>
        }>
            <SessionsContent />
        </Suspense>
    );
}