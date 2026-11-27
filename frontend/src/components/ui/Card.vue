<template>
  <section :id="id" class="card" :aria-labelledby="`${uid}-title`" :aria-busy="loading && !hasData">
    <header class="card-header">
      <h2 :id="`${uid}-title`" class="card-title">{{ title }}</h2>
      <div class="card-meta">
        <span v-if="meta" class="muted">{{ meta }}</span>
        <slot name="actions" />
      </div>
    </header>

    <div v-if="error && !hasData" class="card-state card-error" role="alert">
      <Icon name="alert" />
      <span>{{ errorText }}</span>
      <button type="button" class="btn" @click="$emit('retry')">Retry</button>
    </div>
    <Skeleton v-else-if="loading && !hasData" :lines="skeletonLines" />
    <p v-else-if="empty" class="card-state muted">{{ emptyText }}</p>
    <template v-else>
      <p v-if="error" class="card-stale" role="status">
        <Icon name="alert" :size="14" /> Couldn't refresh: {{ errorText }}. Showing the last data.
      </p>
      <slot />
    </template>
  </section>
</template>

<script setup>
import { computed, useId } from "vue";
import Icon from "./Icon.vue";
import Skeleton from "./Skeleton.vue";

const props = defineProps({
  title: { type: String, required: true },
  id: { type: String, default: undefined },
  meta: { type: String, default: "" },
  loading: { type: Boolean, default: false },
  error: { type: [Object, String], default: null },
  // Whether data has loaded at least once, so a refresh error doesn't hide it.
  hasData: { type: Boolean, default: true },
  empty: { type: Boolean, default: false },
  emptyText: { type: String, default: "Nothing to show yet." },
  skeletonLines: { type: Number, default: 4 }
});
defineEmits(["retry"]);

const uid = useId();
const errorText = computed(() => {
  const error = props.error;
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error.name === "TypeError") return "Can't reach the server";
  return error.message || "Something went wrong";
});
</script>

<style scoped>
.card {
  min-width: 0;
  padding: var(--space-4);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: 30px;
  margin-bottom: var(--space-3);
}

.card-title {
  font-size: var(--text-md);
}

.card-meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  font-size: var(--text-xs);
  text-align: right;
}

.card-state {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) 0;
}

.card-error {
  color: var(--bad);
}

.card-error .btn {
  margin-left: auto;
}

.card-stale {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  background: var(--warn-soft);
  color: var(--warn);
  font-size: var(--text-xs);
}
</style>
