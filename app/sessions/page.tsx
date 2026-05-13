// app/sessions/page.tsx
"use client";

import { useState, useEffect, useMemo, useRef, Suspense } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import {
    ChevronRight, ChevronDown, Users, Layers, Clock, CheckCircle2, AlertCircle,
    Loader2, XCircle, PauseCircle, SkipForward, Ban, Activity, Filter, Search,
    SortAsc, SortDesc, LayoutGrid, ArrowLeft,
} from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

type Job = {
    id: string; type: string; session: string | null; uproc: string;
    procno: string | null; state: string; start: string; startAt: string;
    end: string; endAt: string; node: string; nseq: string; nom: string;
    sshLogin: string; label: string; createdAt: string; updatedAt: string;
};

type SessionGroup = {
    sessionId: string; label: string; jobs: Job[]; dominantState: string;
    maxDuration: number; totalDuration: number; startDate: string;
};

type ClientGroup = { name: string; sessions: SessionGroup[] };

// ─── Constants ────────────────────────────────────────────────────────────────

const STATE_CONFIG: Record<string, { label: string; color: string; bg: string; icon: React.FC<any>; priority: number }> = {
    INCIDENTE:           { label: "Incident",          color: "#ef4444", bg: "rgba(239,68,68,0.12)",   icon: XCircle,      priority: 0 },
    HORAIRE_DEPASSE:     { label: "Horaire dépassé",   color: "#f97316", bg: "rgba(249,115,22,0.12)",  icon: AlertCircle,  priority: 1 },
    EXECUTION_EN_COURS:  { label: "En cours",          color: "#10b981", bg: "rgba(16,185,129,0.12)",  icon: Loader2,      priority: 2 },
    EXECUTING:           { label: "Executing",         color: "#10b981", bg: "rgba(16,185,129,0.12)",  icon: Loader2,      priority: 2 },
    ATTENTE_EXECUTION:   { label: "Attente exec.",     color: "#6366f1", bg: "rgba(99,102,241,0.12)",  icon: PauseCircle,  priority: 3 },
    "ATTENTE LANCEMENT": { label: "Attente lancement", color: "#8b5cf6", bg: "rgba(139,92,246,0.12)",  icon: PauseCircle,  priority: 3 },
    "LAUNCH WAIT":       { label: "Launch wait",       color: "#8b5cf6", bg: "rgba(139,92,246,0.12)",  icon: PauseCircle,  priority: 3 },
    ATTENTE_EVENEMENT:   { label: "Attente événement", color: "#0ea5e9", bg: "rgba(14,165,233,0.12)",  icon: Clock,        priority: 4 },
    REFUSE_AU_PILOTAGE:  { label: "Refusé",            color: "#f59e0b", bg: "rgba(245,158,11,0.12)",  icon: Ban,          priority: 5 },
    DESACTIVE:           { label: "Désactivé",         color: "#6b7280", bg: "rgba(107,114,128,0.12)", icon: SkipForward,  priority: 6 },
    TERMINE:             { label: "Terminé",           color: "#374151", bg: "rgba(55,65,81,0.08)",    icon: CheckCircle2, priority: 7 },
};

const DEFAULT_STATE = { label: "Inconnu", color: "#9ca3af", bg: "rgba(156,163,175,0.08)", icon: Activity, priority: 99 };

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getTodayKey() {
    const n = new Date();
    return `${String(n.getDate()).padStart(2,"0")}/${String(n.getMonth()+1).padStart(2,"0")}/${n.getFullYear()}`;
}

type TodayStats = { ko: number; overtime: number; eventWait: number; running: number; launchWait: number };

function computeTodayStats(sessions: SessionGroup[]): TodayStats {
    const today = getTodayKey();
    const s: TodayStats = { ko: 0, overtime: 0, eventWait: 0, running: 0, launchWait: 0 };
    for (const session of sessions) {
        for (const job of session.jobs) {
            if (job.start !== today) continue;
            switch (job.state) {
                case "INCIDENTE":           s.ko++;         break;
                case "HORAIRE_DEPASSE":     s.overtime++;   break;
                case "ATTENTE_EVENEMENT":   s.eventWait++;  break;
                case "EXECUTION_EN_COURS":
                case "EXECUTING":           s.running++;    break;
                case "ATTENTE LANCEMENT":
                case "LAUNCH WAIT":
                case "ATTENTE_EXECUTION":   s.launchWait++; break;
            }
        }
    }
    return s;
}

