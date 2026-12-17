import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initDb, openDb } from "../src/db/sqlite.js";
import { saveNetworkChecks } from "../src/db/repositories.js";
import {
  addNetUsage,
  dailyUptime,
  findIncidents,
  localDateKey,
  netUsage,
  networkInsights,
  percentile,
  summarizeTarget,
  trafficDelta
} from "../src/db/networkInsights.js";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-06-15T12:00:00.000Z");

// One check per minute ending at `end`; `fails` lists minute indexes that fail.
const minutes = (count, { end = NOW, fails = [] } = {}) =>
  Array.from({ length: count }, (_, i) => ({
    ts: end - (count - 1 - i) * MIN,
    latencyMs: fails.includes(i) ? null : 10 + (i % 10),
    success: !fails.includes(i)
  }));

beforeEach(() => {
  initDb(":memory:");
});

test("percentile uses nearest rank", () => {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(percentile(values, 0.5), 5);
  assert.equal(percentile(values, 0.95), 10);
  assert.equal(percentile([], 0.5), null);
});

test("findIncidents ignores single failed checks and ends a run at the next success", () => {
  const rows = minutes(20, { fails: [3, 10, 11, 12] });
  const incidents = findIncidents(rows, { intervalMs: MIN, now: NOW });
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].start, rows[10].ts);
  assert.equal(incidents[0].end, rows[13].ts);
  assert.equal(incidents[0].durationMs, 3 * MIN);
  assert.equal(incidents[0].failedChecks, 3);
});

test("findIncidents reports a run still failing at the newest check as ongoing", () => {
  const rows = minutes(10, { fails: [7, 8, 9] });
  const [incident] = findIncidents(rows, { intervalMs: MIN, now: NOW + 30 * 1000 });
  assert.equal(incident.end, null);
  assert.equal(incident.durationMs, 2 * MIN + 30 * 1000);
});

test("findIncidents doesn't count time without checks as downtime", () => {
  // Two failures, then the server was off for an hour, then checks succeed.
  const before = minutes(5, { end: NOW - HOUR, fails: [3, 4] });
  const after = minutes(5, { end: NOW });
  const [incident] = findIncidents([...before, ...after], { intervalMs: MIN, now: NOW });
  assert.equal(incident.end, before[4].ts + MIN);
  assert.equal(incident.durationMs, 2 * MIN);

  // A run that was failing when collection stopped is closed, not ongoing.
  const [stale] = findIncidents(before, { intervalMs: MIN, now: NOW });
  assert.equal(stale.end, before[4].ts + MIN);
});

test("summarizeTarget computes latency stats from successful checks only", () => {
  const stats = summarizeTarget(minutes(20, { fails: [0, 1] }), { intervalMs: MIN, now: NOW });
  assert.equal(stats.checks, 20);
  assert.equal(stats.failedChecks, 2);
  assert.equal(stats.maxMs, 19);
  // Latencies 12–19 and 10–19 (18 values): the 9th smallest is 15.
  assert.equal(stats.p50Ms, 15);
  assert.equal(stats.incidents.length, 1);
  assert.equal(stats.downtimeSec, 120);
  assert.deepEqual(summarizeTarget([], { intervalMs: MIN, now: NOW }).avgMs, null);
});

test("trafficDelta needs a previous reading on the same interface that didn't reset", () => {
  const at = (rxBytes, txBytes, iface = "eth0") => ({ iface, rxBytes, txBytes });
  assert.equal(trafficDelta(null, at(10, 10)), null);
  assert.equal(trafficDelta(at(10, 10), at(30, 15, "wlan0")), null);
  assert.equal(trafficDelta(at(500, 500), at(30, 600)), null);
  assert.deepEqual(trafficDelta(at(10, 10), at(30, 15)), { rxBytes: 20, txBytes: 5 });
});

