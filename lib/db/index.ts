import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export type SqlValue = string | number | null;
export type SqlDialect = "sqlite" | "postgres";

export interface DbAdapter {
  dialect: SqlDialect;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  get<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

interface GlobalDbState {
  adapter?: DbAdapter;
  migrating?: Promise<DbAdapter>;
}

const globalForDb = globalThis as unknown as { __cloudPeekDb?: GlobalDbState };
const state: GlobalDbState = (globalForDb.__cloudPeekDb ??= {});

export const DEFAULT_REPOSITORY_ID = "official";
export const DEFAULT_REPOSITORY_URL = "/repo/repository.json";

function sqlitePath(): string {
  const url = process.env.DATABASE_URL?.trim() ?? "";
  if (url.startsWith("sqlite:")) {
    const value = url.slice("sqlite:".length);
    return value || "./.data/cloudpeek.db";
  }
  return process.env.SQLITE_PATH?.trim() || "./.data/cloudpeek.db";
}

function postgresUrl(): string | null {
  const url = process.env.DATABASE_URL?.trim() ?? "";
  return url.startsWith("postgres://") || url.startsWith("postgresql://") ? url : null;
}

async function createAdapter(): Promise<DbAdapter> {
  const pgUrl = postgresUrl();
  if (pgUrl) {
    const { Pool } = await import("pg");
    const pool = new Pool({
      connectionString: pgUrl,
      max: Number(process.env.PG_POOL_MAX ?? 8),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });

    const rewrite = (sql: string) => {
      let index = 0;
      return sql.replace(/\?/g, () => `$${++index}`);
    };

    return {
      dialect: "postgres",
      async all<T>(sql: string, params: SqlValue[] = []) {
        const result = await pool.query(rewrite(sql), params);
        return result.rows as T[];
      },
      async get<T>(sql: string, params: SqlValue[] = []) {
        const result = await pool.query(rewrite(sql), params);
        return (result.rows[0] as T | undefined) ?? null;
      },
      async run(sql: string, params: SqlValue[] = []) {
        await pool.query(rewrite(sql), params);
      },
      async exec(sql: string) {
        await pool.query(sql);
      },
      async close() {
        await pool.end();
      },
    };
  }

  const { DatabaseSync } = await import("node:sqlite");
  const file = sqlitePath();
  if (file !== ":memory:") {
    mkdirSync(path.dirname(path.resolve(/* turbopackIgnore: true */ file)), {
      recursive: true,
    });
  }
  const database = new DatabaseSync(file);

  return {
    dialect: "sqlite",
    async all<T>(sql: string, params: SqlValue[] = []) {
      return database.prepare(sql).all(...params) as T[];
    },
    async get<T>(sql: string, params: SqlValue[] = []) {
      return (database.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async run(sql: string, params: SqlValue[] = []) {
      database.prepare(sql).run(...params);
    },
    async exec(sql: string) {
      database.exec(sql);
    },
    async close() {
      database.close();
    },
  };
}

const MIGRATION_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS history (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    media_key TEXT NOT NULL,
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    poster TEXT,
    provider_id TEXT,
    provider_name TEXT,
    season INTEGER NOT NULL DEFAULT 0,
    episode INTEGER NOT NULL DEFAULT 0,
    episode_title TEXT,
    position REAL NOT NULL DEFAULT 0,
    duration REAL NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL,
    UNIQUE(profile_id, media_key, season, episode)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_history_profile_updated
    ON history(profile_id, updated_at)`,
  `CREATE TABLE IF NOT EXISTS favorites (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    media_key TEXT NOT NULL,
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    poster TEXT,
    provider_id TEXT,
    provider_name TEXT,
    year INTEGER,
    created_at BIGINT NOT NULL,
    UNIQUE(profile_id, media_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_favorites_profile_created
    ON favorites(profile_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS repositories (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    name TEXT,
    description TEXT,
    icon_url TEXT,
    catalog_json TEXT,
    sync_error TEXT,
    last_synced_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS plugins (
    id TEXT PRIMARY KEY,
    repository_url TEXT,
    manifest_json TEXT NOT NULL,
    code TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    installed_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS addons (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    manifest_json TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL
  )`,
];

async function migrate(adapter: DbAdapter): Promise<DbAdapter> {
  for (const statement of MIGRATION_STATEMENTS) {
    await adapter.exec(statement);
  }
  // Existing deployments predate the sync_error column; both SQLite and
  // Postgres reject a duplicate ADD COLUMN, so the error is intentionally ignored.
  try {
    await adapter.exec(`ALTER TABLE repositories ADD COLUMN sync_error TEXT`);
  } catch {
    // Column already exists.
  }
  await adapter.run(
    `INSERT INTO repositories (id, url, name, description, icon_url, catalog_json, last_synced_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (url) DO NOTHING`,
    [
      DEFAULT_REPOSITORY_ID,
      DEFAULT_REPOSITORY_URL,
      "Cloud Peek Official",
      "First-party providers and web plugins for Cloud Peek.",
      "/icons/cloud-peek.svg",
      null,
      null,
      Date.now(),
    ],
  );
  return adapter;
}

export async function getDb(): Promise<DbAdapter> {
  if (state.adapter) return state.adapter;
  if (state.migrating) return state.migrating;
  state.migrating = (async () => {
    const adapter = await createAdapter();
    await migrate(adapter);
    state.adapter = adapter;
    return adapter;
  })();
  try {
    return await state.migrating;
  } finally {
    state.migrating = undefined;
  }
}

export async function closeDb(): Promise<void> {
  if (state.adapter) {
    await state.adapter.close();
    state.adapter = undefined;
  }
}

export function newId(): string {
  return randomUUID();
}

export function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}
