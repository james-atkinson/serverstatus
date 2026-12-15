<template>
  <Modal :open="Boolean(path)" :title="path || ''" :subtitle="subtitle" @close="emit('close')">
    <template #actions>
      <button type="button" class="btn" :aria-busy="updating" :disabled="loading || updating" @click="refresh">
        <Icon name="refresh" :size="14" :class="{ spin: updating }" />
        {{ updating ? "Measuring…" : "Refresh" }}
      </button>
    </template>

    <p v-if="error && !data" class="state error" role="alert">Couldn't load folder sizes: {{ error }}</p>
    <Skeleton v-else-if="loading" :lines="6" />
    <p v-else-if="data?.measuring" class="state muted">
      Measuring this folder for the first time. This can take a few minutes on a large library.
    </p>
    <p v-else-if="data && !data.found" class="state muted">
      Couldn't read this folder. Check that it exists and that the service can read it.
    </p>

    <template v-else-if="data">
      <p v-if="error" class="note" role="alert">Couldn't refresh: {{ error }}</p>
      <p v-if="data.incomplete" class="note" role="status">
        Some folders couldn't be read, so these sizes may be lower than the real ones.
      </p>

      <div v-if="rows.length > 8" class="filter">
        <label :for="filterId" class="sr-only">Filter folders</label>
        <input :id="filterId" v-model="filter" type="search" placeholder="Filter folders" autocomplete="off" />
        <span class="muted">{{ filteredFolders }} of {{ data.folders.length }}</span>
      </div>

      <table v-if="filtered.length" class="folders">
        <thead>
          <tr>
            <th scope="col">Folder</th>
            <th scope="col" class="num">Size</th>
            <th scope="col" class="num share-head">Share</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in filtered" :key="row.key" :class="{ loose: row.loose }">
            <td class="name" :title="row.name">{{ row.name }}</td>
            <td class="num">{{ formatBytes(row.bytes) }}</td>
            <td class="num share">
              <span class="share-inner">
                <span class="bar" aria-hidden="true"><span :style="{ width: `${row.relative}%` }" /></span>
                <span class="pct">{{ row.pct }}</span>
              </span>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-else class="state muted">{{ rows.length ? "No folders match." : "This folder has no subfolders." }}</p>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import { useNow } from "../composables/useNow.js";
import { fetchJson } from "../composables/useResource.js";
import { formatBytes, formatTimeAgo } from "../utils/format.js";
import Icon from "./ui/Icon.vue";
import Modal from "./ui/Modal.vue";
import Skeleton from "./ui/Skeleton.vue";

// Cached sizes older than this are re-measured as soon as the modal opens.
const STALE_MS = 60 * 1000;

const props = defineProps({
  // The monitored path to show, or null when closed.
  path: { type: String, default: null }
});
const emit = defineEmits(["close"]);

const data = ref(null);
const loading = ref(false);
const updating = ref(false);
const error = ref("");
const filter = ref("");
const filterId = useId();
const now = useNow();
let controller = null;

const describe = (cause) => {
  if (cause.name === "TypeError") return "can't reach the server";
  if (cause.status === 429) return "refreshed too often, try again in a few minutes";
  return cause.message;
};

const url = (target, suffix = "") => `/api/health/storage/folders${suffix}?path=${encodeURIComponent(target)}`;

// Re-measures the path on the server; the cached figures stay on screen meanwhile.
const refresh = async () => {
  const target = props.path;
  if (!target || !controller) return;
  const { signal } = controller;
  updating.value = true;
  error.value = "";
  try {
    data.value = await fetchJson(url(target, "/refresh"), { method: "POST", signal });
  } catch (cause) {
    if (cause.name !== "AbortError") error.value = describe(cause);
  } finally {
    if (!signal.aborted) updating.value = false;
  }
};

watch(
  () => props.path,
  async (target) => {
    controller?.abort();
    data.value = null;
    error.value = "";
    filter.value = "";
    updating.value = false;
    if (!target) return;
    controller = new AbortController();
    const { signal } = controller;
    loading.value = true;
    try {
      data.value = await fetchJson(url(target), { signal });
    } catch (cause) {
      if (cause.name !== "AbortError") error.value = describe(cause);
    } finally {
      if (!signal.aborted) loading.value = false;
    }
    const measuredAt = Date.parse(data.value?.measuredAt ?? "");
    if (!signal.aborted && data.value && !(Date.now() - measuredAt < STALE_MS)) refresh();
  },
  { immediate: true }
);

const subtitle = computed(() => {
  const d = data.value;
  if (!d?.found) return "";
  const parts = [`${formatBytes(d.totalBytes)} in ${d.folders.length.toLocaleString()} folders`];
  if (d.measuredAt) parts.push(`measured ${formatTimeAgo(d.measuredAt, now.value)}`);
  return parts.join(" · ");
});

const percent = (bytes, total) => {
  if (!total) return "–";
  const pct = (bytes / total) * 100;
  return pct > 0 && pct < 0.1 ? "<0.1%" : `${pct.toFixed(1)}%`;
};

// Subfolders largest first, with files sitting directly in the path as one
// extra row in size order.
const rows = computed(() => {
  const d = data.value;
  if (!d?.found) return [];
  const list = d.folders.map((folder) => ({ key: `d:${folder.name}`, name: folder.name, bytes: folder.bytes }));
  if (d.filesBytes > 0) list.push({ key: "files", name: "Files in this folder", bytes: d.filesBytes, loose: true });
  list.sort((a, b) => b.bytes - a.bytes);
  const largest = list[0]?.bytes || 1;
  return list.map((row) => ({
    ...row,
    pct: percent(row.bytes, d.totalBytes),
    relative: Math.max(0.5, (row.bytes / largest) * 100)
  }));
});

const filtered = computed(() => {
  const query = filter.value.trim().toLowerCase();
  return query ? rows.value.filter((row) => row.name.toLowerCase().includes(query)) : rows.value;
});
// The counter matches the subtitle's folder count, so the loose-files row isn't counted.
const filteredFolders = computed(() => filtered.value.filter((row) => !row.loose).length);
</script>

<style scoped>
.state {
  padding: var(--space-3) 0;
}

.error {
  color: var(--bad);
}

.note {
  margin-bottom: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  background: var(--warn-soft);
  color: var(--warn);
  font-size: var(--text-xs);
}

.filter {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
  font-size: var(--text-xs);
}

.filter input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 var(--space-3);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  font-size: var(--text-sm);
}

.folders {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

th {
  position: sticky;
  top: calc(-1 * var(--space-3));
  z-index: 1;
  padding: var(--space-2) 0;
  background: var(--surface);
  color: var(--muted);
  font-size: var(--text-xs);
  font-weight: 400;
  text-align: left;
  border-bottom: 1px solid var(--border);
}

td {
  padding: 7px 0;
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
}

tbody tr:last-child td {
  border-bottom: 0;
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-right: var(--space-3);
}

.num {
  width: 6.5em;
  text-align: right;
  white-space: nowrap;
}

th.share-head,
td.share {
  width: 11em;
}

.share-inner {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2);
}

.bar {
  flex: 1;
  max-width: 6em;
  height: 6px;
  margin-left: var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  overflow: hidden;
}

.bar > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--info);
}

.pct {
  width: 3.6em;
  color: var(--muted);
  font-size: var(--text-xs);
}

.loose .name {
  color: var(--muted);
  font-style: italic;
}

.loose .bar > span {
  background: var(--border-strong);
}

@media (max-width: 480px) {
  th.share-head,
  td.share {
    width: 4em;
  }

  .bar {
    display: none;
  }
}
</style>
