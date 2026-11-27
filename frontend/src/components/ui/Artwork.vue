<template>
  <span class="artwork" :style="{ width: width ? `${width}px` : undefined }">
    <img v-if="src && !failed" :src="src" alt="" loading="lazy" decoding="async" @error="failed = true" />
    <!-- One shared, token-colored placeholder for missing or broken art. -->
    <svg v-else class="placeholder" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 18" />
    </svg>
  </span>
</template>

<script setup>
import { ref, watch } from "vue";

const props = defineProps({
  src: { type: String, default: null },
  width: { type: Number, default: 0 } // 0 = fill the container
});

const failed = ref(false);
watch(
  () => props.src,
  () => (failed.value = false)
);
</script>

<style scoped>
.artwork {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border-radius: var(--radius-control);
  background: var(--placeholder);
}

img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.placeholder {
  width: 40%;
  max-width: 32px;
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.7;
}
</style>
