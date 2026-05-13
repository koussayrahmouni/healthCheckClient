export const TARGET_NODES = [

  "opslabd005", "opslabd006", "opslapp007", "opslapp008", "opslapp009",

  "opslapp010", "opslapp036", "opslapp037", "opslapp038", "opslapp039",

  "opslapp043", "opslapp044", "opslapp047", "opslapp048", "opslapp057",

  "opslapp058", "opslapp059", "opslapp060", "opslapp069", "opslapp070",

  "opslapp107", "opslapp108", "opslapp109", "opslapp110", "opslapp111",

  "opslapp112", "opslapp115", "opslapp116", "opslapp121", "opslapp122",

  "opslapp127", "opslapp128", "opslapp129", "opslapp130", "opslapp133",

  "opslapp134", "opslapp135", "opslapp136", "opslapp141", "opslapp142",

  "opslappv01", "opslappv08", "opslappv100", "opslappv101", "opslappv104",

  "opslappv105", "opslappv109", "opslappv110", "opslappv111", "opslappv112",

  "opslappv113", "opslappv114", "opslappv115", "opslappv116", "opslappv117",

  "opslappv118", "opslappv119", "opslappv120", "opslappv123", "opslappv124",

  "opslappv131", "opslappv132", "opslappv139", "opslappv140", "opslappv21",

  "opslappv22", "opslappv35", "opslappv36", "opslappv39", "opslappv40",

  "opslappv69", "opslappv70", "opslappv73", "opslappv74", "opslappv75",

  "opslappv76", "opslappv78", "opslappv79", "opslappv80", "opslappv81",

  "opslappv82", "opslappv94", "opslappv96",

];
 
export function extractNode(hostname: string | null | undefined): string | null {

  if (!hostname) return null;

  const parts = hostname.trim().split(/\s+/);

  const last = parts[parts.length - 1];

  return last.replace(/^frs/, "").replace(/-vip$/, "");

}
 
// ── Types ─────────────────────────────────────────────────────
 
export interface DuSession {

  node_ref: string | null;

  dt_start: Date | null;

  dt_end: Date | null;

  label?: string;

  state?: string;

  [key: string]: unknown;

}
 
export interface MaiaRecord {

  node: string | null;

  isActive?: boolean;

  statusLabel?: string;

  infoLabel?: string;

  typeLabel?: string;

  event_time?: string | Date | null;

  [key: string]: unknown;

}
 
export interface AlertInput {

  alert_time: string;

  node: string | null;

  eventid?: string;

  trigger_name?: string;

  zabbix_hostname?: string;

  severity?: number;

  [key: string]: unknown;

}
 
export interface ClassifyInput {

  alert: AlertInput;

  duSessions: DuSession[];

  maiaRecords: MaiaRecord[];

}
 
// ── Shared verdict logic ──────────────────────────────────────
 
function verdict(

  duActive: boolean,

  maiaAny: boolean,

  maiaConfirmed: boolean

): { classification: string; reason: string } {

  if (duActive && !maiaConfirmed) {

    return {

      classification: "LIKELY FALSE",

      reason: "DU session active, no MAIA KO confirmation",

    };

  }

  if (maiaConfirmed && !duActive) {

    return {

      classification: "LIKELY REAL",

      reason: "MAIA confirms KO, no DU activity",

    };

  }

  if (maiaConfirmed && duActive) {

    return {

      classification: "AMBIGUOUS",

      reason: "Both MAIA KO and DU session present — manual review needed",

    };

  }

  if (!maiaAny && !duActive) {

    return {

      classification: "LIKELY REAL",

      reason: "No DU activity, not seen in MAIA",

    };

  }

  return {

    classification: "NEEDS REVIEW",

    reason: "MAIA present but no KO, no DU session",

  };

}
 
// ── Pass 1: classify a Zabbix-sourced alert ───────────────────
 
export function classifyAlert({ alert, duSessions, maiaRecords }: ClassifyInput) {

  const t = new Date(alert.alert_time);

  const node = alert.node;
 
  // MAIA: any active record on this node

  const maiaMatches = maiaRecords.filter(

    (m) => m.node === node && m.isActive === true

  );

  const maiaKo = maiaMatches.filter((m) => m.statusLabel === "KO");

  const maiaAny = maiaMatches.length > 0;

  const maiaConfirmed = maiaKo.length > 0;
 
  // DU: session active at alert time (30-min tolerance on end)

  const duMatches = duSessions.filter((s) => {

    if (s.node_ref !== node) return false;

    if (!s.dt_start || !s.dt_end) return false;

    const start = new Date(s.dt_start);

    const end = new Date(new Date(s.dt_end).getTime() + 30 * 60 * 1000);

    return start <= t && end >= t;

  });

  const duActive = duMatches.length > 0;

  const bestDu = duActive

    ? duMatches.sort(

        (a, b) =>

          Math.abs(new Date(a.dt_start!).getTime() - t.getTime()) -

          Math.abs(new Date(b.dt_start!).getTime() - t.getTime())

      )[0]

    : null;
 
  const { classification, reason } = verdict(duActive, maiaAny, maiaConfirmed);
 
  return {

    ...alert,

    source: "Zabbix" as const,

    du_active: duActive,

    du_label: bestDu?.label ?? null,

    du_state: bestDu?.state ?? null,

    du_start: bestDu?.dt_start ?? null,

    du_end: bestDu?.dt_end ?? null,

    maia_present: maiaAny,

    maia_ko: maiaConfirmed,

    maia_services: maiaAny

      ? maiaMatches.map((m) => m.infoLabel ?? "").filter(Boolean).join(", ")

      : null,

    maia_types: maiaAny

      ? maiaMatches.map((m) => m.typeLabel ?? "").filter(Boolean).join(", ")

      : null,

    classification,

    reason,

  };

}
 
// ── Pass 2: classify a MAIA-only record (no Zabbix problem) ───
 
export function classifyMaiaOnly(

  maiaRow: MaiaRecord,

  duSessions: DuSession[]

) {

  const node = maiaRow.node;

  const t = maiaRow.event_time ? new Date(maiaRow.event_time as string) : new Date();
 
  const maiaKo = maiaRow.statusLabel === "KO";
 
  const duMatches = duSessions.filter((s) => {

    if (s.node_ref !== node) return false;

    if (!s.dt_start || !s.dt_end) return false;

    const start = new Date(s.dt_start);

    const end = new Date(new Date(s.dt_end).getTime() + 30 * 60 * 1000);

    return start <= t && end >= t;

  });

  const duActive = duMatches.length > 0;

  const bestDu = duActive

    ? duMatches.sort(

        (a, b) =>

          Math.abs(new Date(a.dt_start!).getTime() - t.getTime()) -

          Math.abs(new Date(b.dt_start!).getTime() - t.getTime())

      )[0]

    : null;
 
  // Reuse same verdict logic — maiaAny is always true here (we have a record)

  const { classification, reason } = verdict(duActive, true, maiaKo);
 
  return {

    eventid: null,

    alert_time: t.toISOString(),

    node,

    zabbix_hostname: null,

    trigger_name: null,

    severity: null,

    source: "MAIA only" as const,

    du_active: duActive,

    du_label: bestDu?.label ?? null,

    du_state: bestDu?.state ?? null,

    du_start: bestDu?.dt_start ?? null,

    du_end: bestDu?.dt_end ?? null,

    maia_present: true,

    maia_ko: maiaKo,

    maia_services: maiaRow.infoLabel ?? null,

    maia_types: maiaRow.typeLabel ?? null,

    classification,

    reason,

  };

}
 