#!/usr/bin/env bash
# Builds the app and installs it as a hardened systemd service.
# Re-run after every `git pull` to redeploy. See docs/deploy-systemd.md.
set -euo pipefail

SERVICE_NAME="${SERVICE_NAME:-media-server-status}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="${RUN_USER:-$(id -un)}"
RUN_GROUP="${RUN_GROUP:-$(id -gn)}"
ENV_FILE="${ENV_FILE:-$REPO_ROOT/.env}"
PORT="${PORT:-80}"
UNIT_DIR="${UNIT_DIR:-/etc/systemd/system}"
REQUIRED_NODE_MAJOR=26

log() {
  printf "\n[deploy] %s\n" "$1"
}

fail() {
  printf "[deploy] %s\n" "$1" >&2
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing required command: $1"
}

[[ "${EUID}" -ne 0 ]] || fail "Run this script as a regular user with sudo access, not as root."

require_cmd sudo
require_cmd node
require_cmd npm
require_cmd systemctl

NODE_BIN="$(command -v node)"
NODE_MAJOR="$("${NODE_BIN}" -p 'process.versions.node.split(".")[0]')"
if (( NODE_MAJOR < REQUIRED_NODE_MAJOR )); then
  fail "Node ${REQUIRED_NODE_MAJOR}+ is required (found $("${NODE_BIN}" -v) at ${NODE_BIN})."
fi

log "Preparing environment file"
[[ "${ENV_FILE}" == /* ]] || ENV_FILE="${PWD}/${ENV_FILE}"
if [[ ! -f "${ENV_FILE}" ]]; then
  [[ -f "$REPO_ROOT/.env.example" ]] || fail "Missing ${ENV_FILE} and .env.example"
  cp "$REPO_ROOT/.env.example" "${ENV_FILE}"
  printf "[deploy] Created %s from .env.example. Fill in your API keys, then re-run.\n" "${ENV_FILE}"
fi
chmod 600 "${ENV_FILE}"

if ! grep -q '^PORT=' "${ENV_FILE}"; then
  printf "\nPORT=%s\n" "${PORT}" >>"${ENV_FILE}"
  printf "[deploy] Added PORT=%s to %s\n" "${PORT}" "${ENV_FILE}"
fi

log "Installing dependencies and building"
cd "${REPO_ROOT}"
"${REPO_ROOT}/scripts/pnpmw" install --frozen-lockfile
"${REPO_ROOT}/scripts/pnpmw" build

# Ask the app itself where its database lives and which port it uses, so the
# unit's write allowance always matches the real config.
read -r DATA_DIR APP_PORT < <(
  ENV_FILE="${ENV_FILE}" "${NODE_BIN}" --input-type=module -e "
    import path from 'node:path';
    const { config } = await import('${REPO_ROOT}/backend/src/config/env.js');
    const { resolveDbPath } = await import('${REPO_ROOT}/backend/src/db/sqlite.js');
    console.log(path.dirname(resolveDbPath(config.sqlitePath)), config.port);
  "
)
[[ -n "${DATA_DIR}" && -n "${APP_PORT}" ]] || fail "Could not read the data directory and port from the app config."
if [[ ! -d "${DATA_DIR}" ]]; then
  install -d -m 700 "${DATA_DIR}"
fi

SERVICE_FILE="${UNIT_DIR}/${SERVICE_NAME}.service"

log "Writing systemd unit: ${SERVICE_FILE}"
sudo tee "${SERVICE_FILE}" >/dev/null <<EOF
[Unit]
Description=Media Server Status Dashboard
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${RUN_USER}
Group=${RUN_GROUP}
WorkingDirectory=${REPO_ROOT}
# The app reads its own env file (systemd's EnvironmentFile parses quoting differently).
Environment=ENV_FILE=${ENV_FILE}
Environment=NODE_ENV=production
Environment=PATH=$(dirname "${NODE_BIN}"):/usr/local/bin:/usr/bin:/bin
ExecStart=${NODE_BIN} ${REPO_ROOT}/backend/src/server.js
Restart=always
RestartSec=5

# Bind ports below 1024 and send pings, nothing else.
CapabilityBoundingSet=CAP_NET_BIND_SERVICE CAP_NET_RAW
AmbientCapabilities=CAP_NET_BIND_SERVICE CAP_NET_RAW
NoNewPrivileges=yes

# The whole filesystem is read-only to the service (media folders stay
# readable for du) except the database directory.
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=${DATA_DIR}
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
EOF

log "Reloading and (re)starting the service"
sudo systemctl daemon-reload
sudo systemctl enable "${SERVICE_NAME}" >/dev/null
sudo systemctl restart "${SERVICE_NAME}"

log "Checking that it answers on port ${APP_PORT}"
for _ in $(seq 1 30); do
  if "${NODE_BIN}" -e "fetch('http://127.0.0.1:${APP_PORT}/api/meta/configured-services').then(r => process.exit(r.status === 200 || r.status === 401 ? 0 : 1), () => process.exit(1))"; then
    printf "[deploy] Up: http://%s:%s/\n" "$(hostname)" "${APP_PORT}"
    printf "[deploy] Logs: sudo journalctl -u %s -f\n" "${SERVICE_NAME}"
    exit 0
  fi
  sleep 1
done

sudo systemctl --no-pager --full status "${SERVICE_NAME}" || true
fail "The service didn't answer within 30 s. Check: sudo journalctl -u ${SERVICE_NAME} -n 50"
