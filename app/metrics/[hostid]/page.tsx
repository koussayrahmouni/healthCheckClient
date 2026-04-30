"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Server,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Clock,
  TrendingUp,
  TrendingDown,
  Minus,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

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

type HistoryPoint = {
  time: string;
  rawTime: number;
  value: number;
};

type ServiceMetric = {
  serviceKey: string;
  label: string;
  color: string;
  accentColor: string;
  bgColor: string;
  items: Item[];
  history: HistoryPoint[];
  currentValue: number | null;
  trend: "up" | "down" | "stable" | null;
  unit: string;
};

// ─── Constants ────────────────────────────────────────────────────────────────

const TIMEFRAMES = [
  { label: "1h", value: 3600 },
  { label: "6h", value: 21600 },
  { label: "12h", value: 43200 },
  { label: "24h", value: 86400 },
  { label: "3d", value: 259200 },
  { label: "7d", value: 604800 },
];

/**
 * Each service: the keywords used to match Zabbix items.
 * We search item name AND key_ for these keywords.
 */
const SERVICE_DEFINITIONS: {
  key: string;
  label: string;
  keywords: string[];
  color: string;
  accentColor: string;
  bgColor: string;
}[] = [
  {
    key: "tomweb",
    label: "TomWeb",
    keywords: ["tomweb", "tomcat", "web", "http", "jvm"],
    color: "#34d399",
    accentColor: "#059669",
    bgColor: "rgba(52,211,153,0.08)",
  },
  {
    key: "tombatch",
    label: "TomBatch",
    keywords: ["tombatch", "batch", "scheduler", "job"],
    color: "#60a5fa",
    accentColor: "#2563eb",
    bgColor: "rgba(96,165,250,0.08)",
  },
  {
    key: "tomtools",
    label: "TomTools",
    keywords: ["tomtools", "tools", "tooling"],
    color: "#a78bfa",
    accentColor: "#7c3aed",
    bgColor: "rgba(167,139,250,0.08)",
  },
  {
    key: "querys",
    label: "QueryS",
    keywords: ["querys", "query", "queries", "sql", "db"],
    color: "#f472b6",
    accentColor: "#db2777",
    bgColor: "rgba(244,114,182,0.08)",
  },
  {
    key: "openhr",
    label: "OpenHR",
    keywords: ["openhr", "open.hr", "hr"],
    color: "#fb923c",
    accentColor: "#ea580c",
    bgColor: "rgba(251,146,60,0.08)",
  },
  {
    key: "AP0",
    label: "AP0",
    keywords: ["ap0", "ap-0", "ap_0"],
    color: "#e879f9",
    accentColor: "#c026d3",
    bgColor: "rgba(232,121,249,0.08)",
  },
  {
    key: "DSN",
    label: "DSN",
    keywords: ["dsn", "datasource", "data.source"],
    color: "#2dd4bf",
    accentColor: "#0d9488",
    bgColor: "rgba(45,212,191,0.08)",
  },
  {
    key: "4YOU",
    label: "4YOU",
    keywords: ["4you", "foryou", "4-you"],
    color: "#fbbf24",
    accentColor: "#d97706",
    bgColor: "rgba(251,191,36,0.08)",
  },
];

// ─── Proxy helper ─────────────────────────────────────────────────────────────

const fetchZabbix = async (method: string, params: any = {}) => {
  const res = await fetch("/api/zabbix", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ method, params }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  const json = JSON.parse(text);
  if (json.error) throw new Error(json.error);
  return json.result;
};

// ─── Custom Tooltip ───────────────────────────────────────────────────────────

const CustomTooltip = ({
  active,
  payload,
  label,
  color,
  unit,
}: {
  active?: boolean;
  payload?: any[];
  label?: string;
  color: string;
  unit: string;
}) => {
  if (!active || !payload?.length) return null;
  return (
    <div
      style={{
        background: "#0a0f1a",
        border: `1px solid ${color}33`,
        borderRadius: 12,
        padding: "10px 16px",
        boxShadow: `0 8px 32px ${color}22`,
      }}
    >
      <p style={{ color: "#6b7280", fontSize: 10, marginBottom: 4, fontFamily: "monospace" }}>
        {label}
      </p>
      <p style={{ color, fontSize: 18, fontWeight: 900, fontFamily: "monospace" }}>
        {payload[0].value?.toFixed(2)}
        <span style={{ fontSize: 11, color: "#9ca3af", marginLeft: 4 }}>{unit}</span>
      </p>
    </div>
  );
};

