<template>
  <section class="panel" aria-labelledby="bandwidth-heading">
    <div class="section-head">
      <h3 id="bandwidth-heading" class="section-title">Bandwidth</h3>
      <span v-if="iface" class="muted">{{ iface }}</span>
    </div>

    <StatGroup :stats="stats" :min-width="76" :phone-columns="3" />

    <Sparkline
      v-if="series[0].points.length"
      class="chart"
      :series="series"
      :from="window.from"
      :to="window.to"
      :format="formatRate"
      :start-label="range.ago"
      :summary="summary"
      :height="64"
    />
    <p v-else class="muted empty">
      {{ loading ? "Loading…" : "Collecting traffic. The chart fills in as the server records it." }}
    </p>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { formatBytes, formatRate } from "../../utils/format.js";
import Sparkline from "../ui/Sparkline.vue";
import StatGroup from "../ui/StatGroup.vue";

const props = defineProps({
  usage: { type: Object, default: null }, // /api/network/history `usage`
  iface: { type: String, default: "" },
  window: { type: Object, required: true },
  range: { type: Object, required: true },
  loading: { type: Boolean, default: false }
});

// "46.9 GB" -> ["46.9", "GB"], so the unit renders small like the other stats.
const split = (bytes) => {
  const text = formatBytes(bytes);
  const [value, unit] = text.split(" ");
  return { value, unit: unit || "" };
};

const total = (label, totals) => {
  if (!totals) return { label, value: "–" };
  const down = split(totals.rxBytes);
  return { label, value: down.value, unit: `${down.unit} ↓`, detail: `${formatBytes(totals.txBytes)} ↑` };
};

const points = computed(() => props.usage?.points || []);

const stats = computed(() => {
  const peak = points.value.reduce((max, p) => Math.max(max, p.rxBytesSec), 0);
  const peakRate = split(peak);
  return [
    total("Today", props.usage?.today),
    total("This month", props.usage?.month),
    {
      label: "Peak",
      value: points.value.length ? peakRate.value : "–",
      unit: `${peakRate.unit}/s`,
      detail: points.value.length ? `↓, ${props.range.long}` : "",
      title: "Highest average download rate in a single chart point"
    }
  ];
});

const series = computed(() => [
  { label: "Download", tone: "accent", points: points.value.map((p) => ({ t: new Date(p.ts).getTime(), v: p.rxBytesSec })) },
  { label: "Upload", tone: "info", points: points.value.map((p) => ({ t: new Date(p.ts).getTime(), v: p.txBytesSec })) }
]);

const summary = computed(() => {
  const range = props.usage?.range;
  if (!range) return `Bandwidth over ${props.range.long}`;
  return `Bandwidth over ${props.range.long}: ${formatBytes(range.rxBytes)} downloaded and ${formatBytes(range.txBytes)} uploaded`;
});
</script>

<style scoped>
.chart {
  margin-top: var(--space-3);
}

.empty {
  padding: var(--space-3) 0;
}
</style>