test("networkInsights returns stats per configured target and incidents newest first", () => {
  const toChecks = (target, rows) =>
    rows.map((row) => ({ ts: new Date(row.ts).toISOString(), target, latencyMs: row.latencyMs, success: row.success }));
  saveNetworkChecks([
    ...toChecks("1.1.1.1", minutes(60, { fails: [5, 6, 40, 41, 42] })),
    ...toChecks("10.0.0.1", minutes(60)),
    ...toChecks("not-configured", minutes(60, { fails: [1, 2] }))
  ]);

  const { stats, incidents } = networkInsights({
    hours: 24,
    targets: ["1.1.1.1", "10.0.0.1", "9.9.9.9"],
    intervalMs: MIN,
    now: NOW
  });
  assert.deepEqual(Object.keys(stats), ["1.1.1.1", "10.0.0.1", "9.9.9.9"]);
  assert.equal(stats["1.1.1.1"].incidentCount, 2);
  assert.equal(stats["10.0.0.1"].incidentCount, 0);
  assert.equal(stats["9.9.9.9"].checks, 0);
  assert.deepEqual(
    incidents.map((incident) => [incident.target, incident.durationSec]),
    [
      ["1.1.1.1", 180],
      ["1.1.1.1", 120]
    ]
  );
});

test("dailyUptime returns one entry per local day, null where there's no data", () => {
  saveNetworkChecks([
    { ts: new Date(NOW).toISOString(), target: "1.1.1.1", latencyMs: 5, success: true },
    { ts: new Date(NOW - MIN).toISOString(), target: "1.1.1.1", latencyMs: null, success: false },
    { ts: new Date(NOW - 2 * MIN).toISOString(), target: "1.1.1.1", latencyMs: 5, success: true },
    { ts: new Date(NOW - 3 * MIN).toISOString(), target: "1.1.1.1", latencyMs: 5, success: true }
  ]);
  const days = dailyUptime({ days: 30, targets: ["1.1.1.1"], now: NOW })["1.1.1.1"];
  assert.equal(days.length, 30);
  assert.equal(days.at(-1).day, localDateKey(new Date(NOW)));
  assert.deepEqual(days.at(-1), { day: localDateKey(new Date(NOW)), uptimePct: 75, failedChecks: 1, samples: 4 });
  assert.equal(days[0].uptimePct, null);
});

test("netUsage reports bytes per hour over 24 h, and today and month totals", () => {
  const minuteStart = Math.floor(NOW / MIN) * MIN;
  addNetUsage(minuteStart + 1000, { rxBytes: 3000, txBytes: 600 });
  addNetUsage(minuteStart + 16000, { rxBytes: 3000, txBytes: 600 });
  addNetUsage(minuteStart - 3 * HOUR, { rxBytes: 500, txBytes: 50 });
  addNetUsage(minuteStart - 2 * DAY, { rxBytes: 1_000_000, txBytes: 0 });

  const usage = netUsage({ hours: 24, now: NOW + MIN });
  assert.equal(usage.unit, "hour");
  assert.equal(usage.periods.length, 24);
  assert.deepEqual(usage.periods.at(-1), {
    start: new Date(Math.floor(NOW / HOUR) * HOUR).toISOString(),
    rxBytes: 6000,
    txBytes: 1200,
    minutes: 1
  });
  assert.deepEqual(usage.periods.at(-4), { ...usage.periods.at(-4), rxBytes: 500, txBytes: 50 });
  assert.equal(usage.periods.at(-2).minutes, 0, "hours with nothing recorded are still listed");
  assert.deepEqual(usage.range, { rxBytes: 6500, txBytes: 1250 });
  // Two days ago is in this month (June 13) as well.
  assert.deepEqual(usage.month, { rxBytes: 1_006_500, txBytes: 1250 });
});

test("netUsage reports bytes per local day for longer ranges, oldest first", () => {
  for (let i = 0; i < 40 * 24 * 6; i += 1) addNetUsage(NOW - i * 10 * MIN, { rxBytes: 1000, txBytes: 100 });
  const usage = netUsage({ hours: 7 * 24, now: NOW });
  assert.equal(usage.unit, "day");
  assert.equal(usage.periods.length, 7);
  assert.equal(usage.periods.at(-1).day, localDateKey(new Date(NOW)));
  // A whole day in the middle has 144 ten-minute samples.
  assert.equal(usage.periods[3].rxBytes, 144 * 1000);
  assert.equal(usage.periods[3].txBytes, 144 * 100);
  assert.equal(usage.range.rxBytes, usage.periods.reduce((sum, p) => sum + p.rxBytes, 0));
  assert.equal(netUsage({ hours: 30 * 24, now: NOW }).periods.length, 30);
});

test("opening a v1 database adds the traffic table", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "serverstatus-test-"));
  const dbPath = path.join(dir, "v1.sqlite");
  const legacy = new DatabaseSync(dbPath);
  legacy.exec("PRAGMA user_version = 1");
  legacy.close();

  const db = openDb(dbPath);
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 2);
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name = 'net_usage'").get());
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
