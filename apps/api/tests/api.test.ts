import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { AppBindings } from "../src/env.js";
import { createApp } from "../src/app.js";

/**
 * Lightweight D1 adapter backed by real Node 24 native SQLite (`node:sqlite`),
 * running our actual `0001_initial.sql` migration for high-fidelity integration tests.
 */
function createSqliteD1(migrationSql: string): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(migrationSql);

  const makeStatement = (sql: string, bound: unknown[] = []) => {
    const stmtObj = {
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
    };
    return stmtObj;
  };

  return {
    prepare(sql: string) {
      return makeStatement(sql);
    },
  } as unknown as D1Database;
}

function createMemoryR2(): R2Bucket & { store: Map<string, Uint8Array> } {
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

function createTestEnv(): { env: AppBindings; r2: ReturnType<typeof createMemoryR2> } {
  const migrationsDir = resolve(import.meta.dirname, "../migrations");
  const migrationSql = [
    "0001_initial.sql",
    "0002_phase2_coach.sql",
    "0003_multi_user_auth.sql",
    "0004_email_delivery.sql",
  ]
    .map((file) => readFileSync(resolve(migrationsDir, file), "utf-8"))
    .join("\n");
  const r2 = createMemoryR2();
  const env: AppBindings = {
    DB: createSqliteD1(migrationSql),
    DOCS_BUCKET: r2,
    APP_NAME: "Jobi AI",
    APP_ENV: "development",
    APP_ORIGIN: "http://localhost:5173",
    AUTH_DEV_MODE: "true",
    OWNER_EMAIL: "aviv@example.com",
    SESSION_SECRET: "integration-test-session-secret-32chars!",
    ENCRYPTION_KEY: "integration-test-encrypt-key-32chars!!",
    MAIL_BRIDGE_SECRET: "integration-test-mail-bridge-key-32chars",
  };
  return { env, r2 };
}

describe("Jobi AI Phase 1 API Integration", () => {
  it("runs full flow: health -> magic link auth -> bulk CV upload -> conflict detection -> resolve -> diff -> signed download -> export -> wipe", async () => {
    const app = createApp();
    const { env, r2 } = createTestEnv();

    // 1. Health check
    const healthRes = await app.request("http://localhost:8787/api/health", {}, env);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; bindings: { d1: boolean; r2: boolean } };
    expect(health.status).toBe("ok");
    expect(health.bindings.d1).toBe(true);
    expect(health.bindings.r2).toBe(true);

    // 2. Unauthenticated request blocked
    const unauthRes = await app.request("http://localhost:8787/api/kb", {}, env);
    expect(unauthRes.status).toBe(401);

    // 3. Magic link auth (owner email enforced)
    const forbiddenRes = await app.request(
      "http://localhost:8787/api/auth/magic-link",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "intruder@example.com" }),
      },
      env,
    );
    expect(forbiddenRes.status).toBe(403);

    const magicRes = await app.request(
      "http://localhost:8787/api/auth/magic-link",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "aviv@example.com" }),
      },
      env,
    );
    expect(magicRes.status).toBe(200);
    const magicData = (await magicRes.json()) as { sent: boolean; devToken: string };
    expect(magicData.sent).toBe(true);
    expect(magicData.devToken.length).toBeGreaterThan(20);

    const verifyRes = await app.request(
      "http://localhost:8787/api/auth/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: magicData.devToken }),
      },
      env,
    );
    expect(verifyRes.status).toBe(200);
    const setCookieHeader = verifyRes.headers.get("set-cookie");
    expect(setCookieHeader).toContain("jobi_session=");
    const cookie = setCookieHeader!.split(";")[0]!;

    // Reusing magic link fails (single-use)
    const reuseRes = await app.request(
      "http://localhost:8787/api/auth/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: magicData.devToken }),
      },
      env,
    );
    expect(reuseRes.status).toBe(401);

    // 4. Upload CV v1 + CV v2 (with conflicting role dates & title)
    const cvV1 = `Aviv Example
Senior Full-Stack Engineer
aviv@example.com | 054-111-2222 | Tel Aviv

Experience
Senior Engineer | Acme Cloud | 2021 - Present
- Reduced API latency by 45% using TypeScript and Cloudflare Workers.

Education
Tel Aviv University | B.Sc. Computer Science | 2016 - 2019

Skills
TypeScript, React, SQL

Languages
Hebrew (Native), English (Fluent)
`;

    const cvV2 = `Aviv Example
Staff Software Engineer
aviv@example.com | 054-111-2222 | Tel Aviv

Experience
Staff Engineer | Acme Cloud | 2022 - Present
- Reduced API latency by 45% using TypeScript and Cloudflare Workers.
- Scaled automated CI/CD across 12 services, cutting deploy time by 50%.

Education
Tel Aviv University | B.Sc. Computer Science | 2016 - 2019

Skills
TypeScript, React, SQL, Docker

Languages
Hebrew (Native), English (Fluent)
`;

    const form1 = new FormData();
    form1.append("files", new File([cvV1], "aviv-cv-v1.txt", { type: "text/plain" }));
    form1.append("docType", "cv");
    form1.append("versionLabel", "v1-general");
    form1.append("isMaster", "true");
    form1.append("localOnlyProcessing", "true");

    const up1Res = await app.request(
      "http://localhost:8787/api/documents/upload",
      { method: "POST", headers: { Cookie: cookie }, body: form1 },
      env,
    );
    expect(up1Res.status).toBe(201);
    const up1 = (await up1Res.json()) as {
      uploaded: Array<{ document: { id: string; localOnlyProcessing: boolean }; ingestSummary: { rolesAdded: number } }>;
    };
    const doc1Id = up1.uploaded[0]!.document.id;
    expect(up1.uploaded[0]!.document.localOnlyProcessing).toBe(true);
    expect(up1.uploaded[0]!.ingestSummary.rolesAdded).toBe(1);
    expect(r2.store.size).toBe(1);

    const form2 = new FormData();
    form2.append("files", new File([cvV2], "aviv-cv-v2.txt", { type: "text/plain" }));
    form2.append("docType", "cv");
    form2.append("versionLabel", "v2-staff");

    const up2Res = await app.request(
      "http://localhost:8787/api/documents/upload",
      { method: "POST", headers: { Cookie: cookie }, body: form2 },
      env,
    );
    expect(up2Res.status).toBe(201);
    const up2 = (await up2Res.json()) as {
      uploaded: Array<{ document: { id: string }; ingestSummary: { conflictsRaised: number } }>;
    };
    const doc2Id = up2.uploaded[0]!.document.id;
    expect(up2.uploaded[0]!.ingestSummary.conflictsRaised).toBe(2); // title & startDate conflict!

    // 5. Verify KB has open conflicts & encrypted contact decrypted cleanly
    const kbRes = await app.request("http://localhost:8787/api/kb", { headers: { Cookie: cookie } }, env);
    expect(kbRes.status).toBe(200);
    const kb = (await kbRes.json()) as {
      profile: { contact: { phone?: string } };
      roles: Array<{ id: string; title: string }>;
      conflicts: Array<{ id: string; fieldName: string; status: string }>;
    };
    expect(kb.profile.contact.phone).toBe("054-111-2222");
    expect(kb.roles[0]?.title).toBe("Senior Engineer"); // Never silently overwritten!
    const titleConflict = kb.conflicts.find((c) => c.fieldName === "title" && c.status === "open");
    expect(titleConflict).toBeDefined();

    // 6. Resolve conflict explicitly using incoming value
    const resolveRes = await app.request(
      `http://localhost:8787/api/kb/conflicts/${titleConflict!.id}/resolve`,
      {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ resolution: "use_incoming" }),
      },
      env,
    );
    expect(resolveRes.status).toBe(200);

    const kbAfter = (await (
      await app.request("http://localhost:8787/api/kb", { headers: { Cookie: cookie } }, env)
    ).json()) as { roles: Array<{ title: string; verified: boolean }> };
    expect(kbAfter.roles[0]?.title).toBe("Staff Engineer");
    expect(kbAfter.roles[0]?.verified).toBe(true);

    // 7. CV Version Diff
    const diffRes = await app.request(
      `http://localhost:8787/api/documents/diff?a=${doc1Id}&b=${doc2Id}`,
      { headers: { Cookie: cookie } },
      env,
    );
    expect(diffRes.status).toBe(200);
    const diff = (await diffRes.json()) as { summary: { added: number; removed: number } };
    expect(diff.summary.added).toBeGreaterThan(0);
    expect(diff.summary.removed).toBeGreaterThan(0);

    // 8. Signed short-lived download URL serves original untouched bytes
    const signedRes = await app.request(
      `http://localhost:8787/api/documents/${doc1Id}/signed-url`,
      { method: "POST", headers: { Cookie: cookie } },
      env,
    );
    expect(signedRes.status).toBe(200);
    const { url: signedUrl } = (await signedRes.json()) as { url: string };
    expect(signedUrl.startsWith("/api/documents/")).toBe(true);
    const dlRes = await app.request(`http://localhost:8787${signedUrl}`, {}, env);
    expect(dlRes.status).toBe(200);
    expect(await dlRes.text()).toBe(cvV1);

    // 8b. Verify Free AI connectivity test endpoint (/api/coach/test-ai)
    const aiEnv = {
      ...env,
      AI: {
        async run() {
          return { response: "OK" };
        },
      },
    };
    const aiTestRes = await app.request(
      "http://localhost:8787/api/coach/test-ai",
      {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ localOnly: false }),
      },
      aiEnv,
    );
    expect(aiTestRes.status).toBe(200);
    const aiTestBody = (await aiTestRes.json()) as {
      ok: boolean;
      provider: string;
      replyPreview: string;
    };
    expect(aiTestBody.ok).toBe(true);
    expect(aiTestBody.provider).toBe("workers_ai");
    expect(aiTestBody.replyPreview).toBe("OK");

    // 9. Export + Full Account Data Deletion (cleans R2 + D1)
    const expRes = await app.request(
      "http://localhost:8787/api/account/export",
      { headers: { Cookie: cookie } },
      env,
    );
    expect(expRes.status).toBe(200);

    const wipeRes = await app.request(
      "http://localhost:8787/api/account/data",
      {
        method: "DELETE",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE_ALL_MY_DATA" }),
      },
      env,
    );
    expect(wipeRes.status).toBe(200);
    expect(r2.store.size).toBe(0);
  });
});
