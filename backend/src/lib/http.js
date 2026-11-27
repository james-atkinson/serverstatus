// Small wrapper around the built-in fetch: timeouts, query params, and
// throwing on non-2xx responses (the parts of axios this app relied on).

export const DEFAULT_TIMEOUT_MS = 8000;

export class HttpError extends Error {
  constructor(status, url) {
    super(`Request failed with status code ${status}`);
    this.name = "HttpError";
    this.status = status;
    this.url = url;
  }
}

const buildUrl = (url, params) => {
  const target = new URL(url);
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null) target.searchParams.set(key, String(value));
  }
  return target;
};

/**
 * Sends a request and resolves with the Response once it has a 2xx status.
 * Rejects with HttpError for other statuses, and with a readable Error on
 * timeouts and network failures (fetch's own message is just "fetch failed").
 */
export const request = async (url, { method = "GET", headers, params, body, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) => {
  const target = buildUrl(url, params);
  let response;
  try {
    response = await fetch(target, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error?.name === "TimeoutError") {
      throw new Error(`timeout of ${timeoutMs}ms exceeded`, { cause: error });
    }
    throw new Error(error?.cause?.message || error?.message || "request failed", { cause: error });
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new HttpError(response.status, target.href);
  }
  return response;
};

/**
 * Resolves once the endpoint answers with 2xx; the body is discarded.
 * `expectContentType` (a RegExp) also requires a matching Content-Type, for
 * apps whose web UI answers 200 with HTML for any unknown path.
 */
export const ping = async (url, { expectContentType, ...options } = {}) => {
  const response = await request(url, options);
  await response.body?.cancel();
  const type = response.headers.get("content-type") || "";
  if (expectContentType && !expectContentType.test(type)) {
    throw new Error(`Unexpected response (${type || "no content type"})`);
  }
};

export const getJson = async (url, { headers, ...options } = {}) => {
  const response = await request(url, { ...options, headers: { Accept: "application/json", ...headers } });
  return response.json();
};

export const postJson = async (url, { headers, ...options } = {}) => {
  const response = await request(url, {
    ...options,
    method: "POST",
    headers: { Accept: "application/json", ...headers }
  });
  return response.json();
};

export const getBuffer = async (url, options) => {
  const response = await request(url, options);
  return {
    contentType: response.headers.get("content-type"),
    body: Buffer.from(await response.arrayBuffer())
  };
};
