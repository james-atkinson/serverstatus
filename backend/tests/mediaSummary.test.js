import test from "node:test";
import assert from "node:assert/strict";
import {
  countSonarrEpisodes,
  mapRadarrComingSoon,
  mapRadarrRecentMovies,
  mapSonarrComingSoon,
  mapSonarrRecentEpisodes,
  pickRadarrArt,
  pickSonarrArt
} from "../src/services/mediaSummary.js";

const NOW = new Date("2026-06-15T12:00:00Z");

const series = (id, title, images = []) => ({ id, title, titleSlug: title.toLowerCase().replace(/\s+/g, "-"), images });
const episode = (id, seasonNumber, episodeNumber, hasFile = true) => ({
  id,
  seasonNumber,
  episodeNumber,
  title: `Episode ${episodeNumber}`,
  hasFile
});

test("pickSonarrArt prefers series poster, then seasonPoster, then episode screenshot", () => {
  const row = {
    series: { images: [{ coverType: "fanart", url: "/fan.jpg" }, { coverType: "poster", url: "/poster.jpg" }] },
    episode: { images: [{ coverType: "screenshot", url: "/shot.jpg" }] }
  };
  assert.deepEqual(pickSonarrArt(row), { artPath: "/poster.jpg", artUrl: null });

  const noPoster = { series: { images: [{ coverType: "seasonPoster", url: "/season.jpg" }] }, episode: {} };
  assert.deepEqual(pickSonarrArt(noPoster), { artPath: "/season.jpg", artUrl: null });

  const screenshotOnly = { series: {}, episode: { images: [{ coverType: "screenshot", url: "/shot.jpg" }] } };
  assert.deepEqual(pickSonarrArt(screenshotOnly), { artPath: "/shot.jpg", artUrl: null });
});

test("pickSonarrArt returns remoteUrl as an absolute artUrl, and nulls when no images", () => {
  const row = { series: { images: [{ coverType: "poster", url: "/p.jpg", remoteUrl: "https://cdn/p.jpg" }] } };
  assert.deepEqual(pickSonarrArt(row), { artPath: null, artUrl: "https://cdn/p.jpg" });
  assert.deepEqual(pickSonarrArt({}), { artPath: null, artUrl: null });
});

test("pickRadarrArt prefers poster over fanart", () => {
  const movie = { images: [{ coverType: "fanart", url: "/fan.jpg" }, { coverType: "poster", url: "/poster.jpg" }] };
  assert.deepEqual(pickRadarrArt(movie), { artPath: "/poster.jpg", artUrl: null });
  assert.deepEqual(pickRadarrArt({ images: [{ coverType: "fanart", url: "/fan.jpg" }] }), {
    artPath: "/fan.jpg",
    artUrl: null
  });
});

test("mapSonarrRecentEpisodes keeps imported episodes, dedupes, and caps at 5", () => {
  const show = series(1, "Show A");
  const records = [
    { id: 10, date: "2026-06-14T00:00:00Z", series: show, episode: episode(100, 1, 1) },
    { id: 11, date: "2026-06-13T00:00:00Z", series: show, episode: episode(100, 1, 1) },
    { id: 12, date: "2026-06-12T00:00:00Z", series: show, episode: episode(101, 1, 2, false) },
    { id: 13, date: "2026-06-11T00:00:00Z", series: null, episode: episode(102, 1, 3) },
    ...[3, 4, 5, 6, 7].map((n) => ({
      id: 20 + n,
      date: "2026-06-10T00:00:00Z",
      series: show,
      episode: episode(200 + n, 1, n)
    }))
  ];
  const result = mapSonarrRecentEpisodes({ records });
  assert.equal(result.length, 5);
  assert.deepEqual(
    result.map((row) => row.id),
    [10, 23, 24, 25, 26]
  );
  assert.deepEqual(result[0], {
    id: 10,
    seriesId: 1,
    seriesSlug: "show-a",
    episodeId: 100,
    seriesTitle: "Show A",
    seasonNumber: 1,
    episodeNumber: 1,
    episodeTitle: "Episode 1",
    date: "2026-06-14T00:00:00Z",
    artPath: null,
    artUrl: null
  });
});

