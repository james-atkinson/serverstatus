import { cached } from "../lib/cache.js";
import { getJson } from "../lib/http.js";
import { getPlexAuthState, getPlexConnection } from "./plexAuth.js";

const PLEX_TIMEOUT_MS = 10000;
const ACCOUNTS_TTL_MS = 60 * 60 * 1000;

export const asArray = (value) => {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
};

const fetchPlexServerId = async () => {
  const auth = getPlexAuthState();
  if (auth?.serverId) return auth.serverId;

  const connection = getPlexConnection();
  if (!connection?.url || !connection?.token) return null;

  try {
    const data = await getJson(`${connection.url}/`, {
      headers: { "X-Plex-Token": connection.token },
      params: { "X-Plex-Token": connection.token },
      timeoutMs: PLEX_TIMEOUT_MS
    });
    const container = data?.MediaContainer || {};
    return container.machineIdentifier || container.clientIdentifier || null;
  } catch {
    return null;
  }
};

/** Plex Web link for an item. Pure: pass the server id (null links without one). */
export const buildPlexWebUrl = (entry, serverId) => {
  const key = entry?.key || (entry?.ratingKey ? `/library/metadata/${entry.ratingKey}` : null);
  if (!key) return null;
  if (serverId) {
    return `https://app.plex.tv/desktop/#!/server/${encodeURIComponent(serverId)}/details?key=${encodeURIComponent(key)}`;
  }
  return `https://app.plex.tv/desktop/#!/details?key=${encodeURIComponent(key)}`;
};

export const pickArt = (entry) => {
  const candidates = [
    entry?.grandparentThumb,
    entry?.parentThumb,
    entry?.thumb,
    entry?.art
  ].filter(Boolean);
  const selected = candidates[0] || null;
  if (!selected) return { artPath: null, artUrl: null };
  if (selected.startsWith("http://") || selected.startsWith("https://")) {
    return { artPath: null, artUrl: selected };
  }
  return { artPath: selected, artUrl: null };
};

const fetchPlexContainer = async (endpoint, params = {}) => {
  const connection = getPlexConnection();
  if (!connection) {
    throw new Error("Plex is not connected");
  }

  const data = await getJson(`${connection.url}${endpoint}`, {
    headers: { "X-Plex-Token": connection.token },
    params: { ...params, "X-Plex-Token": connection.token },
    timeoutMs: PLEX_TIMEOUT_MS
  });
  return data?.MediaContainer || {};
};

/** Maps the server's /accounts list to { id: name }. */
export const accountNamesById = (container) =>
  new Map(
    asArray(container?.Account)
      .filter((account) => account?.id !== undefined && account?.name)
      .map((account) => [String(account.id), account.name])
  );

// Account names rarely change; cached so history requests don't refetch them.
// Failures aren't cached (fetchPlexContainer throws), so a later call retries.
const getAccountNames = cached(ACCOUNTS_TTL_MS, async () => accountNamesById(await fetchPlexContainer("/accounts")));

export const getPlexNowPlaying = async () => {
  const container = await fetchPlexContainer("/status/sessions");
  const sessions = [
    ...asArray(container.Metadata),
    ...asArray(container.Video),
    ...asArray(container.Track),
    ...asArray(container.Photo)
  ];
  const serverId = await fetchPlexServerId();

  return sessions.map((entry) => {
    const user = asArray(entry.User)[0] || {};
    const player = asArray(entry.Player)[0] || {};
    const session = asArray(entry.Session)[0] || {};
    const duration = Number(entry.duration || 0);
    const viewOffset = Number(entry.viewOffset || 0);
    const progressPct = duration > 0 ? Number(((viewOffset / duration) * 100).toFixed(2)) : 0;
    const art = pickArt(entry);

    return {
      sessionId: session.id || null,
      user: user.title || "Unknown User",
      title: entry.title || "Unknown Title",
      grandparentTitle: entry.grandparentTitle || null,
      type: entry.type || null,
      client: player.product || player.title || "Unknown Client",
      state: player.state || "unknown",
      progressPct,
      startedAt: entry.lastViewedAt || null,
      artPath: art.artPath,
      artUrl: art.artUrl,
      appUrl: buildPlexWebUrl(entry, serverId)
    };
  });
};

export const getPlexHistory = async (limit = 20) => {
  const container = await fetchPlexContainer("/status/sessions/history/all", {
    sort: "viewedAt:desc",
    "X-Plex-Container-Start": 0,
    "X-Plex-Container-Size": Math.max(1, Math.min(100, Number(limit) || 20))
  });
  const videos = [...asArray(container.Metadata), ...asArray(container.Video)];
  const [serverId, accountNames] = await Promise.all([
    fetchPlexServerId(),
    getAccountNames().catch(() => new Map())
  ]);

  return videos.map((entry) => {
    const title = entry.title || "Unknown Title";
    const seriesTitle = entry.grandparentTitle || null;
    const art = pickArt(entry);

    return {
      historyId: entry.ratingKey || null,
      user:
        accountNames.get(String(entry.accountID)) ||
        (entry.accountID !== undefined ? `Account ${entry.accountID}` : "Unknown User"),
      title,
      grandparentTitle: seriesTitle,
      type: entry.type || null,
      playedAt: entry.viewedAt ? new Date(Number(entry.viewedAt) * 1000).toISOString() : null,
      durationMs: entry.duration ? Number(entry.duration) : null,
      viewOffsetMs: entry.viewOffset ? Number(entry.viewOffset) : null,
      artPath: art.artPath,
      artUrl: art.artUrl,
      appUrl: buildPlexWebUrl(entry, serverId)
    };
  });
};
