import { Router } from "express";
import { getBuffer } from "../lib/http.js";
import { rateLimit } from "../lib/rateLimit.js";
import { ARR_ART_PATHS, PLEX_ART_PATHS, allowedArtPath } from "../security/artPaths.js";
import { getFolderBreakdown, getSystemHealth, remeasureFolder } from "../services/systemHealth.js";
import { getConfiguredServices } from "../services/mediaServices.js";
import { getMediaSummary } from "../services/mediaSummary.js";
import { config, services } from "../config/env.js";
import {
  UnknownPinError,
  checkPlexDeviceAuthStatus,
  getPlexAuthState,
  startPlexDeviceAuth
} from "../services/plexAuth.js";
import { getPlexHistory, getPlexNowPlaying } from "../services/plexData.js";
import { getPlexConnection } from "../services/plexAuth.js";
import { runAndSaveSpeedTest } from "../services/networkTelemetry.js";
import { hasRecentSpeedTest } from "../jobs/scheduler.js";
import {
  latestNetworkChecks,
  latestServiceChecks,
  latestSpeedTest,
  networkHistory,
  speedHistory
} from "../db/repositories.js";
import { dailyUptime, netUsage, networkInsights } from "../db/networkInsights.js";

// Express 5 forwards rejected promises from async handlers to the error
// middleware, so handlers below don't need their own try/catch.

const RANGE_HOURS = { "24h": 24, "7d": 24 * 7, "30d": 24 * 30 };
// Unknown ranges fall back to 24h.
const asRange = (range) => (Object.hasOwn(RANGE_HOURS, range) ? range : "24h");

// Artwork paths from Sonarr/Radarr/Plex are versioned (cache-busting query or
// timestamp), so browsers can keep them for a day.
const ART_CACHE_CONTROL = "public, max-age=86400";

const serviceById = (id) => services.find((service) => service.id === id);

/**
 * Proxies an image from an upstream server, adding its credentials so they
 * never reach the browser. Only paths matching `allowedPaths` are forwarded
 * (see security/artPaths.js), and only image responses are passed back.
 * `resolveUpstream` returns { baseUrl, headers } or null when unconfigured.
 */
const artProxy = ({ label, timeoutMs, allowedPaths, resolveUpstream }) => async (req, res) => {
  const artPath = allowedArtPath(req.query.path, allowedPaths);
  if (!artPath) {
    res.status(400).json({ error: "Invalid art path" });
    return;
  }
  const upstream = resolveUpstream();
  if (!upstream) {
    res.status(404).json({ error: `${label} is not configured` });
    return;
  }
  const art = await getBuffer(`${upstream.baseUrl}${artPath}`, { headers: upstream.headers, timeoutMs });
  if (!/^image\//i.test(art.contentType || "")) {
    res.status(502).json({ error: `${label} did not return an image` });
    return;
  }
  res.setHeader("content-type", art.contentType);
  res.setHeader("cache-control", ART_CACHE_CONTROL);
  res.send(art.body);
};

const arrArtUpstream = (id) => () => {
  const service = serviceById(id);
  return service?.enabled ? { baseUrl: service.url, headers: { "X-Api-Key": service.token } } : null;
};

const plexArtUpstream = () => {
  const connection = getPlexConnection();
  return connection
    ? { baseUrl: connection.url, headers: { "X-Plex-Token": connection.token } }
    : null;
};

export const apiRouter = Router();

apiRouter.get("/health/system", async (_req, res) => {
  res.json(await getSystemHealth());
});

// Subfolder sizes for one monitored path, from the last scheduled measurement.
// Only configured paths are served; anything else is a 404.
apiRouter.get("/health/storage/folders", (req, res) => {
  const target = typeof req.query.path === "string" ? req.query.path : "";
  if (!target) {
    res.status(400).json({ error: "path is required" });
    return;
  }
  const breakdown = getFolderBreakdown(target);
  if (!breakdown) {
    res.status(404).json({ error: "Not a monitored path" });
    return;
  }
  res.json(breakdown);
});

// Re-measures one monitored path now and returns the fresh breakdown. du
// reads the whole tree, so concurrent calls share one run, a result under
// 5 s old is reused, and the route is rate limited.
apiRouter.post(
  "/health/storage/folders/refresh",
  rateLimit({ limit: 60, windowMs: 10 * 60 * 1000 }),
  async (req, res) => {
    const target = typeof req.query.path === "string" ? req.query.path : "";
    if (!target) {
      res.status(400).json({ error: "path is required" });
      return;
    }
    const breakdown = await remeasureFolder(target);
    if (!breakdown) {
      res.status(404).json({ error: "Not a monitored path" });
      return;
    }
    res.json(breakdown);
  }
);

