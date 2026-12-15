import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LegacyDataFileError, initDb, openDb, resolveDbPath } from "../src/db/sqlite.js";
import {
  HISTORY_MAX_POINTS,
  RETENTION_DAYS,
  getKv,
  latestNetworkChecks,
  latestServiceChecks,
  latestSpeedTest,
  networkHistory,
  pruneOldData,
  saveNetworkChecks,
  saveServiceChecks,
  saveSpeedTest,
  setKv,
  speedHistory
} from "../src/db/repositories.js";
import { addNetUsage } from "../src/db/networkInsights.js";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-06-15T12:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "serverstatus-test-"));

beforeEach(() => {
  initDb(":memory:");
});

test("latestServiceChecks returns the newest row per service, sorted by name", () => {
  saveServiceChecks([
    { serviceName: "Sonarr", status: "up", responseMs: 20, errorText: null, checkedAt: iso(NOW - 2 * MIN) },
    { serviceName: "Bazarr", status: "up", responseMs: 15, errorText: null, checkedAt: iso(NOW - 2 * MIN) }
  ]);
  saveServiceChecks([
    { serviceName: "Sonarr", status: "down", responseMs: 8000, errorText: "timeout", checkedAt: iso(NOW - MIN) }
  ]);
  assert.deepEqual(latestServiceChecks(), [
    { serviceName: "Bazarr", status: "up", responseMs: 15, errorText: null, checkedAt: iso(NOW - 2 * MIN) },
    { serviceName: "Sonarr", status: "down", responseMs: 8000, errorText: "timeout", checkedAt: iso(NOW - MIN) }
  ]);
});

test("latestNetworkChecks returns the newest row per target with success as 0/1", () => {
  saveNetworkChecks([
    { ts: iso(NOW - MIN), target: "8.8.8.8", latencyMs: 12.5, packetLossPct: 0, success: true },
    { ts: iso(NOW - MIN), target: "1.1.1.1", latencyMs: 10, packetLossPct: 0, success: true }
  ]);
  saveNetworkChecks([{ ts: iso(NOW), target: "8.8.8.8", latencyMs: null, packetLossPct: 100, success: false }]);
  assert.deepEqual(latestNetworkChecks(), [
    { ts: iso(NOW - MIN), target: "1.1.1.1", latencyMs: 10, packetLossPct: 0, success: 1 },
    { ts: iso(NOW), target: "8.8.8.8", latencyMs: null, packetLossPct: 100, success: 0 }
  ]);
});

test("latestSpeedTest is null when empty, then returns the most recent test", () => {
  assert.equal(latestSpeedTest(), null);
  const base = { uploadMbps: 40, pingMs: 12, jitterMs: null, serverName: "Cloudflare probe" };
  saveSpeedTest({ ...base, ts: iso(NOW - HOUR), downloadMbps: 100 });
  saveSpeedTest({ ...base, ts: iso(NOW), downloadMbps: 150 });
  assert.deepEqual(latestSpeedTest(), { ...base, ts: iso(NOW), downloadMbps: 150 });
});

test("speedHistory returns tests within the range, oldest first", () => {
  for (const hoursAgo of [30, 20, 10, 1]) {
    saveSpeedTest({ ts: iso(NOW - hoursAgo * HOUR), downloadMbps: hoursAgo, uploadMbps: null, pingMs: null });
  }
  assert.deepEqual(
    speedHistory({ hours: 24, now: NOW }).map((row) => row.downloadMbps),
    [20, 10, 1]
  );
});

