<template>
  <Card
    id="media"
    title="Media"
    :meta="meta"
    :loading="media.loading"
    :error="media.error"
    :has-data="Boolean(media.data)"
    :skeleton-lines="5"
    @retry="media.refresh"
  >
    <div class="media-grid">
      <PosterRow title="Recently added TV" :items="rows.recentTv" empty-text="No recent episode imports." />
      <PosterRow title="Recently added movies" :items="rows.recentMovies" empty-text="No recent movie imports." />
      <PosterRow title="Coming soon TV · 30 days" :items="rows.soonTv" empty-text="Nothing airing in the next 30 days." />
      <PosterRow title="Coming soon movies · 90 days" :items="rows.soonMovies" empty-text="No releases in the next 90 days." />
    </div>
  </Card>
</template>

<script setup>
import { computed } from "vue";
import { useNow } from "../composables/useNow.js";
import { artSrc } from "../utils/art.js";
import { formatEpisode, formatTimeAgo, formatUpcoming } from "../utils/format.js";
import Card from "./ui/Card.vue";
import PosterRow from "./ui/PosterRow.vue";

const props = defineProps({ media: { type: Object, required: true } });
const now = useNow();

const count = (value) => (typeof value === "number" ? value.toLocaleString() : "?");
const meta = computed(() => {
  const d = props.media.data;
  if (!d) return "";
  return `${count(d.sonarrSeriesCount)} series · ${count(d.sonarrEpisodeCount)} episodes · ${count(d.radarrMovieCount)} movies`;
});

const seriesUrl = (base, ep) => (base && (ep.seriesSlug || ep.seriesId) ? `${base}/series/${ep.seriesSlug || ep.seriesId}` : null);
const movieUrl = (base, movie) =>
  base && (movie.movieSlug || movie.movieId) ? `${base}/movie/${movie.movieSlug || movie.movieId}` : null;

const rows = computed(() => {
  const d = props.media.data || {};
  const episode = (ep, when) => ({
    key: ep.id,
    title: ep.seriesTitle,
    subtitle: [formatEpisode(ep.seasonNumber, ep.episodeNumber), ep.episodeTitle].filter(Boolean).join(" · "),
    when,
    art: artSrc(ep, "sonarr"),
    href: seriesUrl(d.sonarrBaseUrl, ep)
  });
  const movie = (m, when) => ({
    key: m.id,
    title: m.title,
    subtitle: m.year ? String(m.year) : "",
    when,
    art: artSrc(m, "radarr"),
    href: movieUrl(d.radarrBaseUrl, m)
  });

  return {
    recentTv: (d.sonarrRecentEpisodes || []).map((ep) => episode(ep, formatTimeAgo(ep.date, now.value))),
    soonTv: (d.sonarrComingSoon || []).map((ep) => episode(ep, formatUpcoming(ep.date, now.value))),
    recentMovies: (d.radarrRecentMovies || []).map((m) => movie(m, formatTimeAgo(m.added, now.value))),
    soonMovies: (d.radarrComingSoon || []).map((m) => movie(m, formatUpcoming(m.releaseDate, now.value)))
  };
});
</script>

<style scoped>
.media-grid {
  display: grid;
  /* minmax(0, …) lets poster rows scroll inside the card instead of widening the page. */
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-5) var(--space-6);
}

@media (min-width: 1200px) {
  .media-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
