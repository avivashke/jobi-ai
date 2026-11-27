import { Hono } from "hono";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  DevLoginSchema,
  MagicLinkRequestSchema,
  MagicLinkVerifySchema,
  UserPreferencesUpdateSchema,
  generateToken,
  hmacSign,
  sha256Hex,
} from "@jobi/shared";
import type { AuthMode } from "@jobi/shared";
import type { AppEnv } from "../env.js";
import { getSessionSecret, isDevAuthEnabled } from "../env.js";
import { recordAudit } from "../lib/audit.js";
import {
  SESSION_COOKIE_NAME,
  ensureUserByEmail,
  isAllowedOwnerEmail,
  requireAuth,
} from "../middleware/auth.js";
import { rateLimit } from "../middleware/security.js";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const MAGIC_LINK_TTL_MS = 15 * 60 * 1000; // 15 minutes

async function issueSessionCookie(
  c: Context<AppEnv>,
  userId: string,
  authMethod: Exclude<AuthMode, "cloudflare_access">,
): Promise<void> {
  const rawToken = generateToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const secret = getSessionSecret(c.env);
  const sig = await hmacSign(secret, rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);

  await c.env.DB.prepare(
    `INSERT INTO auth_sessions (id, user_id, token_hash, auth_method, expires_at, revoked_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      userId,
      tokenHash,
      authMethod,
      expiresAt.toISOString(),
      now.toISOString(),
      now.toISOString(),
    )
    .run();

  const isHttps = (c.env.APP_ORIGIN ?? "").startsWith("https://");
  setCookie(c, SESSION_COOKIE_NAME, `${rawToken}.${sig}`, {
    httpOnly: true,
    sameSite: "Lax",
    secure: isHttps,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.get("/status", (c) => {
  const user = c.get("user");
  const cfEnabled = Boolean(
    c.env.CF_ACCESS_TEAM_DOMAIN && c.env.CF_ACCESS_AUD,
  );
  const devEnabled = isDevAuthEnabled(c.env);
  const authMode: AuthMode =
    c.get("authMethod") ??
    (cfEnabled ? "cloudflare_access" : devEnabled ? "dev_mode" : "magic_link");

  return c.json({
    authenticated: Boolean(user),
    authMode,
    cloudflareAccessEnabled: cfEnabled,
    devModeEnabled: devEnabled,
    user,
  });
});

authRoutes.post(
  "/magic-link",
  rateLimit({ keyPrefix: "magic-link", limit: 10, windowMs: 10 * 60_000 }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = MagicLinkRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid email address", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
        400,
      );
    }

    const email = parsed.data.email.toLowerCase();
    if (!isAllowedOwnerEmail(c.env, email)) {
      return c.json(
        { error: "This personal instance is restricted to the configured owner email.", code: "FORBIDDEN_EMAIL" },
        403,
      );
    }

    const user = await ensureUserByEmail(c.env.DB, email);
    const rawToken = generateToken(32);
    const tokenHash = await sha256Hex(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + MAGIC_LINK_TTL_MS);

    await c.env.DB.prepare(
      `INSERT INTO auth_magic_links (id, user_id, email, token_hash, expires_at, consumed_at, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        user.id,
        email,
        tokenHash,
        expiresAt.toISOString(),
        now.toISOString(),
      )
      .run();

    await recordAudit(c.env.DB, {
      userId: user.id,
      action: "auth.magic_link_requested",
      entityType: "user",
      entityId: user.id,
      summary: "Magic sign-in link generated.",
    });

    const appOrigin = (c.env.APP_ORIGIN ?? "http://localhost:5173").replace(/\/+$/, "");
    const devMode = isDevAuthEnabled(c.env);

    if (!devMode) {
      return c.json(
        {
          error:
            "Magic-link email delivery activates in Phase 3 (Apps Script). For Phase 1 production access, enable Cloudflare Access (Zero Trust) on this Pages domain or run locally with AUTH_DEV_MODE=true.",
          code: "EMAIL_TRANSPORT_NOT_CONFIGURED",
        },
        503,
      );
    }

    return c.json({
      sent: true,
      expiresAt: expiresAt.toISOString(),
      // Only surfaced in local dev mode (never in production) so local verification works without SMTP.
      devToken: rawToken,
      devMagicUrl: `${appOrigin}/?magic_token=${encodeURIComponent(rawToken)}`,
    });
  },
);

