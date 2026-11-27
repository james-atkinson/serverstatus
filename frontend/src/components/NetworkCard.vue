<template>
  <Card
    id="network"
    title="Network"
    :meta="meta"
    :loading="current.loading"
    :error="current.error"
    :has-data="Boolean(current.data)"
    :skeleton-lines="6"
    @retry="current.refresh"
  >
    <template #actions>
      <button type="button" class="btn" :aria-busy="testing" :disabled="testing" @click="runSpeedTest">
        <Icon name="refresh" :size="14" :class="{ spin: testing }" />
        {{ testing ? "Testing…" : "Check now" }}
      </button>
    </template>

    <p v-if="testError" class="inline-error" role="alert">Speed test failed: {{ testError }}</p>

    <div class="speed">
      <div class="speed-stats">
        <div v-for="stat in speedStats" :key="stat.label" class="stat">
          <span class="stat-label">{{ stat.label }}</span>
          <span class="stat-value" :title="stat.value === '–' ? 'Not measured in the last test' : undefined">
            {{ stat.value }}<span v-if="stat.value !== '–'" class="stat-unit">{{ stat.unit }}</span>
          </span>
        </div>
      </div>

      <div class="section-head">
        <h3>Speed history</h3>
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
      </div>
      <p v-if="history.error && !history.data" class="muted">Couldn't load history.</p>
      <Sparkline
        v-else-if="speedSeries[0].points.length"
        :series="speedSeries"
        :from="chartWindow.from"
        :to="chartWindow.to"
        :format="(v) => `${Math.round(v)} Mbps`"
        :start-label="rangeInfo.ago"
        :summary="speedSummary"
        :height="64"
      />
      <p v-else class="muted empty">{{ history.loading ? "Loading…" : `No speed tests in the last ${rangeInfo.long}.` }}</p>
    </div>

    <div class="section-head">
      <h3>Ping</h3>
      <span class="muted">{{ rangeInfo.long }} uptime</span>
    </div>
    <ul class="targets">
      <li v-for="target in targets" :key="target.name" class="target">
        <div class="target-head">
          <span class="target-name">{{ target.name }}</span>
          <StatusDot :status="target.status">{{ target.statusText }}</StatusDot>
        </div>
        <div class="target-stats muted">
          <span>{{ target.uptime }} up</span>
          <span>loss {{ target.loss }}</span>
        </div>
        <Sparkline
          v-if="target.points.length"
          :series="[{ label: 'Latency', tone: 'accent', points: target.points }]"
          :from="chartWindow.from"
          :to="chartWindow.to"
          :gap-ms="bucketMs * 2.5"
          :format="(v) => `${Math.round(v)} ms`"
          :start-label="rangeInfo.ago"
          :summary="target.summary"
        />
      </li>
    </ul>
  </Card>
</template>

<script setup>
import { computed, reactive, ref, watch } from "vue";
import { fetchJson, useResource } from "../composables/useResource.js";
import { useNow } from "../composables/useNow.js";
import { formatNumber, formatTimeAgo } from "../utils/format.js";
import Card from "./ui/Card.vue";
import Icon from "./ui/Icon.vue";
import Sparkline from "./ui/Sparkline.vue";
import StatusDot from "./ui/StatusDot.vue";

