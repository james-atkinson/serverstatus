import test from "node:test";
import assert from "node:assert/strict";
import {
  asInt,
  buildServices,
  config,
  ensureHttpUrl,
  parseCsv,
  parseMonitoredFilesystemPaths,
  services
} from "../src/config/env.js";

test("has default ping targets", () => {
  assert.ok(Array.isArray(config.pingTargets));
  assert.ok(config.pingTargets.length > 0);
});

test("includes expected service ids", () => {
  const ids = services.map((service) => service.id);
  for (const required of [
    "sonarr",
    "radarr",
    "whisparr",
    "overseerr",
    "bazarr",
    "sabnzbd",
    "plex",
    "jellyfin",
    "ersatztv"
  ]) {
    assert.ok(ids.includes(required));
  }
});

test("keyed services are enabled by their key, keyless ones by their URL", () => {
  const byId = (env) => Object.fromEntries(buildServices(env).map((service) => [service.id, service]));

  const none = byId({});
  assert.equal(none.sonarr.enabled, false);
  assert.equal(none.ersatztv.enabled, false);
  assert.equal(none.ersatztv.url, "http://192.168.1.5:8409");

  const set = byId({ SONARR_API_KEY: "k", ERSATZTV_URL: "http://tv.lan:8409/" });
  assert.equal(set.sonarr.enabled, true);
  assert.equal(set.ersatztv.enabled, true);
  assert.equal(set.ersatztv.url, "http://tv.lan:8409");
  assert.equal(set.ersatztv.token, "");

  // A URL alone doesn't enable a service that needs a key.
  assert.equal(byId({ SONARR_URL: "http://sonarr.lan" }).sonarr.enabled, false);
});

test("asInt parses integers and falls back on garbage", () => {
  assert.equal(asInt("42", 7), 42);
  assert.equal(asInt(undefined, 7), 7);
  assert.equal(asInt("abc", 7), 7);
});

test("parseCsv trims and drops empty entries", () => {
  assert.deepEqual(parseCsv(" a, b ,,c "), ["a", "b", "c"]);
  assert.deepEqual(parseCsv(undefined), []);
});

test("ensureHttpUrl strips one trailing slash and rejects non-http URLs", () => {
  assert.equal(ensureHttpUrl("http://host:8989/", "X_URL"), "http://host:8989");
  assert.equal(ensureHttpUrl("https://host/base", "X_URL"), "https://host/base");
  assert.throws(() => ensureHttpUrl("ftp://host", "X_URL"), /Invalid URL for X_URL/);
  assert.throws(() => ensureHttpUrl("not a url", "X_URL"), /Invalid URL for X_URL/);
});

test("parseMonitoredFilesystemPaths reads and normalizes the JSON map", () => {
  const result = parseMonitoredFilesystemPaths({
    MONITORED_FILESYSTEM_PATHS: JSON.stringify({
      " /dev/sda1 ": [" /media/TV ", "", "/media/Movies"],
      "/dev/sdb1": "not-an-array",
      "  ": ["/ignored"]
    })
  });
  assert.deepEqual(result, {
    "/dev/sda1": ["/media/TV", "/media/Movies"],
    "/dev/sdb1": []
  });
});

test("parseMonitoredFilesystemPaths accepts the MONITORED_FILESYSTEMS_MAP alias", () => {
  const result = parseMonitoredFilesystemPaths({
    MONITORED_FILESYSTEMS_MAP: '{"/dev/sdc1":["/data"]}'
  });
  assert.deepEqual(result, { "/dev/sdc1": ["/data"] });
});

test("parseMonitoredFilesystemPaths falls back to the legacy CSV vars on invalid JSON", () => {
  const result = parseMonitoredFilesystemPaths({
    MONITORED_FILESYSTEM_PATHS: "{not json",
    MONITORED_FILESYSTEMS: "/dev/sda1,/dev/sdb1",
    MONITORED_PATHS: "/a,/b"
  });
  assert.deepEqual(result, { "/dev/sda1": ["/a", "/b"], "/dev/sdb1": [] });
});

test("parseMonitoredFilesystemPaths treats a JSON array as invalid", () => {
  const result = parseMonitoredFilesystemPaths({
    MONITORED_FILESYSTEM_PATHS: '["/dev/sda1"]',
    MONITORED_FILESYSTEMS: "/dev/sdz1",
    MONITORED_PATHS: "/x"
  });
  assert.deepEqual(result, { "/dev/sdz1": ["/x"] });
});

test("parseMonitoredFilesystemPaths uses the built-in default when nothing is set", () => {
  const result = parseMonitoredFilesystemPaths({});
  assert.deepEqual(result, { "/dev/sda1": ["/home/media/TV Shows", "/home/media/Movies"] });
});
