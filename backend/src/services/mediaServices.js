import { ping } from "../lib/http.js";
import { services } from "../config/env.js";
import { getPlexConnection } from "./plexAuth.js";

/** Auth headers for a service, using `tokenOverride` (e.g. the linked Plex token) when given. */
export const authHeaders = (service, tokenOverride = null) => {
  const token = tokenOverride || service.token;
  if (!token) return {};
  if (service.type === "plex") return { "X-Plex-Token": token };
  // Jellyfin 12 rejects the legacy X-Emby-Token header with 401.
  if (service.type === "jellyfin") return { Authorization: `MediaBrowser Token="${token}"` };
  // Sonarr/Radarr/Whisparr, Overseerr and Bazarr all accept X-Api-Key (header names are case-insensitive).
  return { "X-Api-Key": token };
};

// Each endpoint requires a valid API key, so a wrong key shows as "down"
// rather than "up". (Bazarr serves its web UI with a 200 for unknown paths
// such as /api/v3/..., which used to make it look up regardless of the key.)
export const healthEndpoint = (service) => {
  if (service.type === "overseerr") return "/api/v1/status";
  if (service.type === "sabnzbd") return "/api?mode=version&output=json&apikey=" + encodeURIComponent(service.token);
  if (service.type === "plex") return "/";
  if (service.type === "jellyfin") return "/System/Info";
  if (service.type === "bazarr") return "/api/system/status";
  // ErsatzTV has no API key; its IPTV playlist only serves when the app and its
  // database are working (unknown paths get the web UI with a 200 instead).
  if (service.type === "ersatztv") return "/iptv/channels.m3u";
  return "/api/v3/system/status";
};

// Content types a healthy response must have, where a 200 alone proves nothing.
const EXPECTED_CONTENT_TYPE = { ersatztv: /mpegurl/i };

export const checkServices = async () => {
  const now = new Date().toISOString();
  const checks = await Promise.all(
    services.map(async (service) => {
      const plexConnection = service.type === "plex" ? getPlexConnection() : null;
      const effectiveToken = plexConnection?.token || service.token;
      const effectiveUrl = plexConnection?.url || service.url;
      const enabled = service.type === "plex" ? Boolean(plexConnection || service.token) : service.enabled;

      if (!enabled) {
        return {
          serviceId: service.id,
          serviceName: service.name,
          appUrl: effectiveUrl,
          checkedAt: now,
          status: "disabled",
          responseMs: null,
          errorText: `Set ${service.authEnvKey || service.urlEnvKey} in .env`
        };
      }

      const start = Date.now();
      try {
        await ping(`${effectiveUrl}${healthEndpoint(service)}`, {
          headers: authHeaders(service, effectiveToken),
          expectContentType: EXPECTED_CONTENT_TYPE[service.type]
        });

        return {
          serviceId: service.id,
          serviceName: service.name,
          appUrl: effectiveUrl,
          checkedAt: now,
          status: "up",
          responseMs: Date.now() - start,
          errorText: null
        };
      } catch (error) {
        return {
          serviceId: service.id,
          serviceName: service.name,
          appUrl: effectiveUrl,
          checkedAt: now,
          status: "down",
          responseMs: Date.now() - start,
          errorText: error.message
        };
      }
    })
  );

  return checks;
};

export const getConfiguredServices = () =>
  services.map((service) => ({
    id: service.id,
    name: service.name,
    url: service.url,
    enabled: service.enabled
  }));
