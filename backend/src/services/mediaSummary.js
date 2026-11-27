import { cached } from "../lib/cache.js";
import { getJson } from "../lib/http.js";
import { services } from "../config/env.js";
import { authHeaders } from "./mediaServices.js";
import { getPlexConnection } from "./plexAuth.js";

// The summary pulls the full Sonarr series and Radarr movie lists, so it's
// shared between polls and tabs instead of refetched on every request.
const MEDIA_SUMMARY_TTL_MS = 2 * 60 * 1000;

const byId = Object.fromEntries(services.map((service) => [service.id, service]));

const safeGet = async (url, options = {}) => {
  try {
    return await getJson(url, options);
  } catch {
    return null;
  }
};

export const pickSonarrArt = (row) => {
  const episodeImages = Array.isArray(row?.episode?.images) ? row.episode.images : [];
  const seriesImages = Array.isArray(row?.series?.images) ? row.series.images : [];
  const pickByType = (images, coverType) => images.find((entry) => entry?.coverType === coverType);
  const image =
    pickByType(seriesImages, "poster") ||
    pickByType(seriesImages, "seasonPoster") ||
    pickByType(episodeImages, "screenshot") ||
    [...seriesImages, ...episodeImages].find((entry) => entry?.url || entry?.remoteUrl);
  if (!image) return { artPath: null, artUrl: null };
  if (image.remoteUrl) return { artPath: null, artUrl: image.remoteUrl };
  return { artPath: image.url || null, artUrl: null };
};

export const pickRadarrArt = (movie) => {
  const images = Array.isArray(movie?.images) ? movie.images : [];
  const pickByType = (coverType) => images.find((entry) => entry?.coverType === coverType);
  const image = pickByType("poster") || pickByType("fanart") || images.find((entry) => entry?.url || entry?.remoteUrl);
  if (!image) return { artPath: null, artUrl: null };
  if (image.remoteUrl) return { artPath: null, artUrl: image.remoteUrl };
  return { artPath: image.url || null, artUrl: null };
};

export const mapSonarrRecentEpisodes = (sonarrHistory) =>
  (Array.isArray(sonarrHistory?.records) ? sonarrHistory.records : [])
    .filter(
      (row) =>
        row?.episode &&
        row?.series &&
        row?.episode?.hasFile === true
    )
    .map((row) => {
      const art = pickSonarrArt(row);
      return {
        id: row.id,
        seriesId: row.series?.id ?? null,
        seriesSlug: row.series?.titleSlug || null,
        episodeId: row.episode?.id ?? null,
        seriesTitle: row.series?.title || "Unknown Series",
        seasonNumber: row.episode?.seasonNumber,
        episodeNumber: row.episode?.episodeNumber,
        episodeTitle: row.episode?.title || "Unknown Episode",
        date: row.date,
        artPath: art.artPath,
        artUrl: art.artUrl
      };
    })
    .filter(
      (row, index, arr) =>
        arr.findIndex(
          (entry) =>
            entry.seriesTitle === row.seriesTitle &&
            entry.seasonNumber === row.seasonNumber &&
            entry.episodeNumber === row.episodeNumber
        ) === index
    )
    .slice(0, 5);

export const mapRadarrRecentMovies = (radarrMovies) =>
  (Array.isArray(radarrMovies) ? radarrMovies : [])
    .filter((movie) => movie?.hasFile === true)
    .slice()
    .sort((a, b) => {
      const aDate = new Date(a?.movieFile?.dateAdded || a?.added || a?.dateAdded || 0).getTime();
      const bDate = new Date(b?.movieFile?.dateAdded || b?.added || b?.dateAdded || 0).getTime();
      return bDate - aDate;
    })
    .slice(0, 5)
    .map((movie) => {
      const art = pickRadarrArt(movie);
      return {
        id: movie.id,
        movieId: movie.id,
        movieSlug: movie.titleSlug || null,
        title: movie.title || "Unknown Movie",
        year: movie.year ?? null,
        added: movie.movieFile?.dateAdded || movie.added || movie.dateAdded || null,
        artPath: art.artPath,
        artUrl: art.artUrl
      };
    });

export const mapSonarrComingSoon = (sonarrCalendar, now) =>
  (Array.isArray(sonarrCalendar) ? sonarrCalendar : [])
    .filter((row) => row?.series && row?.airDateUtc)
    .slice()
    .sort((a, b) => new Date(a.airDateUtc).getTime() - new Date(b.airDateUtc).getTime())
    .filter((row) => new Date(row.airDateUtc).getTime() >= now.getTime())
    .map((row) => {
      const art = pickSonarrArt(row);
      return {
        id: row.id,
        seriesId: row.series?.id ?? null,
        seriesSlug: row.series?.titleSlug || null,
        seriesTitle: row.series?.title || "Unknown Series",
        seasonNumber: row.seasonNumber,
        episodeNumber: row.episodeNumber,
        episodeTitle: row.title || "Unknown Episode",
        date: row.airDateUtc,
        artPath: art.artPath,
        artUrl: art.artUrl
      };
    })
    .slice(0, 5);

