// Derived network metrics: per-target latency stats, outage incidents, daily
// uptime, and interface traffic. The pure functions take plain rows so they
// can be tested without a database; the query functions feed them.
import { getDb } from "./sqlite.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

// ---- pure helpers -------------------------------------------------------------

/** Nearest-rank percentile of an ascending array (p in 0..1). */
export const percentile = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : null;

const round1 = (value) => (value === null ? null : Math.round(value * 10) / 10);

/**
 * Turns one target's checks (ascending by ts) into outage incidents: runs of at
 * least `minFailures` consecutive failed checks. A run ends at the first
 * successful check after it. If checks stop for longer than three intervals
 * (the server was off), the run ends one interval after its last failure
 * instead, so time without data isn't counted as downtime. A run still
 * failing at the newest check is ongoing (`end: null`).
 */
export const findIncidents = (rows, { intervalMs, now, minFailures = 2 }) => {
  const gapMs = intervalMs * 3;
  const incidents = [];
  let run = null;

  const close = (end) => {
    if (run.failures >= minFailures) {
      incidents.push({
        start: run.start,
        end,
        durationMs: (end ?? now) - run.start,
        failedChecks: run.failures
      });
    }
    run = null;
  };

  for (const row of rows) {
    if (run && row.ts - run.lastFailure > gapMs) close(run.lastFailure + intervalMs);
    if (row.success) {
      if (run) close(row.ts);
    } else {
      run ??= { start: row.ts, lastFailure: row.ts, failures: 0 };
      run.lastFailure = row.ts;
      run.failures += 1;
    }
  }
  if (run) close(now - run.lastFailure > gapMs ? run.lastFailure + intervalMs : null);
  return incidents;
};

/** Latency stats and outage totals for one target's checks (ascending by ts). */
export const summarizeTarget = (rows, options) => {
  const latencies = rows
    .filter((row) => row.success && typeof row.latencyMs === "number")
    .map((row) => row.latencyMs)
    .sort((a, b) => a - b);
  const incidents = findIncidents(rows, options);
  const sum = latencies.reduce((total, value) => total + value, 0);

  return {
    checks: rows.length,
    failedChecks: rows.filter((row) => !row.success).length,
    avgMs: latencies.length ? round1(sum / latencies.length) : null,
    p50Ms: round1(percentile(latencies, 0.5)),
    p95Ms: round1(percentile(latencies, 0.95)),
    maxMs: round1(latencies.at(-1) ?? null),
    incidents,
    downtimeSec: Math.round(incidents.reduce((total, incident) => total + incident.durationMs, 0) / 1000)
  };
};

/**
 * Bytes moved between two cumulative interface counter readings, or null when
 * there is no usable previous reading: first sample, a different interface,
 * or counters that went backwards (interface reset or reboot).
 */
export const trafficDelta = (previous, current) => {
  if (!previous || !current || previous.iface !== current.iface) return null;
  const rxBytes = current.rxBytes - previous.rxBytes;
  const txBytes = current.txBytes - previous.txBytes;
  if (!Number.isFinite(rxBytes) || !Number.isFinite(txBytes) || rxBytes < 0 || txBytes < 0) return null;
  return { rxBytes, txBytes };
};

/** "YYYY-MM-DD" for a date in the server's local time zone (matches SQLite's 'localtime'). */
export const localDateKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const startOfLocalDay = (ms) => {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date;
};

// ---- queries --------------------------------------------------------------------

const toIso = (ms) => new Date(ms).toISOString();

/** Per-target stats and every target's incidents (newest first) over the last `hours`. */
export const networkInsights = ({ hours = 24, targets = [], intervalMs, now = Date.now() } = {}) => {
  const rows = getDb()
    .prepare(
      `SELECT target, ts, latency_ms, success FROM network_checks
       WHERE ts >= $from AND target IN (SELECT value FROM json_each($targets))
       ORDER BY target, ts`
    )
    .all({ from: now - hours * HOUR_MS, targets: JSON.stringify(targets) });

  const byTarget = new Map(targets.map((target) => [target, []]));
  for (const row of rows) {
    byTarget.get(row.target)?.push({ ts: row.ts, latencyMs: row.latency_ms, success: row.success === 1 });
  }

  const stats = {};
  const incidents = [];
  for (const [target, targetRows] of byTarget) {
    const { incidents: targetIncidents, ...summary } = summarizeTarget(targetRows, { intervalMs, now });
    stats[target] = { ...summary, incidentCount: targetIncidents.length };
    for (const incident of targetIncidents) {
      incidents.push({
        target,
        start: toIso(incident.start),
        end: incident.end === null ? null : toIso(incident.end),
        durationSec: Math.round(incident.durationMs / 1000),
        failedChecks: incident.failedChecks
      });
    }
  }
  incidents.sort((a, b) => b.start.localeCompare(a.start));
  return { stats, incidents };
};

