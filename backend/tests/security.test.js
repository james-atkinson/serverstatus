import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ARR_ART_PATHS, PLEX_ART_PATHS, allowedArtPath } from "../src/security/artPaths.js";
import { basicAuth, parseBasicAuth } from "../src/security/basicAuth.js";
import { rateLimit } from "../src/lib/rateLimit.js";
import { initDb } from "../src/db/sqlite.js";
import { UnknownPinError, checkPlexDeviceAuthStatus } from "../src/services/plexAuth.js";

// ---- art paths --------------------------------------------------------------

test("allows real Sonarr/Radarr artwork paths, keeping the query string", () => {
  assert.equal(allowedArtPath("/MediaCover/123/poster.jpg", ARR_ART_PATHS), "/MediaCover/123/poster.jpg");
  assert.equal(
    allowedArtPath("/MediaCover/7/fanart-360.jpg?lastWrite=638123456789", ARR_ART_PATHS),
    "/MediaCover/7/fanart-360.jpg?lastWrite=638123456789"
  );
});

test("allows real Plex artwork paths", () => {
  for (const value of [
    "/library/metadata/10295/thumb/1795456504",
    "/library/metadata/7750/art/1793248692",
    "/library/metadata/42/thumb"
  ]) {
    assert.equal(allowedArtPath(value, PLEX_ART_PATHS), value);
  }
});

test("rejects API endpoints and other non-image paths", () => {
  for (const value of ["/api/v3/config/host", "/api/v3/system/status", "/MediaCover/", "/MediaCover/1/notes.txt"]) {
    assert.equal(allowedArtPath(value, ARR_ART_PATHS), null, value);
  }
  for (const value of ["/accounts", "/library/sections", "/library/metadata/1", "/photo/:/transcode?url=/x"]) {
    assert.equal(allowedArtPath(value, PLEX_ART_PATHS), null, value);
  }
});

test("rejects traversal, encoding tricks, and other hosts", () => {
  for (const value of [
    "/MediaCover/../api/v3/config/host",
    "/MediaCover/1/../../api/v3/config/host.jpg",
    "/MediaCover/%2e%2e/api/v3/system/status",
    "/MediaCover/1/%2e%2e%2f%2e%2e%2fapi.jpg",
    "/MediaCover/1%2F..%2F..%2Fapi/x.jpg",
    "/MediaCover\\1\\poster.jpg",
    "//evil.example/MediaCover/1/poster.jpg",
    "http://evil.example/MediaCover/1/poster.jpg",
    "MediaCover/1/poster.jpg",
    "/MediaCover/1/poster.jpg\n",
    "",
    undefined,
    ["/MediaCover/1/poster.jpg", "/api"]
  ]) {
    assert.equal(allowedArtPath(value, ARR_ART_PATHS), null, JSON.stringify(value));
  }
  assert.equal(allowedArtPath("/library/metadata/1/../../../accounts", PLEX_ART_PATHS), null);
});

// ---- basic auth -------------------------------------------------------------

const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

const runAuth = (middleware, authorization) => {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
    }
  };
  let passed = false;
  middleware({ headers: authorization ? { authorization } : {} }, res, () => {
    passed = true;
  });
  return { passed, res };
};

test("parseBasicAuth decodes credentials, allowing ':' in the password", () => {
  assert.deepEqual(parseBasicAuth(basic("admin", "p:ss")), { user: "admin", password: "p:ss" });
  assert.equal(parseBasicAuth("Bearer abc"), null);
  assert.equal(parseBasicAuth(undefined), null);
  assert.equal(parseBasicAuth(`Basic ${Buffer.from("no-colon").toString("base64")}`), null);
});

test("basicAuth lets correct credentials through and challenges everything else", () => {
  const middleware = basicAuth({ user: "admin", password: "secret" });
  assert.equal(runAuth(middleware, basic("admin", "secret")).passed, true);

  for (const header of [undefined, basic("admin", "wrong"), basic("other", "secret"), basic("admin", ""), "Basic !!!"]) {
    const { passed, res } = runAuth(middleware, header);
    assert.equal(passed, false, String(header));
    assert.equal(res.statusCode, 401);
    assert.match(res.headers["www-authenticate"], /^Basic realm="Server Status"/);
  }
});

// ---- rate limit -------------------------------------------------------------

test("rateLimit allows `limit` requests per window, then answers 429 with Retry-After", () => {
  let clock = 0;
  const middleware = rateLimit({ limit: 2, windowMs: 10_000, now: () => clock });
  const call = () => runAuth(middleware);
  assert.equal(call().passed, true);
  assert.equal(call().passed, true);
  clock = 4000;
  const blocked = call();
  assert.equal(blocked.passed, false);
  assert.equal(blocked.res.statusCode, 429);
  assert.equal(blocked.res.headers["retry-after"], "6");
  clock = 10_000;
  assert.equal(call().passed, true);
});

// ---- Plex PINs --------------------------------------------------------------

test("checking a PIN this server didn't issue fails without contacting plex.tv", async () => {
  initDb(":memory:");
  await assert.rejects(checkPlexDeviceAuthStatus("123456"), UnknownPinError);
});

// ---- data file permissions --------------------------------------------------

test("database files are created readable by the owner only", { skip: process.platform === "win32" }, () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "serverstatus-perm-")), "data");
  const dbPath = path.join(dir, "status.sqlite");
  initDb(dbPath);
  const mode = (target) => fs.statSync(target).mode & 0o777;
  assert.equal(mode(dir), 0o700);
  for (const suffix of ["", "-wal", "-shm"]) {
    if (fs.existsSync(dbPath + suffix)) assert.equal(mode(dbPath + suffix), 0o600, suffix || "db");
  }
  initDb(":memory:");
});