// ─── Trend icon ───────────────────────────────────────────────────────────────

const TrendIcon = ({ trend }: { trend: "up" | "down" | "stable" | null }) => {
  if (trend === "up") return <TrendingUp className="w-4 h-4 text-red-400" />;
  if (trend === "down") return <TrendingDown className="w-4 h-4 text-emerald-400" />;
  return <Minus className="w-4 h-4 text-gray-600" />;
};

// ─── Service Card ─────────────────────────────────────────────────────────────

const ServiceCard = ({
  metric,
  timeframe,
  onTimeframeChange,
  isExpanded,
  onToggle,
}: {
  metric: ServiceMetric;
  timeframe: number;
  onTimeframeChange: (v: number) => void;
  isExpanded: boolean;
  onToggle: () => void;
}) => {
  const hasData = metric.history.length > 0;
  const hasItems = metric.items.length > 0;

  return (
    <div
      style={{
        background: "#0d1117",
        border: `1px solid ${metric.color}22`,
        borderRadius: 20,
        overflow: "hidden",
        transition: "all 0.3s ease",
        boxShadow: isExpanded ? `0 0 40px ${metric.color}11` : "none",
      }}
    >
      {/* Card Header */}
      <button
        onClick={onToggle}
        style={{ width: "100%", textAlign: "left", padding: "20px 24px", background: "transparent", border: "none", cursor: "pointer" }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* Color dot */}
            <div
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: hasItems ? metric.color : "#374151",
                boxShadow: hasItems ? `0 0 12px ${metric.color}` : "none",
              }}
            />
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    fontSize: 15,
                    fontWeight: 800,
                    color: hasItems ? "#f9fafb" : "#4b5563",
                    letterSpacing: "-0.01em",
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  {metric.label}
                </span>
                {!hasItems && (
                  <span
                    style={{
                      fontSize: 9,
                      background: "#1f2937",
                      color: "#6b7280",
                      padding: "2px 8px",
                      borderRadius: 20,
                      fontWeight: 700,
                      textTransform: "uppercase",
                      letterSpacing: "0.1em",
                    }}
                  >
                    No items
                  </span>
                )}
              </div>
              <div style={{ fontSize: 10, color: "#4b5563", marginTop: 2, fontFamily: "monospace" }}>
                {metric.items.length} metric{metric.items.length !== 1 ? "s" : ""} tracked
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            
            {/* Expand chevron */}
            <div
              style={{
                color: "#374151",
                transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
                transition: "transform 0.3s",
                fontSize: 18,
              }}
            >
              ▾
            </div>
          </div>
        </div>

        {/* Mini sparkline when collapsed */}
        {!isExpanded && hasData && (
          <div style={{ marginTop: 12, height: 40, opacity: 0.6 }}>
            <ResponsiveContainer width="100%" height={40}>
              <AreaChart data={metric.history.slice(-60)}>
                <defs>
                  <linearGradient id={`mini-${metric.serviceKey}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={metric.color} stopOpacity={0.4} />
                    <stop offset="95%" stopColor={metric.color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke={metric.color}
                  strokeWidth={1.5}
                  fill={`url(#mini-${metric.serviceKey})`}
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </button>

      {/* Expanded chart */}
      {isExpanded && (
        <div style={{ padding: "0 24px 24px", borderTop: `1px solid ${metric.color}11` }}>
          {/* Timeframe selector */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 0 20px" }}>
            <div style={{ fontSize: 9, color: "#4b5563", textTransform: "uppercase", letterSpacing: "0.15em", fontWeight: 700 }}>
              {hasData ? `${metric.history.length} data points` : "No history data"}
            </div>
            <div style={{ display: "flex", gap: 4, background: "#060a10", padding: 4, borderRadius: 12, border: "1px solid #1f2937" }}>
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.value}
                  onClick={(e) => { e.stopPropagation(); onTimeframeChange(tf.value); }}
                  style={{
                    padding: "4px 12px",
                    borderRadius: 8,
                    border: "none",
                    fontSize: 9,
                    fontWeight: 900,
                    textTransform: "uppercase",
                    letterSpacing: "0.1em",
                    cursor: "pointer",
                    transition: "all 0.15s",
                    background: timeframe === tf.value ? metric.color : "transparent",
                    color: timeframe === tf.value ? "#000" : "#4b5563",
                  }}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          {/* Chart */}
          {!hasData ? (
            <div
              style={{
                height: 200,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "#060a10",
                borderRadius: 12,
                border: "1px dashed #1f2937",
              }}
            >
              <span style={{ fontSize: 11, color: "#374151", fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                No history available for this service
              </span>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={metric.history} margin={{ top: 4, right: 0, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id={`grad-${metric.serviceKey}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={metric.color} stopOpacity={0.25} />
                    <stop offset="95%" stopColor={metric.color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#0f172a" vertical={false} />
                <XAxis
                  dataKey="time"
                  stroke="#d1d5db"
                  fontSize={8}
                  tickLine={false}
                  axisLine={false}
                  fontFamily="monospace"
                  interval="preserveStartEnd"
                />
                <YAxis
                  stroke="#d1d5db"
                  fontSize={8}
                  tickLine={false}
                  axisLine={false}
                  fontFamily="monospace"
                />
                <Tooltip
                  content={<CustomTooltip color={metric.color} unit={metric.unit} />}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke={metric.color}
                  strokeWidth={2}
                  fill={`url(#grad-${metric.serviceKey})`}
                  dot={false}
                  activeDot={{ r: 5, fill: metric.color, stroke: "#0d1117", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}

          {/* Item list */}
          {metric.items.length > 0 && (
            <div style={{ marginTop: 16, display: "flex", flexWrap: "wrap", gap: 6 }}>
              {metric.items.map((item) => (
                <div
                  key={item.itemid}
                  style={{
                    background: "#060a10",
                    border: `1px solid ${metric.color}22`,
                    borderRadius: 8,
                    padding: "4px 10px",
                    fontSize: 9,
                    color: "#6b7280",
                    fontFamily: "monospace",
                  }}
                  title={item.key_}
                >
                  <span style={{ color: metric.color, fontWeight: 700 }}>{item.name}</span>
                  {" · "}
                  {parseFloat(item.lastvalue).toFixed(2)} {item.units || ""}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function MetricsPage() {
  const params = useParams();
  const router = useRouter();
  // placeholder to confirm edit works
  const hostId = params?.hostid as string;

  const [host, setHost] = useState<Host | null>(null);
  const [allItems, setAllItems] = useState<Item[]>([]);
  const [serviceMetrics, setServiceMetrics] = useState<ServiceMetric[]>([]);
  const [timeframe, setTimeframe] = useState(86400);
  const [loadingHost, setLoadingHost] = useState(true);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [expandedServices, setExpandedServices] = useState<Set<string>>(new Set(["tomweb"]));
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());

  // Load host info + items
  useEffect(() => {
    if (!hostId) return;
    const load = async () => {
      setLoadingHost(true);
      try {
        const [hosts, items] = await Promise.all([
          fetchZabbix("host.get", {
            output: ["hostid", "name", "available", "description"],
            selectGroups: ["groupid", "name"],
            hostids: [hostId],
          }),
          fetchZabbix("item.get", {
            output: ["itemid", "name", "key_", "lastvalue", "units", "value_type"],
            hostids: [hostId],
            filter: { status: "0" },
          }),
        ]);
        setHost(hosts[0] || null);
        setAllItems(items);
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingHost(false);
      }
    };
    load();
  }, [hostId]);

  // Match items to services
  const matchItemsToService = useCallback(
    (keywords: string[]): Item[] => {
      return allItems.filter((item) => {
        const searchStr = (item.name + " " + item.key_).toLowerCase();
        return keywords.some((kw) => searchStr.includes(kw.toLowerCase()));
      });
    },
    [allItems]
  );

  // Calculate trend from history
  const calcTrend = (history: HistoryPoint[]): "up" | "down" | "stable" | null => {
    if (history.length < 10) return null;
    const recent = history.slice(-5).reduce((a, b) => a + b.value, 0) / 5;
    const older = history.slice(-20, -15).reduce((a, b) => a + b.value, 0) / 5;
    const delta = recent - older;
    if (Math.abs(delta) < 1) return "stable";
    return delta > 0 ? "up" : "down";
  };

  // Load history for expanded services
  const loadServiceHistory = useCallback(
    async (serviceKey: string, items: Item[]): Promise<HistoryPoint[]> => {
      if (items.length === 0) return [];

      // Pick the best item: prefer numeric, prefer utilization/pused keys
      let bestItem =
        items.find(
          (i) =>
            (i.value_type === "0" || i.value_type === "3") &&
            (i.key_.includes("pused") || i.key_.includes("util") || i.name.toLowerCase().includes("utilization"))
        ) ||
        items.find((i) => i.value_type === "0" || i.value_type === "3") ||
        items[0];

      const now = Math.floor(Date.now() / 1000);
      const history = await fetchZabbix("history.get", {
        itemids: [bestItem.itemid],
        history: parseInt(bestItem.value_type),
        time_from: now - timeframe,
        time_till: now,
        output: ["clock", "value"],
        sortfield: "clock",
        sortorder: "ASC",
        limit: timeframe > 86400 ? 1000 : 500,
      });

      return history.map((h: any) => ({
        time: new Date(parseInt(h.clock) * 1000).toLocaleTimeString("fr-FR", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        rawTime: parseInt(h.clock),
        value: parseFloat(h.value),
      }));
    },
    [timeframe]
  );

  // Build service metrics whenever items or expanded set changes
  useEffect(() => {
    if (allItems.length === 0) return;

    const buildMetrics = async () => {
      setLoadingMetrics(true);
      try {
        const metrics: ServiceMetric[] = await Promise.all(
          SERVICE_DEFINITIONS.map(async (def) => {
            const matchedItems = matchItemsToService(def.keywords);
            const isExpanded = expandedServices.has(def.key);

            let history: HistoryPoint[] = [];
            if (isExpanded && matchedItems.length > 0) {
              try {
                history = await loadServiceHistory(def.key, matchedItems);
              } catch {
                history = [];
              }
            }

            // Current value from best numeric item
            const numericItem = matchedItems.find((i) => i.value_type === "0" || i.value_type === "3");
            const currentValue = numericItem ? parseFloat(numericItem.lastvalue) : null;
            const unit = numericItem?.units || (history.length > 0 ? "" : "");

            return {
              serviceKey: def.key,
              label: def.label,
              color: def.color,
              accentColor: def.accentColor,
              bgColor: def.bgColor,
              items: matchedItems,
              history,
              currentValue,
              trend: calcTrend(history),
              unit,
            };
          })
        );
        setServiceMetrics(metrics);
        setLastRefresh(new Date());
      } finally {
        setLoadingMetrics(false);
      }
    };

    buildMetrics();
  }, [allItems, expandedServices, timeframe, matchItemsToService, loadServiceHistory]);

  const toggleService = (key: string) => {
    setExpandedServices((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const refresh = () => {
    setAllItems((prev) => [...prev]); // trigger re-fetch of history
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  if (loadingHost) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "#060a10",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div style={{ textAlign: "center" }}>
          <Activity
            style={{ width: 40, height: 40, color: "#34d399", margin: "0 auto 16px" }}
            className="animate-spin"
          />
          <p
            style={{
              fontSize: 10,
              color: "#374151",
              textTransform: "uppercase",
              letterSpacing: "0.2em",
              fontWeight: 700,
              fontFamily: "monospace",
            }}
          >
            Loading host data...
          </p>
        </div>
      </div>
    );
  }

  if (!host) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "#060a10",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div style={{ textAlign: "center" }}>
          <AlertCircle style={{ width: 48, height: 48, color: "#ef4444", margin: "0 auto 16px" }} />
          <p style={{ color: "#9ca3af", fontFamily: "monospace" }}>Host not found</p>
          <button
            onClick={() => router.push("/")}
            style={{
              marginTop: 16,
              padding: "8px 20px",
              background: "#1f2937",
              color: "#9ca3af",
              border: "none",
              borderRadius: 8,
              cursor: "pointer",
              fontFamily: "monospace",
              fontSize: 12,
            }}
          >
            ← Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const isOnline = host.available === "1";
  const totalServices = serviceMetrics.length;
  const activeServices = serviceMetrics.filter((m) => m.items.length > 0).length;

  return (
    <div style={{ minHeight: "100vh", background: "#060a10", color: "#f9fafb" }}>
      {/* Import JetBrains Mono */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;700;800;900&display=swap');
        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: #1f2937; border-radius: 10px; }
      `}</style>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "32px 24px" }}>

        {/* ── Top Nav ── */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 32 }}>
          <button
            onClick={() => router.push("/")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              background: "#0d1117",
              border: "1px solid #1f2937",
              borderRadius: 10,
              padding: "8px 16px",
              color: "#6b7280",
              cursor: "pointer",
              fontSize: 12,
              fontFamily: "'JetBrains Mono', monospace",
              fontWeight: 700,
              transition: "all 0.15s",
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = "#f9fafb"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = "#6b7280"; }}
          >
            <ArrowLeft style={{ width: 14, height: 14 }} />
            Dashboard
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ fontSize: 9, color: "#374151", fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.1em" }}>
              Last refresh: {lastRefresh.toLocaleTimeString("fr-FR")}
            </div>
            <button
              onClick={refresh}
              style={{
                background: "#0d1117",
                border: "1px solid #1f2937",
                borderRadius: 8,
                padding: "6px 10px",
                color: "#4b5563",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
              }}
            >
              <RefreshCw style={{ width: 13, height: 13 }} className={loadingMetrics ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* ── Host Header ── */}
        <div
          style={{
            background: "#0d1117",
            border: "1px solid #1f2937",
            borderRadius: 20,
            padding: "28px 32px",
            marginBottom: 28,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <div
              style={{
                width: 52,
                height: 52,
                background: "#0a0f1a",
                borderRadius: 14,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: `1px solid ${isOnline ? "#34d39933" : "#ef444433"}`,
              }}
            >
              <Server style={{ width: 24, height: 24, color: isOnline ? "#34d399" : "#ef4444" }} />
            </div>
            <div>
              <div
                style={{
                  fontSize: 22,
                  fontWeight: 900,
                  letterSpacing: "-0.02em",
                  fontFamily: "'JetBrains Mono', monospace",
                  color: "#f9fafb",
                }}
              >
                {host.name}
              </div>
              {host.description && (
                <div style={{ fontSize: 12, color: "#4b5563", marginTop: 4 }}>{host.description}</div>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {/* Stats */}
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 24, fontWeight: 900, color: "#34d399", fontFamily: "'JetBrains Mono', monospace" }}>
                {activeServices}
              </div>
              <div style={{ fontSize: 9, color: "#4b5563", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                Active Services
              </div>
            </div>
            <div style={{ width: 1, height: 40, background: "#1f2937" }} />
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 24, fontWeight: 900, color: "#6b7280", fontFamily: "'JetBrains Mono', monospace" }}>
                {allItems.length}
              </div>
              <div style={{ fontSize: 9, color: "#4b5563", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                Total Items
              </div>
            </div>
            <div style={{ width: 1, height: 40, background: "#1f2937" }} />
            {/* Status badge */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "8px 18px",
                borderRadius: 100,
                background: isOnline ? "#052e1680" : "#2d000080",
                border: `1px solid ${isOnline ? "#34d39944" : "#ef444444"}`,
              }}
            >
              <div
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: "50%",
                  background: isOnline ? "#34d399" : "#ef4444",
                  boxShadow: `0 0 8px ${isOnline ? "#34d399" : "#ef4444"}`,
                  animation: isOnline ? "pulse 2s infinite" : "none",
                }}
              />
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 900,
                  textTransform: "uppercase",
                  letterSpacing: "0.1em",
                  color: isOnline ? "#34d399" : "#ef4444",
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              >
                {isOnline ? "Online" : "Offline"}
              </span>
            </div>
          </div>
        </div>

        {/* ── Section Title ── */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <div>
            <h2
              style={{
                fontSize: 11,
                fontWeight: 900,
                textTransform: "uppercase",
                letterSpacing: "0.2em",
                color: "#374151",
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >
              Service Metrics
            </h2>
            <p style={{ fontSize: 11, color: "#1f2937", marginTop: 4 }}>
              Click any service to expand its graph
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Clock style={{ width: 12, height: 12, color: "#374151" }} />
            <span style={{ fontSize: 9, color: "#374151", fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.1em" }}>
              {TIMEFRAMES.find((t) => t.value === timeframe)?.label} window
            </span>
          </div>
        </div>

        {/* ── Service Cards ── */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {serviceMetrics.map((metric) => (
            <ServiceCard
              key={metric.serviceKey}
              metric={metric}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              isExpanded={expandedServices.has(metric.serviceKey)}
              onToggle={() => toggleService(metric.serviceKey)}
            />
          ))}
        </div>

        {/* Footer */}
        <div
          style={{
            marginTop: 40,
            paddingTop: 20,
            borderTop: "1px solid #0d1117",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ fontSize: 9, color: "#1f2937", fontFamily: "monospace", textTransform: "uppercase", letterSpacing: "0.1em" }}>
            Zabbix Metrics · {host.name}
          </span>
          <span style={{ fontSize: 9, color: "#1f2937", fontFamily: "monospace" }}>
            {new Date().toLocaleDateString("fr-FR")}
          </span>
        </div>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        .animate-spin {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}