<template>
  <header class="app-header">
    <div class="identity">
      <h1>Server status</h1>
      <p class="muted">
        <template v-if="system.data">{{ system.data.hostname }} · {{ system.data.kernelVersion }}</template>
        <template v-else>Connecting…</template>
      </p>
    </div>

    <div class="actions">
      <StatusPill :tone="overall.tone" :href="overall.href">{{ overall.text }}</StatusPill>
      <span v-if="updatedAt" class="muted updated">Updated {{ formatClock(updatedAt) }}</span>
      <button
        type="button"
        class="btn theme-toggle"
        :aria-label="`Theme: ${theme.label.value}. Switch to ${theme.next.value}`"
        :title="`Theme: ${theme.label.value}`"
        @click="theme.cycle"
      >
        <Icon :name="theme.icon.value" />
        <span class="theme-label">{{ theme.label.value }}</span>
      </button>
    </div>
  </header>
</template>

<script setup>
import { computed } from "vue";
import { useTheme } from "../composables/useTheme.js";
import { formatClock } from "../utils/format.js";
import Icon from "./ui/Icon.vue";
import StatusPill from "./ui/StatusPill.vue";

const props = defineProps({
  system: { type: Object, required: true },
  services: { type: Object, required: true },
  network: { type: Object, required: true }
});

const theme = useTheme();

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// One line summarising everything that needs attention.
const overall = computed(() => {
  const { system, services, network } = props;
  if (!system.data && !services.data && !network.data) {
    const failed = system.error && services.error && network.error;
    return failed ? { tone: "down", text: "Server unreachable" } : { tone: "unknown", text: "Checking…" };
  }

  const down = (services.data || []).filter((service) => service.status === "down").length;
  const failingPings = (network.data?.checks || []).filter((check) => !check.success).length;
  const fullDisks = (system.data?.filesystems || []).filter((fs) => fs.usePct >= 90).length;

  const problems = [];
  if (down) problems.push(`${plural(down, "service")} down`);
  if (failingPings) problems.push(`${plural(failingPings, "ping")} failing`);
  if (fullDisks) problems.push(`${plural(fullDisks, "disk")} ≥ 90%`);

  if (!problems.length) return { tone: "up", text: "All systems normal" };
  // Jump to the card with the first problem.
  const href = down ? "#services" : failingPings ? "#network" : "#storage";
  return { tone: down ? "down" : "warn", text: problems.join(" · "), href };
});

const updatedAt = computed(() => {
  const times = [props.system, props.services, props.network].map((resource) => resource.updatedAt).filter(Boolean);
  return times.length ? new Date(Math.max(...times)) : null;
});
</script>

<style scoped>
.app-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3) var(--space-4);
  margin-bottom: var(--space-5);
}

.identity {
  min-width: 0;
}

h1 {
  font-size: var(--text-xl);
  line-height: 1.2;
}

.identity p {
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.updated {
  font-size: var(--text-xs);
}

.theme-toggle {
  gap: 6px;
}

@media (max-width: 480px) {
  .theme-label {
    display: none;
  }
}
</style>
