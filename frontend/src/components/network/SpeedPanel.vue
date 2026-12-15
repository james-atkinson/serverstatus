<template>
  <section class="panel" aria-labelledby="speed-heading">
    <div class="section-head">
      <h3 id="speed-heading" class="section-title">Speed</h3>
      <span class="head-meta">
        <span v-if="meta" class="muted">{{ meta }}</span>
        <button type="button" class="btn" :aria-busy="testing" :disabled="testing" @click="runSpeedTest">
          <Icon name="refresh" :size="14" :class="{ spin: testing }" />
          {{ testing ? "Testing…" : "Check now" }}
        </button>
      </span>
    </div>
    <p v-if="testError" class="inline-error" role="alert">Speed test failed: {{ testError }}</p>

    <StatGroup :stats="stats" :min-width="76" :phone-columns="2" />

    <Sparkline
      v-if="series[0].points.length"
      class="chart"
      :series="series"
      :from="window.from"
      :to="window.to"
      :format="(v) => `${Math.round(v)} Mbps`"
      :start-label="range.ago"
      :summary="summary"
      :height="64"
    />
    <p v-else class="muted empty">{{ loading ? "Loading…" : `No speed tests in the last ${range.long}.` }}</p>
  </section>
</template>

<script setup>
import { computed, ref } from "vue";
import { fetchJson } from "../../composables/useResource.js";
import { useNow } from "../../composables/useNow.js";
import { formatTimeAgo } from "../../utils/format.js";
import Icon from "../ui/Icon.vue";
import Sparkline from "../ui/Sparkline.vue";
import StatGroup from "../ui/StatGroup.vue";

const props = defineProps({
  latest: { type: Object, default: null }, // newest speed test
  history: { type: Array, default: () => [] }, // speed tests in range
  window: { type: Object, required: true }, // { from, to } epoch ms
  range: { type: Object, required: true }, // { long, ago }
  loading: { type: Boolean, default: false }
});
const emit = defineEmits(["tested"]);
const now = useNow();

const num = (value, digits = 0) => (typeof value === "number" ? value.toFixed(digits) : "–");

const meta = computed(() => {
  const s = props.latest;
  if (!s) return "";
  return `${formatTimeAgo(s.ts, now.value)}${s.serverName ? ` · ${s.serverName}` : ""}`;
});

const stats = computed(() => {
  const s = props.latest || {};
  const missing = "Not measured in the last test";
  return [
    { label: "Download", value: num(s.downloadMbps), unit: "Mbps", title: s.downloadMbps == null ? missing : "" },
    { label: "Upload", value: num(s.uploadMbps, 1), unit: "Mbps", title: s.uploadMbps == null ? missing : "" },
    { label: "Ping", value: num(s.pingMs), unit: "ms" },
    { label: "Jitter", value: num(s.jitterMs, 1), unit: "ms" }
  ];
});

const toPoints = (key) => props.history.map((row) => ({ t: new Date(row.ts).getTime(), v: row[key] }));
const series = computed(() => [
  { label: "Download", tone: "accent", points: toPoints("downloadMbps") },
  { label: "Upload", tone: "info", points: toPoints("uploadMbps") }
]);

const average = (values) => {
  const nums = values.filter((v) => typeof v === "number");
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
};
const summary = computed(() => {
  const [down, up] = series.value;
  return `Speed over ${props.range.long}: ${down.points.length} tests, average ${num(average(down.points.map((p) => p.v)))} Mbps down and ${num(average(up.points.map((p) => p.v)), 1)} Mbps up`;
});

const testing = ref(false);
const testError = ref("");
const runSpeedTest = async () => {
  if (testing.value) return;
  testing.value = true;
  testError.value = "";
  try {
    await fetchJson("/api/network/speedtest", { method: "POST" });
    emit("tested");
  } catch (error) {
    testError.value = error.name === "TypeError" ? "can't reach the server" : error.message;
  } finally {
    testing.value = false;
  }
};
</script>

<style scoped>
.head-meta {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}

.head-meta .muted {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chart {
  margin-top: var(--space-3);
}

.inline-error {
  margin-bottom: var(--space-2);
  color: var(--bad);
  font-size: var(--text-xs);
}

.empty {
  padding: var(--space-3) 0;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
