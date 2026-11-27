import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { HttpError, getBuffer, getJson, ping, postJson } from "../src/lib/http.js";

let server;
let base;

before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/json") {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          method: req.method,
          query: Object.fromEntries(url.searchParams),
          accept: req.headers.accept,
          token: req.headers["x-api-key"] || null
        })
      );
    } else if (url.pathname === "/image") {
      res.setHeader("content-type", "image/png");
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    } else if (url.pathname === "/playlist.m3u") {
      res.setHeader("content-type", "application/x-mpegurl; charset=utf-8");
      res.end("#EXTM3U\n");
    } else if (url.pathname === "/spa") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end("<!doctype html>");
    } else if (url.pathname === "/slow") {
      setTimeout(() => res.end("late"), 500);
    } else {
      res.statusCode = 404;
      res.end("not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

test("getJson sends Accept: application/json, headers, and merges params into an existing query", async () => {
  const data = await getJson(`${base}/json?keep=1`, {
    headers: { "X-Api-Key": "secret" },
    params: { added: "two", skipped: undefined }
  });
  assert.deepEqual(data, {
    method: "GET",
    query: { keep: "1", added: "two" },
    accept: "application/json",
    token: "secret"
  });
});

test("getJson lets callers override Accept", async () => {
  const data = await getJson(`${base}/json`, { headers: { Accept: "text/plain" } });
  assert.equal(data.accept, "text/plain");
});

test("postJson sends a POST", async () => {
  const data = await postJson(`${base}/json`);
  assert.equal(data.method, "POST");
});

test("non-2xx responses reject with HttpError carrying the status", async () => {
  await assert.rejects(getJson(`${base}/missing`), (error) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 404);
    assert.equal(error.message, "Request failed with status code 404");
    return true;
  });
  await assert.rejects(ping(`${base}/missing`), HttpError);
});

test("ping resolves for a 2xx response", async () => {
  await ping(`${base}/image`);
});

test("ping with expectContentType rejects a 200 of the wrong type", async () => {
  await ping(`${base}/playlist.m3u`, { expectContentType: /mpegurl/i });
  await assert.rejects(
    ping(`${base}/spa`, { expectContentType: /mpegurl/i }),
    /Unexpected response \(text\/html; charset=utf-8\)/
  );
});

test("timeouts reject with a readable message", async () => {
  await assert.rejects(getJson(`${base}/slow`, { timeoutMs: 50 }), /timeout of 50ms exceeded/);
});

test("connection failures reject with the underlying reason, not just 'fetch failed'", async () => {
  // Grab a free port, then close it so nothing is listening there.
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const closedPort = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));

  await assert.rejects(getJson(`http://127.0.0.1:${closedPort}/`), (error) => {
    assert.notEqual(error.message, "fetch failed");
    assert.match(error.message, /ECONNREFUSED|connect/i);
    return true;
  });
});

test("getBuffer returns the body and content type", async () => {
  const art = await getBuffer(`${base}/image`);
  assert.equal(art.contentType, "image/png");
  assert.deepEqual([...art.body], [0x89, 0x50, 0x4e, 0x47]);
});