test("networkHistory buckets a day of per-minute checks and computes uptime over the full range", () => {
  const rows = [];
  for (let minute = 0; minute < 24 * 60; minute += 1) {
    const ts = iso(NOW - DAY + minute * MIN);
    // 1.1.1.1 fails every 10th check; 8.8.8.8 never fails.
    const failed = minute % 10 === 0;
    rows.push({ ts, target: "1.1.1.1", latencyMs: failed ? null : 10, packetLossPct: failed ? 100 : 0, success: !failed });
    rows.push({ ts, target: "8.8.8.8", latencyMs: 20, packetLossPct: 0, success: true });
    rows.push({ ts, target: "10.0.0.99", latencyMs: 1, packetLossPct: 0, success: true }); // no longer configured
  }
  saveNetworkChecks(rows);

  const history = networkHistory({ hours: 24, targets: ["1.1.1.1", "8.8.8.8"], now: NOW });

  assert.equal(history.bucketSec, (24 * 3600) / HISTORY_MAX_POINTS);
  const byTarget = Object.groupBy(history.points, (point) => point.target);
  assert.deepEqual(Object.keys(byTarget).sort(), ["1.1.1.1", "8.8.8.8"]);
  for (const points of Object.values(byTarget)) {
    assert.ok(points.length <= HISTORY_MAX_POINTS + 1, `got ${points.length} points`);
    assert.equal(
      points.reduce((sum, point) => sum + point.samples, 0),
      24 * 60
    );
  }
  // Failed checks are excluded from the latency average, not counted as 0.
  assert.ok(byTarget["1.1.1.1"].every((point) => point.latencyMs === 10));
  assert.ok(byTarget["8.8.8.8"].every((point) => point.successRate === 1));

  assert.deepEqual(history.uptimeByTarget, { "1.1.1.1": 90, "8.8.8.8": 100 });
  assert.equal(history.uptimePct, 95);
});

test("networkHistory returns nulls and no points when there is no data", () => {
  const history = networkHistory({ hours: 24, targets: ["1.1.1.1"], now: NOW });
  assert.deepEqual(history, { points: [], bucketSec: 432, uptimePct: null, uptimeByTarget: {} });
});

test("networkHistory never uses buckets shorter than a minute", () => {
  const history = networkHistory({ hours: 1, targets: [], now: NOW });
  assert.equal(history.bucketSec, 60);
});

test("pruneOldData deletes rows older than the retention window", () => {
  const old = iso(NOW - (RETENTION_DAYS + 1) * DAY);
  const recent = iso(NOW - DAY);
  saveServiceChecks([
    { serviceName: "Sonarr", status: "up", checkedAt: old },
    { serviceName: "Sonarr", status: "up", checkedAt: recent }
  ]);
  saveNetworkChecks([
    { ts: old, target: "1.1.1.1", success: true },
    { ts: recent, target: "1.1.1.1", success: true }
  ]);
  saveSpeedTest({ ts: old });
  saveSpeedTest({ ts: recent });

  addNetUsage(NOW - (RETENTION_DAYS + 1) * DAY, { rxBytes: 1, txBytes: 1 });
  addNetUsage(NOW - DAY, { rxBytes: 1, txBytes: 1 });
  assert.deepEqual(pruneOldData(NOW), { serviceChecks: 1, networkChecks: 1, speedTests: 1, netUsage: 1 });
  assert.deepEqual(pruneOldData(NOW), { serviceChecks: 0, networkChecks: 0, speedTests: 0, netUsage: 0 });
  assert.equal(latestServiceChecks()[0].checkedAt, recent);
});

test("kv stores JSON values and overwrites on save", () => {
  assert.equal(getKv("plex_auth"), null);
  setKv("plex_auth", { connected: true, serverName: "Home" });
  setKv("plex_auth", { connected: true, serverName: "Renamed" });
  assert.deepEqual(getKv("plex_auth"), { connected: true, serverName: "Renamed" });
});

test("a database file keeps its data across reopen", () => {
  const dbPath = path.join(tempDir(), "nested", "status.sqlite");
  initDb(dbPath);
  setKv("k", { v: 1 });
  initDb(dbPath);
  assert.deepEqual(getKv("k"), { v: 1 });
  assert.ok(fs.existsSync(dbPath));
});

test("refuses to open the old JSON data file", () => {
  const dbPath = path.join(tempDir(), "status.db");
  fs.writeFileSync(dbPath, JSON.stringify({ network_checks: [], plex_auth: {} }));
  assert.throws(() => openDb(dbPath), LegacyDataFileError);
  assert.match(fs.readFileSync(dbPath, "utf8"), /^\{/, "the old file is left untouched");
});

test("relative paths resolve against backend/, not the working directory", () => {
  const backendDir = path.resolve(import.meta.dirname, "..");
  assert.equal(resolveDbPath("./data/status.sqlite"), path.join(backendDir, "data", "status.sqlite"));
  assert.equal(resolveDbPath("/var/lib/status.sqlite"), "/var/lib/status.sqlite");
  assert.equal(resolveDbPath(":memory:"), ":memory:");
});
