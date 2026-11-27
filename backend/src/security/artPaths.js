// The art proxies attach an API key or Plex token to the upstream request, so
// without these rules any client could read any API endpoint through them
// (e.g. /api/v3/config/host from Sonarr). Paths are normalized first, so
// "../" and percent-encoded dot segments can't climb out of an allowed prefix.

/** Sonarr/Radarr image paths, e.g. /MediaCover/123/poster.jpg?lastWrite=... */
export const ARR_ART_PATHS = [/^\/MediaCover\/\d+\/[\w.-]+\.(?:jpe?g|png|gif|webp)$/i];

/** Plex artwork, e.g. /library/metadata/123/thumb/1700000000 */
export const PLEX_ART_PATHS = [/^\/library\/metadata\/\d+\/(?:thumb|art|banner|clearLogo)(?:\/\d+)?$/];

/**
 * Returns the normalized path (with its query string) when it matches one of
 * `patterns`, or null when it doesn't.
 */
export const allowedArtPath = (rawPath, patterns) => {
  const value = String(rawPath ?? "");
  // Must be a plain absolute path: no scheme, host, backslashes or control characters.
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f]/.test(value)) return null;

  let url;
  try {
    // The URL parser resolves "../" and "%2e%2e" segments, so the patterns
    // below see the path the upstream server would actually serve.
    url = new URL(value, "http://upstream.invalid");
  } catch {
    return null;
  }
  if (url.host !== "upstream.invalid") return null;

  // The patterns only allow word characters, ".", "-" and "/", so anything
  // still percent-encoded after normalization (e.g. %2F) fails to match.
  return patterns.some((pattern) => pattern.test(url.pathname)) ? `${url.pathname}${url.search}` : null;
};