test("mapSonarrRecentEpisodes tolerates missing or malformed input", () => {
  assert.deepEqual(mapSonarrRecentEpisodes(null), []);
  assert.deepEqual(mapSonarrRecentEpisodes({ records: "nope" }), []);
});

test("mapRadarrRecentMovies sorts by file date desc, skips missing files, caps at 5", () => {
  const movies = [
    { id: 1, title: "Old", hasFile: true, movieFile: { dateAdded: "2026-01-01T00:00:00Z" } },
    { id: 2, title: "Missing", hasFile: false, movieFile: { dateAdded: "2026-06-01T00:00:00Z" } },
    { id: 3, title: "Newest", hasFile: true, movieFile: { dateAdded: "2026-06-10T00:00:00Z" } },
    { id: 4, title: "FallbackAdded", hasFile: true, added: "2026-05-01T00:00:00Z" },
    ...[5, 6, 7, 8].map((id) => ({ id, title: `M${id}`, hasFile: true, movieFile: { dateAdded: `2026-02-0${id}T00:00:00Z` } }))
  ];
  const result = mapRadarrRecentMovies(movies);
  assert.deepEqual(
    result.map((row) => row.id),
    [3, 4, 8, 7, 6]
  );
  assert.equal(result[1].added, "2026-05-01T00:00:00Z");
  assert.deepEqual(mapRadarrRecentMovies(null), []);
});

test("mapSonarrComingSoon drops past airings and sorts ascending", () => {
  const show = series(1, "Show A");
  const calendar = [
    { id: 1, series: show, airDateUtc: "2026-06-20T01:00:00Z", seasonNumber: 2, episodeNumber: 3, title: "Later" },
    { id: 2, series: show, airDateUtc: "2026-06-14T01:00:00Z", seasonNumber: 2, episodeNumber: 1, title: "Past" },
    { id: 3, series: show, airDateUtc: "2026-06-16T01:00:00Z", seasonNumber: 2, episodeNumber: 2, title: "Soon" },
    { id: 4, series: null, airDateUtc: "2026-06-17T01:00:00Z" }
  ];
  const result = mapSonarrComingSoon(calendar, NOW);
  assert.deepEqual(
    result.map((row) => row.id),
    [3, 1]
  );
  assert.equal(result[0].episodeTitle, "Soon");
  assert.equal(result[0].date, "2026-06-16T01:00:00Z");
});

test("mapRadarrComingSoon drops past releases, sorts by inCinemas, and picks a release date", () => {
  const calendar = [
    { id: 1, title: "B", inCinemas: "2026-07-01T00:00:00Z", digitalRelease: "2026-08-01T00:00:00Z" },
    { id: 2, title: "A", inCinemas: "2026-06-20T00:00:00Z", physicalRelease: "2026-09-01T00:00:00Z", digitalRelease: "2026-08-15T00:00:00Z" },
    { id: 3, title: "Past", inCinemas: "2026-06-01T00:00:00Z" },
    { id: 4, title: "C", inCinemas: "2026-06-25T00:00:00Z" },
    { id: 5, inCinemas: "2026-06-26T00:00:00Z" }
  ];
  const result = mapRadarrComingSoon(calendar, NOW);
  assert.deepEqual(
    result.map((row) => row.id),
    [2, 4, 1]
  );
  assert.deepEqual(
    result.map((row) => row.releaseDate),
    ["2026-09-01T00:00:00Z", "2026-06-25T00:00:00Z", "2026-08-01T00:00:00Z"]
  );
});

test("countSonarrEpisodes sums file counts with fallbacks, null for bad input", () => {
  const list = [
    { statistics: { episodeFileCount: 10, totalEpisodeCount: 99 } },
    { statistics: { totalEpisodeCount: 5 } },
    { statistics: { episodeCount: 2 } },
    { statistics: {} },
    {}
  ];
  assert.equal(countSonarrEpisodes(list), 17);
  assert.equal(countSonarrEpisodes(null), null);
});
