import { Router } from "express";
import { getBuffer } from "../lib/http.js";
import { getSystemHealth } from "../services/systemHealth.js";
import { getConfiguredServices } from "../services/mediaServices.js";
import { getMediaSummary } from "../services/mediaSummary.js";
import { config, services } from "../config/env.js";
import { checkPlexDeviceAuthStatus, getPlexAuthState, startPlexDeviceAuth } from "../services/plexAuth.js";
import { getPlexHistory, getPlexNowPlaying } from "../services/plexData.js";
import { getPlexConnection } from "../services/plexAuth.js";
import { runAndSaveSpeedTest } from "../services/networkTelemetry.js";
import {
  latestNetworkChecks,
  latestServiceChecks,
  latestSpeedTest,
  networkHistory,
  speedHistory
} from "../db/repositories.js";

// Express 5 forwards rejected promises from async handlers to the error
// middleware, so handlers below don't need their own try/catch.

const asHours = (range) => {
  if (range === "7d") return 24 * 7;
  if (range === "30d") return 24 * 30;
  return 24;
};

// Artwork paths from Sonarr/Radarr/Plex are versioned (cache-busting query or
// timestamp), so browsers can keep them for a day.
const ART_CACHE_CONTROL = "public, max-age=86400";

const serviceById = (id) => services.find((service) => service.id === id);

/**
 * Proxies an image from an upstream server, adding its credentials so they
 * never reach the browser. `resolveUpstream` returns { baseUrl, headers,
 * params } or null when that upstream isn't configured.
 */
const artProxy = ({ label, timeoutMs, resolveUpstream }) => async (req, res) => {
  const artPath = String(req.query.path || "");
  if (!artPath || !artPath.startsWith("/")) {
    res.status(400).json({ error: "Invalid art path" });
    return;
  }
  const upstream = resolveUpstream();
  if (!upstream) {
    res.status(404).json({ error: `${label} is not configured` });
    return;
  }
  const art = await getBuffer(`${upstream.baseUrl}${artPath}`, {
    headers: upstream.headers,
    params: upstream.params,
    timeoutMs
  });
  res.setHeader("content-type", art.contentType || "image/jpeg");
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
    ? {
        baseUrl: connection.url,
        headers: { "X-Plex-Token": connection.token },
        params: { "X-Plex-Token": connection.token }
      }
    : null;
};

export const apiRouter = Router();

apiRouter.get("/health/system", async (_req, res) => {
  res.json(await getSystemHealth());
});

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

apiRouter.get("/media/sonarr/art", artProxy({ label: "Sonarr", timeoutMs: 8000, resolveUpstream: arrArtUpstream("sonarr") }));
apiRouter.get("/media/radarr/art", artProxy({ label: "Radarr", timeoutMs: 8000, resolveUpstream: arrArtUpstream("radarr") }));

apiRouter.get("/network/current", async (_req, res) => {
  const [checks, speed] = await Promise.all([latestNetworkChecks(), latestSpeedTest()]);
  const configuredTargets = new Set(config.pingTargets);
  const filteredChecks = checks.filter((check) => configuredTargets.has(check.target));
  res.json({ checks: filteredChecks, speed });
});

apiRouter.get("/network/history", (req, res) => {
  const hours = asHours(req.query.range);
  const history = networkHistory({ hours, targets: config.pingTargets });
  res.json({
    // Averaged buckets per target (at most HISTORY_MAX_POINTS each), not raw checks.
    network: history.points,
    bucketSec: history.bucketSec,
    speed: speedHistory({ hours }),
    uptimePct: history.uptimePct,
    uptimeByTarget: history.uptimeByTarget
  });
});

apiRouter.post("/network/speedtest", async (_req, res) => {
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

apiRouter.post("/plex/auth/start", async (_req, res) => {
  res.json(await startPlexDeviceAuth());
});

apiRouter.get("/plex/auth/status", async (req, res) => {
  const pinId = String(req.query.pinId || "");
  if (!pinId) {
    res.status(400).json({ error: "pinId is required" });
    return;
  }
  res.json(await checkPlexDeviceAuthStatus(pinId));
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

apiRouter.get("/plex/art", artProxy({ label: "Plex", timeoutMs: 10000, resolveUpstream: plexArtUpstream }));
