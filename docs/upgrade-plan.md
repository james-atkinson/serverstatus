# Upgrade & Optimization Plan

_Drafted 2026-11-27 against commit `4863c37`._

## TL;DR

- **Runtime is EOL.** Node 20 reached end-of-life in April 2026, and the local Node (20.9.0) is already below Vite 8's minimum (20.19). Move to **Node 26 LTS**.
- **Half the backend dependencies can go away.** Node now covers fetch, env-file loading, and SQLite itself. The backend can drop from 7 runtime deps to 2 (`express`, `systeminformation`).
- **The "SQLite" store isn't SQLite.** `backend/src/db/sqlite.js` holds everything in one JSON array in memory and rewrites the whole file synchronously, twice a minute. With 40 days of retention that grows to roughly 600k rows serialized on the event loop every minute.
- **The dashboard downloads about 13 MB every 30 s, per open tab, once history fills up.** It pulls all 30 days of raw ping rows, then charts only the last 180 points (about 3 hours), under a label that says "30 Day".
- **`/api/health/system` runs `du -sk` over the media library on every poll.** That's a full directory walk of terabytes of media every 30 s, per tab.
- **Security gaps.** CORS is wide open, there's no authentication, and the three art-proxy routes will forward *any* path to Sonarr, Radarr or Plex with the API key attached.
- Several smaller correctness bugs are listed in Phase 4.

## Status

- **Phases 0–1 done** on branch `upgrade/phase-0-1` (2026-11-27, not yet committed).
  - Node 26.13.1, pnpm 12.23.0, Vite 8.4, plugin-vue 6, Vue 3.5.46, Express 5.3, systeminformation 5.33.26, axios 1.21.1, fast-xml-parser 4.5.7.
  - Verification: 27 backend tests pass, and `pnpm install --frozen-lockfile` passes. API snapshots taken against the real servers before and after match: media summary and Plex history are byte-identical, and system health differs only in live readings. The Plex art proxy, the 500 error path, and the UI were also checked.
- **Phase 2 done** (2026-11-27).
  - Removed `axios`, `dotenv`, `cors`, `node-cron`, `fast-xml-parser` and `concurrently`. The backend's only runtime deps are now `express` and `systeminformation`.
  - New `backend/src/lib/http.js` (fetch + timeouts) and `backend/src/jobs/every.js` (an interval runner that skips overlapping runs and logs errors).
  - Env files are now resolved from the source tree, not the working directory.
  - `pnpm audit`: no known vulnerabilities. 38 tests pass. API snapshots against the live servers are identical to the pre-Phase-2 baseline.
  - Fixed along the way: `CHECK_INTERVAL_SEC` below 60 now works (minimum 10 s), `SPEEDTEST_INTERVAL_MIN` of 60 or more now works, and a failing scheduled job no longer crashes the process.
- **Phase 3 done** (2026-11-27).
  - `node:sqlite` store: WAL mode, prepared statements, epoch-ms `INTEGER` timestamps, indexes, a `kv` table for `plex_auth`, and `PRAGMA user_version` = 1.
  - Pruned hourly (40-day retention).
  - `/api/network/history` now returns averaged buckets (at most 200 per target) plus `bucketSec`, `uptimePct` and `uptimeByTarget`. Uptime is computed in SQL over the whole range.
  - The frontend reads per-target uptime from the API and loss from the latest check. It no longer charts only the last 180 raw rows.
  - Default path is `./data/status.sqlite`, resolved against `backend/`, which also fixes the cwd-relative data-path bug from Phase 4.
  - Startup refuses the old JSON file with a clear message.
  - 50 tests pass.
  - Verified against the live servers:
    - media and meta endpoints identical to the baseline
    - Plex endpoints identical once the connection is in the new `kv` table
    - the legacy-file guard exits 1 without touching the old file
  - **Your action:** change `SQLITE_PATH` in your `.env` (local and server) to `./data/status.sqlite` or remove it, delete the old `status.db`, and reconnect Plex once.
