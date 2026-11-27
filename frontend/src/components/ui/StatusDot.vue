<template>
  <span class="status" :class="`status-${tone}`">
    <span class="dot" aria-hidden="true" />
    <slot>{{ label }}</slot>
  </span>
</template>

<script setup>
import { computed } from "vue";

// Status is always shown as a dot plus a word, never by color alone.
const props = defineProps({
  // up | warn | down | off | unknown (also accepts the API's "disabled")
  status: { type: String, default: "unknown" }
});

const TONES = { up: "up", warn: "warn", slow: "warn", degraded: "warn", down: "down", disabled: "off", off: "off" };
const LABELS = { up: "Up", warn: "Degraded", down: "Down", off: "Off", unknown: "Unknown" };

const tone = computed(() => TONES[props.status] || "unknown");
const label = computed(() => LABELS[tone.value]);
</script>

<style scoped>
.status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--muted);
  flex-shrink: 0;
}

.status-up .dot {
  background: var(--accent);
}
.status-warn .dot {
  background: var(--warn);
}
.status-down .dot {
  background: var(--bad);
}
.status-off .dot {
  background: transparent;
  border: 1.5px solid var(--muted);
}
.status-down {
  color: var(--bad);
}
.status-warn {
  color: var(--warn);
}
</style>