const props = defineProps({
  // /api/network/current, shared with the header.
  current: { type: Object, required: true }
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
const rangeInfo = computed(() => RANGES.find((r) => r.value === range.value));

const history = reactive(useResource(() => `/api/network/history?range=${range.value}`, { intervalMs: 5 * 60_000 }));
watch(range, (value) => {
  try {
    localStorage.setItem(RANGE_KEY, value);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  history.refresh();
});

const now = useNow();

// The chart spans the selected range ending at the latest fetch.
const chartWindow = computed(() => {
  const to = (history.updatedAt || now.value).getTime();
  return { from: to - rangeInfo.value.ms, to };
});
const bucketMs = computed(() => (history.data?.bucketSec || 300) * 1000);

const speed = computed(() => props.current.data?.speed || null);
const meta = computed(() => {
  if (!speed.value) return "";
  return `speed test ${formatTimeAgo(speed.value.ts, now.value)}${speed.value.serverName ? ` · ${speed.value.serverName}` : ""}`;
});

const num = (value, digits = 0) => (typeof value === "number" ? value.toFixed(digits) : "–");
const speedStats = computed(() => {
  const s = speed.value || {};
  return [
    { label: "Download", value: num(s.downloadMbps), unit: "Mbps" },
    { label: "Upload", value: num(s.uploadMbps, 1), unit: "Mbps" },
    { label: "Ping", value: num(s.pingMs), unit: "ms" },
    { label: "Jitter", value: num(s.jitterMs, 1), unit: "ms" }
  ];
});

const toPoints = (rows, key) => rows.map((row) => ({ t: new Date(row.ts).getTime(), v: row[key] }));

const speedSeries = computed(() => {
  const rows = history.data?.speed || [];
  return [
    { label: "Download", tone: "accent", points: toPoints(rows, "downloadMbps") },
    { label: "Upload", tone: "info", points: toPoints(rows, "uploadMbps") }
  ];
});

const average = (values) => {
  const nums = values.filter((v) => typeof v === "number");
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
};

const speedSummary = computed(() => {
  const [down, up] = speedSeries.value;
  const avgDown = average(down.points.map((p) => p.v));
  const avgUp = average(up.points.map((p) => p.v));
  return `Speed over ${rangeInfo.value.long}: ${down.points.length} tests, average ${num(avgDown)} Mbps down and ${num(avgUp, 1)} Mbps up`;
});

const targets = computed(() => {
  const checks = props.current.data?.checks || [];
  const rows = history.data?.network || [];
  const names = [...new Set([...checks.map((c) => c.target), ...rows.map((r) => r.target)])];

  return names.map((name) => {
    const check = checks.find((c) => c.target === name);
    // A bucket where every ping failed has no latency, so it shows as a gap.
    const points = rows
      .filter((r) => r.target === name)
      .map((r) => ({ t: new Date(r.ts).getTime(), v: r.successRate > 0 ? r.latencyMs : null }));
    const uptimePct = history.data?.uptimeByTarget?.[name];
    const avg = average(points.map((p) => p.v));
    const status = !check ? "unknown" : check.success ? "up" : "down";
    return {
      name,
      status,
      statusText: check?.success ? formatNumber(check.latencyMs, "ms") : status === "down" ? "Failing" : "Unknown",
      uptime: typeof uptimePct === "number" ? `${uptimePct}%` : "–",
      loss: typeof check?.packetLossPct === "number" ? `${Math.round(check.packetLossPct)}%` : "–",
      points,
      summary: `Ping ${name}, ${num(avg)} ms average, ${typeof uptimePct === "number" ? `${uptimePct}%` : "unknown"} up over ${rangeInfo.value.long}`
    };
  });
});

const testing = ref(false);
const testError = ref("");
const runSpeedTest = async () => {
  if (testing.value) return;
  testing.value = true;
  testError.value = "";
  try {
    await fetchJson("/api/network/speedtest", { method: "POST" });
    await Promise.all([props.current.refresh(), history.refresh()]);
  } catch (error) {
    testError.value = error.name === "TypeError" ? "can't reach the server" : error.message;
  } finally {
    testing.value = false;
  }
};
</script>

<style scoped>
h3 {
  font-size: var(--text-sm);
  font-weight: 500;
}

.speed-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-3);
  padding-bottom: var(--space-4);
  border-bottom: 1px solid var(--border);
}

.stat {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.stat-label {
  color: var(--muted);
  font-size: var(--text-xs);
}

.stat-value {
  font-size: var(--text-lg);
  font-weight: 500;
  line-height: 1.3;
}

.stat-unit {
  margin-left: 4px;
  color: var(--muted);
  font-size: var(--text-xs);
  font-weight: 400;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin: var(--space-4) 0 var(--space-2);
  font-size: var(--text-xs);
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

.targets {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}

.target {
  min-width: 0;
}

.target-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.target-name {
  font-weight: 500;
}

.target-stats {
  display: flex;
  gap: var(--space-3);
  margin: 2px 0 var(--space-2);
  font-size: var(--text-xs);
}

.inline-error {
  margin-bottom: var(--space-3);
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

@media (max-width: 480px) {
  .speed-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
