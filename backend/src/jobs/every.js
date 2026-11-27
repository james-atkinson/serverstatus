/**
 * Runs `task` every `intervalMs`. A run is skipped if the previous one is
 * still in progress, and errors are logged rather than crashing the process.
 *
 * Returns `run()` to trigger a run immediately (same overlap guard) and
 * `stop()` to cancel the timer.
 */
export const every = (name, intervalMs, task, { logger = console } = {}) => {
  let running = false;

  const run = async () => {
    if (running) {
      logger.warn(`[${name}] previous run still in progress, skipping`);
      return;
    }
    running = true;
    try {
      await task();
    } catch (error) {
      logger.error(`[${name}] failed:`, error?.message || error);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(run, intervalMs);
  return { run, stop: () => clearInterval(timer) };
};
