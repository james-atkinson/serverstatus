<template>
  <Card
    id="services"
    title="Services"
    :meta="meta"
    :loading="services.loading"
    :error="services.error"
    :has-data="Boolean(services.data)"
    :empty="!rows.length"
    empty-text="No services configured."
    @retry="services.refresh"
  >
    <ul class="service-list">
      <li v-for="row in rows" :key="row.id" class="service-row" :class="{ 'is-down': row.status === 'down' }">
        <a v-if="row.href" class="service-name" :href="row.href" target="_blank" rel="noreferrer noopener">
          {{ row.name }}
          <Icon name="external" :size="12" class="external" />
          <span class="sr-only">(opens in a new tab)</span>
        </a>
        <span v-else class="service-name">{{ row.name }}</span>
        <span class="service-time muted">{{ row.time }}</span>
        <StatusDot :status="row.status" :title="row.errorText || undefined" />
        <p v-if="row.status === 'down' && row.errorText" class="service-error">{{ row.errorText }}</p>
      </li>
    </ul>
  </Card>
</template>

<script setup>
import { computed } from "vue";
import { useNow } from "../composables/useNow.js";
import { formatNumber, formatTimeAgo } from "../utils/format.js";
import Card from "./ui/Card.vue";
import Icon from "./ui/Icon.vue";
import StatusDot from "./ui/StatusDot.vue";

const props = defineProps({
  services: { type: Object, required: true },
  // Fallback list from /api/meta/configured-services, before the first check runs.
  configured: { type: Object, required: true }
});

// The Plex server URL only serves the XML API, so link to Plex Web instead.
const PLEX_WEB = "https://app.plex.tv/desktop";
const ORDER = { down: 0, up: 1, disabled: 2 };

const now = useNow();

const rows = computed(() => {
  const checked = props.services.data || [];
  const source = checked.length
    ? checked.map((svc) => ({
        id: svc.id || svc.serviceName,
        name: svc.serviceName,
        url: svc.appUrl,
        status: svc.status,
        responseMs: svc.responseMs,
        errorText: svc.status === "disabled" ? "Not configured" : svc.errorText
      }))
    : (props.configured.data || []).map((svc) => ({
        id: svc.id,
        name: svc.name,
        url: svc.url,
        status: svc.enabled ? "unknown" : "disabled",
        responseMs: null,
        errorText: null
      }));

  return source
    .map((row) => ({
      ...row,
      href: row.id === "plex" ? PLEX_WEB : row.url || null,
      time: row.status === "up" ? formatNumber(row.responseMs, "ms") : ""
    }))
    .sort((a, b) => (ORDER[a.status] ?? 1) - (ORDER[b.status] ?? 1) || a.name.localeCompare(b.name));
});

const meta = computed(() => {
  const checked = props.services.data || [];
  if (!checked.length) return "";
  const down = checked.filter((svc) => svc.status === "down").length;
  const latest = Math.max(...checked.map((svc) => new Date(svc.checkedAt).getTime() || 0));
  const when = latest ? `checked ${formatTimeAgo(latest, now.value)}` : "";
  const counts = down ? `${down} down` : `${checked.filter((svc) => svc.status === "up").length} up`;
  return [counts, when].filter(Boolean).join(" · ");
});
</script>

<style scoped>
.service-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.service-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 5.5em;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  padding: var(--space-2) 0;
  border-top: 1px solid var(--border);
}

.service-row:first-child {
  border-top: 0;
  padding-top: 0;
}

.service-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
  text-decoration: none;
}

.external {
  margin-left: 2px;
  color: var(--muted);
  opacity: 0;
  transition: opacity var(--transition);
}

.service-name:hover .external,
.service-name:focus-visible .external {
  opacity: 1;
}

.service-time {
  font-size: var(--text-xs);
  text-align: right;
}

.service-error {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--bad);
  font-size: var(--text-xs);
  overflow-wrap: anywhere;
}
</style>
