// Artwork URLs for Sonarr/Radarr/Plex items. Remote URLs are used directly;
// server-relative paths go through the backend's allowlisted art proxies.

const PROXIES = {
  sonarr: "/api/media/sonarr/art",
  radarr: "/api/media/radarr/art",
  plex: "/api/plex/art"
};

// TMDB serves full-resolution originals (often several MB) unless asked for a size.
const sizeTmdb = (url) => url.replace("image.tmdb.org/t/p/original/", "image.tmdb.org/t/p/w342/");

/** Returns an image URL for the item, or null so the caller shows the placeholder. */
export const artSrc = (item, source) => {
  if (item?.artUrl) return sizeTmdb(item.artUrl);
  if (item?.artPath && PROXIES[source]) return `${PROXIES[source]}?path=${encodeURIComponent(item.artPath)}`;
  return null;
};