export const mapRadarrComingSoon = (radarrCalendar, now) =>
  (Array.isArray(radarrCalendar) ? radarrCalendar : [])
    .filter((row) => row?.title && row?.inCinemas)
    .slice()
    .sort((a, b) => new Date(a.inCinemas).getTime() - new Date(b.inCinemas).getTime())
    .filter((row) => new Date(row.inCinemas).getTime() >= now.getTime())
    .map((row) => {
      const art = pickRadarrArt(row);
      return {
        id: row.id,
        movieId: row.id,
        movieSlug: row.titleSlug || null,
        title: row.title || "Unknown Movie",
        year: row.year ?? null,
        releaseDate: row.physicalRelease || row.digitalRelease || row.inCinemas,
        artPath: art.artPath,
        artUrl: art.artUrl
      };
    })
    .slice(0, 5);

export const countSonarrEpisodes = (sonarrSeries) =>
  Array.isArray(sonarrSeries)
    ? sonarrSeries.reduce((total, series) => {
        const stats = series?.statistics || {};
        const count =
          Number(stats.episodeFileCount) ||
          Number(stats.totalEpisodeCount) ||
          Number(stats.episodeCount) ||
          0;
        return total + count;
      }, 0)
    : null;

const fetchMediaSummary = async () => {
  const jellyfin = byId.jellyfin;
  // Prefer the Plex server linked via "Connect Plex"; fall back to PLEX_URL/PLEX_TOKEN.
  const plexConnection = getPlexConnection();
  const sonarr = byId.sonarr;
  const radarr = byId.radarr;

  const now = new Date();
  const inThirtyDays = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const inNinetyDays = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
  const start = now.toISOString().slice(0, 10);
  const sonarrEnd = inThirtyDays.toISOString().slice(0, 10);
  const radarrEnd = inNinetyDays.toISOString().slice(0, 10);

  const [jellyInfo, plexRoot, sonarrSeries, radarrMovies, sonarrHistory, sonarrCalendar, radarrCalendar] = await Promise.all([
    jellyfin?.enabled ? safeGet(`${jellyfin.url}/Items/Counts`, { headers: authHeaders(jellyfin) }) : null,
    plexConnection
      ? safeGet(`${plexConnection.url}/library/sections`, { headers: { "X-Plex-Token": plexConnection.token } })
      : null,
    sonarr?.enabled
      ? safeGet(`${sonarr.url}/api/v3/series`, { headers: { "X-Api-Key": sonarr.token } })
      : null,
    radarr?.enabled
      ? safeGet(`${radarr.url}/api/v3/movie`, { headers: { "X-Api-Key": radarr.token } })
      : null,
    sonarr?.enabled
      ? safeGet(
          `${sonarr.url}/api/v3/history?page=1&pageSize=200&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true`,
          { headers: { "X-Api-Key": sonarr.token } }
        )
      : null,
    sonarr?.enabled
      ? safeGet(
          `${sonarr.url}/api/v3/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(sonarrEnd)}&includeSeries=true`,
          { headers: { "X-Api-Key": sonarr.token } }
        )
      : null,
    radarr?.enabled
      ? safeGet(
          `${radarr.url}/api/v3/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(radarrEnd)}`,
          { headers: { "X-Api-Key": radarr.token } }
        )
      : null
  ]);

  const sonarrRecentEpisodes = mapSonarrRecentEpisodes(sonarrHistory);
  const radarrRecentMovies = mapRadarrRecentMovies(radarrMovies);
  const sonarrComingSoon = mapSonarrComingSoon(sonarrCalendar, now);
  const radarrComingSoon = mapRadarrComingSoon(radarrCalendar, now);
  const sonarrEpisodeCount = countSonarrEpisodes(sonarrSeries);

  return {
    sonarrSeriesCount: Array.isArray(sonarrSeries) ? sonarrSeries.length : null,
    sonarrEpisodeCount,
    sonarrBaseUrl: sonarr?.url || null,
    sonarrRecentEpisodes,
    sonarrComingSoon,
    radarrMovieCount: Array.isArray(radarrMovies) ? radarrMovies.length : null,
    radarrBaseUrl: radarr?.url || null,
    radarrRecentMovies,
    radarrComingSoon,
    jellyfinMovieCount: jellyInfo?.MovieCount ?? null,
    jellyfinSeriesCount: jellyInfo?.SeriesCount ?? null,
    plexLibrariesDetected: Array.isArray(plexRoot?.MediaContainer?.Directory)
      ? plexRoot.MediaContainer.Directory.length
      : null
  };
};

export const getMediaSummary = cached(MEDIA_SUMMARY_TTL_MS, fetchMediaSummary);