- **Registry note:** the global npm registry on the dev machine is the work Nexus mirror. It was intermittently unreachable and didn't have pnpm 12.23.0. For this repo, run with `pnpm_config_registry=https://registry.npmjs.org/` and `npm_config_registry=https://registry.npmjs.org/`. pnpm 11+ ignores `npm_config_*`.
- **Found while verifying, added to Phase 4:**
  - Jellyfin is "up", but `jellyfinMovieCount`/`jellyfinSeriesCount` come back `null`.
  - Memory reads 100%, which confirms the `mem.used` bug.

- **Phase 4 done** (2026-11-27). Every bug in the Phase 4 table is fixed, and the performance items are done.
  - System metrics are sampled every 15 s in the background, and `du` runs every 30 min. Disk I/O shows bytes/s from `fsStats` (IOPS kept separately), and memory uses `mem.active`.
  - Health checks now need a valid key: Bazarr uses `/api/system/status` (the old URL returned its web UI with a 200, even for a wrong key), and Jellyfin uses `/System/Info` with the `Authorization: MediaBrowser` header (Jellyfin 12.4 rejects `X-Emby-Token` with 401).
  - The media summary is cached for 2 min (about 250 ms → 2 ms), and the Plex library count uses the linked connection.
  - Plex history shows account names (via `/accounts`, cached 1 h). The extra `/status/sessions/all` call is gone.
  - Speed test:
    - ping is the median of 10 warm requests to `1.1.1.1/cdn-cgi/trace`, and jitter is the mean successive difference: about 35 ms, versus about 108 ms when the TLS handshake was included. `speed.cloudflare.com` throttles rapid repeats, so it isn't used for latency.
    - Manual and scheduled runs share one in-flight test and save one row.
    - The startup run is skipped when a recent result exists.
  - The art proxies are now one handler, cached for 1 day.
  - 63 tests pass, and all of the above was verified against the live servers.

- **Phase 5 done** (2026-11-27).
  - **Art proxies:** an allowlist after URL normalization (`security/artPaths.js`) and image-only responses. Live, `/api/v3/config/host`, `../` and double-encoded traversal and Plex `/accounts` used to return data; now they all get 400.
  - **Plex token:** sent only as a header, for every Plex request.
  - **Abuse limits:** `POST /plex/auth/start` is limited to 5 per 10 min; `/plex/auth/status` only accepts PINs this server issued (404 otherwise); a manual speed test within 60 s returns the stored result.
  - **Login:** optional Basic auth via `DASHBOARD_USER`/`DASHBOARD_PASSWORD`, compared in constant time; the server won't start if only one is set.
  - **Files and headers:** DB files are `0600`, a new data dir is `0700`, and `x-powered-by` is disabled.
  - 72 tests pass.

- **Phase 6 done** (2026-11-27). Slate redesign and component split.
  - `App.vue` is now layout plus shared resources. Each card (`AppHeader`, `SystemTiles`, `ServicesCard`, `NetworkCard`, `StorageCard`, `PlexCard` + `PlexActivity`, `MediaCard`) fetches through `useResource` and shows its own loading, error and stale-data states. Primitives live in `components/ui/`.
  - Polling is `utils/poller.js` (no overlapping runs, pauses while the tab is hidden, aborts on unmount) wrapped by `composables/useResource.js`, rather than a separate `usePolling`.
  - Header pill summarises down services, failing pings and disks at 90% or more, and links to the first problem. Network history has a 24h / 7d / 30d switch (remembered). Sparklines place points by time, break at gaps and failed buckets, and have hover readouts and screen-reader summaries.
  - Connect Plex stops on approval, expiry, a 404 for the PIN, or 10 minutes. Plex now-playing and history only poll while Plex is connected.
  - Layout differs a little from the sketch: Services and Storage stack beside Network, Plex is full width (history in two columns when nothing is playing), then Media. `PosterRow` covers `PosterItem`. TMDB posters load at w342 instead of the original files.
  - Light `--accent-soft` is `#e8f7f1` so the green pill passes AA. `src/styles/tokens.test.js` checks every text/background pairing in both themes.
  - 55 frontend tests (`pnpm test` runs both suites) and 72 backend tests pass. Checked in the browser against the live servers at 1440, 768 and 375 px in both themes, with no horizontal scroll. Chart gaps were checked with synthetic history; now-playing and the connect flow with mocked responses.

