import test from "node:test";
import assert from "node:assert/strict";
import { authHeaders, healthEndpoint } from "../src/services/mediaServices.js";

const service = (type, token = "tok") => ({ type, token });

test("authHeaders uses the right header per service type", () => {
  assert.deepEqual(authHeaders(service("plex")), { "X-Plex-Token": "tok" });
  assert.deepEqual(authHeaders(service("jellyfin")), { Authorization: 'MediaBrowser Token="tok"' });
  for (const type of ["arr", "overseerr", "bazarr", "sabnzbd"]) {
    assert.deepEqual(authHeaders(service(type)), { "X-Api-Key": "tok" }, type);
  }
});

test("authHeaders prefers the override token for every type", () => {
  assert.deepEqual(authHeaders(service("jellyfin", "env"), "linked"), { Authorization: 'MediaBrowser Token="linked"' });
  assert.deepEqual(authHeaders(service("arr", "env"), "linked"), { "X-Api-Key": "linked" });
  assert.deepEqual(authHeaders(service("arr", "")), {});
});

test("healthEndpoint uses an authenticated endpoint for each service", () => {
  assert.equal(healthEndpoint(service("arr")), "/api/v3/system/status");
  assert.equal(healthEndpoint(service("bazarr")), "/api/system/status");
  assert.equal(healthEndpoint(service("overseerr")), "/api/v1/status");
  assert.equal(healthEndpoint(service("jellyfin")), "/System/Info");
  assert.equal(healthEndpoint(service("plex")), "/");
  assert.equal(healthEndpoint(service("sabnzbd", "a&b")), "/api?mode=version&output=json&apikey=a%26b");
  assert.equal(healthEndpoint(service("ersatztv", "")), "/iptv/channels.m3u");
});

test("keyless services send no auth headers", () => {
  assert.deepEqual(authHeaders(service("ersatztv", "")), {});
});
