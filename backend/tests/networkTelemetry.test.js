import test from "node:test";
import assert from "node:assert/strict";
import { normalizePingTarget, parsePing } from "../src/services/networkTelemetry.js";

test("parsePing reads Linux iputils summary output", () => {
  const output = [
    "--- 1.1.1.1 ping statistics ---",
    "4 packets transmitted, 4 received, 0% packet loss, time 3004ms",
    "rtt min/avg/max/mdev = 10.105/12.345/14.512/1.204 ms"
  ].join("\n");
  assert.deepEqual(parsePing(output), { packetLossPct: 0, latencyMs: 12.345 });
});

test("parsePing reads macOS summary output", () => {
  const output = [
    "--- 8.8.8.8 ping statistics ---",
    "4 packets transmitted, 3 packets received, 25.0% packet loss",
    "round-trip min/avg/max/stddev = 9.871/11.002/12.640/1.031 ms"
  ].join("\n");
  assert.deepEqual(parsePing(output), { packetLossPct: 25, latencyMs: 11.002 });
});

test("parsePing returns nulls for total loss with no rtt line", () => {
  const output = "4 packets transmitted, 0 received, 100% packet loss, time 3060ms";
  assert.deepEqual(parsePing(output), { packetLossPct: 100, latencyMs: null });
});

test("parsePing returns nulls for unrecognized output", () => {
  assert.deepEqual(parsePing("ping: unknown host"), { packetLossPct: null, latencyMs: null });
});

test("normalizePingTarget accepts hosts, URLs, and stray slashes", () => {
  assert.equal(normalizePingTarget(" 1.1.1.1 "), "1.1.1.1");
  assert.equal(normalizePingTarget("https://example.com:8443/path"), "example.com");
  assert.equal(normalizePingTarget("/router.lan/"), "router.lan");
  assert.equal(normalizePingTarget(""), "");
  assert.equal(normalizePingTarget(null), "");
});

test("summarizeLatency reports the median and mean successive difference", async () => {
  const { summarizeLatency } = await import("../src/services/networkTelemetry.js");
  assert.deepEqual(summarizeLatency([10, 12, 11, 30, 10]), { pingMs: 11, jitterMs: 10.5 });
  assert.deepEqual(summarizeLatency([10, 20]), { pingMs: 15, jitterMs: 10 });
  assert.deepEqual(summarizeLatency([7]), { pingMs: 7, jitterMs: null });
  assert.deepEqual(summarizeLatency([]), { pingMs: null, jitterMs: null });
});
