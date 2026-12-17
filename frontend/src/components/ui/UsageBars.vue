<template>
  <figure class="usage" role="img" :aria-label="summary">
    <div class="plot" :style="{ height: `${height}px` }" @pointerleave="active = null">
      <span class="y-max" aria-hidden="true">{{ yMaxLabel }}</span>
      <div class="cols" aria-hidden="true">
        <div
          v-for="(bar, i) in bars"
          :key="bar.key"
          class="col"
          :class="{ active: active === i, dim: active !== null && active !== i }"
          @pointerenter="active = i"
        >
          <span v-if="bar.empty" class="seg none" />
          <template v-else>
            <span class="seg tone-info" :class="{ some: bar.tx > 0 }" :style="{ height: `${bar.upPct}%` }" />
            <span class="seg tone-accent" :class="{ some: bar.rx > 0 }" :style="{ height: `${bar.downPct}%` }" />
          </template>
        </div>
      </div>
      <div
        v-if="hovered"
        class="tooltip"
        :class="{ flip: hovered.centre > 60 }"
        :style="{ left: `${hovered.centre}%` }"
        aria-hidden="true"
      >
        <span class="muted">{{ hovered.label }}</span>
        <template v-if="hovered.empty">
          <span>no data</span>
        </template>
        <template v-else>
          <span class="tooltip-row"><i class="swatch tone-accent" />Download <strong>{{ formatBytes(hovered.rx) }}</strong></span>
          <span class="tooltip-row"><i class="swatch tone-info" />Upload <strong>{{ formatBytes(hovered.tx) }}</strong></span>
        </template>
      </div>
    </div>
    <figcaption class="axis" aria-hidden="true">
      <span>{{ startLabel }}</span>
      <span class="legend">
        <span><i class="swatch tone-accent" />Download</span>
        <span><i class="swatch tone-info" />Upload</span>
      </span>
      <span>{{ unit === "day" ? "today" : "now" }}</span>
    </figcaption>
  </figure>
</template>

<script setup>
import { computed, ref } from "vue";
import { formatBytes } from "../../utils/format.js";
import { usagePeriodLabel } from "../../utils/usage.js";

const props = defineProps({
  // [{ start: ISO, day?: "YYYY-MM-DD", rxBytes, txBytes, minutes }], oldest first
  periods: { type: Array, required: true },
  unit: { type: String, default: "day" }, // "day" | "hour"
  startLabel: { type: String, default: "" },
  summary: { type: String, required: true },
  height: { type: Number, default: 72 }
});

const active = ref(null);

const maxTotal = computed(() => props.periods.reduce((max, p) => Math.max(max, p.rxBytes + p.txBytes), 0));
const yMaxLabel = computed(() => (maxTotal.value ? formatBytes(maxTotal.value) : ""));

const bars = computed(() => {
  const max = maxTotal.value || 1;
  const last = props.periods.length - 1;
  return props.periods.map((p, i) => ({
    key: p.start,
    rx: p.rxBytes,
    tx: p.txBytes,
    empty: p.minutes === 0,
    downPct: (p.rxBytes / max) * 100,
    upPct: (p.txBytes / max) * 100,
    label: usagePeriodLabel(p, props.unit, { current: i === last }),
    centre: ((i + 0.5) / props.periods.length) * 100
  }));
});

const hovered = computed(() => (active.value === null ? null : bars.value[active.value] || null));
</script>

<style scoped>
.usage {
  margin: 0;
  min-width: 0;
}

.plot {
  position: relative;
  padding-top: 14px;
  border-bottom: 1px solid var(--border-strong);
}

.y-max {
  position: absolute;
  top: -2px;
  left: 0;
  color: var(--muted);
  font-size: 11px;
  line-height: 1;
  pointer-events: none;
}

.cols {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 100%;
}

.col {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: flex-end;
  min-width: 2px;
  height: 100%;
  transition: opacity var(--transition);
}

.col.dim {
  opacity: 0.55;
}

.seg {
  display: block;
  width: 100%;
}

.seg.some {
  min-height: 1px;
}

/* Download at the bottom, upload stacked on top; round only the outer corners. */
.seg:first-child {
  border-radius: 2px 2px 0 0;
}

.seg.none {
  height: 2px;
  border-radius: 1px;
  background: var(--placeholder);
}

.seg.tone-accent {
  background: var(--accent);
}

.seg.tone-info {
  background: var(--info);
}

.tooltip {
  position: absolute;
  top: 0;
  z-index: 1;
  display: grid;
  gap: 2px;
  margin-left: 8px;
  padding: 6px 8px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
  background: var(--surface-2);
  font-size: var(--text-xs);
  white-space: nowrap;
  pointer-events: none;
}

.tooltip.flip {
  transform: translateX(calc(-100% - 16px));
}

.tooltip-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.swatch {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  margin-right: 4px;
}

.swatch.tone-accent {
  background: var(--accent);
}

.swatch.tone-info {
  background: var(--info);
}

.axis {
  display: flex;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: 4px;
  color: var(--muted);
  font-size: 11px;
}

.legend {
  display: flex;
  gap: var(--space-3);
}
</style>
