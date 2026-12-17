<template>
  <section class="panel" aria-labelledby="bandwidth-heading">
    <div class="section-head">
      <h3 id="bandwidth-heading" class="section-title">Bandwidth</h3>
      <span v-if="iface" class="muted">{{ iface }}</span>
    </div>

    <StatGroup :stats="stats" :min-width="76" :phone-columns="3" />

    <UsageBars
      v-if="hasData"
      class="chart"
      :periods="periods"
      :unit="unit"
      :start-label="startLabel"
      :summary="summary"
    />
    <p v-else class="muted empty">
      {{ loading ? "Loading…" : "Collecting traffic. The chart fills in as the server records it." }}
    </p>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { formatBytes } from "../../utils/format.js";
import { busiestPeriod, shortPeriodLabel } from "../../utils/usage.js";
import StatGroup from "../ui/StatGroup.vue";
import UsageBars from "../ui/UsageBars.vue";

const props = defineProps({
  usage: { type: Object, default: null }, // /api/network/history `usage`
  iface: { type: String, default: "" },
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

const periods = computed(() => props.usage?.periods || []);
const unit = computed(() => props.usage?.unit || "day");
const hasData = computed(() => periods.value.some((p) => p.minutes > 0));
const busiest = computed(() => busiestPeriod(periods.value));

const stats = computed(() => {
  const top = busiest.value;
  const topTotal = top ? split(top.rxBytes + top.txBytes) : null;
  return [
    total("Today", props.usage?.today),
    total("This month", props.usage?.month),
    {
      label: unit.value === "day" ? "Busiest day" : "Busiest hour",
      value: topTotal ? topTotal.value : "–",
      unit: topTotal?.unit || "",
      detail: top ? shortPeriodLabel(top, unit.value) : "",
      title: `Most traffic, download plus upload, in one ${unit.value} over ${props.range.long}`
    }
  ];
});

const startLabel = computed(() =>
  unit.value === "day" && periods.value.length ? shortPeriodLabel(periods.value[0], "day") : props.range.ago
);

const summary = computed(() => {
  const range = props.usage?.range;
  const per = unit.value === "day" ? "per day" : "per hour";
  if (!range) return `Bandwidth used ${per} over ${props.range.long}`;
  let text = `Bandwidth used ${per} over ${props.range.long}: ${formatBytes(range.rxBytes)} downloaded and ${formatBytes(range.txBytes)} uploaded`;
  if (busiest.value) {
    text += `; busiest ${shortPeriodLabel(busiest.value, unit.value)} with ${formatBytes(busiest.value.rxBytes + busiest.value.txBytes)}`;
  }
  return text;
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
