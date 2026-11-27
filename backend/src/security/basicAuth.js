import { createHash, timingSafeEqual } from "node:crypto";

// Hashing first gives equal-length buffers, so timingSafeEqual can compare
// without leaking the expected length.
const digest = (value) => createHash("sha256").update(String(value)).digest();
const safeEqual = (a, b) => timingSafeEqual(digest(a), digest(b));

/** Parses an `Authorization: Basic ...` header into { user, password }, or null. */
export const parseBasicAuth = (header) => {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header || "");
  if (!match) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator < 0) return null;
  return { user: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
};

/**
 * Express middleware requiring HTTP Basic auth for every request. Browsers
 * show their built-in login prompt and remember it for the session.
 */
export const basicAuth = ({ user, password, realm = "Server Status" }) => (req, res, next) => {
  const credentials = parseBasicAuth(req.headers.authorization);
  // Check both fields (no short-circuit) so timing doesn't reveal which was wrong.
  const userOk = safeEqual(credentials?.user ?? "", user);
  const passwordOk = safeEqual(credentials?.password ?? "", password);
  if (credentials && userOk && passwordOk) {
    next();
    return;
  }
  res.setHeader("www-authenticate", `Basic realm="${realm}", charset="UTF-8"`);
  res.status(401).json({ error: "Authentication required" });
};
