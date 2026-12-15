import os from "node:os";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { promisify } from "node:util";
import si from "systeminformation";
import { config } from "../config/env.js";
import { trafficDelta } from "../db/networkInsights.js";

const execFileAsync = promisify(execFile);

// systeminformation reports CPU, disk and network *rates* over the time since
// the previous call, so metrics are sampled on a fixed interval by the
// scheduler. Requests then read the latest sample, and several open tabs no
// longer skew each other's measurement windows.
export const SYSTEM_SAMPLE_INTERVAL_MS = 15 * 1000;
// `du` walks every file under a path, which is slow on a large media library.
export const DIRECTORY_SIZE_INTERVAL_MS = 30 * 60 * 1000;

let latestSample = null;
let previousCounters = null;
let osInfoPromise = null;
const directorySizes = new Map(); // path -> { bytes, measuredAt }

const pickPrimaryNic = (stats) => {
  if (!Array.isArray(stats) || !stats.length) return null;
  const nonLoopback = stats.filter((entry) => entry.iface && entry.iface !== "lo" && !entry.iface.startsWith("lo"));
  return nonLoopback[0] || stats[0] || null;
};

const getDirectorySizeBytes = async (targetPath) => {
  try {
    const { stdout } = await execFileAsync("du", ["-sk", "--", targetPath]);
    const sizeInKiB = Number.parseInt((stdout || "").trim().split(/\s+/)[0], 10);
    if (!Number.isFinite(sizeInKiB) || sizeInKiB < 0) return null;
    return sizeInKiB * 1024;
  } catch {
    return null;
  }
};

const getFilesystemUsageByName = async (filesystemName) => {
  try {
    const { stdout } = await execFileAsync("df", ["-B1", filesystemName]);
    const lines = (stdout || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length < 2) return null;
    const cols = lines[1].split(/\s+/);
    if (cols.length < 6) return null;
    const total = Number(cols[1] || 0);
    const used = Number(cols[2] || 0);
    const free = Number(cols[3] || 0);
    const usePctRaw = String(cols[4] || "0").replace("%", "");
    const usePct = Number.parseFloat(usePctRaw);
    const mount = cols.slice(5).join(" ");
    return {
      total: Number.isFinite(total) ? total : 0,
      used: Number.isFinite(used) ? used : 0,
      free: Number.isFinite(free) ? free : 0,
      usePct: Number.isFinite(usePct) ? Number(usePct.toFixed(2)) : 0,
      mount: mount || ""
    };
  } catch {
    return null;
  }
};

const getFilesystemUsageFromPath = async (targetPath) => {
  try {
    const stat = await fs.statfs(targetPath);
    const blockSize = Number(stat.bsize || stat.frsize || 0);
    const total = Number(stat.blocks || 0) * blockSize;
    const free = Number(stat.bavail || stat.bfree || 0) * blockSize;
    const used = Math.max(0, total - free);
    const usePct = total > 0 ? Number(((used / total) * 100).toFixed(2)) : 0;
    return { total, used, free, usePct };
  } catch {
    return null;
  }
};

/** Takes a metrics sample. Called by the scheduler every SYSTEM_SAMPLE_INTERVAL_MS. */
export const sampleSystemMetrics = async () => {
  osInfoPromise ??= si.osInfo().catch(() => null);
  const monitoredFilesystemPaths = config.monitoredFilesystemPaths || {};
  const monitoredPaths = Object.values(monitoredFilesystemPaths).flat();

  const [cpuLoad, mem, fsSize, disksIo, fsStats, netStats, osInfo, configuredFsUsage, pathUsage] = await Promise.all([
    si.currentLoad(),
    si.mem(),
    si.fsSize(),
    si.disksIO(),
    si.fsStats(),
    si.networkStats(),
    osInfoPromise,
    Promise.all(
      Object.keys(monitoredFilesystemPaths).map(async (name) => [name, await getFilesystemUsageByName(name)])
    ).then((entries) => new Map(entries)),
    Promise.all(monitoredPaths.map(async (target) => [target, await getFilesystemUsageFromPath(target)])).then(
      (entries) => new Map(entries)
    )
  ]);

  // Cumulative byte counters of the primary interface; the change since the
  // previous sample is recorded as traffic (null on the first sample).
  const nic = pickPrimaryNic(netStats);
  const counters = nic ? { iface: nic.iface, rxBytes: Number(nic.rx_bytes), txBytes: Number(nic.tx_bytes) } : null;
  const traffic = trafficDelta(previousCounters, counters);
  previousCounters = counters;

  latestSample = { cpuLoad, mem, fsSize, disksIo, fsStats, netStats, osInfo, configuredFsUsage, pathUsage, traffic };
  return latestSample;
};

/** Measures monitored directory sizes one at a time. Called every DIRECTORY_SIZE_INTERVAL_MS. */
export const refreshDirectorySizes = async () => {
  for (const target of Object.values(config.monitoredFilesystemPaths || {}).flat()) {
    directorySizes.set(target, { bytes: await getDirectorySizeBytes(target), measuredAt: new Date().toISOString() });
  }
};

