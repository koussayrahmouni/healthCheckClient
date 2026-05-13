import { useEffect, useRef, useCallback } from "react";

export interface AlertNotification {
  eventid: string;
  node: string;
  zabbix_hostname: string;
  trigger_name: string;
  severity: number;
  alert_time: string;
  maia_services: string | null;
  maia_types: string | null;
  reason: string;
}

const STORAGE_KEY = "classifier_seen_eventids";
const SEVERITY_LABEL: Record<number, string> = {
  0: "Not classified", 1: "Info", 2: "Warning",
  3: "Average", 4: "High", 5: "Disaster",
};

function getSeenIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch { return new Set(); }
}

function markSeen(ids: string[]) {
  try {
    const existing = getSeenIds();
    ids.forEach((id) => existing.add(id));
    // keep max 500 to avoid unbounded growth
    const trimmed = Array.from(existing).slice(-500);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {}
}

export function useNotifications(
  alerts: AlertNotification[],
  enabled: boolean
) {
  const permissionRef = useRef<NotificationPermission>("default");

  const requestPermission = useCallback(async () => {
    if (!("Notification" in window)) return;
    const result = await Notification.requestPermission();
    permissionRef.current = result;
  }, []);

  useEffect(() => {
    if (!enabled || !("Notification" in window)) return;
    permissionRef.current = Notification.permission;
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !alerts.length) return;
    if (permissionRef.current !== "granted") return;

    const seen = getSeenIds();
    const unseen = alerts.filter((a) => !seen.has(a.eventid));
    if (!unseen.length) return;

    // batch: one grouped notification if many, individual if few
    if (unseen.length === 1) {
      const a = unseen[0];
      const n = new Notification(`🔴 LIKELY REAL — ${a.node}`, {
        body: `${a.zabbix_hostname}\n${a.trigger_name}\nSeverity: ${SEVERITY_LABEL[a.severity] ?? a.severity}${a.maia_services ? `\nMAIA: ${a.maia_services}` : ""}`,
        icon: "/favicon.ico",
        tag: a.eventid,
        requireInteraction: a.severity >= 4,
      });
      n.onclick = () => { window.focus(); n.close(); };
    } else {
      const nodes = [...new Set(unseen.map((a) => a.node))].join(", ");
      const n = new Notification(`🔴 ${unseen.length} LIKELY REAL alerts`, {
        body: `Nodes: ${nodes}\nClick to review in dashboard.`,
        icon: "/favicon.ico",
        tag: "bulk-alert",
        requireInteraction: true,
      });
      n.onclick = () => { window.focus(); n.close(); };
    }

    markSeen(unseen.map((a) => a.eventid));
  }, [alerts, enabled]);

  return { requestPermission };
}