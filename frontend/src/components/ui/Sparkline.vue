<template>
  <figure class="sparkline" :aria-label="summary" role="img">
    <div
      ref="plot"
      class="plot"
      :style="{ height: `${height}px` }"
      @pointermove="onMove"
      @pointerleave="hover = null"
    >
      <span class="y-max" aria-hidden="true">{{ yMaxLabel }}</span>
      <svg :viewBox="`0 0 ${W} ${height}`" preserveAspectRatio="none" aria-hidden="true">
        <line class="baseline" x1="0" :x2="W" :y1="height - 0.5" :y2="height - 0.5" />
        <line class="gridline" x1="0" :x2="W" :y1="PAD_TOP" :y2="PAD_TOP" />
        <path v-if="area" class="area" :class="`tone-${series[0].tone}`" :d="area" />
        <path v-for="line in lines" :key="line.key" class="line" :class="`tone-${line.tone}`" :d="line.d" />
        <line v-if="hover" class="cursor" :x1="hover.x" :x2="hover.x" y1="0" :y2="height" />
      </svg>
      <div
        v-if="hover"
        class="tooltip"
        :class="{ flip: hover.x > W * 0.6 }"
        :style="{ left: `${(hover.x / W) * 100}%` }"
        aria-hidden="true"
      >
        <span class="muted">{{ hover.when }}</span>
        <span v-for="row in hover.rows" :key="row.label" class="tooltip-row">
          <i :class="`swatch tone-${row.tone}`" />{{ row.label }} <strong>{{ row.value }}</strong>
        </span>
      </div>
    </div>
    <figcaption class="axis" aria-hidden="true">
      <span>{{ startLabel }}</span>
      <span v-if="series.length > 1" class="legend">
        <span v-for="s in series" :key="s.label"><i :class="`swatch tone-${s.tone}`" />{{ s.label }}</span>
      </span>
      <span>now</span>
    </figcaption>
  </figure>
</template>

<script setup>
import { computed, ref } from "vue";

const props = defineProps({
  // [{ label, tone: "accent" | "info" | "warn", points: [{ t: epochMs, v: number | null }] }]
  series: { type: Array, required: true },
  from: { type: Number, required: true },
  to: { type: Number, required: true },
  // Points further apart than this break the line, so outages and collection gaps show.
  // Defaults to 2.5x the typical spacing between points.
  gapMs: { type: Number, default: 0 },
  format: { type: Function, default: (v) => String(Math.round(v)) },
  startLabel: { type: String, default: "" },
  // Screen-reader text, e.g. "Ping 8.8.8.8, 35 ms average, 100% up over 30 days".
  summary: { type: String, required: true },
  height: { type: Number, default: 56 }
});

const W = 300;
const PAD_TOP = 6;
const plot = ref(null);
const hover = ref(null);

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// Round the y-max up to a readable number from the visible data.
const yMax = computed(() => {
  const max = Math.max(0, ...props.series.flatMap((s) => s.points.map((p) => (isNum(p.v) ? p.v : 0))));
  if (!max) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  return Math.ceil((max * 1.05) / (step / 2)) * (step / 2);
});
const yMaxLabel = computed(() => props.format(yMax.value));

const x = (t) => ((t - props.from) / Math.max(1, props.to - props.from)) * W;
const y = (v) => PAD_TOP + (1 - v / yMax.value) * (props.height - PAD_TOP - 1);

const gapFor = (points) => {
  if (props.gapMs) return props.gapMs;
  const diffs = points
    .slice(1)
    .map((p, i) => p.t - points[i].t)
    .sort((a, b) => a - b);
  return diffs.length ? diffs[Math.floor(diffs.length / 2)] * 2.5 : Infinity;
};

// Split each series into runs of consecutive, present points.
const runsFor = (points) => {
  const gap = gapFor(points);
  const runs = [];
  let run = [];
  let prev = null;
  for (const p of points) {
    if (!isNum(p.v) || (prev && p.t - prev.t > gap)) {
      if (run.length) runs.push(run);
      run = [];
    }
    if (isNum(p.v)) run.push(p);
    prev = p;
  }
  if (run.length) runs.push(run);
  return runs;
};

const pathFor = (run) =>
  run.length === 1
    ? `M${x(run[0].t) - 1},${y(run[0].v)}h2` // a lone point still shows as a tick
    : run.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");

const lines = computed(() =>
  props.series.map((s, i) => ({ key: i, tone: s.tone, d: runsFor(s.points).map(pathFor).join("") }))
);

// A soft fill under the line when there's only one series.
const area = computed(() => {
  if (props.series.length !== 1) return "";
  const base = props.height - 1;
  return runsFor(props.series[0].points)
    .filter((run) => run.length > 1)
    .map((run) => `${pathFor(run)}L${x(run.at(-1).t).toFixed(1)},${base}L${x(run[0].t).toFixed(1)},${base}Z`)
    .join("");
});

const whenFormat = computed(() =>
  props.to - props.from > 2 * 86_400_000
    ? { month: "short", day: "numeric", hour: "numeric" }
    : { hour: "numeric", minute: "2-digit" }
);

const onMove = (event) => {
  const rect = plot.value?.getBoundingClientRect();
  const all = props.series[0]?.points || [];
  if (!rect || !all.length) return;
  const t = props.from + ((event.clientX - rect.left) / rect.width) * (props.to - props.from);
  let nearest = all[0];
  for (const p of all) if (Math.abs(p.t - t) < Math.abs(nearest.t - t)) nearest = p;
  const rows = props.series.map((s) => {
    const match = s.points.find((p) => p.t === nearest.t);
    return { label: s.label, tone: s.tone, value: isNum(match?.v) ? props.format(match.v) : "no data" };
  });
  hover.value = {
    x: x(nearest.t),
    when: new Date(nearest.t).toLocaleString([], whenFormat.value),
    rows
  };
};
</script>

<style scoped>
.sparkline {
  margin: 0;
  min-width: 0;
}

.plot {
  position: relative;
  touch-action: pan-y;
}

svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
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

.baseline {
  stroke: var(--border-strong);
  vector-effect: non-scaling-stroke;
}

.gridline {
  stroke: var(--border);
  stroke-dasharray: 2 3;
  vector-effect: non-scaling-stroke;
}

.line {
  fill: none;
  stroke-width: 1.5;
  stroke-linejoin: round;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
}

.area {
  opacity: 0.12;
  stroke: none;
}

.cursor {
  stroke: var(--muted);
  stroke-dasharray: 2 2;
  vector-effect: non-scaling-stroke;
}

.line.tone-accent {
  stroke: var(--accent);
}
.line.tone-info {
  stroke: var(--info);
}
.line.tone-warn {
  stroke: var(--warn);
}
.area.tone-accent {
  fill: var(--accent);
}
.area.tone-info {
  fill: var(--info);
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
.swatch.tone-warn {
  background: var(--warn);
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
