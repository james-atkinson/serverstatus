<template>
  <div class="skeleton" aria-hidden="true">
    <span v-for="n in lines" :key="n" class="line" :style="{ width: `${widths[(n - 1) % widths.length]}%` }" />
  </div>
</template>

<script setup>
defineProps({ lines: { type: Number, default: 3 } });
const widths = [92, 74, 84, 60, 88];
</script>

<style scoped>
.skeleton {
  display: grid;
  gap: var(--space-2);
}

.line {
  display: block;
  height: 12px;
  border-radius: var(--radius-control);
  background: var(--surface-2);
  animation: pulse 1.4s ease-in-out infinite;
}

@keyframes pulse {
  50% {
    opacity: 0.55;
  }
}

@media (prefers-reduced-motion: reduce) {
  .line {
    animation: none;
  }
}
</style>