function getSessionsInStateToday(sessions: SessionGroup[], states: string[]): SessionGroup[] {
    const today = getTodayKey();
    return sessions.filter(s => s.jobs.some(j => j.start === today && states.includes(j.state)));
}

function computeDuration(job: Job): number {
    try {
        if (!job.start || !job.end || !job.startAt || !job.endAt) return 0;
        const [ds,ms,ys] = job.start.split("/");
        const [de,me,ye] = job.end.split("/");
        const diff = (new Date(`${ye}-${me}-${de}T${job.endAt}`).getTime() - new Date(`${ys}-${ms}-${ds}T${job.startAt}`).getTime()) / 60000;
        return diff > 0 ? diff : 0;
    } catch { return 0; }
}

function dominantState(jobs: Job[]): string {
    const p = (s: string) => STATE_CONFIG[s]?.priority ?? 99;
    return jobs.reduce((b, j) => p(j.state) < p(b) ? j.state : b, jobs[0]?.state ?? "TERMINE");
}

function formatDuration(m: number) {
    if (m <= 0) return "—";
    if (m < 60) return `${Math.round(m)}m`;
    const h = Math.floor(m / 60), r = Math.round(m % 60);
    return r > 0 ? `${h}h ${r}m` : `${h}h`;
}

// ─── Portal helper ────────────────────────────────────────────────────────────
// Renders children directly into document.body, completely escaping every
// CSS stacking context (backdrop-filter, overflow, transform, etc.).

function BodyPortal({ children }: { children: React.ReactNode }) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    if (!mounted) return null;
    return createPortal(children, document.body);
}

// ─── Tooltip ──────────────────────────────────────────────────────────────────

type TooltipInfo = {
    sessions: SessionGroup[];
    label: string;
    color: string;
    // live element reference – we read getBoundingClientRect() at render time
    // so the tooltip follows scroll correctly
    anchorEl: HTMLElement;
} | null;

