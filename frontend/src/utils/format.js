// Display formatting shared by every card. Each function returns "n/a" (or a
// caller-supplied fallback) for missing or invalid input rather than throwing.

const isNum = (value) => typeof value === "number" && Number.isFinite(value);

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

/** 1536 -> "1.5 KB" (binary multiples, as `du`/`df` report them). */
export const formatBytes = (bytes, { digits = 1 } = {}) => {
  if (!isNum(bytes) || bytes < 0) return "n/a";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? Math.round(value) : value.toFixed(digits)} ${BYTE_UNITS[unit]}`;
};

/** Bytes per second -> "12.3 MB/s". */
export const formatRate = (bytesPerSec) => (isNum(bytesPerSec) && bytesPerSec >= 0 ? `${formatBytes(bytesPerSec)}/s` : "n/a");

/** 0.2134 or 21.34 -> "21%". Pass `fraction: true` for 0..1 input. */
export const formatPercent = (value, { fraction = false, digits = 0 } = {}) => {
  if (!isNum(value)) return "n/a";
  return `${(fraction ? value * 100 : value).toFixed(digits)}%`;
};

/** Seconds -> "2h 7m", "3d 4h", "45s". */
export const formatDuration = (seconds) => {
  if (!isNum(seconds) || seconds < 0) return "n/a";
  const s = Math.floor(seconds);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m`;
  return `${s}s`;
};

/** A number with a unit, rounded: (35.07, "ms") -> "35 ms". */
export const formatNumber = (value, unit = "", { digits = 0 } = {}) =>
  isNum(value) ? `${value.toFixed(digits)}${unit ? ` ${unit}` : ""}` : "n/a";

/** Load averages [2.41, 2.7, 2.6] -> "2.41 2.70 2.60". */
export const formatLoad = (values) =>
  Array.isArray(values) && values.length ? values.map((value) => Number(value).toFixed(2)).join(" ") : "n/a";

const toDate = (value) => {
  if (value instanceof Date) return value;
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const DAY_MS = 24 * 60 * 60 * 1000;

/** Clock time, e.g. "10:43". */
export const formatClock = (value) => {
  const date = toDate(value);
  return date ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "n/a";
};

/** Past timestamps: "just now", "5m ago", "3h ago", "yesterday", "4d ago", then a date. */
export const formatTimeAgo = (value, now = new Date()) => {
  const date = toDate(value);
  if (!date) return "n/a";
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m ago`;
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (days === 0) return `${Math.round(seconds / 3600)}h ago`;
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
};

/** Future timestamps: "today 9:00 PM", "tomorrow 8:00 PM", "in 3 days", "in 2 weeks", "in 2 months". */
export const formatUpcoming = (value, now = new Date()) => {
  const date = toDate(value);
  if (!date) return "n/a";
  const days = Math.round((startOfDay(date) - startOfDay(now)) / DAY_MS);
  if (days <= 0) return `today ${formatClock(date)}`;
  if (days === 1) return `tomorrow ${formatClock(date)}`;
  if (days < 7) return `in ${days} days`;
  if (days < 30) {
    const weeks = Math.round(days / 7);
    return `in ${weeks} ${weeks === 1 ? "week" : "weeks"}`;
  }
  const months = Math.round(days / 30);
  return `in ${months} ${months === 1 ? "month" : "months"}`;
};

/** "S02E04" style episode code. */
export const formatEpisode = (season, episode) =>
  isNum(season) && isNum(episode) ? `S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}` : "";
