<template>
  <component :is="href ? 'a' : 'span'" :href="href" class="pill" :class="`pill-${tone}`" :role="href ? undefined : 'status'">
    <span class="dot" aria-hidden="true" />
    <slot />
  </component>
</template>

<script setup>
defineProps({
  tone: { type: String, default: "unknown" }, // up | warn | down | unknown
  href: { type: String, default: undefined }
});
</script>

<style scoped>
.pill {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 4px 12px;
  border-radius: var(--radius-pill);
  font-size: var(--text-xs);
  font-weight: 500;
  background: var(--surface-2);
  color: var(--muted);
  white-space: nowrap;
}

a.pill:hover {
  filter: brightness(1.1);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}

.pill-up {
  background: var(--accent-soft);
  color: var(--accent);
}
.pill-warn {
  background: var(--warn-soft);
  color: var(--warn);
}
.pill-down {
  background: var(--bad-soft);
  color: var(--bad);
}
</style>
