import { config } from "../config/env.js";
import { checkServices } from "../services/mediaServices.js";
import { runAndSaveSpeedTest, runPingChecks } from "../services/networkTelemetry.js";
import {
  DIRECTORY_SIZE_INTERVAL_MS,
  SYSTEM_SAMPLE_INTERVAL_MS,
  refreshDirectorySizes,
  sampleSystemMetrics
} from "../services/systemHealth.js";
import { latestSpeedTest, pruneOldData, saveNetworkChecks, saveServiceChecks } from "../db/repositories.js";
import { addNetUsage } from "../db/networkInsights.js";
import { every } from "./every.js";

const MIN_CHECK_INTERVAL_SEC = 10;
const MIN_SPEEDTEST_INTERVAL_MIN = 1;
const RETENTION_INTERVAL_MS = 60 * 60 * 1000;

const runRetention = async () => {
  const removed = pruneOldData();
  const total = Object.values(removed).reduce((sum, count) => sum + count, 0);
  if (total) console.log(`[retention] removed ${total} old rows`, removed);
};

// Each sample adds the bytes moved since the previous one to the per-minute total.
const runSystemSample = async () => {
  const sample = await sampleSystemMetrics();
  if (sample.traffic) addNetUsage(Date.now(), sample.traffic);
};

const runServiceChecks = async () => {
  saveServiceChecks(await checkServices());
};

const runNetworkChecks = async () => {
  saveNetworkChecks(await runPingChecks());
};

/** True when the newest stored speed test is younger than one interval. */
export const hasRecentSpeedTest = (intervalMs, now = Date.now()) => {
  const latest = latestSpeedTest();
  return Boolean(latest && now - Date.parse(latest.ts) < intervalMs);
};

export const startScheduler = async () => {
  const checkMs = Math.max(MIN_CHECK_INTERVAL_SEC, config.checkIntervalSec) * 1000;
  const speedMs = Math.max(MIN_SPEEDTEST_INTERVAL_MIN, config.speedtestIntervalMin) * 60 * 1000;

  const system = every("system-sample", SYSTEM_SAMPLE_INTERVAL_MS, runSystemSample);
  const directories = every("directory-sizes", DIRECTORY_SIZE_INTERVAL_MS, refreshDirectorySizes);
  const retention = every("retention", RETENTION_INTERVAL_MS, runRetention);
  const services = every("service-checks", checkMs, runServiceChecks);
  const network = every("network-checks", checkMs, runNetworkChecks);
  const speed = every("speedtest", speedMs, runAndSaveSpeedTest);

  // Startup runs, so the dashboard has data right away. Directory sizes can
  // take minutes on a large library, so they run in the background.
  directories.run();
  for (const job of [system, retention, services, network]) {
    await job.run();
  }
  // Restarts (e.g. node --watch in dev) shouldn't each trigger a 25 MB download.
  if (hasRecentSpeedTest(speedMs)) {
    console.log("[speedtest] recent result found, skipping startup run");
  } else {
    await speed.run();
  }
};