function PillTooltip({
    info,
    onMouseEnter,
    onMouseLeave,
}: {
    info: TooltipInfo;
    onMouseEnter: () => void;
    onMouseLeave: () => void;
}) {
    // Re-calculate anchor position on every render (handles page scroll)
    const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

    useEffect(() => {
        if (!info) { setPos(null); return; }

        const update = () => {
            const r = info.anchorEl.getBoundingClientRect();
            setPos({ x: r.left + r.width / 2, y: r.top - 10 });
        };

        update();
        window.addEventListener("scroll", update, true);
        window.addEventListener("resize", update);
        return () => {
            window.removeEventListener("scroll", update, true);
            window.removeEventListener("resize", update);
        };
    }, [info]);

    if (!info || !pos || info.sessions.length === 0) return null;

    const { sessions, label, color } = info;

    return (
        <BodyPortal>
            <div
                onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave}
                style={{
                    position: "fixed",
                    left: pos.x,
                    top: pos.y,
                    transform: "translate(-50%, -100%)",
                    zIndex: 99999,
                    minWidth: 220,
                    maxWidth: 320,
                    // small entrance animation
                    animation: "tooltipIn 0.12s ease-out",
                }}
            >
                <style>{`
                    @keyframes tooltipIn {
                        from { opacity: 0; transform: translate(-50%, calc(-100% + 6px)); }
                        to   { opacity: 1; transform: translate(-50%, -100%); }
                    }
                `}</style>

                {/* Card */}
                <div style={{
                    background: "rgba(9,11,17,0.98)",
                    border: `1px solid ${color}40`,
                    borderRadius: 12,
                    boxShadow: `0 16px 48px rgba(0,0,0,0.8), 0 0 0 1px ${color}15`,
                    overflow: "hidden",
                }}>
                    {/* Header */}
                    <div style={{
                        background: `${color}16`,
                        borderBottom: `1px solid ${color}25`,
                        padding: "7px 12px",
                        display: "flex",
                        alignItems: "center",
                        gap: 7,
                    }}>
                        <span style={{
                            width: 6, height: 6, borderRadius: "50%", flexShrink: 0,
                            background: color, boxShadow: `0 0 8px ${color}`, display: "inline-block",
                        }} />
                        <span style={{
                            color, fontSize: 9, fontWeight: 900,
                            textTransform: "uppercase", letterSpacing: "0.1em",
                        }}>
                            {sessions.length} session{sessions.length > 1 ? "s" : ""} — {label}
                        </span>
                    </div>

                    {/* Session list – scrollable */}
                    <div style={{ padding: "4px 0", maxHeight: 224, overflowY: "auto" }}>
                        {sessions.map(s => (
                            <div key={s.sessionId} style={{
                                display: "flex", alignItems: "center", gap: 8,
                                padding: "5px 12px",
                            }}>
                                <span style={{
                                    color: `${color}cc`,
                                    background: `${color}1a`,
                                    border: `1px solid ${color}30`,
                                    borderRadius: 4,
                                    fontSize: 9,
                                    fontFamily: "monospace",
                                    padding: "1px 5px",
                                    flexShrink: 0,
                                    whiteSpace: "nowrap",
                                }}>
                                    {s.sessionId}
                                </span>
                                <span style={{
                                    fontSize: 10,
                                    color: s.label ? "#d1d5db" : "#4b5563",
                                    fontStyle: s.label ? "normal" : "italic",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                }}>
                                    {s.label || "Sans libellé"}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Arrow */}
                <div style={{
                    position: "absolute",
                    bottom: -5, left: "50%",
                    transform: "translateX(-50%) rotate(45deg)",
                    width: 8, height: 8,
                    background: "rgba(9,11,17,0.98)",
                    border: `1px solid ${color}40`,
                    borderTop: "none", borderLeft: "none",
                }} />
            </div>
        </BodyPortal>
    );
}

// ─── Today Stats Pills ────────────────────────────────────────────────────────

const PILL_DEFS: {
    key: keyof TodayStats; label: string; color: string; bg: string; border: string;
    icon: React.FC<any>; spin?: boolean; states: string[];
}[] = [
    { key: "ko",         label: "KO",         color: "#ef4444", bg: "rgba(239,68,68,0.12)",   border: "rgba(239,68,68,0.3)",   icon: XCircle,    states: ["INCIDENTE"] },
    { key: "overtime",   label: "Dépassé",    color: "#f97316", bg: "rgba(249,115,22,0.12)",  border: "rgba(249,115,22,0.3)",  icon: AlertCircle, states: ["HORAIRE_DEPASSE"] },
    { key: "eventWait",  label: "Att. evt",   color: "#0ea5e9", bg: "rgba(14,165,233,0.12)",  border: "rgba(14,165,233,0.3)",  icon: Clock,       states: ["ATTENTE_EVENEMENT"] },
    { key: "running",    label: "En cours",   color: "#10b981", bg: "rgba(16,185,129,0.12)",  border: "rgba(16,185,129,0.3)",  icon: Loader2, spin: true, states: ["EXECUTION_EN_COURS","EXECUTING"] },
    { key: "launchWait", label: "Att. lanct", color: "#8b5cf6", bg: "rgba(139,92,246,0.12)",  border: "rgba(139,92,246,0.3)",  icon: PauseCircle, states: ["ATTENTE LANCEMENT","LAUNCH WAIT","ATTENTE_EXECUTION"] },
];

function TodayStatsPills({ stats, sessions }: { stats: TodayStats; sessions: SessionGroup[] }) {
    const [tooltip, setTooltip]   = useState<TooltipInfo>(null);
    const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const show = (info: TooltipInfo) => {
        if (hideTimer.current) clearTimeout(hideTimer.current);
        setTooltip(info);
    };
    const scheduleHide = () => {
        hideTimer.current = setTimeout(() => setTooltip(null), 150);
    };
    const cancelHide = () => {
        if (hideTimer.current) clearTimeout(hideTimer.current);
    };

    useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

    const visible = PILL_DEFS.filter(p => stats[p.key] > 0);
    if (visible.length === 0) return null;

    return (
        <>
            <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[9px] font-black uppercase tracking-widest text-gray-600 mr-0.5">
                    Aujourd'hui
                </span>
                {visible.map(({ key, label, color, bg, border, icon: Icon, spin, states }) => (
                    <span
                        key={key}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider whitespace-nowrap cursor-default select-none"
                        style={{ color, background: bg, border: `1px solid ${border}` }}
                        onMouseEnter={(e) => {
                            const affected = getSessionsInStateToday(sessions, states);
                            if (affected.length === 0) return;
                            show({ sessions: affected, label, color, anchorEl: e.currentTarget as HTMLElement });
                        }}
                        onMouseLeave={scheduleHide}
                    >
                        <Icon className={`w-2.5 h-2.5 flex-shrink-0${spin ? " animate-spin" : ""}`} />
                        <span className="font-mono text-[10px]">{stats[key]}</span>
                        {label}
                    </span>
                ))}
            </div>

            {/* Portalled tooltip – lives in document.body, outside every stacking context */}
            <PillTooltip
                info={tooltip}
                onMouseEnter={cancelHide}
                onMouseLeave={scheduleHide}
            />
        </>
    );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StateBadge({ state }: { state: string }) {
    const cfg = STATE_CONFIG[state] ?? DEFAULT_STATE;
    const Icon = cfg.icon;
    const spin = state === "EXECUTION_EN_COURS" || state === "EXECUTING";
    return (
        <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider whitespace-nowrap"
            style={{ color: cfg.color, background: cfg.bg, border: `1px solid ${cfg.color}25` }}
        >
            <Icon className={`w-3 h-3 flex-shrink-0 ${spin ? "animate-spin" : ""}`} />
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
                <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "linear-gradient(90deg,#10b981,#0ea5e9)" }} />
            </div>
            <span className="text-[10px] font-mono text-gray-400">{formatDuration(value)}</span>
        </div>
    );
}

