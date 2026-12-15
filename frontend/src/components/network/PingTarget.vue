<template>
  <li class="target">
    <div class="target-head">
      <span class="target-name">{{ name }}</span>
      <span v-if="local" class="badge">router</span>
      <StatusDot class="target-status" :status="status">{{ statusText }}</StatusDot>
    </div>

    <StatGroup class="target-stats" size="sm" :min-width="56" :phone-columns="3" :stats="statRow" />

    <Sparkline
      v-if="points.length"
      :series="[{ label: 'Latency', tone: 'accent', points }]"
      :from="window.from"
      :to="window.to"
      :gap-ms="bucketMs * 2.5"
      :format="(v) => `${Math.round(v)} ms`"
      :start-label="range.ago"
      :summary="summary"
    />

    <UptimeStrip v-if="days.length" class="strip" :days="days" :check-interval-sec="checkIntervalSec" :label="name" />
  </li>
</template>

<script setup>
import { computed } from "vue";
import { isLocalTarget } from "../../utils/diagnosis.js";
import { formatDuration, formatNumber } from "../../utils/format.js";
import Sparkline from "../ui/Sparkline.vue";
import StatGroup from "../ui/StatGroup.vue";
import StatusDot from "../ui/StatusDot.vue";
import UptimeStrip from "../ui/UptimeStrip.vue";

const props = defineProps({
  name: { type: String, required: true },
  check: { type: Object, default: null }, // latest check
  stats: { type: Object, default: null }, // range stats from the API
  uptimePct: { type: Number, default: null },
  points: { type: Array, default: () => [] }, // [{ t, v }] latency buckets
  days: { type: Array, default: () => [] }, // daily uptime, 30 days
  checkIntervalSec: { type: Number, default: 60 },
  bucketMs: { type: Number, default: 300_000 },
  window: { type: Object, required: true },
  range: { type: Object, required: true }
});

const local = computed(() => isLocalTarget(props.name));
const status = computed(() => (!props.check ? "unknown" : props.check.success ? "up" : "down"));
const statusText = computed(() => {
  if (status.value === "up") return formatNumber(props.check.latencyMs, "ms");
  return status.value === "down" ? "Failing" : "Unknown";
});

const ms = (value) => (typeof value === "number" ? String(Math.round(value)) : "–");

const statRow = computed(() => {
  const s = props.stats || {};
  const outages = s.incidentCount ?? 0;
  const uptime = props.uptimePct;
  return [
    { label: "Avg", value: ms(s.avgMs), unit: "ms" },
    { label: "p95", value: ms(s.p95Ms), unit: "ms", title: "95% of pings were at least this fast" },
    { label: "Worst", value: ms(s.maxMs), unit: "ms" },
    {
      label: "Uptime",
      value: typeof uptime === "number" ? `${uptime}%` : "–",
      tone: typeof uptime === "number" && uptime < 99 ? "warn" : undefined
    },
    {
      label: "Outages",
      value: String(outages),
      detail: outages ? formatDuration(s.downtimeSec) : "",
      tone: outages ? "bad" : undefined,
      title: "Runs of two or more failed checks in a row"
    }
  ];
});

const summary = computed(() => {
  const s = props.stats || {};
  const uptime = typeof props.uptimePct === "number" ? `${props.uptimePct}%` : "unknown";
  return `Ping ${props.name}, ${ms(s.avgMs)} ms average, ${ms(s.p95Ms)} ms 95th percentile, ${uptime} up and ${s.incidentCount ?? 0} outages over ${props.range.long}`;
});
</script>

<style scoped>
.target {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.target-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.target-name {
  font-weight: 500;
}

.badge {
  padding: 0 6px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  color: var(--muted);
  font-size: 11px;
  line-height: 16px;
}

.target-status {
  margin-left: auto;
}

.target-stats {
  gap: var(--space-2);
}

.strip {
  margin-top: var(--space-1);
}
</style>