const buildFilesystems = (sample) => {
  const monitoredFilesystemPaths = config.monitoredFilesystemPaths || {};
  const configuredFs = new Set(Object.keys(monitoredFilesystemPaths));
  const { fsSize, configuredFsUsage, pathUsage } = sample;

  const allFilesystems = (fsSize || []).map((entry) => ({
    fs: entry.fs || entry.mount || "unknown",
    mount: entry.mount || "",
    total: entry.size,
    used: entry.used,
    free: Math.max(0, entry.size - entry.used),
    usePct: Number((entry.use ?? (entry.used / entry.size) * 100).toFixed(2))
  }));

  const filesystemMonitors = allFilesystems
    .filter((entry) => !configuredFs.size || configuredFs.has(entry.fs))
    .map((entry) => {
      const usage = configuredFsUsage.get(entry.fs);
      return {
        id: `fs:${entry.fs}`,
        label: entry.fs,
        path: entry.mount || entry.fs,
        ...entry,
        total: usage?.total || entry.total,
        used: usage?.used || entry.used,
        free: usage?.free || entry.free,
        usePct: Number((usage?.usePct ?? entry.usePct).toFixed(2)),
        mount: usage?.mount || entry.mount || "",
        paths: []
      };
    });

  const mountCandidates = allFilesystems.slice().sort((a, b) => (b.mount || "").length - (a.mount || "").length);
  const pathMonitors = Object.entries(monitoredFilesystemPaths).flatMap(([filesystemName, paths]) =>
    (paths || []).map((targetPath) => {
      const matched = mountCandidates.find((entry) => {
        const mount = entry.mount || "/";
        return (
          targetPath === mount || targetPath.startsWith(`${mount}/`) || (mount === "/" && targetPath.startsWith("/"))
        );
      });
      const measured = directorySizes.get(targetPath);
      const directoryBytes = measured?.bytes ?? null;
      const configuredFilesystem = allFilesystems.find((entry) => entry.fs === filesystemName);
      const usageFromPath = pathUsage.get(targetPath);
      const total = configuredFilesystem?.total || usageFromPath?.total || matched?.total || 0;

      return {
        id: `path:${filesystemName}:${targetPath}`,
        label: targetPath,
        path: targetPath,
        fs: filesystemName,
        mount: configuredFilesystem?.mount || matched?.mount || "",
        filesystemTotal: usageFromPath?.total || 0,
        filesystemUsed: usageFromPath?.used || 0,
        filesystemFree: usageFromPath?.free || 0,
        filesystemUsePct: usageFromPath?.usePct || 0,
        directoryBytes,
        directoryMeasuredAt: measured?.measuredAt ?? null,
        usePctOfFilesystem: total && directoryBytes !== null ? Number(((directoryBytes / total) * 100).toFixed(2)) : 0
      };
    })
  );

  const fsByName = new Map(filesystemMonitors.map((entry) => [entry.fs, entry]));
  for (const pathMonitor of pathMonitors) {
    if (!fsByName.has(pathMonitor.fs)) {
      const fallback = allFilesystems.find((entry) => entry.fs === pathMonitor.fs);
      const usage = configuredFsUsage.get(pathMonitor.fs);
      fsByName.set(pathMonitor.fs, {
        id: `fs:${pathMonitor.fs}`,
        label: pathMonitor.fs,
        path: usage?.mount || fallback?.mount || pathMonitor.mount || pathMonitor.fs,
        fs: pathMonitor.fs,
        mount: usage?.mount || fallback?.mount || pathMonitor.mount || "",
        total: usage?.total || fallback?.total || pathMonitor.filesystemTotal || 0,
        used: usage?.used || fallback?.used || pathMonitor.filesystemUsed || 0,
        free: usage?.free || fallback?.free || pathMonitor.filesystemFree || 0,
        usePct: usage?.usePct || fallback?.usePct || pathMonitor.filesystemUsePct || 0,
        paths: []
      });
    }
    fsByName.get(pathMonitor.fs).paths.push(pathMonitor);
  }

  return Array.from(fsByName.values());
};

const rate = (value) => {
  const number = Number(value);
  // systeminformation reports -1 or null before it has two samples to compare.
  return Number.isFinite(number) && number > 0 ? number : 0;
};

export const getSystemHealth = async () => {
  const sample = latestSample || (await sampleSystemMetrics());
  const { cpuLoad, mem, disksIo, fsStats, netStats, osInfo } = sample;
  const primaryNic = pickPrimaryNic(netStats);

  return {
    hostname: os.hostname(),
    uptimeSec: os.uptime(),
    lastBootAt: new Date(Date.now() - os.uptime() * 1000).toISOString(),
    kernelVersion: osInfo?.kernel || os.release(),
    loadAvg: os.loadavg(),
    cpuUsagePct: Number(cpuLoad.currentLoad.toFixed(2)),
    memory: {
      total: mem.total,
      // `used` from systeminformation includes reclaimable page cache, which
      // makes memory look nearly full on any busy server. `active` doesn't.
      used: mem.active,
      free: mem.available,
      cache: mem.buffcache ?? null
    },
    diskIo: {
      readBytesSec: rate(fsStats?.rx_sec),
      writeBytesSec: rate(fsStats?.wx_sec),
      readOpsSec: rate(disksIo?.rIO_sec),
      writeOpsSec: rate(disksIo?.wIO_sec),
      tps: rate(disksIo?.tIO_sec)
    },
    network: {
      iface: primaryNic?.iface || null,
      rxBytesSec: rate(primaryNic?.rx_sec),
      txBytesSec: rate(primaryNic?.tx_sec),
      rxDropped: Number(primaryNic?.rx_dropped || 0),
      txDropped: Number(primaryNic?.tx_dropped || 0),
      rxErrors: Number(primaryNic?.rx_errors || 0),
      txErrors: Number(primaryNic?.tx_errors || 0)
    },
    filesystems: buildFilesystems(sample)
  };
};
