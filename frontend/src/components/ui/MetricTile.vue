<template>
  <div class="tile">
    <span class="tile-label">{{ label }}</span>
    <span class="tile-value">
      <slot>{{ value }}</slot>
      <span v-if="unit" class="tile-unit">{{ unit }}</span>
    </span>
    <div v-if="detail || $slots.detail" class="tile-detail">
      <slot name="detail">{{ detail }}</slot>
    </div>
  </div>
</template>

<script setup>
defineProps({
  label: { type: String, required: true },
  value: { type: [String, Number], default: "" },
  unit: { type: String, default: "" },
  detail: { type: String, default: "" }
});
</script>

<style scoped>
.tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: var(--space-3);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
}

.tile-label,
.tile-detail {
  color: var(--muted);
  font-size: var(--text-xs);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tile-value {
  font-size: var(--text-lg);
  font-weight: 500;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tile-unit {
  margin-left: 4px;
  color: var(--muted);
  font-size: var(--text-xs);
  font-weight: 400;
}
</style>
