# Media Server Status

Standalone Vue + Node.js dashboard for a home Ubuntu media server stack:
Sonarr, Radarr, Whisparr, Overseerr, Bazarr, SABnzbd, Plex, and Jellyfin.

Requires **Node.js 26+** (see `.nvmrc`) and **pnpm 12** (pinned via `packageManager`).

> **LAN only.** The dashboard has no authentication. Don't port-forward it or
> expose it outside your home network.

## Features

- System health metrics (CPU, memory, disk, uptime)
- Service status checks for media applications
- Media summary aggregation
- Scheduled network ping checks + uptime history
- Scheduled speed tests with stored history
- Dark mode default with light mode toggle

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

## Tests

```bash
pnpm test
```

Backend tests use Node's built-in test runner (`backend/tests/`). The frontend
has no tests yet.

## Production

```bash
bash ./scripts/deploy-ubuntu.sh
```

- **Requires Node 26+ on the server.** The script checks this and stops if it finds an older version.
- The server binds to `PORT` (default `80`).
- The script installs dependencies, builds the app, writes a systemd unit, and
  enables autostart for `media-server-status`.
- It doesn't need `pnpm` or `corepack` installed globally on the target host.
