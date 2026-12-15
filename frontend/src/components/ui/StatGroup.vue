<template>
  <dl
    class="stats"
    :class="[`size-${size}`, { 'has-phone-columns': phoneColumns }]"
    :style="{ '--min': `${minWidth}px`, '--phone-columns': phoneColumns || undefined }"
  >
    <div v-for="stat in stats" :key="stat.label" class="stat" :title="stat.title || undefined">
      <dt>{{ stat.label }}</dt>
      <dd class="value" :class="stat.tone ? `tone-${stat.tone}` : ''">
        {{ stat.value }}<span v-if="stat.unit && stat.value !== '–'" class="unit">{{ stat.unit }}</span>
      </dd>
      <dd v-if="stat.detail" class="detail">{{ stat.detail }}</dd>
    </div>
  </dl>
</template>

<script setup>
defineProps({
  // [{ label, value, unit?, detail?, title?, tone?: "warn" | "bad" }]
  stats: { type: Array, required: true },
  size: { type: String, default: "lg" }, // lg | sm
  // Narrowest column before the row wraps.
  minWidth: { type: Number, default: 88 },
  // Fixed column count on phones, so a row splits evenly (2 × 2, 3 + 2)
  // instead of leaving one stat alone on a line.
  phoneColumns: { type: Number, default: 0 }
});
</script>

<style scoped>
.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(var(--min), 1fr));
  gap: var(--space-3);
  margin: 0;
}

@media (max-width: 480px) {
  .stats.has-phone-columns {
    grid-template-columns: repeat(var(--phone-columns), minmax(0, 1fr));
  }
}

.stat {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

dt {
  color: var(--muted);
  font-size: var(--text-xs);
}

dd {
  margin: 0;
}

.value {
  font-weight: 500;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.size-lg .value {
  font-size: var(--text-lg);
}

.size-sm .value {
  font-size: var(--text-md);
}

.unit {
  margin-left: 4px;
  color: var(--muted);
  font-size: var(--text-xs);
  font-weight: 400;
}

.detail {
  color: var(--muted);
  font-size: var(--text-xs);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tone-warn {
  color: var(--warn);
}

.tone-bad {
  color: var(--bad);
}
</style>
