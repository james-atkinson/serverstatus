<template>
  <section class="tiles" aria-label="System health">
    <template v-if="tiles">
      <MetricTile v-for="tile in tiles" :key="tile.label" :label="tile.label" :value="tile.value" :detail="tile.detail">
        <template v-if="tile.bar !== undefined" #detail>
          <span v-if="tile.detail">{{ tile.detail }}</span>
          <ProgressBar :value="tile.bar" :label="`${tile.label} usage`" tone="auto" />
        </template>
      </MetricTile>
    </template>
    <div v-else-if="system.error" class="tiles-error" role="alert">
      Couldn't load system health. <button type="button" class="btn" @click="system.refresh">Retry</button>
    </div>
    <template v-else>
      <div v-for="n in 6" :key="n" class="tile-skeleton" aria-hidden="true" />
    </template>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { formatDuration, formatLoad, formatPercent, formatRate } from "../utils/format.js";
import MetricTile from "./ui/MetricTile.vue";
import ProgressBar from "./ui/ProgressBar.vue";

const props = defineProps({ system: { type: Object, required: true } });

const tiles = computed(() => {
  const data = props.system.data;
  if (!data) return null;
  const memory = data.memory || {};
  const memoryPct = memory.total ? (memory.used / memory.total) * 100 : null;
  const gib = (bytes) => (Number.isFinite(bytes) ? (bytes / 1024 ** 3).toFixed(1) : "?");
  const sum = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? a + b : null);
  const io = data.diskIo || {};
  const net = data.network || {};

  return [
    { label: "CPU", value: formatPercent(data.cpuUsagePct), bar: data.cpuUsagePct ?? 0 },
    {
      label: "Memory",
      value: formatPercent(memoryPct),
      detail: `${gib(memory.used)} of ${gib(memory.total)} GB`,
      bar: memoryPct ?? 0
    },
    { label: "Load", value: formatLoad(data.loadAvg), detail: "1 · 5 · 15 min" },
    { label: "Uptime", value: formatDuration(data.uptimeSec) },
    {
      label: "Disk I/O",
      value: formatRate(sum(io.readBytesSec, io.writeBytesSec)),
      detail: `R ${formatRate(io.readBytesSec)} · W ${formatRate(io.writeBytesSec)}`
    },
    {
      label: net.iface ? `Network · ${net.iface}` : "Network",
      value: formatRate(sum(net.rxBytesSec, net.txBytesSec)),
      detail: `↓ ${formatRate(net.rxBytesSec)} · ↑ ${formatRate(net.txBytesSec)}`
    }
  ];
});
</script>

<style scoped>
.tiles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}

@media (min-width: 768px) {
  .tiles {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (min-width: 1200px) {
  .tiles {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

.tiles :deep(.tile-detail) {
  min-height: 16px;
}

@media (max-width: 480px) {
  .tiles :deep(.tile-detail) {
    white-space: normal;
  }
}

.tiles :deep(.track) {
  margin-top: 6px;
}

.tile-skeleton {
  height: 76px;
  border-radius: var(--radius-card);
  background: var(--surface);
  border: 1px solid var(--border);
}

.tiles-error {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-card);
  background: var(--bad-soft);
  color: var(--bad);
}
</style>
