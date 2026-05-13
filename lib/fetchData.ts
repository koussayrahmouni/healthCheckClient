import { extractNode, TARGET_NODES, type DuSession, type MaiaRecord } from "./classifier";

const TARGET_NODE_SET = new Set(TARGET_NODES);

// ── Dollar Universe ──────────────────────────────────────────

export async function fetchDuSessions(): Promise<DuSession[]> {

  const res = await fetch("/api/du/sessions");

  const data = await res.json();

  const sessions: Record<string, unknown>[] = Array.isArray(data)

    ? data

    : data.data ?? data.sessions ?? [];

  return sessions

    .map((s) => ({

      ...s,

      node_ref: typeof s.node === "string" ? s.node.slice(3) : null,

      dt_start: parseDate(s.start as string, s.startAt as string),

      dt_end: parseDate(s.end as string, s.endAt as string),

    }))

    .filter((s) => TARGET_NODE_SET.has(s.node_ref as string)) as DuSession[];

}

// ── Zabbix ───────────────────────────────────────────────────

async function zabbixPost<T>(body: object): Promise<T> {

  const res = await fetch("/api/zabbix", {

    method: "POST",

    headers: { "Content-Type": "application/json" },

    body: JSON.stringify(body),

  });

  const data = await res.json();

  if (data.error) throw new Error(JSON.stringify(data.error));

  return data.result as T;

}

export async function fetchZabbixProblems(hostids: string[]) {

  // Fixed window: 07:00 → 23:00 UTC of the current day — mirrors Python Cell 6

  const now = new Date();

  const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const timeFrom = Math.floor((todayUTC + 7 * 60 * 60 * 1000) / 1000);   // 07:00 UTC

  const timeTill = Math.floor((todayUTC + 23 * 60 * 60 * 1000) / 1000);  // 23:00 UTC

  return zabbixPost<Record<string, unknown>[]>({

    jsonrpc: "2.0",

    method: "problem.get",

    params: {

      output: "extend",

      hostids,

      time_from: timeFrom,

      time_till: timeTill,

      selectAcknowledges: "extend",

      selectTags: "extend",

      sortfield: "eventid",

      sortorder: "DESC",

    },

    id: 1,

  });

}

export async function fetchZabbixHosts() {

  return zabbixPost<{ hostid: string; name: string }[]>({

    jsonrpc: "2.0",

    method: "host.get",

    params: {

      output: ["hostid", "name", "status"],

      selectInterfaces: ["ip", "dns"],

      filter: { dns: TARGET_NODES.map((n) => `frs${n}.soprahronline.sopra`) },

    },

    id: 1,

  });

}

export async function fetchZabbixTriggers(triggerIds: string[]) {

  return zabbixPost<
    { triggerid: string; description: string; hosts: { hostid: string; name: string }[] }[]
  >({

    jsonrpc: "2.0",

    method: "trigger.get",

    params: {

      output: ["triggerid", "description"],

      triggerids: triggerIds,

      selectHosts: ["hostid", "name"],

    },

    id: 1,

  });

}

// ── MAIA ─────────────────────────────────────────────────────

export async function fetchMaia(): Promise<MaiaRecord[]> {

  const res = await fetch("/api/maia");

  const data = await res.json();

  const items: Record<string, unknown>[] = Array.isArray(data)

    ? data

    : data.items ?? [];

  return items.map((m) => ({

    ...m,

    node:

      typeof m.serverName === "string"

        ? m.serverName.slice(3).replace(/-vip$/, "")

        : null,

  })) as MaiaRecord[];

}

// ── helpers ──────────────────────────────────────────────────

function parseDate(date: string, time: string): Date | null {

  if (!date || !time) return null;

  const [d, mo, y] = date.split("/");

  return new Date(`${y}-${mo}-${d}T${time}:00`);

}

export { extractNode };
