<template>
  <Card
    id="network"
    title="Network"
    :loading="current.loading"
    :error="current.error"
    :has-data="Boolean(current.data)"
    :skeleton-lines="8"
    @retry="current.refresh"
  >
    <template #actions>
      <div class="range" role="group" aria-label="History range">
        <button
          v-for="option in RANGES"
          :key="option.value"
          type="button"
          :aria-pressed="range === option.value"
          @click="range = option.value"
        >
          {{ option.short }}
        </button>
      </div>
    </template>

    <div class="network">
      <NetworkDiagnosis :checks="checks" :stats="stats" />

      <p v-if="history.error && !history.data" class="muted">Couldn't load history: {{ history.error.message }}</p>

      <div class="panels">
        <SpeedPanel
          :latest="current.data?.speed || null"
          :history="history.data?.speed || []"
          :window="chartWindow"
          :range="rangeInfo"
          :loading="history.loading"
          @tested="refreshAll"
        />
        <BandwidthPanel
          :usage="history.data?.usage || null"
          :iface="iface"
          :range="rangeInfo"
          :loading="history.loading"
        />
      </div>

      <section aria-labelledby="ping-heading">
        <div class="section-head">
          <h3 id="ping-heading" class="section-title">Ping</h3>
          <span class="muted">every {{ checkIntervalSec }} s · stats over {{ rangeInfo.long }}</span>
        </div>
        <ul class="targets">
          <PingTarget
            v-for="target in targets"
            :key="target.name"
            v-bind="target"
            :check-interval-sec="checkIntervalSec"
            :bucket-ms="bucketMs"
            :window="chartWindow"
            :range="rangeInfo"
          />
        </ul>
      </section>

      <IncidentList :incidents="history.data?.incidents || []" :range="rangeInfo" />
    </div>
  </Card>
</template>

<script setup>
import { computed, reactive, ref, watch } from "vue";
import { useNow } from "../composables/useNow.js";
import { useResource } from "../composables/useResource.js";
import BandwidthPanel from "./network/BandwidthPanel.vue";
import IncidentList from "./network/IncidentList.vue";
import NetworkDiagnosis from "./network/NetworkDiagnosis.vue";
import PingTarget from "./network/PingTarget.vue";
import SpeedPanel from "./network/SpeedPanel.vue";
import Card from "./ui/Card.vue";

const props = defineProps({
  // /api/network/current, shared with the header.
  current: { type: Object, required: true },
  // Primary interface name from /api/health/system, for the bandwidth label.
  iface: { type: String, default: "" }
});

const HOUR = 3_600_000;
const RANGES = [
  { value: "24h", short: "24h", long: "24 hours", ago: "24h ago", ms: 24 * HOUR },
  { value: "7d", short: "7d", long: "7 days", ago: "7d ago", ms: 7 * 24 * HOUR },
  { value: "30d", short: "30d", long: "30 days", ago: "30d ago", ms: 30 * 24 * HOUR }
];

const RANGE_KEY = "network-range";
const readRange = () => {
  try {
    const stored = localStorage.getItem(RANGE_KEY);
    return RANGES.some((r) => r.value === stored) ? stored : "7d";
  } catch {
    return "7d";
  }
};
const range = ref(readRange());
// The range the loaded data covers. Right after a switch the previous range's
// data is still showing, and drawing it in the new range's window would spill
// it outside the charts, so charts and labels follow this until the new data lands.
const rangeInfo = computed(
  () => RANGES.find((r) => r.value === (history.data?.range || range.value)) ?? RANGES[0]
);

const history = reactive(useResource(() => `/api/network/history?range=${range.value}`, { intervalMs: 5 * 60_000 }));
watch(range, (value) => {
  try {
    localStorage.setItem(RANGE_KEY, value);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  history.refresh();
});

const refreshAll = () => Promise.all([props.current.refresh(), history.refresh()]);

const now = useNow();

// Charts span the selected range, ending at the latest fetch.
const chartWindow = computed(() => {
  const to = (history.updatedAt || now.value).getTime();
  return { from: to - rangeInfo.value.ms, to };
});
const bucketMs = computed(() => (history.data?.bucketSec || 300) * 1000);
const checkIntervalSec = computed(() => history.data?.checkIntervalSec || 60);

const checks = computed(() => props.current.data?.checks || []);
const stats = computed(() => history.data?.stats || {});

const targets = computed(() => {
  const rows = history.data?.network || [];
  const names = [...new Set([...checks.value.map((c) => c.target), ...Object.keys(stats.value)])];
  return names.map((name) => ({
    name,
    check: checks.value.find((c) => c.target === name) || null,
    stats: stats.value[name] || null,
    uptimePct: history.data?.uptimeByTarget?.[name] ?? null,
    // A bucket where every ping failed has no latency, so it shows as a gap.
    points: rows
      .filter((r) => r.target === name)
      .map((r) => ({ t: new Date(r.ts).getTime(), v: r.successRate > 0 ? r.latencyMs : null })),
    days: history.data?.dailyUptime?.[name] || []
  }));
});
</script>

<style scoped>
.network {
  container-type: inline-size;
  display: grid;
  gap: var(--space-5);
}

.panels {
  display: grid;
  gap: var(--space-5);
}

.targets {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-5);
  margin: 0;
  padding: 0;
  list-style: none;
}

/* Wide card: speed beside bandwidth, ping targets in two columns. */
@container (min-width: 700px) {
  .panels {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-6);
  }

  .targets {
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: var(--space-5) var(--space-6);
  }
}

.range {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
}

.range button {
  min-width: 36px;
  padding: 2px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}

.range button[aria-pressed="true"] {
  background: var(--surface-2);
  color: var(--text);
}
</style>
