import { getJson, postJson } from "../lib/http.js";
import { getKv, setKv } from "../db/repositories.js";
import { services } from "../config/env.js";

const PLEX_CLIENT_ID = "media-server-status-local";
const PLEX_HEADERS = {
  Accept: "application/json",
  "X-Plex-Product": "Media Server Status",
  "X-Plex-Version": "0.1.0",
  "X-Plex-Client-Identifier": PLEX_CLIENT_ID,
  "X-Plex-Device": "Web",
  "X-Plex-Device-Name": "Media Status Dashboard"
};

const PLEX_TV_URL = "https://plex.tv";
const PLEX_TV_TIMEOUT_MS = 10000;

const serviceById = Object.fromEntries(services.map((service) => [service.id, service]));

const PLEX_AUTH_KEY = "plex_auth";
const readPlexAuth = () => getKv(PLEX_AUTH_KEY) || {};

const getHost = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
};

// PINs this server created, so the status endpoint can't be used to poll
// arbitrary plex.tv PINs. pinId -> expiry (epoch ms).
const PIN_FALLBACK_TTL_MS = 30 * 60 * 1000;
const issuedPins = new Map();

export class UnknownPinError extends Error {
  constructor() {
    super("Unknown or expired Plex PIN; start the Plex connection again");
    this.name = "UnknownPinError";
  }
}

const forgetExpiredPins = (now = Date.now()) => {
  for (const [pinId, expiresAt] of issuedPins) if (expiresAt <= now) issuedPins.delete(pinId);
};

export const startPlexDeviceAuth = async () => {
  const pin = await postJson(`${PLEX_TV_URL}/api/v2/pins?strong=true`, {
    headers: PLEX_HEADERS,
    timeoutMs: PLEX_TV_TIMEOUT_MS
  });
  forgetExpiredPins();
  const expiresAt = Date.parse(pin.expiresAt || "");
  issuedPins.set(String(pin.id), Number.isFinite(expiresAt) ? expiresAt : Date.now() + PIN_FALLBACK_TTL_MS);
  return {
    pinId: pin.id,
    code: pin.code,
    authUrl: `https://app.plex.tv/auth#?clientID=${encodeURIComponent(PLEX_CLIENT_ID)}&code=${encodeURIComponent(pin.code)}`,
    expiresAt: pin.expiresAt || null
  };
};

const resolvePlexServer = async (accountToken) => {
  const data = await getJson(`${PLEX_TV_URL}/api/v2/resources?includeHttps=1&includeRelay=1`, {
    headers: { ...PLEX_HEADERS, "X-Plex-Token": accountToken },
    timeoutMs: PLEX_TV_TIMEOUT_MS
  });
  const resources = Array.isArray(data) ? data : [];
  const plexService = serviceById.plex;
  const preferredHost = getHost(plexService?.url || "");
  const servers = resources.filter((item) => (item?.provides || "").includes("server"));

  const matchedByHost = preferredHost
    ? servers.find((server) => (server.connections || []).some((conn) => getHost(conn.uri) === preferredHost))
    : null;
  const selected = matchedByHost || servers.find((server) => server.owned) || servers[0] || null;
  if (!selected) {
    throw new Error("No Plex server found on account resources");
  }

  const localConnection =
    (selected.connections || []).find((conn) => conn.local && conn.uri) ||
    (selected.connections || []).find((conn) => conn.uri) ||
    null;
  const serverUrl = localConnection?.uri || null;
  const serverToken = selected.accessToken || accountToken;
  if (!serverUrl || !serverToken) {
    throw new Error("Unable to resolve usable Plex server connection");
  }
  return {
    serverUrl: serverUrl.replace(/\/$/, ""),
    serverToken,
    serverId: selected.clientIdentifier || selected.uuid || selected.machineIdentifier || null,
    serverName: selected.name || "Plex Server"
  };
};

export const checkPlexDeviceAuthStatus = async (pinId) => {
  forgetExpiredPins();
  if (!issuedPins.has(String(pinId))) throw new UnknownPinError();
  const pin = await getJson(`${PLEX_TV_URL}/api/v2/pins/${encodeURIComponent(pinId)}`, {
    headers: PLEX_HEADERS,
    timeoutMs: PLEX_TV_TIMEOUT_MS
  });
  if (!pin?.authToken) {
    return { authorized: false, expired: Boolean(pin?.expired || pin?.expiredAt) };
  }

  const resolved = await resolvePlexServer(pin.authToken);
  issuedPins.delete(String(pinId));
  setKv(PLEX_AUTH_KEY, {
    connected: true,
    accountToken: pin.authToken,
    serverToken: resolved.serverToken,
    serverUrl: resolved.serverUrl,
    serverId: resolved.serverId,
    serverName: resolved.serverName,
    updatedAt: new Date().toISOString()
  });

  return {
    authorized: true,
    serverName: resolved.serverName,
    serverUrl: resolved.serverUrl,
    serverId: resolved.serverId
  };
};

export const getPlexAuthState = () => {
  const state = readPlexAuth();
  const fallback = serviceById.plex?.token
    ? {
        connected: true,
        accountToken: null,
        serverToken: serviceById.plex.token,
        serverUrl: serviceById.plex.url,
        serverId: null,
        serverName: "Plex (env fallback)",
        updatedAt: null
      }
    : null;

  const effective = state.connected ? state : fallback;
  return {
    connected: Boolean(effective?.connected),
    serverName: effective?.serverName || null,
    serverUrl: effective?.serverUrl || null,
    serverId: effective?.serverId || null,
    updatedAt: effective?.updatedAt || null
  };
};

export const getPlexConnection = () => {
  const state = readPlexAuth();
  if (state.connected && state.serverToken && state.serverUrl) {
    return {
      token: state.serverToken,
      url: state.serverUrl
    };
  }

  const plex = serviceById.plex;
  if (plex?.token && plex?.url) {
    return { token: plex.token, url: plex.url };
  }
  return null;
};
