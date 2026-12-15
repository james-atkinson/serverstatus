import { getDb, transaction } from "./sqlite.js";

export const RETENTION_DAYS = 40;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** Most points per ping target that a history query returns. */
export const HISTORY_MAX_POINTS = 200;
const MIN_BUCKET_MS = 60 * 1000;

// Prepared statements, cached per database handle (tests open several).
const statementCache = new WeakMap();
const stmt = (sql) => {
  const db = getDb();
  let cache = statementCache.get(db);
  if (!cache) {
    cache = new Map();
    statementCache.set(db, cache);
  }
  let statement = cache.get(sql);
  if (!statement) {
    statement = db.prepare(sql);
    cache.set(sql, statement);
  }
  return statement;
};

const toMs = (value) => {
  const parsed = typeof value === "number" ? value : Date.parse(value ?? "");
  return Number.isFinite(parsed) ? parsed : Date.now();
};
const toIso = (ms) => new Date(ms).toISOString();
const round = (value, digits) => (value === null || value === undefined ? null : Number(value.toFixed(digits)));
const byKey = (key) => (a, b) => a[key].localeCompare(b[key]);

// ---- writes ---------------------------------------------------------------

export const saveServiceChecks = (checks) => {
  const insert = stmt(
    `INSERT INTO service_checks (ts, service_name, status, response_ms, error_text)
     VALUES (?, ?, ?, ?, ?)`
  );
  transaction(() => {
    for (const row of checks) {
      insert.run(toMs(row.checkedAt), row.serviceName, row.status, row.responseMs ?? null, row.errorText ?? null);
    }
  });
};

export const saveNetworkChecks = (checks) => {
  const insert = stmt(
    `INSERT INTO network_checks (ts, target, latency_ms, packet_loss_pct, success)
     VALUES (?, ?, ?, ?, ?)`
  );
  transaction(() => {
    for (const row of checks) {
      insert.run(toMs(row.ts), row.target, row.latencyMs ?? null, row.packetLossPct ?? null, row.success ? 1 : 0);
    }
  });
};

export const saveSpeedTest = (result) => {
  stmt(
    `INSERT INTO speed_tests (ts, download_mbps, upload_mbps, ping_ms, jitter_ms, server_name)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    toMs(result.ts),
    result.downloadMbps ?? null,
    result.uploadMbps ?? null,
    result.pingMs ?? null,
    result.jitterMs ?? null,
    result.serverName ?? null
  );
};

/** Deletes telemetry older than the retention window. Returns rows removed per table. */
export const pruneOldData = (now = Date.now()) => {
  const cutoff = now - RETENTION_DAYS * DAY_MS;
  return transaction(() => ({
    serviceChecks: Number(stmt("DELETE FROM service_checks WHERE ts < ?").run(cutoff).changes),
    networkChecks: Number(stmt("DELETE FROM network_checks WHERE ts < ?").run(cutoff).changes),
    speedTests: Number(stmt("DELETE FROM speed_tests WHERE ts < ?").run(cutoff).changes),
    netUsage: Number(stmt("DELETE FROM net_usage WHERE minute_ts < ?").run(cutoff).changes)
  }));
};

// ---- latest values ----------------------------------------------------------

export const latestServiceChecks = () =>
  stmt(
    `SELECT * FROM service_checks
     WHERE id IN (SELECT MAX(id) FROM service_checks GROUP BY service_name)`
  )
    .all()
    .map((row) => ({
      serviceName: row.service_name,
      status: row.status,
      responseMs: row.response_ms,
      errorText: row.error_text,
      checkedAt: toIso(row.ts)
    }))
    .sort(byKey("serviceName"));

export const latestNetworkChecks = () =>
  stmt(
    `SELECT * FROM network_checks
     WHERE id IN (SELECT MAX(id) FROM network_checks GROUP BY target)`
  )
    .all()
    .map((row) => ({
      ts: toIso(row.ts),
      target: row.target,
      latencyMs: row.latency_ms,
      packetLossPct: row.packet_loss_pct,
      success: row.success
    }))
    .sort(byKey("target"));

const mapSpeedRow = (row) => ({
  ts: toIso(row.ts),
  downloadMbps: row.download_mbps,
  uploadMbps: row.upload_mbps,
  pingMs: row.ping_ms,
  jitterMs: row.jitter_ms,
  serverName: row.server_name
});

export const latestSpeedTest = () => {
  const row = stmt("SELECT * FROM speed_tests ORDER BY id DESC LIMIT 1").get();
  return row ? mapSpeedRow(row) : null;
};

// ---- history ----------------------------------------------------------------

/**
 * Ping history for `targets` over the last `hours`, averaged into at most
 * HISTORY_MAX_POINTS buckets per target, plus uptime over the whole range.
 */
export const networkHistory = ({ hours = 24, targets = [], now = Date.now() } = {}) => {
  const rangeMs = hours * HOUR_MS;
  const from = now - rangeMs;
  const bucketMs = Math.max(MIN_BUCKET_MS, Math.ceil(rangeMs / HISTORY_MAX_POINTS));
  const targetsJson = JSON.stringify(targets);

  const points = stmt(
    `SELECT target,
            CAST(ts / $bucket AS INTEGER) * $bucket AS bucket_ts,
            AVG(latency_ms)      AS latency_ms,
            AVG(packet_loss_pct) AS packet_loss_pct,
            SUM(success)         AS successes,
            COUNT(*)             AS samples
     FROM network_checks
     WHERE ts >= $from AND target IN (SELECT value FROM json_each($targets))
     GROUP BY target, bucket_ts
     ORDER BY bucket_ts, target`
  )
    .all({ bucket: bucketMs, from, targets: targetsJson })
    .map((row) => ({
      ts: toIso(row.bucket_ts),
      target: row.target,
      latencyMs: round(row.latency_ms, 3),
      packetLossPct: round(row.packet_loss_pct, 2),
      successRate: round(row.successes / row.samples, 4),
      samples: row.samples
    }));

  const totals = stmt(
    `SELECT target, SUM(success) AS successes, COUNT(*) AS samples
     FROM network_checks
     WHERE ts >= $from AND target IN (SELECT value FROM json_each($targets))
     GROUP BY target`
  ).all({ from, targets: targetsJson });

  const pct = (successes, samples) => (samples ? Number(((successes / samples) * 100).toFixed(2)) : null);
  const uptimeByTarget = Object.fromEntries(totals.map((row) => [row.target, pct(row.successes, row.samples)]));
  const allSuccesses = totals.reduce((sum, row) => sum + row.successes, 0);
  const allSamples = totals.reduce((sum, row) => sum + row.samples, 0);

  return {
    points,
    bucketSec: bucketMs / 1000,
    uptimePct: pct(allSuccesses, allSamples),
    uptimeByTarget
  };
};

export const speedHistory = ({ hours = 24, now = Date.now() } = {}) =>
  stmt("SELECT * FROM speed_tests WHERE ts >= ? ORDER BY ts")
    .all(now - hours * HOUR_MS)
    .map(mapSpeedRow);

// ---- key/value --------------------------------------------------------------

export const getKv = (key) => {
  const row = stmt("SELECT value FROM kv WHERE key = ?").get(key);
  return row ? JSON.parse(row.value) : null;
};

export const setKv = (key, value) => {
  stmt(
    `INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(value), Date.now());
};
