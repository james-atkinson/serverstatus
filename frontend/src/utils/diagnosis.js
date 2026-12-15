// Tells home-network problems from ISP ones by comparing ping targets on the
// local network (normally the router) with ones on the internet.

const LOCAL_PATTERNS = [
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^127\./,
  /^169\.254\./,
  /^f[cd][0-9a-f]{2}:/i, // IPv6 unique local
  /^fe80:/i, // IPv6 link local
  /^localhost$/i,
  /\.(lan|local|home|internal|home\.arpa)$/i
];

/** True for private addresses and local hostnames, e.g. 192.168.1.1 or router.lan. */
export const isLocalTarget = (target) => LOCAL_PATTERNS.some((pattern) => pattern.test(String(target)));

const NO_ROUTER_HINT = "Add your router's IP to PING_TARGETS to tell home-network problems from ISP ones.";

const ms = (value) => `${Math.round(value)} ms`;
const names = (checks) => checks.map((check) => check.target).join(", ");
const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Summarises the latest ping checks as { tone, title, detail }, where tone is
 * up | warn | down | unknown. `stats` (per target, from the history API)
 * supplies each target's usual (median) latency for spotting slowdowns.
 */
export const diagnose = (checks = [], stats = {}) => {
  if (!checks.length) return { tone: "unknown", title: "Waiting for ping results", detail: "" };

  const local = checks.filter((check) => isLocalTarget(check.target));
  const internet = checks.filter((check) => !isLocalTarget(check.target));
  const failing = (list) => list.filter((check) => !check.success);
  const usual = (check) => stats[check.target]?.p50Ms;
  // Twice the usual latency, and at least 20 ms more, so small jitter on a
  // fast link doesn't count.
  const slow = (check) => {
    const median = usual(check);
    return Boolean(check.success && typeof median === "number" && check.latencyMs > Math.max(median * 2, median + 20));
  };
  const routerFine = local.length > 0 && failing(local).length === 0;
  const routerText = routerFine ? `Your router answers (${ms(Math.max(...local.map((c) => c.latencyMs)))})` : "";

  const routerDown = local.length > 0 && failing(local).length === local.length;
  const internetDown = internet.length > 0 && failing(internet).length === internet.length;

  if (routerDown && (internetDown || !internet.length)) {
    return {
      tone: "down",
      title: "Can't reach your router",
      detail: `${names(local)} isn't answering, so the problem is likely your home network or the router itself.`
    };
  }
  if (routerDown) {
    // The internet works, so traffic is getting through the router.
    return {
      tone: "warn",
      title: "Router not answering pings",
      detail: `The internet still works, so ${names(local)} may ignore pings or have a new address. Check PING_TARGETS.`
    };
  }
  if (internetDown) {
    return {
      tone: "down",
      title: "Internet is down",
      detail: routerText ? `${routerText}, so the outage is likely on your ISP's side.` : NO_ROUTER_HINT
    };
  }
  if (failing(internet).length) {
    return {
      tone: "warn",
      title: `${names(failing(internet))} not answering`,
      detail: "Other internet targets respond, so this is likely that host or its route, not your connection."
    };
  }
  if (failing(local).length) {
    return {
      tone: "warn",
      title: `${names(failing(local))} not answering`,
      detail: "Other local targets respond."
    };
  }

  const slowLocal = local.find(slow);
  if (slowLocal) {
    return {
      tone: "warn",
      title: "Home network slower than usual",
      detail: `${slowLocal.target} ${ms(slowLocal.latencyMs)}, usually ${ms(usual(slowLocal))}.`
    };
  }
  const slowInternet = internet.find(slow);
  if (slowInternet) {
    return {
      tone: "warn",
      title: "Internet slower than usual",
      detail:
        `${slowInternet.target} ${ms(slowInternet.latencyMs)}, usually ${ms(usual(slowInternet))}` +
        (routerFine ? ". Your router is normal, so this is likely congestion at your ISP." : ".")
    };
  }

  const parts = [];
  if (local.length) parts.push(`Router ${ms(average(local.map((c) => c.latencyMs)))}`);
  if (internet.length) parts.push(`internet ${ms(average(internet.map((c) => c.latencyMs)))}`);
  return {
    tone: "up",
    title: "Connection healthy",
    detail: local.length ? parts.join(" · ") : `${parts.join(" · ")}. ${NO_ROUTER_HINT}`
  };
};
