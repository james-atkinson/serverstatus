/**
 * Wraps an async function so its result is reused for `ttlMs`. Concurrent
 * callers during a refresh share one in-flight call. Failures aren't cached.
 */
export const cached = (ttlMs, fn, { now = Date.now } = {}) => {
  let value;
  let expiresAt = 0;
  let pending = null;

  const get = () => {
    if (now() < expiresAt) return Promise.resolve(value);
    pending ??= (async () => {
      try {
        value = await fn();
        expiresAt = now() + ttlMs;
        return value;
      } finally {
        pending = null;
      }
    })();
    return pending;
  };

  get.clear = () => {
    expiresAt = 0;
  };
  return get;
};

/** Shares one in-flight call between concurrent callers; nothing is kept afterwards. */
export const singleFlight = (fn) => {
  let pending = null;
  return () => {
    pending ??= (async () => {
      try {
        return await fn();
      } finally {
        pending = null;
      }
    })();
    return pending;
  };
};