- **Phase 7 done** (2026-11-27). Deploy script and docs.
  - `deploy-ubuntu.sh`:
    - `grep -q` replaces `rg`, so `PORT=` is no longer appended on every deploy.
    - Installs use `--frozen-lockfile`.
    - The env file is made `0600`.
    - The data directory and port come from the app's own config.
    - After the restart, the script waits until the dashboard answers (a 401 counts when login is on).
  - systemd unit:
    - `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome=read-only`, `ReadWritePaths=<data dir>` and `PrivateTmp`, with capabilities limited to port binding and ping.
    - It no longer uses `EnvironmentFile=`: the app reads the file through the new `ENV_FILE` variable, so systemd's and Node's different `.env` parsing rules can't disagree.
  - A malformed `MONITORED_FILESYSTEM_PATHS` now logs a warning instead of silently falling back to the defaults.
  - `docs/deploy-systemd.md` is rewritten around the script, and the README Production section is updated.
  - Verified locally:
    - shell syntax
    - frozen install
    - the config readout for relative and absolute `SQLITE_PATH`
    - the `ENV_FILE` errors and precedence
    - 72 backend tests
  - **Not yet run on the server:** the unit itself needs a real deploy to confirm (`systemd-analyze security media-server-status` shows the hardening score).

---

## Current → target versions

| Package | Locked now | Latest | Action |
|---|---|---|---|
| Node.js | 20.9 (EOL) | 26.13 LTS | Upgrade; add `engines` (`>=26`) + `.nvmrc` |
| pnpm | 10.7.0 | 12.23.0 | Bump `packageManager`, regenerate lockfile |
| vue | 3.5.31 | 3.5.46 | Patch bump (stay on 3.5; 3.6 is RC) |
| vite | 5.4.21 | 8.4.0 | Major (Rolldown-based); config is trivial, should be drop-in |
| @vitejs/plugin-vue | 5.x | 6.0.11 | Major, required for Vite 8 |
| express | 4.22.1 | 5.3.0 | Major: path syntax + async error handling (see Phase 1) |
| systeminformation | 5.31.5 | 5.33.26 | Minor bump |
| axios | 1.8.2 | 1.21.1 | **Remove**: use native `fetch` + `AbortSignal.timeout()` |
| dotenv | 16.6.1 | 18.0.10 | **Remove**: use `process.loadEnvFile()` |
| cors | 2.8.5 | 2.8.6 | **Remove**: same-origin app; Vite proxy handles dev |
| node-cron | 3.0.3 | 4.6.0 | **Remove**: tiny no-overlap `setTimeout` scheduler |
| fast-xml-parser | 4.5.5 | 5.12.1 | **Remove**: Plex returns JSON with `Accept: application/json` |
| concurrently | 9.2.1 | 10.0.7 | **Remove**: `pnpm -r --parallel run dev` |
| _(new)_ node:sqlite | — | built-in (RC in Node 26) | Real storage, no native build step |
| _(new)_ vitest | — | 5.1.2 | Frontend unit tests for extracted utils |

> The `npm view` lookups went through the corporate Nexus mirror configured on this machine. `pnpm audit` doesn't work through it ("Nexus Firewall must be configured"), so run the audit against the public registry after upgrading.

---

## Phase 0: Safety net (do first)

