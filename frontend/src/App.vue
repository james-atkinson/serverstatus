<template>
  <div class="page">
    <AppHeader :system="system" :services="services" :network="networkCurrent" />

    <main class="grid">
      <SystemTiles class="span-full" :system="system" />
      <ServicesCard class="span-services" :services="services" :configured="configured" />
      <NetworkCard class="span-network" :current="networkCurrent" :iface="system.data?.network?.iface || ''" />
      <StorageCard class="span-storage" :system="system" />
      <PlexCard class="span-full" />
      <MediaCard class="span-full" :media="media" />
    </main>
  </div>
</template>

<script setup>
import { reactive } from "vue";
import { useResource } from "./composables/useResource.js";
import AppHeader from "./components/AppHeader.vue";
import MediaCard from "./components/MediaCard.vue";
import NetworkCard from "./components/NetworkCard.vue";
import PlexCard from "./components/PlexCard.vue";
import ServicesCard from "./components/ServicesCard.vue";
import StorageCard from "./components/StorageCard.vue";
import SystemTiles from "./components/SystemTiles.vue";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

// Resources shared by more than one card live here; card-only ones (network
// history, Plex) live in their cards. reactive() unwraps each resource's refs
// so children read `resource.data` directly.
const system = reactive(useResource("/api/health/system", { intervalMs: 15 * SECOND }));
const services = reactive(useResource("/api/health/services", { intervalMs: MINUTE }));
const networkCurrent = reactive(useResource("/api/network/current", { intervalMs: MINUTE }));
const configured = reactive(useResource("/api/meta/configured-services"));
const media = reactive(useResource("/api/media/summary", { intervalMs: 5 * MINUTE }));
</script>

<style scoped>
.page {
  max-width: 1440px;
  margin: 0 auto;
  padding: var(--space-5) var(--space-4) var(--space-6);
}

.grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-4);
}

@media (min-width: 768px) {
  .page {
    padding: var(--space-6);
  }

  /* Two columns: Services and Storage side by side, Network below them. */
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-flow: row dense;
  }

  .span-full,
  .span-network {
    grid-column: 1 / -1;
  }
}

@media (min-width: 1200px) {
  /* Services stacked over Storage on the left, Network beside both. */
  .grid {
    grid-template-columns: repeat(12, minmax(0, 1fr));
  }

  .span-full {
    grid-column: 1 / -1;
  }

  .span-services {
    grid-column: 1 / span 4;
    grid-row: 2;
  }

  .span-storage {
    grid-column: 1 / span 4;
    grid-row: 3;
  }

  .span-network {
    grid-column: 5 / span 8;
    grid-row: 2 / span 2;
  }
}
</style>
