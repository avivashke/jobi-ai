import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createTestEnv } from "./support/db.js";

const BASE = "http://localhost:8787";

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie");
  if (!raw) throw new Error("expected a session cookie");
  return raw.split(";")[0]!;
}

function jsonPost(
  body: unknown,
  opts?: { cookie?: string; ip?: string },
): RequestInit {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts?.cookie) headers.Cookie = opts.cookie;
  if (opts?.ip) headers["CF-Connecting-IP"] = opts.ip;
  return { method: "POST", headers, body: JSON.stringify(body) };
}

describe("Multi-user email + password accounts", () => {
  it("registers any user, opens a session, and keeps each account isolated", async () => {
    const app = createApp();
    const { env } = createTestEnv();

    // Weak passwords are rejected by the shared policy.
    const weak = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "weak@example.com", password: "short1" }, { ip: "10.0.0.1" }),
      env,
    );
    expect(weak.status).toBe(400);

    const regA = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "a@example.com", password: "correct-horse-9", displayName: "Alice" },
        { ip: "10.0.0.2" },
      ),
      env,
    );
    expect(regA.status).toBe(201);
    const bodyA = (await regA.json()) as { authenticated: boolean; user: { id: string; email: string; displayName: string } };
    expect(bodyA.authenticated).toBe(true);
    expect(bodyA.user.email).toBe("a@example.com");
    expect(bodyA.user.displayName).toBe("Alice");
    const cookieA = cookieFrom(regA);

    // Duplicate sign-up is refused with a clear code.
    const duplicate = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "a@example.com", password: "correct-horse-9" }, { ip: "10.0.0.3" }),
      env,
    );
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as { code: string }).code).toBe("EMAIL_TAKEN");

    // Public status advertises password auth + open registration.
    const status = (await (
      await app.request(`${BASE}/api/auth/status`, { headers: { Cookie: cookieA } }, env)
    ).json()) as {
      authenticated: boolean;
      authMode: string;
      passwordAuthEnabled: boolean;
      registrationEnabled: boolean;
      user: { id: string } | null;
    };
    expect(status.authenticated).toBe(true);
    expect(status.authMode).toBe("password");
    expect(status.passwordAuthEnabled).toBe(true);
    expect(status.registrationEnabled).toBe(true);
    expect(status.user?.id).toBe(bodyA.user.id);

    // Account A writes to its Knowledge Base.
    const skill = await app.request(
      `${BASE}/api/kb/skills`,
      jsonPost({ name: "TypeScript" }, { cookie: cookieA }),
      env,
    );
    expect(skill.status).toBeLessThan(300);

    // Account B sees only its own (empty) workspace.
    const regB = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "b@example.com", password: "another-pass-7" },
        { ip: "10.0.0.4" },
      ),
      env,
    );
    expect(regB.status).toBe(201);
    const cookieB = cookieFrom(regB);
    const bodyB = (await regB.json()) as { user: { id: string } };

    const kbB = (await (
      await app.request(`${BASE}/api/kb`, { headers: { Cookie: cookieB } }, env)
    ).json()) as { skills: Array<{ name: string }> };
    expect(kbB.skills).toHaveLength(0);

    const kbA = (await (
      await app.request(`${BASE}/api/kb`, { headers: { Cookie: cookieA } }, env)
    ).json()) as { skills: Array<{ name: string }> };
    expect(kbA.skills.map((s) => s.name)).toContain("TypeScript");

    // Audit trail never leaks across accounts.
    const logsB = (await (
      await app.request(`${BASE}/api/account/audit-logs`, { headers: { Cookie: cookieB } }, env)
    ).json()) as { logs: Array<{ userId: string }> };
    expect(logsB.logs.length).toBeGreaterThan(0);
    expect(logsB.logs.every((log) => log.userId === bodyB.user.id)).toBe(true);
  });

  it("signs in with a password and locks the account after repeated failures", async () => {
    const app = createApp();
    const { env } = createTestEnv();

    const reg = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "lock@example.com", password: "lock-me-1234" },
        { ip: "10.0.1.1" },
      ),
      env,
    );
    expect(reg.status).toBe(201);

    const wrong = await app.request(
      `${BASE}/api/auth/login`,
      jsonPost({ email: "lock@example.com", password: "wrong-pass-11" }, { ip: "10.0.1.2" }),
      env,
    );
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { code: string }).code).toBe("INVALID_CREDENTIALS");

    // Unknown emails return the same generic error (no account enumeration).
    const unknown = await app.request(
      `${BASE}/api/auth/login`,
      jsonPost({ email: "nobody@example.com", password: "whatever-1234" }, { ip: "10.0.1.3" }),
      env,
    );
    expect(unknown.status).toBe(401);

    for (let attempt = 0; attempt < 7; attempt += 1) {
      await app.request(
        `${BASE}/api/auth/login`,
        jsonPost({ email: "lock@example.com", password: "wrong-pass-11" },
          { ip: `10.0.2.${attempt}` },
        ),
        env,
      );
    }

    const locked = await app.request(
      `${BASE}/api/auth/login`,
      jsonPost({ email: "lock@example.com", password: "lock-me-1234" }, { ip: "10.0.3.1" }),
      env,
    );
    expect(locked.status).toBe(429);
    expect(((await locked.json()) as { code: string }).code).toBe("ACCOUNT_LOCKED");
  });

  it("changes a password, revokes old credentials, and honors signup switches", async () => {
    const app = createApp();
    const { env } = createTestEnv();

    const reg = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "change@example.com", password: "first-pass-1" },
        { ip: "10.0.4.1" },
      ),
      env,
    );
    expect(reg.status).toBe(201);
    const cookie = cookieFrom(reg);

    const changed = await app.request(
      `${BASE}/api/auth/password`,
      jsonPost({ currentPassword: "first-pass-1", newPassword: "second-pass-2" },
        { cookie },
      ),
      env,
    );
    expect(changed.status).toBe(200);

    const oldLogin = await app.request(
      `${BASE}/api/auth/login`,
      jsonPost({ email: "change@example.com", password: "first-pass-1" }, { ip: "10.0.4.2" }),
      env,
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await app.request(
      `${BASE}/api/auth/login`,
      jsonPost({ email: "change@example.com", password: "second-pass-2" }, { ip: "10.0.4.3" }),
      env,
    );
    expect(newLogin.status).toBe(200);
    expect(cookieFrom(newLogin)).toContain("jobi_session=");

    // Owner can close self-service sign-up without breaking existing accounts.
    const { env: closedEnv } = createTestEnv({ ALLOW_PUBLIC_SIGNUP: "false" });
    const closedStatus = (await (
      await app.request(`${BASE}/api/auth/status`, {}, closedEnv)
    ).json()) as { registrationEnabled: boolean };
    expect(closedStatus.registrationEnabled).toBe(false);

    const closedRegister = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "late@example.com", password: "late-pass-123" },
        { ip: "10.0.4.4" },
      ),
      closedEnv,
    );
    expect(closedRegister.status).toBe(403);
    expect(((await closedRegister.json()) as { code: string }).code).toBe("SIGNUP_DISABLED");
  });

  it("bootstraps the owner password only with the configured token", async () => {
    const app = createApp();
    const { env } = createTestEnv({
      OWNER_EMAIL: "owner@example.com",
      APP_ENV: "production",
      AUTH_DEV_MODE: "false",
      AUTH_BOOTSTRAP_TOKEN: "bootstrap-secret-token",
    });

    const noToken = await app.request(
      `${BASE}/api/auth/bootstrap`,
      jsonPost({ email: "owner@example.com", password: "owner-pass-123" },
        { ip: "10.0.5.1" },
      ),
      env,
    );
    expect(noToken.status).toBe(404);

    const wrongEmail = await app.request(
      `${BASE}/api/auth/bootstrap`,
      {
        ...jsonPost({ email: "intruder@example.com", password: "owner-pass-123" },
          { ip: "10.0.5.2" },
        ),
        headers: {
          "Content-Type": "application/json",
          "x-bootstrap-token": "bootstrap-secret-token",
        },
      },
      env,
    );
    expect(wrongEmail.status).toBe(403);

    const ok = await app.request(
      `${BASE}/api/auth/bootstrap`,
      {
        ...jsonPost({ email: "owner@example.com", password: "owner-pass-123" },
          { ip: "10.0.5.3" },
        ),
        headers: {
          "Content-Type": "application/json",
          "x-bootstrap-token": "bootstrap-secret-token",
        },
      },
      env,
    );
    expect(ok.status).toBe(200);

    const login = await app.request(
      `${BASE}/api/auth/login`,
      jsonPost({ email: "owner@example.com", password: "owner-pass-123" }, { ip: "10.0.5.4" }),
      env,
    );
    expect(login.status).toBe(200);
  });
});
