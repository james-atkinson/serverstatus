<template>
  <div class="diagnosis" :class="`tone-${result.tone}`" role="status">
    <span class="dot" aria-hidden="true" />
    <p>
      <strong>{{ result.title }}</strong>
      <span v-if="result.detail" class="detail">{{ result.detail }}</span>
    </p>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { diagnose } from "../../utils/diagnosis.js";

const props = defineProps({
  checks: { type: Array, required: true }, // latest ping checks
  stats: { type: Object, default: () => ({}) } // per-target stats with p50Ms
});

const result = computed(() => diagnose(props.checks, props.stats));
</script>

<style scoped>
.diagnosis {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-card);
  background: var(--surface-2);
}

.dot {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--muted);
  transform: translateY(-1px);
}

p {
  margin: 0;
}

strong {
  margin-right: var(--space-2);
  font-weight: 500;
}

.detail {
  color: var(--muted);
}

.tone-up {
  background: var(--accent-soft);
}
.tone-up .dot {
  background: var(--accent);
}
.tone-up strong {
  color: var(--accent);
}

.tone-warn {
  background: var(--warn-soft);
}
.tone-warn .dot {
  background: var(--warn);
}
.tone-warn strong {
  color: var(--warn);
}

.tone-down {
  background: var(--bad-soft);
}
.tone-down .dot {
  background: var(--bad);
}
.tone-down strong {
  color: var(--bad);
}
</style>
