# Deploying on Ubuntu (systemd)

`scripts/deploy-ubuntu.sh` is the supported way to deploy. It builds the app
and installs it as a systemd service running as your user. Re-run it after
every update.

## First deploy

1. Install Node 26 or newer for the user that will run the service, for example
   with nvm (`nvm install 26`). pnpm isn't needed; `scripts/pnpmw` fetches the
   pinned version.
2. Clone the repo where it will live, then create the env file:

   ```bash
   cp .env.example .env
   ```

   Fill in the service URLs and API keys, `PING_TARGETS`, and
   `MONITORED_FILESYSTEM_PATHS` (JSON: `{"/dev/sda1":["/home/media/TV Shows"]}`).
3. Run the script as your normal user (it uses sudo only for systemd):

   ```bash
   bash ./scripts/deploy-ubuntu.sh
   ```

   It waits until the dashboard answers, then prints its URL.
4. Open the dashboard and click **Connect Plex** once.

## Updating

```bash
git pull
bash ./scripts/deploy-ubuntu.sh
```

Dependencies install from the lockfile exactly (`--frozen-lockfile`), so a
deploy never picks up versions you haven't tested.

## Options

Set these when running the script:

| Variable | Default | Purpose |
|---|---|---|
| `SERVICE_NAME` | `media-server-status` | systemd unit name |
| `RUN_USER` / `RUN_GROUP` | you | account the service runs as |
| `ENV_FILE` | `<repo>/.env` | env file the app reads |
| `PORT` | `80` | written to the env file only if it has no `PORT=` line |

## What the script sets up

- **Checks:** Node 26+, `sudo` and `systemctl`, and that it isn't run as root.
- **Env file:** created from `.env.example` if missing, and made private
  (`chmod 600`). The app reads it itself through `ENV_FILE`. The unit doesn't
  use `EnvironmentFile=`, whose quoting rules differ from Node's.
- **Unit hardening:**
  - Capabilities are limited to binding ports below 1024 and sending pings
    (`NoNewPrivileges=yes`).
  - The filesystem is read-only to the service (`ProtectSystem=strict`,
    `ProtectHome=read-only`), so media folders under `/home` can still be sized
    with `du`.
  - The only writable path is the database directory (`ReadWritePaths`), which
    the script gets from the app's own config. It's created with mode `0700` if
    it doesn't exist yet.
  - `/tmp` is private (`PrivateTmp=yes`).
- **Start:** the service is enabled at boot and restarted, then the script
  checks it answers on `/api/meta/configured-services` (a 401 counts when login
  is on).

## Logs and status

```bash
sudo journalctl -u media-server-status -f
sudo systemctl status media-server-status
```

## Backups

Everything (history and the Plex link) is in the SQLite file at `SQLITE_PATH`,
by default `backend/data/status.sqlite`. Back it up while the service runs with
the `sqlite3` CLI (`sudo apt install sqlite3`):

```bash
sqlite3 backend/data/status.sqlite ".backup status-backup.sqlite"
```

## Moving from the old JSON store

Older versions kept data in `backend/data/status.db` (JSON). History isn't
migrated. Point `SQLITE_PATH` at `./data/status.sqlite` (or remove the line),
delete `status.db`, deploy, and reconnect Plex. The server refuses to start on
the old JSON file and says so in the logs.
