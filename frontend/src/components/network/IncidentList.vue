<template>
  <section aria-labelledby="outages-heading">
    <div class="section-head">
      <h3 id="outages-heading" class="section-title">Outages</h3>
      <span class="muted">{{ incidents.length ? `${incidents.length} in the last ${range.long}` : `last ${range.long}` }}</span>
    </div>

    <ul v-if="incidents.length" class="incidents">
      <li v-for="incident in shown" :key="`${incident.target}-${incident.start}`" class="incident">
        <StatusDot :status="incident.end ? 'off' : 'down'">
          <span class="target">{{ incident.target }}</span>
        </StatusDot>
        <span class="when muted">{{ when(incident.start) }}</span>
        <span class="duration" :class="{ ongoing: !incident.end }">
          {{ incident.end ? formatDuration(incident.durationSec) : `ongoing · ${formatDuration(ongoingSec(incident))}` }}
        </span>
      </li>
    </ul>
    <p v-else class="muted empty">No outages. Every target answered throughout.</p>
    <p v-if="hidden" class="muted more">and {{ hidden }} earlier</p>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { useNow } from "../../composables/useNow.js";
import { formatDuration } from "../../utils/format.js";
import StatusDot from "../ui/StatusDot.vue";

const props = defineProps({
  incidents: { type: Array, default: () => [] }, // newest first
  range: { type: Object, required: true },
  limit: { type: Number, default: 5 }
});

const now = useNow();
const shown = computed(() => props.incidents.slice(0, props.limit));
const hidden = computed(() => Math.max(0, props.incidents.length - props.limit));

const when = (iso) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const ongoingSec = (incident) => Math.max(incident.durationSec, (now.value.getTime() - Date.parse(incident.start)) / 1000);
</script>

<style scoped>
.incidents {
  margin: 0;
  padding: 0;
  list-style: none;
}

.incident {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 7em;
  align-items: center;
  gap: var(--space-3);
  padding: 6px 0;
  border-top: 1px solid var(--border);
}

.incident:first-child {
  border-top: 0;
}

.target {
  color: var(--text);
}

.when {
  font-size: var(--text-xs);
  white-space: nowrap;
}

.duration {
  font-size: var(--text-xs);
  text-align: right;
  white-space: nowrap;
}

.duration.ongoing {
  color: var(--bad);
  font-weight: 500;
}

.empty {
  padding: var(--space-2) 0;
}

.more {
  margin-top: var(--space-1);
  font-size: var(--text-xs);
}
</style>
