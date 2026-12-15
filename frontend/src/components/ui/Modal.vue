<template>
  <!-- Native <dialog>: showModal() traps focus, Esc closes, and focus returns
       to the opener afterwards. Clicking the backdrop closes it too. -->
  <dialog ref="dialog" class="modal" :aria-labelledby="titleId" @close="emit('close')" @click="onClick">
    <div class="modal-box">
      <header class="modal-header">
        <div class="modal-heading">
          <h2 :id="titleId" class="modal-title">{{ title }}</h2>
          <p v-if="subtitle" class="muted modal-subtitle">{{ subtitle }}</p>
        </div>
        <div class="modal-actions">
          <slot name="actions" />
          <button type="button" class="btn close" aria-label="Close" @click="dialog.close()">
            <Icon name="close" />
          </button>
        </div>
      </header>
      <div class="modal-content">
        <slot />
      </div>
    </div>
  </dialog>
</template>

<script setup>
import { onMounted, ref, useId, watch } from "vue";
import Icon from "./Icon.vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  subtitle: { type: String, default: "" }
});
const emit = defineEmits(["close"]);

const dialog = ref(null);
const titleId = useId();

const sync = (open) => {
  const el = dialog.value;
  if (!el) return;
  if (open && !el.open) el.showModal();
  if (!open && el.open) el.close();
};
watch(() => props.open, sync);
onMounted(() => sync(props.open));

// A click on the <dialog> element itself (not its box) is a backdrop click.
const onClick = (event) => {
  if (event.target === dialog.value) dialog.value.close();
};
</script>

<style scoped>
.modal {
  width: min(720px, calc(100vw - 2 * var(--space-4)));
  max-height: min(85vh, 900px);
  padding: 0;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-card);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 24px 64px rgb(0 0 0 / 0.35);
}

.modal::backdrop {
  background: rgb(0 0 0 / 0.5);
}

.modal[open] {
  display: flex;
}

.modal-box {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-4) var(--space-3);
  border-bottom: 1px solid var(--border);
}

.modal-heading {
  min-width: 0;
}

.modal-title {
  font-size: var(--text-md);
  overflow-wrap: anywhere;
}

.modal-subtitle {
  margin-top: 2px;
  font-size: var(--text-xs);
}

.modal-actions {
  display: flex;
  flex-shrink: 0;
  gap: var(--space-2);
}

.close {
  padding: 0 6px;
}

.modal-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--space-3) var(--space-4) var(--space-4);
}
</style>
