"use client";
import { useState, useEffect } from "react";
import { AlertNotification } from "@/hooks/useNotifications";

const SEVERITY_LABEL: Record<number, string> = {
  0: "Not classified", 1: "Info", 2: "Warning",
  3: "Average", 4: "High", 5: "Disaster",
};
const SEVERITY_COLOR: Record<number, string> = {
  0: "bg-gray-100 text-gray-600", 1: "bg-blue-100 text-blue-700",
  2: "bg-yellow-100 text-yellow-700", 3: "bg-orange-100 text-orange-700",
  4: "bg-red-100 text-red-700", 5: "bg-red-200 text-red-900",
};

interface Props {
  alerts: AlertNotification[];
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
  onRequestPermission: () => void;
  permission: NotificationPermission | "unsupported";
}

export default function NotificationPanel({
  alerts,
  notificationsEnabled,
  onToggleNotifications,
  onRequestPermission,
  permission,
}: Props) {
  const [open, setOpen] = useState(false);
  const [prevCount, setPrevCount] = useState(alerts.length);
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    if (alerts.length > prevCount) {
      setPulse(true);
      setTimeout(() => setPulse(false), 2000);
    }
    setPrevCount(alerts.length);
  }, [alerts.length]);

  const count = alerts.length;

  return (
    <div className="relative">
      {/* Bell button */}
      <button
        onClick={() => setOpen((o) => !o)}
        className={`relative flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-medium transition-all
          ${count > 0
            ? "border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
            : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
          } ${pulse ? "ring-2 ring-red-400 ring-offset-1" : ""}`}
      >
        <span className={`text-base ${pulse ? "animate-bounce" : ""}`}>🔔</span>
        <span>Alerts</span>
        {count > 0 && (
          <span className="absolute -top-1.5 -right-1.5 bg-red-600 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {/* Dropdown panel */}
      {open && (
        <div className="absolute right-0 top-10 z-50 w-[480px] bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">

          {/* panel header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 bg-gray-50">
            <div>
              <p className="text-sm font-semibold text-gray-800">
                🔴 Likely Real Alerts
                {count > 0 && <span className="ml-2 text-red-600">({count})</span>}
              </p>
              <p className="text-xs text-gray-400 mt-0.5">Nodes confirmed in trouble</p>
            </div>
            <div className="flex items-center gap-2">
              {/* notification toggle */}
              {permission === "unsupported" ? (
                <span className="text-xs text-gray-400">Browser notifications unsupported</span>
              ) : permission === "denied" ? (
                <span className="text-xs text-red-400">Notifications blocked by browser</span>
              ) : permission === "default" ? (
                <button
                  onClick={onRequestPermission}
                  className="text-xs px-2 py-1 bg-blue-600 text-white rounded hover:bg-blue-700"
                >
                  Enable browser alerts
                </button>
              ) : (
                <label className="flex items-center gap-1.5 cursor-pointer text-xs text-gray-600">
                  <div
                    onClick={onToggleNotifications}
                    className={`w-8 h-4 rounded-full transition-colors relative ${notificationsEnabled ? "bg-blue-500" : "bg-gray-300"}`}
                  >
                    <div className={`absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform ${notificationsEnabled ? "translate-x-4" : "translate-x-0.5"}`} />
                  </div>
                  {notificationsEnabled ? "Notifications on" : "Notifications off"}
                </label>
              )}
              <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-600 ml-1">✕</button>
            </div>
          </div>

          {/* alert list */}
          <div className="max-h-[420px] overflow-y-auto divide-y divide-gray-100">
            {alerts.length === 0 ? (
              <div className="px-4 py-8 text-center text-gray-400 text-sm">
                ✅ No likely real alerts right now
              </div>
            ) : (
              alerts.map((a) => (
                <div key={a.eventid} className="px-4 py-3 hover:bg-red-50 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-gray-900 bg-gray-100 px-1.5 py-0.5 rounded">
                          {a.node}
                        </span>
                        <span className={`text-xs px-1.5 py-0.5 rounded ${SEVERITY_COLOR[a.severity] ?? "bg-gray-100 text-gray-600"}`}>
                          {SEVERITY_LABEL[a.severity] ?? `Sev ${a.severity}`}
                        </span>
                        {a.maia_services && (
                          <span className="text-xs text-red-500 font-medium">MAIA KO</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 font-mono mt-1">{a.zabbix_hostname}</p>
                      <p className="text-xs text-gray-700 mt-1 leading-snug">{a.trigger_name}</p>
                      {a.maia_services && (
                        <p className="text-xs text-red-400 mt-0.5">Services: {a.maia_services}</p>
                      )}
                      {a.maia_types && (
                        <p className="text-xs text-orange-400 mt-0.5">Types: {a.maia_types}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] text-gray-400 whitespace-nowrap">
                        {new Date(a.alert_time).toLocaleTimeString()}
                      </p>
                      <p className="text-[10px] text-gray-300 whitespace-nowrap">
                        {new Date(a.alert_time).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  <p className="text-[10px] text-gray-400 mt-1 italic">{a.reason}</p>
                </div>
              ))
            )}
          </div>

          {/* footer summary */}
          {alerts.length > 0 && (
            <div className="px-4 py-2 border-t border-gray-100 bg-red-50 text-xs text-red-600 font-medium">
              {[...new Set(alerts.map((a) => a.node))].length} node(s) in trouble ·{" "}
              {[...new Set(alerts.map((a) => a.zabbix_hostname))].length} host(s) affected
            </div>
          )}
        </div>
      )}
    </div>
  );
}