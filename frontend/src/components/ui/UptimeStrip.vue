<template>
  <figure class="strip" role="img" :aria-label="summary">
    <div class="bars" aria-hidden="true">
      <span
        v-for="bar in bars"
        :key="bar.day"
        class="bar"
        :class="`bar-${bar.tone}`"
        :title="bar.title"
        @pointerenter="active = bar"
        @pointerleave="active = null"
      />
    </div>
    <figcaption class="axis" aria-hidden="true">
      <span>{{ bars.length }}d ago</span>
      <span class="readout">{{ active ? active.title : "Daily uptime" }}</span>
      <span>today</span>
    </figcaption>
  </figure>
</template>

<script setup>
import { computed, ref } from "vue";
import { formatDuration } from "../../utils/format.js";

const props = defineProps({
  // [{ day: "YYYY-MM-DD", uptimePct: number | null, failedChecks, samples }], oldest first
  days: { type: Array, required: true },
  checkIntervalSec: { type: Number, default: 60 },
  label: { type: String, required: true } // e.g. the target, for the screen-reader summary
});

const active = ref(null);

// Green for a clean day (a few lost pings don't count), amber for a rough one, red for an outage day.
const toneFor = (pct) => {
  if (pct === null) return "none";
  if (pct >= 99.5) return "up";
  if (pct >= 97) return "warn";
  return "down";
};

const dayLabel = (day) => new Date(`${day}T00:00:00`).toLocaleDateString([], { month: "short", day: "numeric" });

const bars = computed(() =>
  props.days.map((entry) => {
    const downSec = entry.failedChecks * props.checkIntervalSec;
    let title = `${dayLabel(entry.day)}: no data`;
    if (entry.uptimePct !== null) {
      title = `${dayLabel(entry.day)}: ${entry.uptimePct}% up`;
      if (downSec >= 60) title += ` · about ${formatDuration(downSec)} down`;
    }
    return { day: entry.day, tone: toneFor(entry.uptimePct), title };
  })
);

const summary = computed(() => {
  const measured = props.days.filter((entry) => entry.uptimePct !== null);
  if (!measured.length) return `${props.label}: no daily uptime yet`;
  const worst = measured.reduce((a, b) => (b.uptimePct < a.uptimePct ? b : a));
  const clean = measured.filter((entry) => entry.uptimePct >= 99.5).length;
  return `${props.label} daily uptime over ${props.days.length} days: ${clean} of ${measured.length} measured days at 99.5% or better; worst ${dayLabel(worst.day)} at ${worst.uptimePct}%`;
});
</script>

<style scoped>
.strip {
  margin: 0;
  min-width: 0;
}

.bars {
  display: flex;
  gap: 2px;
  height: 22px;
}

.bar {
  flex: 1;
  min-width: 2px;
  border-radius: 2px;
  background: var(--placeholder);
  transition: opacity var(--transition);
}

.bars:hover .bar {
  opacity: 0.55;
}

.bars .bar:hover {
  opacity: 1;
}

.bar-up {
  background: var(--accent);
}
.bar-warn {
  background: var(--warn);
}
.bar-down {
  background: var(--bad);
}

.axis {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
  margin-top: 4px;
  color: var(--muted);
  font-size: 11px;
}

.readout {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