1. Capture a fixture of every API response from the running prod instance: `/api/health/*`, `/api/media/summary`, `/api/network/*`, `/api/plex/*`. Raw upstream responses from Sonarr, Radarr and Plex (scrubbed) make good test fixtures.
2. Add unit tests for the pure logic that's about to change. Today there are only 2 trivial config tests.
   - `parsePing`, `normalizePingTarget`, config parsing (including the legacy filesystem fallback)
   - Sonarr/Radarr/Plex mappers (`pickSonarrArt`, the recent/coming-soon transforms) against the fixtures

## Phase 1: Toolchain & in-place upgrades (low risk)

- Node 26: add `"engines": { "node": ">=26" }` and an `.nvmrc` containing `26`. Install Node 26 locally as well (it's 20.9 now).
- pnpm 12: update `packageManager` and `PNPM_VERSION` in `scripts/pnpmw`, then regenerate the lockfile.
- Vue 3.5.46, Vite 8, plugin-vue 6, systeminformation 5.33.
- Express 5:
  - `app.get("*")` → `app.get("/{*splat}")` ([server.js:23](../backend/src/server.js:23))
  - Rejected promises are now forwarded to the error handler automatically, so all ~14 `try { … } catch (e) { next(e) }` wrappers in [api.js](../backend/src/routes/api.js) can be deleted.
  - Drop `express.json()`: no route reads a body.
- **Verify:** `pnpm build`, run the app, and diff API output against the Phase 0 fixtures.

## Phase 2: Remove dependencies

- **axios → `fetch`.** Write one small `http.js` helper (`getJson`, `getBuffer`, timeout via `AbortSignal.timeout`, throw on non-2xx). It replaces 5 separate axios clients.
- **dotenv → `process.loadEnvFile()`.** Resolve the path from `import.meta.dirname`, not `process.cwd()` (see the data-path bug in Phase 4).
- **cors → delete.** The frontend is served from the same origin in prod and goes through the Vite proxy in dev. Wide-open CORS combined with no auth means any web page the user visits can read this API from their browser.
- **node-cron → own scheduler.** About 20 lines: `every(ms, fn)` with an in-flight guard. This also fixes two bugs:
  - `SPEEDTEST_INTERVAL_MIN ≥ 60` produces an invalid `*/90` cron expression.
  - `CHECK_INTERVAL_SEC < 60` is silently rounded up to 1 minute.
- **fast-xml-parser → delete.** `fetchPlexContainer` already asks for JSON. The XML fallback doubles requests whenever the JSON call errors.
- **concurrently → `pnpm -r --parallel run dev`.**

## Phase 3: Real storage (node:sqlite)

- Schema: `network_checks`, `service_checks` and `speed_tests`, each with an `INTEGER` epoch-ms `ts` and an index on `(key, ts)`, plus a `kv` table for `plex_auth`.
- Use WAL mode and prepared statements. Inserts are row appends instead of full-file rewrites.
- Retention: an hourly `DELETE … WHERE ts < ?` instead of filtering every array on every write.
- **Server-side downsampling:** `/api/network/history?range=30d` returns about 200 buckets per target (`AVG(latency)`, `SUM(success)/COUNT(*)`), so the payload drops from megabytes to a few KB. Compute uptime in SQL over the full range.
- **No migration (decided): start fresh.** Use a new default file, `data/status.sqlite`. The old `status.db` is JSON, and opening it as SQLite would fail with "file is not a database". On boot, if `SQLITE_PATH` points at a file that starts with `{`, log a clear error and exit rather than overwriting it. Delete the old file after deploying.
- After deploying, Plex has to be reconnected once with "Connect Plex", unless `PLEX_TOKEN` is set in `.env`.
- Keep the env var name `SQLITE_PATH`, which is now accurate. Update `.env.example` to `./data/status.sqlite`.

## Phase 4: Backend correctness & performance

**Bugs** (all fixed in Phase 4 except where noted)

| Where | Problem | Fix |
|---|---|---|
| [systemHealth.js:186](../backend/src/services/systemHealth.js:186) | `rIO_sec`/`wIO_sec` are I/O **operations**/sec but are shown as bytes/sec | Use `si.fsStats()` `rx_sec`/`wx_sec` for bytes; keep ops as IOPS |
| [systemHealth.js:182](../backend/src/services/systemHealth.js:182) | `mem.used` includes page cache, so memory always looks nearly full | Use `mem.active` (or `total - available`) |
| [systemHealth.js:16](../backend/src/services/systemHealth.js:16) | `du -sk` over the media dirs on every request | Run in the scheduler every 15–30 min and cache the result |
| systemHealth (whole) | `si.currentLoad`/`networkStats`/`disksIO` are rate-based; calls per request from several tabs skew the windows | Sample on a fixed background interval; the endpoint returns the latest snapshot |
| [mediaSummary.js:57](../backend/src/services/mediaSummary.js:57) | Uses the env Plex token, not the PIN-linked connection, so the library count is `null` after "Connect Plex" | Use `getPlexConnection()` |
| [mediaSummary.js](../backend/src/services/mediaSummary.js) (`/Items/Counts`) | Jellyfin counts are `null` even when Jellyfin is up (the request fails silently in `safeGet`) | Log the failure; check the auth header (`Authorization: MediaBrowser Token=…` on newer Jellyfin) and whether a `userId` is needed |
| [mediaServices.js:11](../backend/src/services/mediaServices.js:11) | `tokenOverride` ignored for non-Plex types | Use `token` consistently |
| [defaults.js:6](../backend/src/config/defaults.js:6) | Bazarr is typed `arr`, so it's probed at `/api/v3/system/status`; Bazarr's API is `/api/system/status` | Give Bazarr its own type and health endpoint (verify against your instance) |
| [plexData.js:158](../backend/src/services/plexData.js:158) | History "user" is a numeric `accountID` | Resolve via `/accounts` (cache) |
| [plexData.js:105](../backend/src/services/plexData.js:105) | Empty sessions (the common case) always trigger a second `/status/sessions/all` call | Drop it, or only call it if the first request failed |
| [networkTelemetry.js:132](../backend/src/services/networkTelemetry.js:132) | "Ping" is one full HTTPS request including the TLS handshake; jitter is always `null` | Take ~10 small requests on a kept-alive connection; report the median and stddev |
| [networkTelemetry.js:100](../backend/src/services/networkTelemetry.js:100) | Manual and scheduled speed tests can overlap; every `node --watch` restart in dev triggers a 25 MB download | Single-flight lock; skip the boot-time run if a recent result exists |
| ~~sqlite.js:5~~ | ~~Data path is relative to `cwd`~~ | **Fixed in Phase 3**: relative paths now resolve against `backend/` |

**Performance** (done in Phase 4; the path allowlist is Phase 5)

- Cache `/api/media/summary` for 2–5 min with single-flight. It pulls the *entire* Sonarr series and Radarr movie lists on every poll from every tab.
- Combine the three near-identical art proxies into one handler with a per-service allowlist (see Phase 5) and longer `cache-control` (artwork URLs are versioned).
- Fetch `getPlexAuthState()` once per request, not once per item.

## Phase 5: Security hardening (done; see Status)

- **Art-proxy SSRF:** `/api/media/sonarr/art?path=/api/v3/config/host` currently returns Sonarr config using your API key. The same works for Radarr and Plex. Allowlist path prefixes: `/MediaCover/` for Sonarr and Radarr; `/library/metadata/…/(thumb|art)` and `/photo/` for Plex. Reject anything else, and send the Plex token only as a header, not in the query string.
- Remove CORS (Phase 2).
- Rate-limit or single-flight `POST /network/speedtest` and the Plex PIN endpoints, which any unauthenticated client can trigger today.
- **Auth (decided: LAN only).** Add optional Basic auth, off unless `DASHBOARD_USER`/`DASHBOARD_PASSWORD` are set. Document in the README that the dashboard must not be port-forwarded. The CORS and art-proxy fixes are still required: on a LAN, any web page open in your browser can still reach the dashboard.
- Write the data file with mode `0600`: it stores Plex tokens.

## Phase 6: Frontend refactor and Slate redesign

Chosen direction (2026-11-27): **Slate**. Calm graphite surfaces, one teal accent, rounded cards, and status shown as dot plus text. Media keeps Cinema's now-playing card. The redesign and the component split happen together, so the old 678-line `App.vue` is never restyled in place.

### Design system (`frontend/src/styles/`)

- **Tokens** (`tokens.css`): every color, radius and spacing value lives here as a CSS custom property, defined for dark (the default) and light.

  | Token | Dark | Light | Use |
  |---|---|---|---|
  | `--bg` | `#15181d` | `#f4f5f7` | Page |
  | `--surface` | `#1d2128` | `#ffffff` | Cards |
  | `--surface-2` | `#242932` | `#f0f2f5` | Tiles, chips, inputs |
  | `--border` | `#2a2f37` | `#e1e4e8` | Hairlines |
  | `--text` | `#e6e8eb` | `#1b1f24` | Body |
  | `--muted` | `#8b929c` | `#5a6270` | Labels, metadata |
  | `--accent` | `#3ccf9e` | `#0b7d5b` | Links, focus, charts, "up" |
  | `--warn` | `#e8b04a` | `#8f5d00` | Slow / degraded |
  | `--bad` | `#ef6b6b` | `#b83737` | Down / errors |

  - Radius: 10 px cards, 6 px controls, pills for chips.
  - Spacing scale: 4 / 8 / 12 / 16 / 24 / 32.
  - Light-mode values are chosen to pass WCAG AA (4.5:1) for text on `--surface`. This gets checked during the build.
- **Type:** the system UI stack (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`), so there's no font download. `font-variant-numeric: tabular-nums` keeps numbers from jumping as they update. Sizes: 12 / 13 / 15 / 20 / 28 px; weights 400 and 500 only.
- **Theme:** follows `prefers-color-scheme` by default. The header toggle cycles System → Dark → Light and remembers the choice in `localStorage`. An inline script in `index.html` applies it before first paint, so there's no flash.
- **Motion:** only 150 ms color/opacity transitions, and none under `prefers-reduced-motion`.

### Layout

```
┌ Header: Server status · host · overall pill ("All systems up" / "2 issues") · updated 10:43 · theme ┐
├ Metric tiles: CPU · Memory · Load · Uptime · Disk I/O · Network ──────────────────────────────────┤
├ Services (grid of status rows) ───────────┬ Network (speed test + ping sparklines) ───────────────┤
├ Storage (filesystem bars, monitored paths)┴───────────────────────────────────────────────────────┤
├ Media: Plex now-playing hero · Recently added (TV, Movies) · Coming soon (TV, Movies) poster rows ┤
└ Plex history list ──────────────────────────────────────────────────────────────────────────────────┘
```

- **Responsive:** 12-column grid at ≥1200 px, 2 columns at ≥768 px, and a single column on phones (16 px gutters, no horizontal scroll). Poster rows scroll horizontally on small screens.
- **Overall status pill:** counts services that are down, ping targets that are failing, and filesystems at 90% or more. It's green when everything is fine, amber for "degraded", and red when something is down. It links to the first problem.

### Components (`frontend/src/components/`)

- **Primitives:** `Card` (title, optional action slot, plus loading/error/empty states), `MetricTile`, `StatusDot` (always paired with a text label, so status isn't shown by color alone), `StatusPill`, `ProgressBar`, `Sparkline` (shared by the ping and speed charts), `PosterRow` / `PosterItem`, `Skeleton`.
- **Cards:** `AppHeader`, `SystemTiles`, `ServicesCard`, `NetworkCard` (latest speed test + `Check now`, ping charts per target), `StorageCard`, `MediaCard`, `PlexCard` (now-playing hero, history list, Connect Plex flow).
- **Composables:** `usePolling(fn, ms)` and `useTheme()`.
- **Utils:** `utils/format.js` (bytes, rates, durations, relative dates), unit-tested with vitest.

### Behavior fixes folded in

- **`usePolling`:**
  - pauses while the tab is hidden and refreshes on return
  - aborts in-flight requests on unmount
  - never overlaps runs
  - clears its timer
- **Per-card fetching, loading and errors:** one failing endpoint shows an error in its own card, not a blank dashboard.
- **Per-card refresh rates:**

  | Card | Every |
  |---|---|
  | System tiles | 15 s (matches the backend sample) |
  | Plex now-playing | 15 s |
  | Services and current ping | 60 s |
  | Network history and media | 5 min |
  | Configured services | once |

- **`Sparkline`:**
  - places points by timestamp, so outages show as gaps
  - takes its y-max from the visible data
  - labels the range it actually shows
  - has an accessible text summary, e.g. "Ping 8.8.8.8, 35 ms average, 100% up over 30 days"
- **Connect Plex:** stops polling when the PIN expires, the server answers 404 (unknown PIN, e.g. after a restart) or after 10 minutes, then shows "Code expired, try again".
- **Placeholders:** missing artwork uses one shared placeholder (a token-colored SVG) instead of three inline data URIs.

### Build order

1. Tokens, base styles, theme handling and the `Card` / `MetricTile` / `StatusDot` primitives. Then a screenshot review of the shell in both themes before going further.
2. `usePolling`, `useTheme` and `utils/format.js`, with vitest tests.
3. Move each card out of `App.vue` one at a time, restyled, checking each in the browser against the live servers.
4. `Sparkline`, then the media and Plex cards.
5. A responsive, accessibility and contrast pass (desktop, tablet and 375 px phone widths, both themes).
6. Replace `StatusCard.vue` and the old `style.css`. Then a final screenshot review.

Optional: ESLint 10 flat config + `eslint-plugin-vue`. TypeScript isn't worth it at this size; `// @ts-check` + JSDoc is enough.

## Phase 7: Deploy & docs

- **`deploy-ubuntu.sh`:**
  - It uses `rg`, which stock Ubuntu doesn't ship, so `PORT=` gets appended to `.env` on every deploy. Use `grep -q`.
  - Change `--frozen-lockfile=false` to `--frozen-lockfile` for reproducible deploys.
  - Check the Node major version (≥26).
- **systemd unit:** add `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=read-only` (the media paths need to be readable for `du`), `ReadWritePaths=<data dir>` and `PrivateTmp=yes`.
- `docs/deploy-systemd.md` contradicts the script (`pnpm start` as `www-data` vs `node` as the current user). Make the script canonical and trim the doc.
- Update the README: Node 26, the real storage, and the new env vars.

---

## Decisions (2026-11-27)

1. **Exposure: LAN only.** Built-in auth is optional and off by default. CORS and art-proxy hardening still apply.
2. **Runtime: Node 26 LTS.** Set `engines` to `>=26` and `.nvmrc` to `26`, and have the deploy script check for 26.
3. **History: start fresh.** No import code. A new `status.sqlite` file, the old JSON file deleted, Plex reconnected once.

## Suggested order & PR breakdown

1. Phase 0 + 1: upgrades with no behavior change. Safe to deploy alone.
2. Phase 2: dependency removal.
3. Phase 3: SQLite storage (the biggest single change; history resets and Plex needs reconnecting).
4. Phase 4 + 5: backend fixes and hardening.
5. Phase 6: frontend.
6. Phase 7: deploy and docs.

Each step leaves the app deployable. Phases 4–6 can overlap once Phase 3 has landed.
