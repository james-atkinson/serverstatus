import { config } from "../config/env.js";
import { checkServices } from "../services/mediaServices.js";
import { runPingChecks, runSpeedTest } from "../services/networkTelemetry.js";
import { saveNetworkChecks, saveServiceChecks, saveSpeedTest } from "../db/repositories.js";
import { every } from "./every.js";

const MIN_CHECK_INTERVAL_SEC = 10;
const MIN_SPEEDTEST_INTERVAL_MIN = 1;

const runServiceChecks = async () => {
  await saveServiceChecks(await checkServices());
};

const runNetworkChecks = async () => {
  await saveNetworkChecks(await runPingChecks());
};

const runSpeedChecks = async () => {
  await saveSpeedTest(await runSpeedTest());
};

export const startScheduler = async () => {
  const checkMs = Math.max(MIN_CHECK_INTERVAL_SEC, config.checkIntervalSec) * 1000;
  const speedMs = Math.max(MIN_SPEEDTEST_INTERVAL_MIN, config.speedtestIntervalMin) * 60 * 1000;

  const jobs = [
    every("service-checks", checkMs, runServiceChecks),
    every("network-checks", checkMs, runNetworkChecks),
    every("speedtest", speedMs, runSpeedChecks)
  ];

  // Run each job once at startup, in order, so the dashboard has data right away.
  for (const job of jobs) {
    await job.run();
  }
};