function JobRow({ job, maxDuration }: { job: Job; maxDuration: number }) {
    const duration = computeDuration(job);
    return (
        <tr className="border-t border-gray-800/40 hover:bg-gray-800/20 transition-colors">
            <td className="pl-12 pr-4 py-2.5 text-[10px] font-mono text-gray-500">{job.uproc}</td>
            <td className="px-4 py-2.5 text-[11px] text-gray-300">{job.label || "—"}</td>
            <td className="px-4 py-2.5 text-[10px] font-mono text-gray-500 whitespace-nowrap">{job.start || "—"}</td>
            <td className="px-4 py-2.5 max-w-[180px]">
                <div className="flex flex-col gap-0.5">
                    {job.node && <span className="text-[10px] font-mono text-sky-400/70 truncate"><span className="text-gray-600">node </span>{job.node}</span>}
                    {(job.procno || job.nseq) && (
                        <span className="text-[10px] font-mono text-purple-400/70">
                            {job.procno && <><span className="text-gray-600">proc </span>{job.procno}</>}
                            {job.procno && job.nseq && <span className="text-gray-700"> · </span>}
                            {job.nseq && <><span className="text-gray-600">seq </span>{job.nseq}</>}
                        </span>
                    )}
                    {!job.node && !job.procno && !job.nseq && <span className="text-gray-700 text-[10px]">—</span>}
                </div>
            </td>
            <td className="px-4 py-2.5"><StateBadge state={job.state} /></td>
            <td className="px-4 py-2.5"><DurationBar value={duration} max={maxDuration} /></td>
            <td className="px-4 py-2.5 text-[10px] font-mono text-gray-600">{job.startAt} → {job.endAt || "…"}</td>
        </tr>
    );
}

