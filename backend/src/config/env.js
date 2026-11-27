import fs from "node:fs";
import path from "node:path";
import { APP_DEFAULTS, SERVICE_DEFAULTS } from "./defaults.js";

// Resolved from this file, not the working directory, so the same files load
// whether the server is started from the repo root or from backend/.
// ENV_FILE (set by the systemd unit when a custom path is used) is read first.
// Variables already set in the environment (e.g. PORT=3001 in dev) win:
// loadEnvFile never overwrites them, and the first file to define a key wins
// over later ones.
const backendDir = path.resolve(import.meta.dirname, "../..");

if (process.env.ENV_FILE && !fs.existsSync(process.env.ENV_FILE)) {
  throw new Error(`ENV_FILE points to a missing file: ${process.env.ENV_FILE}`);
}

const envCandidates = [
  process.env.ENV_FILE,
  path.resolve(backendDir, "../.env"),
  path.resolve(backendDir, ".env")
].filter(Boolean);

for (const candidate of envCandidates) {
  if (fs.existsSync(candidate)) {
    process.loadEnvFile(candidate);
  }
}

export const asInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const ensureHttpUrl = (value, key) => {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("invalid protocol");
    }
    return value.replace(/\/$/, "");
  } catch {
    throw new Error(`Invalid URL for ${key}: ${value}`);
  }
};

export const parseCsv = (value) =>
  (value || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

export const parseMonitoredFilesystemPaths = (env = process.env) => {
  const raw =
    env.MONITORED_FILESYSTEM_PATHS ||
    env.MONITORED_FILESYSTEMS_MAP ||
    APP_DEFAULTS.MONITORED_FILESYSTEM_PATHS;

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("must be a JSON object");
    }
    const normalized = Object.fromEntries(
      Object.entries(parsed)
        .map(([fsName, paths]) => [
          String(fsName).trim(),
          Array.isArray(paths) ? paths.map((entry) => String(entry).trim()).filter(Boolean) : []
        ])
        .filter(([fsName]) => Boolean(fsName))
    );
    return normalized;
  } catch (error) {
    if (env.MONITORED_FILESYSTEM_PATHS || env.MONITORED_FILESYSTEMS_MAP) {
      console.warn(
        `[config] MONITORED_FILESYSTEM_PATHS is not valid JSON (${error.message}); using MONITORED_FILESYSTEMS/MONITORED_PATHS or the defaults instead.`
      );
    }
    const fallbackFilesystems = parseCsv(env.MONITORED_FILESYSTEMS || APP_DEFAULTS.MONITORED_FILESYSTEMS);
    const fallbackPaths = parseCsv(env.MONITORED_PATHS || APP_DEFAULTS.MONITORED_PATHS);
    if (!fallbackFilesystems.length) return {};
    return Object.fromEntries(
      fallbackFilesystems.map((fsName, index) => [fsName, index === 0 ? fallbackPaths : []])
    );
  }
};

const monitoredFilesystemPaths = parseMonitoredFilesystemPaths();

export const config = {
  port: asInt(process.env.PORT, APP_DEFAULTS.PORT),
  sqlitePath: process.env.SQLITE_PATH || APP_DEFAULTS.SQLITE_PATH,
  checkIntervalSec: asInt(process.env.CHECK_INTERVAL_SEC, APP_DEFAULTS.CHECK_INTERVAL_SEC),
  speedtestIntervalMin: asInt(process.env.SPEEDTEST_INTERVAL_MIN, APP_DEFAULTS.SPEEDTEST_INTERVAL_MIN),
  monitoredFilesystemPaths,
  monitoredFilesystems: Object.keys(monitoredFilesystemPaths),
  monitoredPaths: Object.values(monitoredFilesystemPaths).flat(),
  // Optional HTTP Basic auth for the whole dashboard; off unless both are set.
  dashboardAuth:
    process.env.DASHBOARD_USER || process.env.DASHBOARD_PASSWORD
      ? { user: process.env.DASHBOARD_USER || "", password: process.env.DASHBOARD_PASSWORD || "" }
      : null,
  pingTargets: (process.env.PING_TARGETS || APP_DEFAULTS.PING_TARGETS)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
};

export const buildServices = (env = process.env) =>
  Object.entries(SERVICE_DEFAULTS).map(([key, spec]) => {
    const urlEnv = `${key.toUpperCase()}_URL`;
    const serviceUrl = env[urlEnv] || spec.url;
    const token = spec.envKey ? env[spec.envKey] || "" : "";

    return {
      id: key,
      name: spec.name,
      type: spec.type,
      url: ensureHttpUrl(serviceUrl, urlEnv),
      authEnvKey: spec.envKey,
      urlEnvKey: urlEnv,
      token,
      // Services with an API key are enabled by the key; keyless ones by their URL.
      enabled: spec.envKey ? Boolean(token) : Boolean(env[urlEnv])
    };
  });

export const services = buildServices();

export const validateConfig = () => {
  if (!config.pingTargets.length) {
    throw new Error("PING_TARGETS must include at least one host");
  }
  if (config.dashboardAuth && (!config.dashboardAuth.user || !config.dashboardAuth.password)) {
    throw new Error("Set both DASHBOARD_USER and DASHBOARD_PASSWORD to enable login, or neither to disable it");
  }
};
