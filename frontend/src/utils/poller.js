/**
 * Runs `task(signal)` now and then every `intervalMs`, waiting for each run to
 * finish before scheduling the next (so runs never overlap). Framework-free so
 * it can be unit tested; `usePolling` wires it to Vue and page visibility.
 *
 * - pause(): stops scheduling; an in-flight run finishes.
 * - resume(): restarts; runs immediately if the last run is older than one interval.
 * - refresh(): runs now (waiting for an in-flight run instead of starting a second).
 * - stop(): stops for good and aborts an in-flight run via its AbortSignal.
 */
export const createPoller = (task, intervalMs, { timers = globalThis, now = Date.now } = {}) => {
  let timer = null;
  let inFlight = null;
  let controller = null;
  let lastRunAt = 0;
  let active = false;
  let stopped = false;

  const schedule = (delay) => {
    timers.clearTimeout(timer);
    timer = active && !stopped ? timers.setTimeout(tick, delay) : null;
  };

  const run = () => {
    if (inFlight) return inFlight;
    controller = new AbortController();
    lastRunAt = now();
    inFlight = Promise.resolve()
      .then(() => task(controller.signal))
      .catch(() => {})
      .finally(() => {
        inFlight = null;
        schedule(intervalMs);
      });
    return inFlight;
  };

  function tick() {
    timer = null;
    run();
  }

  return {
    start() {
      if (stopped || active) return;
      active = true;
      run();
    },
    pause() {
      active = false;
      schedule(0);
    },
    resume() {
      if (stopped || active) return;
      active = true;
      const elapsed = now() - lastRunAt;
      if (elapsed >= intervalMs) run();
      else schedule(intervalMs - elapsed);
    },
    refresh: () => (stopped ? Promise.resolve() : run()),
    stop() {
      stopped = true;
      active = false;
      schedule(0);
      controller?.abort();
    },
    get running() {
      return Boolean(inFlight);
    }
  };
};
