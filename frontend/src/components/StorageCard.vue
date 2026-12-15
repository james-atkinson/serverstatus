<template>
  <Card
    id="storage"
    title="Storage"
    :meta="meta"
    :loading="system.loading"
    :error="system.error"
    :has-data="Boolean(system.data)"
    :empty="!filesystems.length"
    empty-text="No filesystems are monitored. Set MONITORED_FILESYSTEM_PATHS in .env."
    @retry="system.refresh"
  >
    <ul class="filesystems">
      <li v-for="fs in filesystems" :key="fs.id" class="filesystem">
        <div class="fs-head">
          <span class="fs-name">
            {{ fs.mount || fs.fs }}
            <span v-if="fs.mount && fs.mount !== fs.fs" class="muted fs-device">{{ fs.fs }}</span>
          </span>
          <span v-if="fs.missing" class="muted">Not found on this host</span>
          <span v-else class="fs-usage" :class="{ 'is-full': fs.usePct >= 90 }">
            {{ formatPercent(fs.usePct) }}
          </span>
        </div>
        <template v-if="!fs.missing">
          <ProgressBar :value="fs.usePct" :label="`${fs.mount || fs.fs} used`" tone="auto" />
          <div class="fs-detail muted">
            <span>{{ formatBytes(fs.used) }} of {{ formatBytes(fs.total) }}</span>
            <span>{{ formatBytes(fs.free) }} free</span>
          </div>
        </template>

        <ul v-if="fs.paths.length" class="paths" :aria-label="`Monitored folders on ${fs.mount || fs.fs}`">
          <li v-for="entry in fs.paths" :key="entry.id || entry.path">
            <button
              type="button"
              class="path"
              :aria-label="`${entry.path}, ${entry.size}. Show folder sizes`"
              @click="openPath = entry.path"
            >
              <span class="path-name" :title="entry.path">{{ entry.path }}</span>
              <span class="path-size">{{ entry.size }}<Icon name="chevron" :size="12" class="chevron" /></span>
              <ProgressBar class="path-bar" :value="entry.pct" :label="`${entry.path}, share of disk`" tone="info" />
            </button>
          </li>
        </ul>
      </li>
    </ul>
    <FolderBreakdown :path="openPath" @close="openPath = null" />
  </Card>
</template>

<script setup>
import { computed, ref } from "vue";
import { useNow } from "../composables/useNow.js";
import { formatBytes, formatPercent, formatTimeAgo } from "../utils/format.js";
import Card from "./ui/Card.vue";
import ProgressBar from "./ui/ProgressBar.vue";
import Icon from "./ui/Icon.vue";
import FolderBreakdown from "./FolderBreakdown.vue";

const props = defineProps({ system: { type: Object, required: true } });
const now = useNow();

// The monitored path whose subfolders are shown in the modal.
const openPath = ref(null);

const filesystems = computed(() =>
  (props.system.data?.filesystems || []).map((fs) => ({
    ...fs,
    missing: !fs.total,
    paths: (fs.paths || []).map((entry) => ({
      ...entry,
      size: !fs.total
        ? "–"
        : entry.directoryBytes === null || entry.directoryBytes === undefined
          ? "measuring…"
          : `${formatBytes(entry.directoryBytes)} · ${formatPercent(entry.usePctOfFilesystem)}`,
      pct: entry.usePctOfFilesystem || 0
    }))
  }))
);

// Folder sizes are measured in the background (du is slow on big trees).
const meta = computed(() => {
  const times = filesystems.value.flatMap((fs) =>
    fs.paths.filter((p) => p.directoryBytes !== null).map((p) => new Date(p.directoryMeasuredAt).getTime() || 0)
  );
  return times.length ? `folders measured ${formatTimeAgo(Math.min(...times), now.value)}` : "";
});
</script>

<style scoped>
.filesystems,
.paths {
  margin: 0;
  padding: 0;
  list-style: none;
}

.filesystems {
  display: grid;
  gap: var(--space-5);
}

.fs-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
}

.fs-name {
  min-width: 0;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fs-device {
  margin-left: var(--space-2);
  font-size: var(--text-xs);
  font-weight: 400;
}

.fs-usage {
  font-size: var(--text-md);
  font-weight: 500;
}

.fs-usage.is-full {
  color: var(--bad);
}

.fs-detail {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: var(--text-xs);
}

.paths {
  display: grid;
  gap: var(--space-2);
  margin-top: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--border);
}

.paths {
  gap: 2px;
}

.path {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px var(--space-3);
  margin: 0 calc(-1 * var(--space-2));
  width: calc(100% + 2 * var(--space-2));
  padding: 6px var(--space-2);
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--text-xs);
  text-align: left;
  cursor: pointer;
  transition: background var(--transition);
}

.path:hover {
  background: var(--surface-2);
}

.chevron {
  margin-left: 4px;
  color: var(--muted);
}

.path-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.path-size {
  color: var(--muted);
}

.path-bar {
  grid-column: 1 / -1;
  height: 4px;
}
</style>
