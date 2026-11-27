<template>
  <div
    class="track"
    role="progressbar"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(clamped)"
  >
    <span class="fill" :class="`fill-${resolvedTone}`" :style="{ width: `${clamped}%` }" />
  </div>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
  value: { type: Number, default: 0 }, // 0..100
  label: { type: String, required: true },
  // accent | info | warn | bad, or "auto" to go amber at 80% and red at 90%.
  tone: { type: String, default: "accent" }
});

const clamped = computed(() => Math.min(100, Math.max(0, Number(props.value) || 0)));
const resolvedTone = computed(() => {
  if (props.tone !== "auto") return props.tone;
  if (clamped.value >= 90) return "bad";
  if (clamped.value >= 80) return "warn";
  return "accent";
});
</script>

<style scoped>
.track {
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  overflow: hidden;
}

.fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  transition: width var(--transition);
}

.fill-accent {
  background: var(--accent);
}
.fill-info {
  background: var(--info);
}
.fill-warn {
  background: var(--warn);
}
.fill-bad {
  background: var(--bad);
}
</style>
