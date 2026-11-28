import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AppBindings } from "../../src/env.js";

const MIGRATIONS = [
  "0001_initial.sql",
  "0002_phase2_coach.sql",
  "0003_multi_user_auth.sql",
  "0004_email_delivery.sql",
];

/** Concatenates every migration so integration tests run against the real schema. */
export function loadMigrations(): string {
  const dir = resolve(import.meta.dirname, "../../migrations");
  return MIGRATIONS.map((file) => readFileSync(resolve(dir, file), "utf-8")).join("\n");
}

/**
 * Lightweight D1 adapter backed by real Node native SQLite (`node:sqlite`),
 * running the actual migration SQL for high-fidelity integration tests.
 */
export function createSqliteD1(migrationSql: string): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(migrationSql);

  const makeStatement = (sql: string, bound: unknown[] = []) => ({
    bind(...params: unknown[]) {
      return makeStatement(sql, params);
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const prepared = sqlite.prepare(sql);
      const row = prepared.get(...(bound as never[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    },
    async all<T = Record<string, unknown>>() {
      const prepared = sqlite.prepare(sql);
      const results = prepared.all(...(bound as never[])) as T[];
      return { results, success: true, meta: { changes: 0 } };
    },
    async run() {
      const prepared = sqlite.prepare(sql);
      const info = prepared.run(...(bound as never[]));
      return {
        success: true,
        results: [],
        meta: { changes: Number(info.changes ?? 0) },
      };
    },
  });

  return {
    prepare(sql: string) {
      return makeStatement(sql);
    },
  } as unknown as D1Database;
}

export function createMemoryR2(): R2Bucket & { store: Map<string, Uint8Array> } {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    async put(key: string, value: ArrayBuffer | Uint8Array) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      store.set(key, new Uint8Array(bytes));
      return { key, size: bytes.byteLength } as R2Object;
    },
    async get(key: string) {
      const bytes = store.get(key);
      if (!bytes) return null;
      return {
        key,
        size: bytes.byteLength,
        async arrayBuffer() {
          return bytes.slice().buffer;
        },
      } as unknown as R2ObjectBody;
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as R2Bucket & { store: Map<string, Uint8Array> };
}

export function createTestEnv(overrides: Partial<AppBindings> = {}): {
  env: AppBindings;
  r2: ReturnType<typeof createMemoryR2>;
} {
  const r2 = createMemoryR2();
  const env: AppBindings = {
    DB: createSqliteD1(loadMigrations()),
    DOCS_BUCKET: r2,
    APP_NAME: "Jobi AI",
    APP_ENV: "development",
    APP_ORIGIN: "http://localhost:5173",
    AUTH_DEV_MODE: "true",
    OWNER_EMAIL: "aviv@example.com",
    SESSION_SECRET: "integration-test-session-secret-32chars!",
    ENCRYPTION_KEY: "integration-test-encrypt-key-32chars!!",
    PASSWORD_KDF_ITERATIONS: "100000",
    MAIL_BRIDGE_SECRET: "integration-test-mail-bridge-key-32chars",
    ...overrides,
  };
  return { env, r2 };
}
