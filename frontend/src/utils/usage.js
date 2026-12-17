// Labels and summaries for bandwidth used per day (or per hour), as returned
// in /api/network/history `usage.periods`.

const dayDate = (day) => new Date(`${day}T00:00:00`);

/** "Wed, Dec 3", or "14:00–15:00" for an hour. The current period reads "so far". */
export const usagePeriodLabel = (period, unit, { current = false } = {}) => {
  if (unit === "day") {
    if (current) return "Today, so far";
    return dayDate(period.day).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  }
  const start = new Date(period.start);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const time = (date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return current ? `${time(start)}, so far` : `${time(start)}–${time(end)}`;
};

/** Short label for the busiest period: "Dec 3", or "14:00" for an hour. */
export const shortPeriodLabel = (period, unit) =>
  unit === "day"
    ? dayDate(period.day).toLocaleDateString([], { month: "short", day: "numeric" })
    : new Date(period.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** The period with the most traffic (download plus upload), or null when nothing was recorded. */
export const busiestPeriod = (periods = []) => {
  let best = null;
  for (const period of periods) {
    const total = period.rxBytes + period.txBytes;
    if (total > 0 && (!best || total > best.rxBytes + best.txBytes)) best = period;
  }
  return best;
};
