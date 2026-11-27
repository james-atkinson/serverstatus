<template>
  <div class="activity-wrap">
  <div class="activity" :class="{ idle: !sessions.length }">
    <section aria-labelledby="plex-now-heading">
      <h3 id="plex-now-heading">Now playing</h3>
      <p v-if="nowPlaying.error && !nowPlaying.data" class="muted">Couldn't load sessions: {{ errorText(nowPlaying.error) }}</p>
      <ul v-else-if="sessions.length" class="sessions">
        <li v-for="item in sessions" :key="item.key">
          <component :is="item.href ? 'a' : 'div'" class="session" v-bind="linkAttrs(item.href)">
            <Artwork :src="item.art" :width="56" />
            <span class="session-body">
              <span class="session-title">{{ item.title }}</span>
              <span v-if="item.subtitle" class="muted">{{ item.subtitle }}</span>
              <span class="session-meta muted">
                <span :class="`state state-${item.state}`">{{ item.stateLabel }}</span>
                {{ item.user }}{{ item.client ? ` · ${item.client}` : "" }}
              </span>
              <ProgressBar :value="item.progress" :label="`${item.title} progress`" />
            </span>
          </component>
        </li>
      </ul>
      <p v-else class="muted empty">{{ nowPlaying.loading ? "Loading…" : "Nothing playing right now." }}</p>
    </section>

    <section aria-labelledby="plex-history-heading">
      <h3 id="plex-history-heading">Recently watched</h3>
      <p v-if="history.error && !history.data" class="muted">Couldn't load history: {{ errorText(history.error) }}</p>
      <ul v-else-if="plays.length" class="plays">
        <li v-for="item in plays" :key="item.key">
          <component :is="item.href ? 'a' : 'div'" class="play" v-bind="linkAttrs(item.href)">
            <Artwork :src="item.art" :width="28" />
            <span class="play-title">
              <span>{{ item.title }}</span>
              <span v-if="item.subtitle" class="muted">{{ item.subtitle }}</span>
            </span>
            <span class="play-meta muted">{{ item.user }} · {{ item.when }}</span>
          </component>
        </li>
      </ul>
      <p v-else class="muted empty">{{ history.loading ? "Loading…" : "No plays yet." }}</p>
    </section>
  </div>
  </div>
</template>

<script setup>
import { computed, reactive } from "vue";
import { useNow } from "../composables/useNow.js";
import { useResource } from "../composables/useResource.js";
import { artSrc } from "../utils/art.js";
import { formatTimeAgo } from "../utils/format.js";
import Artwork from "./ui/Artwork.vue";
import ProgressBar from "./ui/ProgressBar.vue";

// Mounted only while Plex is connected; these endpoints fail otherwise.
const nowPlaying = reactive(useResource("/api/plex/now-playing", { intervalMs: 15_000 }));
const history = reactive(useResource("/api/plex/history?limit=8", { intervalMs: 5 * 60_000 }));
const now = useNow();

defineExpose({ refresh: () => Promise.all([nowPlaying.refresh(), history.refresh()]) });

const STATE_LABELS = { playing: "Playing", paused: "Paused", buffering: "Buffering" };

const linkAttrs = (href) => (href ? { href, target: "_blank", rel: "noreferrer noopener" } : {});
const errorText = (error) => (error.name === "TypeError" ? "can't reach the server" : error.message);

// Episodes read "Show" over "Episode"; movies just have a title.
const titles = (item) =>
  item.grandparentTitle ? { title: item.grandparentTitle, subtitle: item.title } : { title: item.title, subtitle: "" };

const sessions = computed(() =>
  (nowPlaying.data || []).map((item) => ({
    key: item.sessionId || item.title,
    ...titles(item),
    user: item.user,
    client: item.client,
    state: item.state || "playing",
    stateLabel: STATE_LABELS[item.state] || item.state || "Playing",
    progress: item.progressPct || 0,
    art: artSrc(item, "plex"),
    href: item.appUrl
  }))
);

const plays = computed(() =>
  (history.data || []).map((item) => ({
    key: `${item.historyId || item.title}-${item.playedAt}`,
    ...titles(item),
    user: item.user,
    when: formatTimeAgo(item.playedAt, now.value),
    art: artSrc(item, "plex"),
    href: item.appUrl
  }))
);
</script>

<style scoped>
.activity-wrap {
  container-type: inline-size;
}

.activity {
  display: grid;
  gap: var(--space-5);
}

/* Wide card: sessions beside history while something plays; otherwise
   history alone, in two columns. */
@container (min-width: 720px) {
  .activity:not(.idle) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-6);
  }

  .activity.idle .plays {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    column-gap: var(--space-6);
  }

  .activity.idle .plays li:nth-child(2) .play {
    border-top: 0;
  }
}

.activity.idle {
  gap: var(--space-4);
}

h3 {
  margin-bottom: var(--space-2);
  font-size: var(--text-sm);
  font-weight: 500;
}

ul {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.sessions {
  gap: var(--space-3);
}

a.session,
a.play {
  color: inherit;
  text-decoration: none;
}

.session {
  display: flex;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-card);
  background: var(--surface-2);
}

.session-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-width: 0;
}

.session-title {
  font-size: var(--text-md);
  font-weight: 500;
}

.session-body > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The default track color matches the session background. */
.session :deep(.track) {
  background: var(--border-strong);
}

.session-meta {
  margin-bottom: 6px;
  font-size: var(--text-xs);
}

.state {
  margin-right: 4px;
  font-weight: 500;
}

.state-playing {
  color: var(--accent);
}

.state-paused,
.state-buffering {
  color: var(--warn);
}

.play {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
  padding: 6px 0;
  border-top: 1px solid var(--border);
}

.plays li:first-child .play {
  border-top: 0;
}

a.play:hover .play-title > span:first-child {
  color: var(--accent);
}

.play-title {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.play-title > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.play-title .muted,
.play-meta {
  font-size: var(--text-xs);
}

.play-meta {
  white-space: nowrap;
}

.empty {
  padding: var(--space-2) 0;
}

@media (max-width: 480px) {
  .play {
    grid-template-columns: auto minmax(0, 1fr);
    row-gap: 0;
  }

  .play :deep(.artwork) {
    grid-row: span 2;
  }

  .play-meta {
    grid-column: 2;
  }
}
</style>
