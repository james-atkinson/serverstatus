import { onMounted, onUnmounted, ref, shallowRef } from "vue";
import { createPoller } from "../utils/poller.js";

export class ApiError extends Error {
  constructor(status, message) {
    super(message || `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
  }
}

/** fetch + JSON with the API's `{ error }` message surfaced on failure. */
export const fetchJson = async (url, { signal, method = "GET" } = {}) => {
  const response = await fetch(url, { signal, method, headers: { Accept: "application/json" } });
  if (!response.ok) {
    let message = "";
    try {
      message = (await response.json())?.error || "";
    } catch {
      // Non-JSON error body; fall back to the status.
    }
    throw new ApiError(response.status, message);
  }
  return response.json();
};

/**
 * Polls one API endpoint for a card. Each resource keeps its own data, error
 * and loading state, so one failing endpoint only affects the cards that use
 * it. Polling pauses while the tab is hidden and catches up when it returns.
 *
 * Pass `intervalMs: 0` to fetch once (plus manual refresh()).
 */
export const useResource = (url, { intervalMs = 0 } = {}) => {
  const data = shallowRef(null);
  const error = shallowRef(null);
  const loading = ref(true);
  const updatedAt = shallowRef(null);

  const load = async (signal) => {
    try {
      data.value = await fetchJson(typeof url === "function" ? url() : url, { signal });
      error.value = null;
      updatedAt.value = new Date();
    } catch (cause) {
      if (cause?.name === "AbortError") return;
      error.value = cause;
    } finally {
      loading.value = false;
    }
  };

  // A huge interval stands in for "never" so fetch-once resources share the code path.
  const poller = createPoller(load, intervalMs > 0 ? intervalMs : 2 ** 31 - 1);
  const onVisibility = () => (document.hidden ? poller.pause() : poller.resume());

  onMounted(() => {
    poller.start();
    if (intervalMs > 0) document.addEventListener("visibilitychange", onVisibility);
  });
  onUnmounted(() => {
    poller.stop();
    document.removeEventListener("visibilitychange", onVisibility);
  });

  return { data, error, loading, updatedAt, refresh: () => poller.refresh() };
};
