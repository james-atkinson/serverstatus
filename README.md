# Media Server Status

Standalone Vue + Node.js dashboard for a home Ubuntu media server stack:
Sonarr, Radarr, Whisparr, Overseerr, Bazarr, SABnzbd, Plex, Jellyfin, and ErsatzTV.

Requires **Node.js 26+** (see `.nvmrc`) and **pnpm 12** (pinned via `packageManager`).

> **LAN only.** Don't port-forward the dashboard or expose it outside your home
> network. An optional login is available (see [Security](#security)), but it's
> HTTP Basic auth over plain HTTP, so it isn't meant for internet exposure.

## Features

- System health metrics (CPU, memory, disk, uptime)
- Storage per filesystem and monitored folder. Click a folder to see its
  subfolders' sizes, largest first. Sizes are re-measured when you open a
  folder and on Refresh, as well as every 30 minutes in the background.
- Service status checks for media applications
- Media summary aggregation
- Scheduled network ping checks with uptime history, latency stats (avg, p95,
  worst), daily uptime bars and an outage log
- A local-vs-ISP diagnosis: include your router's IP in `PING_TARGETS` so the
  dashboard can tell home-network problems from ISP ones
- Bandwidth used through the server's network interface (per-minute history,
  today and this month)
- Scheduled speed tests with stored history
- Dark, light or system theme

## Project Structure

- `frontend/` Vue 3 dashboard (Vite 8)
- `backend/` Express 5 API + schedulers + local data store
- `docs/` deployment notes and the [upgrade plan](docs/upgrade-plan.md)
- `scripts/` deploy script and `pnpmw` (runs pnpm without a global install)

## Setup

```bash
nvm use
cp .env.example .env
./scripts/pnpmw install
./scripts/pnpmw dev
```

Node 26 no longer bundles corepack, so `corepack enable` isn't available.
`scripts/pnpmw` uses a working `pnpm` if one is installed, and otherwise runs
the pinned version through `npm exec`. A global `pnpm` (`npm install -g pnpm@12`)
works too; any examples below that say `pnpm` can also be run as `./scripts/pnpmw`.

`pnpm dev` runs the backend on `3001` and the frontend on `5173`. The Vite dev
server proxies `/api` to the backend; set `VITE_API_PROXY_TARGET` to point it elsewhere.
In dev mode the backend restarts when the root `.env` or anything in `backend/src` changes.
The backend loads the root `.env` first, then `backend/.env`, from wherever it's started.
Variables already set in the environment take precedence over both files.

### Troubleshooting

If Vite fails with `Cannot find native binding`, dependencies were installed
under an older Node, which silently skips Rolldown's native binary. Switch to
Node 26 (`nvm use`) and run `./scripts/pnpmw install --force`.

## Data storage

History and the Plex connection are stored in SQLite, using Node's built-in
`node:sqlite`, so no native build is needed.

- The file is at `SQLITE_PATH`, default `./data/status.sqlite`. Relative paths
  resolve against `backend/`, so dev and systemd use the same file:
  `backend/data/status.sqlite`.
- Check history is kept for 40 days, and old rows are pruned hourly.
- The history API averages long ranges into at most about 200 points per ping
  target, so the dashboard doesn't download every raw check.

**Upgrading from the old JSON store:** history was not migrated. If `SQLITE_PATH`
still points at the old `status.db` file, the server refuses to start and says
what to change. Set it to `./data/status.sqlite` (or remove the line), delete the
old file, and click **Connect Plex** once, unless `PLEX_TOKEN` is set in `.env`.

## Security

- **Optional login:** set both `DASHBOARD_USER` and `DASHBOARD_PASSWORD` in `.env`
  to require HTTP Basic auth for the whole app (UI and API). Browsers show their
  own login prompt. If only one of the two is set, the server refuses to start.
- **Artwork proxies** (`/api/media/*/art`, `/api/plex/art`) add your API keys to
  upstream requests, so they only forward image paths: `/MediaCover/<id>/<file>`
  for Sonarr/Radarr and `/library/metadata/<id>/thumb|art/...` for Plex. They
  only pass back image responses. The Plex token is sent as a header, never in a URL.
- **Speed tests and Plex linking** can't be spammed:
  - A manual test within a minute of the last one returns that result.
  - Starting a Plex link is limited to 5 times per 10 minutes.
  - The status check only answers for PINs this server issued.
- **Data file:** the database stores Plex tokens, so its files are owner-only
  (`600`), and a data directory the app creates is `700`.
- **No CORS:** other websites open in your browser can't read the API.

## Tests

```bash
pnpm test
```

Backend tests use Node's built-in test runner (`backend/tests/`). Frontend tests
use vitest (`frontend/src/**/*.test.js`). They cover formatting, polling, and a
WCAG AA contrast check of the theme colors in `frontend/src/styles/tokens.css`.

## Production

```bash
bash ./scripts/deploy-ubuntu.sh
```

- **Requires Node 26+ on the server.** The script checks this and stops if it finds an older version.
- The server binds to `PORT` (default `80`).
- The script installs dependencies from the lockfile, builds the app, and
  writes a hardened systemd unit for `media-server-status`: read-only
  filesystem except the database directory, and no extra privileges. It then
  checks the dashboard answers.
- It doesn't need `pnpm` or `corepack` installed globally on the target host.
- Re-run it after `git pull` to update. Details and options are in
  [docs/deploy-systemd.md](docs/deploy-systemd.md).
