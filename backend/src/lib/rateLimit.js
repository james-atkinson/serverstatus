/**
 * Express middleware allowing at most `limit` requests per `windowMs` across
 * all clients (this is a single-user dashboard, so one shared budget is
 * simplest and strictest). Excess requests get 429 with Retry-After.
 */
export const rateLimit = ({ limit, windowMs, now = Date.now }) => {
  let windowStart = 0;
  let count = 0;

  return (_req, res, next) => {
    const current = now();
    if (current - windowStart >= windowMs) {
      windowStart = current;
      count = 0;
    }
    if (count >= limit) {
      res.setHeader("retry-after", String(Math.ceil((windowStart + windowMs - current) / 1000)));
      res.status(429).json({ error: "Too many requests, try again later" });
      return;
    }
    count += 1;
    next();
  };
};