function SessionRow({ session, globalMaxDuration }: { session: SessionGroup; globalMaxDuration: number }) {
    const [expanded, setExpanded] = useState(false);
    return (
        <>
            <tr className="border-t border-gray-800/50 cursor-pointer hover:bg-gray-800/30 transition-all group/sess" onClick={() => setExpanded(v => !v)}>
                <td className="pl-6 pr-2 py-3.5 w-8">
                    <div className="w-5 h-5 flex items-center justify-center rounded-md text-gray-600 group-hover/sess:text-gray-400 transition-colors">
                        {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </div>
                </td>
                <td className="px-3 py-3.5"><span className="text-[10px] font-mono text-gray-500 bg-gray-800 px-2 py-0.5 rounded">{session.sessionId}</span></td>
                <td className="px-3 py-3.5 max-w-xs">
                    <div className="text-sm font-semibold text-gray-100 truncate">{session.label || "—"}</div>
                    <div className="text-[10px] text-gray-600 mt-0.5">{session.startDate}</div>
                </td>
                <td /><td />
                <td className="px-3 py-3.5"><StateBadge state={session.dominantState} /></td>
                <td className="px-3 py-3.5"><DurationBar value={session.totalDuration} max={globalMaxDuration} /></td>
                <td className="px-3 py-3.5 text-right pr-6">
                    <span className="text-[10px] bg-gray-800 px-2 py-0.5 rounded-full font-mono text-gray-400">{session.jobs.length} jobs</span>
                </td>
            </tr>
            {expanded && session.jobs.map(job => <JobRow key={job.id} job={job} maxDuration={session.maxDuration} />)}
        </>
    );
}

// ─── Client Section ───────────────────────────────────────────────────────────

function ClientSection({
    client, globalMaxDuration, stateFilter, search, sortBy, sortDir, isActive, onSelect,
}: {
    client: ClientGroup; globalMaxDuration: number; stateFilter: string; search: string;
    sortBy: "duration"|"state"|"label"; sortDir: 1|-1; isActive: boolean; onSelect: () => void;
}) {
    const [collapsed, setCollapsed] = useState(!isActive);
    useEffect(() => { if (isActive) setCollapsed(false); }, [isActive]);

    const filtered = useMemo(() => {
        let s = client.sessions;
        if (stateFilter !== "all") s = s.filter(x => x.dominantState === stateFilter);
        if (search) s = s.filter(x => x.label.toLowerCase().includes(search.toLowerCase()) || x.sessionId.toLowerCase().includes(search.toLowerCase()));
        return [...s].sort((a, b) => {
            if (sortBy === "duration") return (b.totalDuration - a.totalDuration) * sortDir;
            if (sortBy === "state")    return ((STATE_CONFIG[a.dominantState]?.priority??99) - (STATE_CONFIG[b.dominantState]?.priority??99)) * sortDir;
            return a.label.localeCompare(b.label) * sortDir;
        });
    }, [client.sessions, stateFilter, search, sortBy, sortDir]);

    const todayStats = useMemo(() => computeTodayStats(client.sessions), [client.sessions]);
    if (filtered.length === 0) return null;

    const incident = filtered.filter(s => s.dominantState === "INCIDENTE").length;
    const running  = filtered.filter(s => ["EXECUTION_EN_COURS","EXECUTING"].includes(s.dominantState)).length;

    return (
        <div
            id={`client-${client.name}`}
            className={`mb-6 rounded-2xl overflow-hidden border transition-all ${isActive ? "border-emerald-500/40 shadow-lg shadow-emerald-500/5" : "border-gray-800"} bg-gray-900/50 backdrop-blur-sm`}
        >
            <div
                className={`flex items-center justify-between px-6 py-4 cursor-pointer transition-colors ${isActive ? "bg-emerald-900/10 hover:bg-emerald-900/20" : "hover:bg-gray-800/30"}`}
                onClick={() => { onSelect(); setCollapsed(v => !v); }}
            >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className={`w-8 h-8 flex-shrink-0 rounded-xl flex items-center justify-center transition-colors ${isActive ? "bg-emerald-900/40" : "bg-gray-800"}`}>
                        {collapsed
                            ? <ChevronRight className={`w-4 h-4 ${isActive ? "text-emerald-400" : "text-gray-400"}`} />
                            : <ChevronDown  className={`w-4 h-4 ${isActive ? "text-emerald-400" : "text-gray-400"}`} />}
                    </div>
                    <div className="min-w-0 flex-shrink-0">
                        <h2 className={`text-base font-black tracking-tight ${isActive ? "text-emerald-400" : "text-white"}`}>{client.name}</h2>
                        <p className="text-[10px] text-gray-500 font-mono">{filtered.length} sessions</p>
                    </div>
                    <div className="w-px h-8 bg-gray-800 flex-shrink-0 mx-1" />
                    <TodayStatsPills stats={todayStats} sessions={client.sessions} />
                </div>
                <div className="flex items-center gap-2 flex-shrink-0 ml-4">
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
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Date</th>
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Détails</th>
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Statut</th>
                                <th className="px-3 py-2 text-left text-[9px] font-black text-gray-600 uppercase tracking-widest">Durée</th>
                                <th className="pr-6 py-2 text-right text-[9px] font-black text-gray-600 uppercase tracking-widest">Jobs</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map(session => <SessionRow key={session.sessionId} session={session} globalMaxDuration={globalMaxDuration} />)}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

function SessionsContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const preselected = searchParams.get("client");

    const [clients,      setClients]      = useState<ClientGroup[]>([]);
    const [loading,      setLoading]      = useState(true);
    const [error,        setError]        = useState<string | null>(null);
    const [activeClient, setActiveClient] = useState<string | null>(preselected);
    const [search,       setSearch]       = useState("");
    const [clientFilter, setClientFilter] = useState(preselected ?? "all");
    const [stateFilter,  setStateFilter]  = useState("all");
    const [sortBy,       setSortBy]       = useState<"duration"|"state"|"label">("state");
    const [sortDir,      setSortDir]      = useState<1|-1>(1);

    useEffect(() => {
        (async () => {
            try {
                setLoading(true);
                const res = await fetch("/api/sessions");
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data: Job[] = await res.json();
                setClients(buildClients(data));
                if (preselected) setTimeout(() => document.getElementById(`client-${preselected}`)?.scrollIntoView({ behavior:"smooth", block:"start" }), 300);
            } catch (e: any) { setError(e.message); }
            finally { setLoading(false); }
        })();
    }, []);

    function buildClients(jobs: Job[]): ClientGroup[] {
        const map = new Map<string, Map<string, Job[]>>();
        for (const job of jobs) {
            if (!job.session) continue;
            const nom = job.nom || "Unknown";
            if (!map.has(nom)) map.set(nom, new Map());
            const sm = map.get(nom)!;
            if (!sm.has(job.session)) sm.set(job.session, []);
            sm.get(job.session)!.push(job);
        }
        const result: ClientGroup[] = [];
        for (const [nom, sm] of map) {
            const sessions: SessionGroup[] = [];
            for (const [sessionId, sj] of sm) {
                const durations = sj.map(computeDuration);
                sessions.push({ sessionId, label: sj[0]?.label||"", jobs: sj, dominantState: dominantState(sj), maxDuration: Math.max(...durations,0), totalDuration: durations.reduce((a,b)=>a+b,0), startDate: sj[0]?.start||"" });
            }
            result.push({ name: nom, sessions });
        }
        return result.sort((a,b) => a.name.localeCompare(b.name));
    }

    const globalMaxDuration = useMemo(() => {
        let m = 0;
        for (const c of clients) for (const s of c.sessions) if (s.totalDuration > m) m = s.totalDuration;
        return m;
    }, [clients]);

    const allStates = useMemo(() => {
        const set = new Set<string>();
        for (const c of clients) for (const s of c.sessions) set.add(s.dominantState);
        return Array.from(set).sort((a,b) => (STATE_CONFIG[a]?.priority??99)-(STATE_CONFIG[b]?.priority??99));
    }, [clients]);

    const filteredClients = useMemo(() => clientFilter === "all" ? clients : clients.filter(c => c.name === clientFilter), [clients, clientFilter]);

    const toggleSort = (col: typeof sortBy) => {
        if (sortBy === col) setSortDir(d => d === 1 ? -1 : 1);
        else { setSortBy(col); setSortDir(1); }
    };

    const totalSessions  = clients.reduce((n,c) => n+c.sessions.length, 0);
    const totalIncidents = clients.reduce((n,c) => n+c.sessions.filter(s=>s.dominantState==="INCIDENTE").length, 0);
    const totalRunning   = clients.reduce((n,c) => n+c.sessions.filter(s=>["EXECUTION_EN_COURS","EXECUTING"].includes(s.dominantState)).length, 0);

    return (
        <div className="min-h-screen bg-gray-950 text-gray-100">
            <div className="max-w-screen-xl mx-auto px-8 py-8">

                <div className="flex items-center justify-between mb-8">
                    <div className="flex items-center gap-4">
                        <button onClick={() => router.push("/")} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white transition-all text-xs font-black uppercase tracking-widest">
                            <ArrowLeft className="w-3.5 h-3.5" /> Dashboard
                        </button>
                        <div className="flex items-center gap-3">
                            <LayoutGrid className="w-9 h-9 text-emerald-400" />
                            <div>
                                <h1 className="text-3xl font-black tracking-tight">Sessions Monitor</h1>
                                <p className="text-xs text-gray-500 font-mono mt-0.5">
                                    Client → Sessions → Jobs{activeClient && <span className="ml-2 text-emerald-400">• {activeClient}</span>}
                                </p>
                            </div>
                        </div>
                    </div>
                    <div className="flex items-center gap-6 text-sm text-gray-400">
                        <div className="flex items-center gap-2"><Users className="w-4 h-4 text-gray-600" /><span className="font-mono text-white font-bold">{clients.length}</span> clients</div>
                        <div className="flex items-center gap-2"><Layers className="w-4 h-4 text-gray-600" /><span className="font-mono text-white font-bold">{totalSessions}</span> sessions</div>
                        {totalIncidents > 0 && <div className="flex items-center gap-2 text-red-400"><XCircle className="w-4 h-4" /><span className="font-mono font-bold">{totalIncidents}</span> incidents</div>}
                        {totalRunning   > 0 && <div className="flex items-center gap-2 text-emerald-400"><Loader2 className="w-4 h-4 animate-spin" /><span className="font-mono font-bold">{totalRunning}</span> en cours</div>}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 mb-6 bg-gray-900/50 rounded-2xl p-4 border border-gray-800">
                    <div className="relative flex-1 min-w-48">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-600" />
                        <input type="text" placeholder="Rechercher session ou libellé…" value={search} onChange={e=>setSearch(e.target.value)}
                            className="w-full bg-gray-800 border border-gray-700 rounded-xl pl-8 pr-4 py-2 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-emerald-500/50 transition-colors" />
                    </div>
                    <div className="flex items-center gap-2">
                        <Filter className="w-3.5 h-3.5 text-gray-600" />
                        <select value={clientFilter} onChange={e => { setClientFilter(e.target.value); setActiveClient(e.target.value==="all"?null:e.target.value); if (e.target.value!=="all") setTimeout(()=>document.getElementById(`client-${e.target.value}`)?.scrollIntoView({behavior:"smooth",block:"start"}),100); }}
                            className="bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-sm text-gray-300 focus:outline-none focus:border-emerald-500/50 transition-colors">
                            <option value="all">Tous les clients</option>
                            {clients.map(c=><option key={c.name} value={c.name}>{c.name}</option>)}
                        </select>
                    </div>
                    <select value={stateFilter} onChange={e=>setStateFilter(e.target.value)}
                        className="bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-sm text-gray-300 focus:outline-none focus:border-emerald-500/50 transition-colors">
                        <option value="all">Tous les statuts</option>
                        {allStates.map(s=><option key={s} value={s}>{STATE_CONFIG[s]?.label??s}</option>)}
                    </select>
                    <div className="flex items-center gap-1 ml-auto">
                        <span className="text-[10px] text-gray-600 uppercase tracking-widest font-black mr-1">Trier par</span>
                        {(["state","duration","label"] as const).map(col => (
                            <button key={col} onClick={() => toggleSort(col)}
                                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest flex items-center gap-1 transition-all ${sortBy===col?"bg-emerald-400 text-black":"bg-gray-800 text-gray-500 hover:text-white"}`}>
                                {col==="state"?"Statut":col==="duration"?"Durée":"Libellé"}
                                {sortBy===col && (sortDir===1?<SortAsc className="w-3 h-3"/>:<SortDesc className="w-3 h-3"/>)}
                            </button>
                        ))}
                    </div>
                </div>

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
                            <ClientSection key={client.name} client={client} globalMaxDuration={globalMaxDuration}
                                stateFilter={stateFilter} search={search} sortBy={sortBy} sortDir={sortDir}
                                isActive={activeClient===client.name} onSelect={()=>setActiveClient(client.name)} />
                        ))}
                        {filteredClients.length === 0 && <div className="text-center py-24 text-gray-600"><p className="text-lg">Aucun résultat</p></div>}
                    </div>
                )}
            </div>
        </div>
    );
}

export default function SessionsPage() {
    return (
        <Suspense fallback={<div className="flex items-center justify-center min-h-screen bg-gray-950"><Loader2 className="w-12 h-12 text-emerald-400 animate-spin" /></div>}>
            <SessionsContent />
        </Suspense>
    );
}