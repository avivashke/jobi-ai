import { describe, expect, it } from "vitest";
import type { MailOutboxBatch } from "@jobi/shared";
import { createApp } from "../src/app.js";
import type { AppBindings } from "../src/env.js";
import { createTestEnv } from "./support/db.js";

const BASE = "http://localhost:8787";
const BRIDGE_KEY = "integration-test-mail-bridge-key-32chars";
const PASSWORD = "correct-horse-9";
const NEW_PASSWORD = "brand-new-pass-7";

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie");
  if (!raw) throw new Error("expected a session cookie");
  return raw.split(";")[0]!;
}

function jsonPost(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

function bridgeHeaders(key = BRIDGE_KEY): Record<string, string> {
  return { "x-jobi-mail-key": key };
}

async function pullOutbox(
  app: ReturnType<typeof createApp>,
  env: AppBindings,
  key = BRIDGE_KEY,
): Promise<MailOutboxBatch> {
  const res = await app.request(`${BASE}/api/mail/outbox`, {
    method: "POST",
    headers: bridgeHeaders(key),
  }, env);
  expect(res.status).toBe(200);
  return (await res.json()) as MailOutboxBatch;
}

function tokenFrom(text: string, param: string): string {
  const match = text.match(new RegExp(`[?&]${param}=([^\\s&]+)`));
  if (!match?.[1]) throw new Error(`${param} not found in email body`);
  return decodeURIComponent(match[1]);
}

describe("Real email delivery", () => {
  it("refuses the mail bridge without the shared secret", async () => {
    const app = createApp();
    const { env } = createTestEnv();

    const unauthorized = await app.request(`${BASE}/api/mail/outbox`, {
      method: "POST",
      headers: bridgeHeaders("wrong-secret-wrong-secret"),
    }, env);
    expect(unauthorized.status).toBe(401);
    expect(((await unauthorized.json()) as { code: string }).code).toBe(
      "MAIL_BRIDGE_UNAUTHORIZED",
    );
  });

  it("queues a verification email on sign-up and confirms the address from its link", async () => {
    const app = createApp();
    const { env } = createTestEnv();

    const registered = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost(
        { email: "verify@example.com", password: PASSWORD },
        { "CF-Connecting-IP": "10.1.0.1" },
      ),
      env,
    );
    expect(registered.status).toBe(201);
    const cookie = cookieFrom(registered);

    const batch = await pullOutbox(app, env);
    const message = batch.messages.find((item) => item.kind === "verify_email");
    expect(message).toBeDefined();
    expect(message!.toEmail).toBe("verify@example.com");
    expect(message!.html).toContain("dir=\"rtl\"");

    const token = tokenFrom(message!.text, "verify_token");
    const verified = await app.request(
      `${BASE}/api/auth/verify-email`,
      jsonPost({ token }),
      env,
    );
    expect(verified.status).toBe(200);
    expect(((await verified.json()) as { emailVerified: boolean }).emailVerified).toBe(true);

    const status = (await (
      await app.request(`${BASE}/api/auth/status`, { headers: { Cookie: cookie } }, env)
    ).json()) as { emailVerified: boolean | null; emailDeliveryEnabled: boolean };
    expect(status.emailVerified).toBe(true);
    expect(status.emailDeliveryEnabled).toBe(true);

    // Links are single use.
    const reused = await app.request(
      `${BASE}/api/auth/verify-email`,
      jsonPost({ token }),
      env,
    );
    expect(reused.status).toBe(401);
  });

  it("records the bridge acknowledgement on the outbox row", async () => {
    const app = createApp();
    const { env } = createTestEnv();

    await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "ack@example.com", password: PASSWORD }, { "CF-Connecting-IP": "10.1.1.1" }),
      env,
    );
    const batch = await pullOutbox(app, env);
    const message = batch.messages[0]!;

    const ack = await app.request(
      `${BASE}/api/mail/outbox/ack`,
      jsonPost(
        { results: [{ id: message.id, ok: true, providerMessageId: "<abc@gmail.com>" }] },
        bridgeHeaders(),
      ),
      env,
    );
    expect(ack.status).toBe(200);

    const row = await env.DB.prepare(
      "SELECT status, provider, attempts, provider_message_id FROM email_outbox WHERE id = ?",
    )
      .bind(message.id)
      .first<{
        status: string;
        provider: string;
        attempts: number;
        provider_message_id: string | null;
      }>();
    expect(row?.status).toBe("sent");
    expect(row?.provider).toBe("outbox");
    expect(row?.attempts).toBe(1);
    expect(row?.provider_message_id).toBe("<abc@gmail.com>");
  });

  it("resets a forgotten password with a single-use link and revokes old sessions", async () => {
    const app = createApp();
    const { env } = createTestEnv();

    const registered = await app.request(
      `${BASE}/api/auth/register`,
      jsonPost({ email: "reset@example.com", password: PASSWORD }, { "CF-Connecting-IP": "10.2.0.1" }),
      env,
    );
    expect(registered.status).toBe(201);
    const cookie = cookieFrom(registered);

    // Unknown addresses get the exact same answer as real ones.
    const unknown = await app.request(
      `${BASE}/api/auth/forgot-password`,
      jsonPost({ email: "ghost@example.com" }, { "CF-Connecting-IP": "10.2.0.2" }),
      env,
    );
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual({ ok: true });

    const requested = await app.request(
      `${BASE}/api/auth/forgot-password`,
      jsonPost({ email: "reset@example.com" }, { "CF-Connecting-IP": "10.2.0.3" }),
      env,
    );
    expect(requested.status).toBe(200);

    const batch = await pullOutbox(app, env);
    const resetMessage = batch.messages.find((item) => item.kind === "reset_password");
    expect(resetMessage).toBeDefined();
    const token = tokenFrom(resetMessage!.text, "reset_token");

    const reset = await app.request(
      `${BASE}/api/auth/reset-password`,
      jsonPost({ token, password: NEW_PASSWORD }, { "CF-Connecting-IP": "10.2.0.4" }),
      env,
    );
    expect(reset.status).toBe(200);

    // Every existing session was revoked.
    const me = await app.request(
      `${BASE}/api/auth/me`,
      { headers: { Cookie: cookie } },
      env,
    );
    expect(me.status).toBe(401);

    const oldPassword = await app.request(
      `${BASE}/api/auth/login`,
      jsonPost({ email: "reset@example.com", password: PASSWORD }, { "CF-Connecting-IP": "10.2.0.5" }),
      env,
    );
    expect(oldPassword.status).toBe(401);

    const newPassword = await app.request(
      `${BASE}/api/auth/login`,
      jsonPost({ email: "reset@example.com", password: NEW_PASSWORD }, { "CF-Connecting-IP": "10.2.0.6" }),
      env,
    );
    expect(newPassword.status).toBe(200);

    const reusedToken = await app.request(
      `${BASE}/api/auth/reset-password`,
      jsonPost({ token, password: "another-pass-8" }, { "CF-Connecting-IP": "10.2.0.7" }),
      env,
    );
    expect(reusedToken.status).toBe(401);
  });

  it("reports password reset as unavailable when no transport is configured", async () => {
    const app = createApp();
    const { env } = createTestEnv({ MAIL_BRIDGE_SECRET: undefined });

    const res = await app.request(
      `${BASE}/api/auth/forgot-password`,
      jsonPost({ email: "nobody@example.com" }, { "CF-Connecting-IP": "10.3.0.1" }),
      env,
    );
    expect(res.status).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe(
      "EMAIL_TRANSPORT_NOT_CONFIGURED",
    );
  });
});
