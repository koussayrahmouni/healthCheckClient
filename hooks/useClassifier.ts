import { useState, useEffect, useCallback } from "react";

import {

  fetchDuSessions,

  fetchZabbixProblems,

  fetchZabbixHosts,

  fetchZabbixTriggers,

  fetchMaia,

} from "@/lib/fetchData";

import { extractNode, classifyAlert, classifyMaiaOnly } from "@/lib/classifier";
 
const REFRESH_INTERVAL = 5 * 60 * 1000;
 
// Matches the Python 07:00–23:00 UTC window

function isInWindow(dateStr: string): boolean {

  const d = new Date(dateStr);

  const now = new Date();

  const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  const windowStart = todayUTC + 7 * 60 * 60 * 1000;   // 07:00 UTC

  const windowEnd   = todayUTC + 23 * 60 * 60 * 1000;  // 23:00 UTC

  return d.getTime() >= windowStart && d.getTime() <= windowEnd;

}
 
type ClassifiedAlert = ReturnType<typeof classifyAlert> | ReturnType<typeof classifyMaiaOnly>;
 
interface ClassifierData {

  alerts: ClassifiedAlert[];

  stats: {

    total: number;

    fromZabbix: number;

    fromMaiaOnly: number;

    likelyFalse: number;

    likelyReal: number;

    ambiguous: number;

    needsReview: number;

  };

}
 
export function useClassifier() {

  const [data, setData] = useState<ClassifierData | null>(null);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);

  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
 
  const run = useCallback(async () => {

    try {

      setLoading(true);

      setError(null);
 
      const [hosts, duSessions, maiaRecords] = await Promise.all([

        fetchZabbixHosts(),

        fetchDuSessions(),

        fetchMaia(),

      ]);
 
      const hostids = hosts.map((h) => h.hostid);

      const problems = await fetchZabbixProblems(hostids);
 
      const triggerIds = problems.map((p) => p.objectid as string);

      const triggers = await fetchZabbixTriggers(triggerIds);
 
      const triggerMap = Object.fromEntries(

        triggers.map((t) => [

          t.triggerid,

          {

            trigger_name: t.description,

            zabbix_hostid: t.hosts[0]?.hostid,

            zabbix_hostname: t.hosts[0]?.name,

          },

        ])

      );
 
      // ── Pass 1: Zabbix problems in the 07:00–23:00 window ──

      const enriched = problems

        .map((p) => {

          const trig = triggerMap[p.objectid as string] ?? {};

          const alert_time = new Date(

            parseInt(p.clock as string) * 1000

          ).toISOString();

          return {

            eventid: p.eventid as string,

            alert_time,

            node: extractNode(trig.zabbix_hostname),

            zabbix_hostname: trig.zabbix_hostname,

            trigger_name: trig.trigger_name,

            severity: p.severity as number,

          };

        })

        .filter((p) => isInWindow(p.alert_time));
 
      const classifiedZabbix = enriched.map((alert) =>

        classifyAlert({ alert, duSessions, maiaRecords })

      );
 
      // ── Pass 2: MAIA-only active records (node has no Zabbix problem) ──

      const zabbixNodeSet = new Set(enriched.map((p) => p.node).filter(Boolean));
 
      const maiaActive = maiaRecords.filter(

        (m) => m.isActive === true && m.node && !zabbixNodeSet.has(m.node)

      );
 
      const classifiedMaia = maiaActive.map((m) =>

        classifyMaiaOnly(m, duSessions)

      );
 
      // ── Merge, sort, stats ──

      const all: ClassifiedAlert[] = [...classifiedZabbix, ...classifiedMaia];

      all.sort(

        (a, b) =>

          new Date(b.alert_time).getTime() - new Date(a.alert_time).getTime()

      );
 
      const stats = {

        total:        all.length,

        fromZabbix:   all.filter((c) => c.source === "Zabbix").length,

        fromMaiaOnly: all.filter((c) => c.source === "MAIA only").length,

        likelyFalse:  all.filter((c) => c.classification === "LIKELY FALSE").length,

        likelyReal:   all.filter((c) => c.classification === "LIKELY REAL").length,

        ambiguous:    all.filter((c) => c.classification === "AMBIGUOUS").length,

        needsReview:  all.filter((c) => c.classification === "NEEDS REVIEW").length,

      };
 
      setData({ alerts: all, stats });

      setLastUpdate(new Date());

    } catch (err) {

      setError(err instanceof Error ? err.message : String(err));

    } finally {

      setLoading(false);

    }

  }, []);
 
  useEffect(() => {

    run();

    const interval = setInterval(run, REFRESH_INTERVAL);

    return () => clearInterval(interval);

  }, [run]);
 
  return { data, loading, error, lastUpdate, refresh: run };

}
  