import os from "node:os";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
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

/**
 * Parses `du -k -d 1 <target>` output into the target's total and its
 * immediate subfolders (largest first). `filesBytes` is what's left over:
 * files directly inside the target. Returns null when du gave no total line
 * (the target is missing or unreadable).
 */
export const parseDuOutput = (stdout, targetPath) => {
  const target = path.resolve(targetPath);
  let totalBytes = null;
  const folders = [];
  for (const line of String(stdout || "").split("\n")) {
    const tab = line.indexOf("\t");
    if (tab < 1) continue;
    const kib = Number(line.slice(0, tab));
    if (!Number.isInteger(kib) || kib < 0) continue;
    const entryPath = line.slice(tab + 1);
    if (path.resolve(entryPath) === target) totalBytes = kib * 1024;
    else folders.push({ name: path.basename(entryPath), bytes: kib * 1024 });
  }
  if (totalBytes === null) return null;
  folders.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  const inFolders = folders.reduce((sum, folder) => sum + folder.bytes, 0);
  return { totalBytes, filesBytes: Math.max(0, totalBytes - inFolders), folders };
};

// One level deep costs the same as `du -s` (du walks the whole tree either
// way) but also gives each subfolder's size for the folder breakdown.
const measureDirectory = async (targetPath) => {
  let stdout;
  let incomplete = false;
  try {
    ({ stdout } = await execFileAsync("du", ["-k", "-d", "1", "--", targetPath], { maxBuffer: 16 * 1024 * 1024 }));
  } catch (error) {
    // du exits non-zero when some entries are unreadable, but still reports the rest.
    stdout = error.stdout;
    incomplete = true;
  }
  const parsed = parseDuOutput(stdout, targetPath);
  return parsed ? { ...parsed, incomplete } : null;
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
    si.cpuCurrentLoad(),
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
// One du run per path at a time: the scheduled job and on-demand refreshes
// share an in-flight measurement instead of walking the same tree twice.
const inFlight = new Map();

const measureAndStore = (target) => {
  if (!inFlight.has(target)) {
    const run = (async () => {
      try {
        const measured = await measureDirectory(target);
        directorySizes.set(target, {
          bytes: measured?.totalBytes ?? null,
          measuredAt: new Date().toISOString(),
          breakdown: measured
        });
      } finally {
        inFlight.delete(target);
      }
    })();
    inFlight.set(target, run);
  }
  return inFlight.get(target);
};

export const refreshDirectorySizes = async (targets = monitoredPaths()) => {
  for (const target of targets) {
    await measureAndStore(target);
  }
};

/** A measurement this recent is returned as-is rather than running du again. */
export const REMEASURE_MIN_AGE_MS = 5 * 1000;

/**
 * Measures one monitored path now (or joins a measurement already running)
 * and returns its fresh breakdown. Returns null for unconfigured paths.
 */
export const remeasureFolder = async (targetPath, configured = monitoredPaths(), now = Date.now()) => {
  if (!configured.includes(targetPath)) return null;
  const measuredAt = Date.parse(directorySizes.get(targetPath)?.measuredAt ?? "");
  if (!(now - measuredAt < REMEASURE_MIN_AGE_MS)) await measureAndStore(targetPath);
  return getFolderBreakdown(targetPath, configured);
};

const monitoredPaths = () => Object.values(config.monitoredFilesystemPaths || {}).flat();

/**
 * The latest subfolder breakdown for a monitored path, from the scheduled
 * measurement (requests never run du). Returns null for any path that isn't
 * configured, so this can't be used to browse the filesystem.
 */
export const getFolderBreakdown = (targetPath, configured = monitoredPaths()) => {
  if (!configured.includes(targetPath)) return null;
  const measured = directorySizes.get(targetPath);
  return {
    path: targetPath,
    measuredAt: measured?.measuredAt ?? null,
    // Not measured yet (the job runs at startup, then every 30 min).
    measuring: !measured,
    // A measurement is running now; its result replaces this one when done.
    updating: inFlight.has(targetPath),
    found: Boolean(measured?.breakdown),
    totalBytes: measured?.breakdown?.totalBytes ?? null,
    filesBytes: measured?.breakdown?.filesBytes ?? 0,
    incomplete: measured?.breakdown?.incomplete ?? false,
    folders: measured?.breakdown?.folders ?? []
  };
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
