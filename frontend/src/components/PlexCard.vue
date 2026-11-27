<template>
  <Card
    id="plex"
    title="Plex"
    :meta="meta"
    :loading="auth.loading"
    :error="auth.error"
    :has-data="Boolean(auth.data)"
    @retry="auth.refresh"
  >
    <PlexActivity v-if="connected" />

    <div v-else class="connect">
      <p>Plex isn't connected. Link this dashboard to your Plex account to see what's playing and recent plays.</p>

      <div v-if="pin" class="pin" role="status">
        <span class="muted">Enter this code at plex.tv/link, or open the sign-in page:</span>
        <strong class="pin-code">{{ pin.code }}</strong>
        <a class="btn" :href="pin.authUrl" target="_blank" rel="noreferrer noopener">
          Open Plex sign-in <Icon name="external" :size="14" />
        </a>
        <span class="muted waiting">Waiting for approval…</span>
      </div>
      <p v-if="connectError" class="connect-error" role="alert">{{ connectError }}</p>

      <button v-if="!pin" type="button" class="btn btn-primary" :aria-busy="starting" :disabled="starting" @click="startConnect">
        {{ connectError ? "Try again" : "Connect Plex" }}
      </button>
    </div>
  </Card>
</template>

<script setup>
import { computed, onUnmounted, reactive, ref } from "vue";
import { fetchJson, useResource } from "../composables/useResource.js";
import Card from "./ui/Card.vue";
import Icon from "./ui/Icon.vue";
import PlexActivity from "./PlexActivity.vue";

const auth = reactive(useResource("/api/plex/auth/state"));
const connected = computed(() => Boolean(auth.data?.connected));
const meta = computed(() => (connected.value ? auth.data.serverName || "Connected" : ""));

// Connect flow: create a PIN, then poll until it's approved, expires, or is forgotten by the server.
const POLL_MS = 3000;
const MAX_WAIT_MS = 10 * 60_000;

const pin = ref(null);
const starting = ref(false);
const connectError = ref("");
let timer = null;

const stopPolling = () => {
  clearTimeout(timer);
  timer = null;
};

const expire = () => {
  stopPolling();
  pin.value = null;
  connectError.value = "Code expired, try again.";
};

const poll = async (current) => {
  if (pin.value !== current) return;
  if (Date.now() > current.deadline) return expire();
  try {
    const status = await fetchJson(`/api/plex/auth/status?pinId=${encodeURIComponent(current.pinId)}`);
    if (pin.value !== current) return;
    if (status.authorized) {
      stopPolling();
      pin.value = null;
      await auth.refresh();
      return;
    }
    if (status.expired) return expire();
  } catch (error) {
    // 404: the server no longer knows this PIN (e.g. it restarted).
    if (error.status === 404) return expire();
    // Other failures are usually transient; keep trying until the deadline.
  }
  timer = setTimeout(() => poll(current), POLL_MS);
};

const startConnect = async () => {
  starting.value = true;
  connectError.value = "";
  try {
    const data = await fetchJson("/api/plex/auth/start", { method: "POST" });
    const expiresAt = Date.parse(data.expiresAt || "");
    const deadline = Math.min(Date.now() + MAX_WAIT_MS, Number.isFinite(expiresAt) ? expiresAt : Infinity);
    pin.value = { ...data, deadline };
    timer = setTimeout(() => poll(pin.value), POLL_MS);
  } catch (error) {
    connectError.value =
      error.status === 429 ? "Too many attempts. Wait a few minutes and try again." : `Couldn't start sign-in: ${error.message}`;
  } finally {
    starting.value = false;
  }
};

onUnmounted(stopPolling);
</script>

<style scoped>
.connect {
  display: grid;
  justify-items: start;
  gap: var(--space-3);
  max-width: 46ch;
}

.pin {
  display: grid;
  justify-items: start;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-4);
  border-radius: var(--radius-card);
  background: var(--surface-2);
}

.pin-code {
  font-family: var(--font-mono);
  font-size: var(--text-xl);
  font-weight: 500;
  letter-spacing: 0.15em;
}

.pin .btn {
  gap: 6px;
  text-decoration: none;
}

.waiting {
  font-size: var(--text-xs);
}

.connect-error {
  color: var(--bad);
}
</style>
