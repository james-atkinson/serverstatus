import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { initDb } from "../src/db/sqlite.js";
import { saveSpeedTest } from "../src/db/repositories.js";
import { hasRecentSpeedTest } from "../src/jobs/scheduler.js";

const NOW = Date.parse("2026-06-15T12:00:00Z");
const MIN = 60 * 1000;

beforeEach(() => initDb(":memory:"));

test("hasRecentSpeedTest is false with no results", () => {
  assert.equal(hasRecentSpeedTest(30 * MIN, NOW), false);
});

test("hasRecentSpeedTest compares the newest result with one interval", () => {
  saveSpeedTest({ ts: new Date(NOW - 10 * MIN).toISOString(), downloadMbps: 100 });
  assert.equal(hasRecentSpeedTest(30 * MIN, NOW), true);
  assert.equal(hasRecentSpeedTest(5 * MIN, NOW), false);
});
