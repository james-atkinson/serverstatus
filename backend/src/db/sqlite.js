import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "../config/env.js";

// Relative paths resolve against backend/, so dev and the systemd unit (which
// runs from the repo root) use the same file.
const backendDir = path.resolve(import.meta.dirname, "../..");

// v2 adds net_usage. Every statement is idempotent, so older databases are
// upgraded by applying SCHEMA again.
const SCHEMA_VERSION = 2;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS service_checks (
    id           INTEGER PRIMARY KEY,
    ts           INTEGER NOT NULL,   -- epoch ms
    service_name TEXT    NOT NULL,
    status       TEXT    NOT NULL,
    response_ms  INTEGER,
    error_text   TEXT
  );
  CREATE INDEX IF NOT EXISTS service_checks_name_id ON service_checks (service_name, id);
  CREATE INDEX IF NOT EXISTS service_checks_ts ON service_checks (ts);

  CREATE TABLE IF NOT EXISTS network_checks (
    id              INTEGER PRIMARY KEY,
    ts              INTEGER NOT NULL,
    target          TEXT    NOT NULL,
    latency_ms      REAL,
    packet_loss_pct REAL,
    success         INTEGER NOT NULL  -- 0 or 1
  );
  CREATE INDEX IF NOT EXISTS network_checks_target_ts ON network_checks (target, ts);
  CREATE INDEX IF NOT EXISTS network_checks_ts ON network_checks (ts);

  CREATE TABLE IF NOT EXISTS speed_tests (
    id            INTEGER PRIMARY KEY,
    ts            INTEGER NOT NULL,
    download_mbps REAL,
    upload_mbps   REAL,
    ping_ms       REAL,
    jitter_ms     REAL,
    server_name   TEXT
  );
  CREATE INDEX IF NOT EXISTS speed_tests_ts ON speed_tests (ts);

  -- Bytes through the primary network interface, summed per minute.
  CREATE TABLE IF NOT EXISTS net_usage (
    minute_ts INTEGER PRIMARY KEY,   -- epoch ms, start of the minute
    rx_bytes  INTEGER NOT NULL,
    tx_bytes  INTEGER NOT NULL
  );

  -- Small JSON values, e.g. the Plex connection.
  CREATE TABLE IF NOT EXISTS kv (
    key        TEXT PRIMARY KEY,
    value      TEXT    NOT NULL,
    updated_at INTEGER NOT NULL
  );
`;

export class LegacyDataFileError extends Error {
  constructor(dbPath) {
    super(
      `SQLITE_PATH points at the old JSON data file (${dbPath}).\n` +
        "History now lives in SQLite and starts fresh. Set SQLITE_PATH to a new file " +
        "(the default is ./data/status.sqlite) or remove it from .env, then delete the old file."
    );
    this.name = "LegacyDataFileError";
  }
}

export const resolveDbPath = (configuredPath) =>
  configuredPath === ":memory:" ? configuredPath : path.resolve(backendDir, configuredPath);

const looksLikeLegacyJson = (dbPath) => {
  if (dbPath === ":memory:" || !fs.existsSync(dbPath)) return false;
  const fd = fs.openSync(dbPath, "r");
  try {
    const head = Buffer.alloc(16);
    const bytes = fs.readSync(fd, head, 0, head.length, 0);
    return head.subarray(0, bytes).toString("utf8").trimStart().startsWith("{");
  } finally {
    fs.closeSync(fd);
  }
};

/** Opens (creating if needed) a database at `dbPath` and applies the schema. */
export const openDb = (dbPath) => {
  if (looksLikeLegacyJson(dbPath)) throw new LegacyDataFileError(dbPath);
  if (dbPath !== ":memory:") fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });

  const database = new DatabaseSync(dbPath);
  database.exec("PRAGMA journal_mode = WAL");
  database.exec("PRAGMA synchronous = NORMAL");
  database.exec("PRAGMA busy_timeout = 5000");

  const { user_version: version } = database.prepare("PRAGMA user_version").get();
  if (version > SCHEMA_VERSION) {
    throw new Error(`Database schema v${version} is newer than this app supports (v${SCHEMA_VERSION}).`);
  }
  database.exec(SCHEMA);
  database.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  restrictPermissions(dbPath);
  return database;
};

/**
 * The database holds Plex tokens, so only the owner may read it. Applied to
 * the database, -wal and -shm files (the schema write above has created
 * them). Existing directories are left alone, since SQLITE_PATH may point
 * into a shared one; a directory the app creates gets 0700 in openDb.
 */
const restrictPermissions = (dbPath) => {
  if (dbPath === ":memory:") return;
  for (const suffix of ["", "-wal", "-shm"]) {
    const target = `${dbPath}${suffix}`;
    try {
      fs.chmodSync(target, 0o600);
    } catch (error) {
      if (error.code !== "ENOENT") console.warn(`[db] could not restrict permissions on ${target}: ${error.message}`);
    }
  }
};

let db = null;

/** Opens the app database. Tests may pass ":memory:". */
export const initDb = (dbPath = resolveDbPath(config.sqlitePath)) => {
  db?.close();
  db = openDb(dbPath);
  return db;
};

export const getDb = () => {
  if (!db) throw new Error("Database not initialized; call initDb() first.");
  return db;
};

/** Runs `fn` inside a transaction, committing on success and rolling back on error. */
export const transaction = (fn) => {
  const database = getDb();
  database.exec("BEGIN");
  try {
    const result = fn(database);
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
};