authRoutes.post(
  "/verify",
  rateLimit({ keyPrefix: "magic-verify", limit: 20, windowMs: 10 * 60_000 }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = MagicLinkVerifySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid verification token", code: "VALIDATION_ERROR" }, 400);
    }

    const tokenHash = await sha256Hex(parsed.data.token);
    const nowIso = new Date().toISOString();

    const row = await c.env.DB.prepare(
      `SELECT id, user_id, email, expires_at, consumed_at
       FROM auth_magic_links
       WHERE token_hash = ?`,
    )
      .bind(tokenHash)
      .first<{
        id: string;
        user_id: string;
        email: string;
        expires_at: string;
        consumed_at: string | null;
      }>();

    if (!row || row.consumed_at || row.expires_at <= nowIso) {
      return c.json(
        { error: "Magic link is invalid or expired.", code: "INVALID_MAGIC_LINK" },
        401,
      );
    }

    // Consume atomically (single-use)
    const updateRes = await c.env.DB.prepare(
      `UPDATE auth_magic_links SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL`,
    )
      .bind(nowIso, row.id)
      .run();

    if ((updateRes.meta?.changes ?? 0) === 0) {
      return c.json(
        { error: "Magic link has already been used.", code: "MAGIC_LINK_USED" },
        401,
      );
    }

    const user = await ensureUserByEmail(c.env.DB, row.email);
    await issueSessionCookie(c, user.id, "magic_link");

    await recordAudit(c.env.DB, {
      userId: user.id,
      action: "auth.login_magic_link",
      entityType: "user",
      entityId: user.id,
      summary: "Signed in with single-use magic link.",
    });

    return c.json({ authenticated: true, user });
  },
);

authRoutes.post("/dev-login", async (c) => {
  if (!isDevAuthEnabled(c.env)) {
    return c.json(
      { error: "Dev login is disabled in this environment.", code: "DEV_LOGIN_DISABLED" },
      403,
    );
  }

  const body = await c.req.json().catch(() => ({}));
  const parsed = DevLoginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid dev login payload", code: "VALIDATION_ERROR" }, 400);
  }

  const email = (
    parsed.data.email ??
    c.env.OWNER_EMAIL ??
    "owner@jobi.local"
  ).toLowerCase();

  if (!isAllowedOwnerEmail(c.env, email)) {
    return c.json({ error: "Email not in OWNER_EMAIL allowlist", code: "FORBIDDEN_EMAIL" }, 403);
  }

  const user = await ensureUserByEmail(
    c.env.DB,
    email,
    parsed.data.displayName ?? "Owner",
  );
  await issueSessionCookie(c, user.id, "dev_mode");

  await recordAudit(c.env.DB, {
    userId: user.id,
    action: "auth.login_dev",
    entityType: "user",
    entityId: user.id,
    summary: "Signed in via local development mode.",
  });

  return c.json({ authenticated: true, user });
});

authRoutes.post("/logout", async (c) => {
  const user = c.get("user");
  const cookieVal = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieVal) {
    const dotIdx = cookieVal.indexOf(".");
    if (dotIdx > 8) {
      const rawToken = cookieVal.slice(0, dotIdx);
      const tokenHash = await sha256Hex(rawToken);
      await c.env.DB.prepare(
        "UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ?",
      )
        .bind(new Date().toISOString(), tokenHash)
        .run();
    }
  }

  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
  if (user) {
    await recordAudit(c.env.DB, {
      userId: user.id,
      action: "auth.logout",
      entityType: "user",
      entityId: user.id,
      summary: "Signed out and revoked session.",
    });
  }
  return c.json({ ok: true });
});

authRoutes.get("/me", requireAuth, (c) => {
  return c.json({ user: c.get("user"), authMethod: c.get("authMethod") });
});

authRoutes.patch("/me", requireAuth, async (c) => {
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => null);
  const parsed = UserPreferencesUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid preferences payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
      400,
    );
  }

  const now = new Date().toISOString();
  const nextName = parsed.data.displayName ?? user.displayName;
  const nextLocale = parsed.data.preferredLocale ?? user.preferredLocale;

  await c.env.DB.prepare(
    "UPDATE users SET display_name = ?, preferred_locale = ?, updated_at = ? WHERE id = ?",
  )
    .bind(nextName, nextLocale, now, user.id)
    .run();

  return c.json({
    user: {
      ...user,
      displayName: nextName,
      preferredLocale: nextLocale,
      updatedAt: now,
    },
  });
});