/** Uptime per local calendar day for the last `days` days (oldest first), per target. */
export const dailyUptime = ({ days = 30, targets = [], now = Date.now() } = {}) => {
  const first = startOfLocalDay(now);
  first.setDate(first.getDate() - (days - 1));

  const rows = getDb()
    .prepare(
      `SELECT target, date(ts / 1000, 'unixepoch', 'localtime') AS day,
              SUM(success) AS successes, COUNT(*) AS samples
       FROM network_checks
       WHERE ts >= $from AND target IN (SELECT value FROM json_each($targets))
       GROUP BY target, day`
    )
    .all({ from: first.getTime(), targets: JSON.stringify(targets) });

  const found = new Map(rows.map((row) => [`${row.target}|${row.day}`, row]));
  const dayKeys = Array.from({ length: days }, (_, index) => {
    const date = new Date(first);
    date.setDate(first.getDate() + index);
    return localDateKey(date);
  });

  return Object.fromEntries(
    targets.map((target) => [
      target,
      dayKeys.map((day) => {
        const row = found.get(`${target}|${day}`);
        return {
          day,
          uptimePct: row ? Math.round((row.successes / row.samples) * 10000) / 100 : null,
          failedChecks: row ? row.samples - row.successes : 0,
          samples: row?.samples ?? 0
        };
      })
    ])
  );
};

/** Adds bytes moved to the minute containing `ts`. */
export const addNetUsage = (ts, { rxBytes, txBytes }) => {
  getDb()
    .prepare(
      `INSERT INTO net_usage (minute_ts, rx_bytes, tx_bytes) VALUES (?, ?, ?)
       ON CONFLICT (minute_ts) DO UPDATE SET
         rx_bytes = rx_bytes + excluded.rx_bytes,
         tx_bytes = tx_bytes + excluded.tx_bytes`
    )
    .run(Math.floor(ts / MINUTE_MS) * MINUTE_MS, Math.round(rxBytes), Math.round(txBytes));
};

/**
 * Bytes moved per period, oldest first: per local calendar day for ranges over
 * a day (one entry per day, today included), otherwise per hour for the last
 * 24 hours. Periods with nothing recorded have `minutes: 0` and zero bytes.
 */
const usagePeriods = (db, hours, now) => {
  if (hours > 24) {
    const first = startOfLocalDay(now);
    first.setDate(first.getDate() - (Math.round(hours / 24) - 1));
    const rows = db
      .prepare(
        `SELECT date(minute_ts / 1000, 'unixepoch', 'localtime') AS day,
                SUM(rx_bytes) AS rx, SUM(tx_bytes) AS tx, COUNT(*) AS minutes
         FROM net_usage WHERE minute_ts >= ? GROUP BY day`
      )
      .all(first.getTime());
    const byDay = new Map(rows.map((row) => [row.day, row]));
    const periods = [];
    for (const date = first; date.getTime() <= now; date.setDate(date.getDate() + 1)) {
      const day = localDateKey(date);
      const row = byDay.get(day);
      periods.push({ day, start: toIso(date.getTime()), rxBytes: row?.rx ?? 0, txBytes: row?.tx ?? 0, minutes: row?.minutes ?? 0 });
    }
    return { unit: "day", periods };
  }

  const firstHour = Math.floor(now / HOUR_MS) * HOUR_MS - 23 * HOUR_MS;
  const rows = db
    .prepare(
      `SELECT CAST(minute_ts / ${HOUR_MS} AS INTEGER) * ${HOUR_MS} AS hour_ts,
              SUM(rx_bytes) AS rx, SUM(tx_bytes) AS tx, COUNT(*) AS minutes
       FROM net_usage WHERE minute_ts >= ? GROUP BY hour_ts`
    )
    .all(firstHour);
  const byHour = new Map(rows.map((row) => [row.hour_ts, row]));
  const periods = Array.from({ length: 24 }, (_, i) => {
    const hourTs = firstHour + i * HOUR_MS;
    const row = byHour.get(hourTs);
    return { start: toIso(hourTs), rxBytes: row?.rx ?? 0, txBytes: row?.tx ?? 0, minutes: row?.minutes ?? 0 };
  });
  return { unit: "hour", periods };
};

/**
 * Interface traffic: bytes used per day (or per hour for a 24 h range), and
 * totals for today, this calendar month and the charted periods.
 */
export const netUsage = ({ hours = 24, now = Date.now() } = {}) => {
  const db = getDb();
  const { unit, periods } = usagePeriods(db, hours, now);

  const total = db.prepare(
    "SELECT COALESCE(SUM(rx_bytes), 0) AS rx, COALESCE(SUM(tx_bytes), 0) AS tx FROM net_usage WHERE minute_ts >= ?"
  );
  const monthStart = startOfLocalDay(now);
  monthStart.setDate(1);
  const totals = (since) => {
    const row = total.get(since);
    return { rxBytes: row.rx, txBytes: row.tx };
  };

  return {
    unit,
    periods,
    today: totals(startOfLocalDay(now).getTime()),
    month: totals(monthStart.getTime()),
    range: {
      rxBytes: periods.reduce((sum, p) => sum + p.rxBytes, 0),
      txBytes: periods.reduce((sum, p) => sum + p.txBytes, 0)
    }
  };
};