apiRouter.get("/health/services", async (_req, res) => {
  const [checks, configured] = await Promise.all([latestServiceChecks(), Promise.resolve(getConfiguredServices())]);
  const configuredByName = new Map(configured.map((service) => [service.name, service]));
  const merged = checks.map((check) => {
    const matched = configuredByName.get(check.serviceName);
    return {
      ...check,
      id: matched?.id || null,
      appUrl: matched?.url || null,
      enabled: matched?.enabled ?? true
    };
  });
  res.json(merged);
});

apiRouter.get("/media/summary", async (_req, res) => {
  res.json(await getMediaSummary());
});

apiRouter.get("/media/sonarr/art", artProxy({ label: "Sonarr", timeoutMs: 8000, allowedPaths: ARR_ART_PATHS, resolveUpstream: arrArtUpstream("sonarr") }));
apiRouter.get("/media/radarr/art", artProxy({ label: "Radarr", timeoutMs: 8000, allowedPaths: ARR_ART_PATHS, resolveUpstream: arrArtUpstream("radarr") }));

apiRouter.get("/network/current", async (_req, res) => {
  const [checks, speed] = await Promise.all([latestNetworkChecks(), latestSpeedTest()]);
  const configuredTargets = new Set(config.pingTargets);
  const filteredChecks = checks.filter((check) => configuredTargets.has(check.target));
  res.json({ checks: filteredChecks, speed });
});

apiRouter.get("/network/history", (req, res) => {
  const range = asRange(req.query.range);
  const hours = RANGE_HOURS[range];
  const targets = config.pingTargets;
  const intervalMs = Math.max(10, config.checkIntervalSec) * 1000;
  const history = networkHistory({ hours, targets });
  const insights = networkInsights({ hours, targets, intervalMs });
  res.json({
    // The range this answers for, so the page can tell stale data from a newer selection.
    range,
    // Averaged buckets per target (at most HISTORY_MAX_POINTS each), not raw checks.
    network: history.points,
    bucketSec: history.bucketSec,
    speed: speedHistory({ hours }),
    uptimePct: history.uptimePct,
    uptimeByTarget: history.uptimeByTarget,
    // Latency stats and outages per target over the range, from raw checks.
    stats: insights.stats,
    incidents: insights.incidents,
    // Always the last 30 local days, whatever the range.
    dailyUptime: dailyUptime({ days: 30, targets }),
    usage: netUsage({ hours }),
    checkIntervalSec: intervalMs / 1000
  });
});

// Each run downloads 25 MB; a result from the last minute is returned instead
// of starting another, so repeated clicks (or scripts) can't loop downloads.
const MANUAL_SPEEDTEST_MIN_GAP_MS = 60 * 1000;

apiRouter.post("/network/speedtest", async (_req, res) => {
  if (hasRecentSpeedTest(MANUAL_SPEEDTEST_MIN_GAP_MS)) {
    res.json(latestSpeedTest());
    return;
  }
  res.json(await runAndSaveSpeedTest());
});

apiRouter.get("/meta/configured-services", (_req, res) => {
  res.json(getConfiguredServices());
});

apiRouter.get("/meta/effective-config", (_req, res) => {
  res.json({
    port: config.port,
    checkIntervalSec: config.checkIntervalSec,
    speedtestIntervalMin: config.speedtestIntervalMin,
    pingTargets: config.pingTargets,
    services: getConfiguredServices().map((service) => ({
      id: service.id,
      url: service.url,
      enabled: service.enabled
    }))
  });
});

// Each call creates a PIN on plex.tv; nobody needs more than a few retries.
apiRouter.post("/plex/auth/start", rateLimit({ limit: 5, windowMs: 10 * 60 * 1000 }), async (_req, res) => {
  res.json(await startPlexDeviceAuth());
});

apiRouter.get("/plex/auth/status", async (req, res) => {
  const pinId = String(req.query.pinId || "");
  if (!pinId) {
    res.status(400).json({ error: "pinId is required" });
    return;
  }
  try {
    res.json(await checkPlexDeviceAuthStatus(pinId));
  } catch (error) {
    if (!(error instanceof UnknownPinError)) throw error;
    res.status(404).json({ error: error.message });
  }
});

apiRouter.get("/plex/auth/state", (_req, res) => {
  res.json(getPlexAuthState());
});

apiRouter.get("/plex/now-playing", async (_req, res) => {
  res.json(await getPlexNowPlaying());
});

apiRouter.get("/plex/history", async (req, res) => {
  const limit = Number(req.query.limit || 20);
  res.json(await getPlexHistory(limit));
});

apiRouter.get("/plex/art", artProxy({ label: "Plex", timeoutMs: 10000, allowedPaths: PLEX_ART_PATHS, resolveUpstream: plexArtUpstream }));
