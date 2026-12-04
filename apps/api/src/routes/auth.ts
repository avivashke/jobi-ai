import { Hono } from "hono";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  DevLoginSchema,
  EmailVerifySchema,
  MagicLinkRequestSchema,
  MagicLinkVerifySchema,
  PasswordBootstrapSchema,
  PasswordChangeSchema,
  PasswordLoginSchema,
  PasswordRegisterSchema,
  PasswordResetRequestSchema,
  PasswordResetSchema,
  UserPreferencesUpdateSchema,
  generateToken,
  hashPassword,
  hmacSign,
  sha256Hex,
  verifyPassword,
} from "@jobi/shared";
import type { AuthMode } from "@jobi/shared";
import type { AppEnv } from "../env.js";
import {
  getPasswordIterations,
  getSessionSecret,
  isDevAuthEnabled,
  isEmailDeliveryConfigured,
  isPublicSignupEnabled,
} from "../env.js";
import { recordAudit } from "../lib/audit.js";
import { sendAuthEmail } from "../lib/email.js";
import {
  SESSION_COOKIE_NAME,
  ensureUserByEmail,
  isAllowedOwnerEmail,
  mapUserRow,
  requireAuth,
} from "../middleware/auth.js";
import { rateLimit } from "../middleware/security.js";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const MAGIC_LINK_TTL_MS = 15 * 60 * 1000; // 15 minutes
const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const RESET_PASSWORD_TTL_MS = 60 * 60 * 1000; // 60 minutes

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

interface EmailTokenRow {
  id: string;
  user_id: string;
  email: string;
  expires_at: string;
  consumed_at: string | null;
}

/**
 * Issues a single-use token for an email action (verification / password reset).
 * Any older unconsumed token of the same purpose is invalidated first, so only the
 * newest link in the user's inbox can be used.
 */
async function createEmailToken(
  db: D1Database,
  params: {
    userId: string;
    email: string;
    purpose: "verify_email" | "reset_password";
    ttlMs: number;
  },
): Promise<string> {
  const rawToken = generateToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + params.ttlMs).toISOString();

  await db
    .prepare(
      "UPDATE auth_email_tokens SET consumed_at = ? WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL",
    )
    .bind(nowIso, params.userId, params.purpose)
    .run();

  await db
    .prepare(
      `INSERT INTO auth_email_tokens (id, user_id, email, purpose, token_hash, expires_at, consumed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      params.userId,
      params.email,
      params.purpose,
      tokenHash,
      expiresAt,
      nowIso,
    )
    .run();

  return rawToken;
}

/** Consumes a single-use token; returns null when it is unknown, used or expired. */
async function consumeEmailToken(
  db: D1Database,
  params: { token: string; purpose: "verify_email" | "reset_password" },
): Promise<EmailTokenRow | null> {
  const tokenHash = await sha256Hex(params.token);
  const nowIso = new Date().toISOString();

  const row = await db
    .prepare(
      `SELECT id, user_id, email, expires_at, consumed_at
         FROM auth_email_tokens
        WHERE token_hash = ? AND purpose = ?`,
    )
    .bind(tokenHash, params.purpose)
    .first<EmailTokenRow>();

  if (!row || row.consumed_at || row.expires_at <= nowIso) return null;

  const res = await db
    .prepare("UPDATE auth_email_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL")
    .bind(nowIso, row.id)
    .run();
  if ((res.meta?.changes ?? 0) === 0) return null;
  return row;
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.get("/status", async (c) => {
  const user = c.get("user");
  const cfEnabled = Boolean(
    c.env.CF_ACCESS_TEAM_DOMAIN && c.env.CF_ACCESS_AUD,
  );
  const devEnabled = isDevAuthEnabled(c.env);
  const authMode: AuthMode =
    c.get("authMethod") ??
    (cfEnabled ? "cloudflare_access" : devEnabled ? "dev_mode" : "password");

  let emailVerified: boolean | null = null;
  if (user) {
    const row = await c.env.DB.prepare("SELECT email_verified_at FROM users WHERE id = ?")
      .bind(user.id)
      .first<{ email_verified_at: string | null }>();
    emailVerified = Boolean(row?.email_verified_at);
  }

  return c.json({
    authenticated: Boolean(user),
    authMode,
    cloudflareAccessEnabled: cfEnabled,
    devModeEnabled: devEnabled,
    passwordAuthEnabled: true,
    registrationEnabled: isPublicSignupEnabled(c.env),
    emailDeliveryEnabled: isEmailDeliveryConfigured(c.env),
    emailVerified,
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

    const devMode = isDevAuthEnabled(c.env);
    if (!devMode && !isEmailDeliveryConfigured(c.env)) {
      // No transport wired, so fail before creating a token row.
      return c.json(
        {
          error:
            "Email delivery is not configured on this instance. Use email + password sign-in, or run locally with AUTH_DEV_MODE=true.",
          code: "EMAIL_TRANSPORT_NOT_CONFIGURED",
        },
        503,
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
    const mail = await sendAuthEmail(c.env, {
      kind: "magic_link",
      userId: user.id,
      email,
      displayName: user.displayName,
      locale: user.preferredLocale,
      token: rawToken,
      ttlMinutes: MAGIC_LINK_TTL_MS / 60_000,
    });

    return c.json({
      sent: mail.delivery !== "failed",
      delivery: mail.delivery,
      expiresAt: expiresAt.toISOString(),
      // Only surfaced in local dev mode (never in production) so local verification works without a mailbox.
      ...(devMode
        ? { devToken: rawToken, devMagicUrl: `${appOrigin}/?magic_token=${encodeURIComponent(rawToken)}` }
        : {}),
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

const MAX_FAILED_LOGINS = 8;
const ACCOUNT_LOCK_MS = 15 * 60 * 1000;

interface CredentialRow {
  id: string;
  email: string;
  display_name: string;
  preferred_locale: string;
  created_at: string;
  updated_at: string;
  password_hash: string | null;
  password_salt: string | null;
  password_iterations: number | null;
  failed_login_count: number | null;
  locked_until: string | null;
}

async function savePassword(
  db: D1Database,
  userId: string,
  password: string,
  iterations: number,
): Promise<void> {
  const { hash, salt } = await hashPassword(password, { iterations });
  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE users
          SET password_hash = ?, password_salt = ?, password_iterations = ?, password_updated_at = ?,
              failed_login_count = 0, locked_until = NULL, updated_at = ?
        WHERE id = ?`,
    )
    .bind(hash, salt, iterations, now, now, userId)
    .run();
}

/**
 * Self-service sign-up: any user can create an account with email + password.
 * Every account gets its own isolated `user_id` namespace across all tables.
 */
authRoutes.post(
  "/register",
  rateLimit({ keyPrefix: "register", limit: 5, windowMs: 60 * 60_000 }),
  async (c) => {
    if (!isPublicSignupEnabled(c.env)) {
      return c.json(
        { error: "Sign-up is disabled on this instance.", code: "SIGNUP_DISABLED" },
        403,
      );
    }

    const parsed = PasswordRegisterSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success) {
      return c.json(
        {
          error: "Check the email address and password requirements.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    if (existing) {
      return c.json(
        { error: "An account with this email already exists. Sign in instead.", code: "EMAIL_TAKEN" },
        409,
      );
    }

    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const displayName = parsed.data.displayName?.trim() || email.split("@")[0] || "User";
    const preferredLocale = parsed.data.preferredLocale ?? "he";
    const iterations = getPasswordIterations(c.env);
    const { hash, salt } = await hashPassword(parsed.data.password, { iterations });

    await c.env.DB.prepare(
      `INSERT INTO users (id, email, display_name, preferred_locale, password_hash, password_salt,
                          password_iterations, password_updated_at, failed_login_count, locked_until,
                          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
    )
      .bind(userId, email, displayName, preferredLocale, hash, salt, iterations, now, now, now)
      .run();

    await c.env.DB.prepare(
      `INSERT OR IGNORE INTO kb_profiles (user_id, headline, summary, preferred_languages_json, encrypted_contact, updated_at)
       VALUES (?, '', '', '["he","en"]', '', ?)`,
    )
      .bind(userId, now)
      .run();

    await recordAudit(c.env.DB, {
      userId,
      action: "auth.register",
      entityType: "user",
      entityId: userId,
      summary: "Created a new account with email and password.",
    });

    await issueSessionCookie(c, userId, "password");

    const verifyToken = await createEmailToken(c.env.DB, {
      userId,
      email,
      purpose: "verify_email",
      ttlMs: VERIFY_EMAIL_TTL_MS,
    });
    const verification = await sendAuthEmail(c.env, {
      kind: "verify_email",
      userId,
      email,
      displayName,
      locale: preferredLocale,
      token: verifyToken,
      ttlMinutes: VERIFY_EMAIL_TTL_MS / 60_000,
    });

    return c.json(
      {
        authenticated: true,
        user: {
          id: userId,
          email,
          displayName,
          preferredLocale,
          createdAt: now,
          updatedAt: now,
        },
        emailVerification: {
          delivery: verification.delivery,
          emailVerified: false,
        },
        devVerifyUrl: isDevAuthEnabled(c.env) ? verification.url : undefined,
      },
      201,
    );
  },
);

authRoutes.post(
  "/login",
  rateLimit({ keyPrefix: "login", limit: 15, windowMs: 10 * 60_000 }),
  async (c) => {
    const parsed = PasswordLoginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { error: "Enter a valid email address and password.", code: "VALIDATION_ERROR" },
        400,
      );
    }

    const email = parsed.data.email.toLowerCase();
    const nowIso = new Date().toISOString();
    const row = await c.env.DB.prepare(
      `SELECT id, email, display_name, preferred_locale, created_at, updated_at,
              password_hash, password_salt, password_iterations, failed_login_count, locked_until
         FROM users WHERE email = ?`,
    )
      .bind(email)
      .first<CredentialRow>();

    if (row?.locked_until && row.locked_until > nowIso) {
      const retrySeconds = Math.max(
        1,
        Math.ceil((new Date(row.locked_until).getTime() - Date.now()) / 1000),
      );
      c.header("Retry-After", String(retrySeconds));
      return c.json(
        { error: "Too many failed attempts. Try again in a few minutes.", code: "ACCOUNT_LOCKED" },
        429,
      );
    }

    const iterations = getPasswordIterations(c.env);
    const passwordHash = row?.password_hash ?? null;
    const passwordSalt = row?.password_salt ?? null;

    let passwordOk = false;
    if (row && passwordHash && passwordSalt) {
      passwordOk = await verifyPassword(parsed.data.password, {
        hash: passwordHash,
        salt: passwordSalt,
        iterations: row.password_iterations ?? iterations,
      });
    } else {
      // Equalize response time for unknown emails and accounts without a password yet.
      await hashPassword(parsed.data.password, { iterations });
    }

    if (!row || !passwordOk) {
      if (row) {
        const failures = (row.failed_login_count ?? 0) + 1;
        const lockedUntil =
          failures >= MAX_FAILED_LOGINS
            ? new Date(Date.now() + ACCOUNT_LOCK_MS).toISOString()
            : null;
        await c.env.DB.prepare(
          "UPDATE users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?",
        )
          .bind(failures, lockedUntil, nowIso, row.id)
          .run();
        await recordAudit(c.env.DB, {
          userId: row.id,
          action: "auth.login_failed",
          entityType: "user",
          entityId: row.id,
          summary: "Failed password sign-in attempt.",
        });
      }
      return c.json(
        { error: "Email or password is incorrect.", code: "INVALID_CREDENTIALS" },
        401,
      );
    }

    await c.env.DB.prepare(
      "UPDATE users SET failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
    )
      .bind(nowIso, row.id)
      .run();

    await issueSessionCookie(c, row.id, "password");
    await recordAudit(c.env.DB, {
      userId: row.id,
      action: "auth.login_password",
      entityType: "user",
      entityId: row.id,
      summary: "Signed in with email and password.",
    });

    return c.json({ authenticated: true, user: mapUserRow(row) });
  },
);

authRoutes.post(
  "/password",
  requireAuth,
  rateLimit({ keyPrefix: "password-change", limit: 5, windowMs: 10 * 60_000 }),
  async (c) => {
    const user = c.get("user")!;
    const parsed = PasswordChangeSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: "Check the current and new password requirements.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const row = await c.env.DB.prepare(
      "SELECT password_hash, password_salt, password_iterations FROM users WHERE id = ?",
    )
      .bind(user.id)
      .first<Pick<CredentialRow, "password_hash" | "password_salt" | "password_iterations">>();

    if (!row?.password_hash || !row.password_salt) {
      return c.json(
        { error: "This account has no password yet.", code: "PASSWORD_NOT_SET" },
        400,
      );
    }

    const currentOk = await verifyPassword(parsed.data.currentPassword, {
      hash: row.password_hash,
      salt: row.password_salt,
      iterations: row.password_iterations ?? getPasswordIterations(c.env),
    });
    if (!currentOk) {
      return c.json(
        { error: "Current password is incorrect.", code: "INVALID_CREDENTIALS" },
        401,
      );
    }

    await savePassword(
      c.env.DB,
      user.id,
      parsed.data.newPassword,
      getPasswordIterations(c.env),
    );

    // Keep the current session, revoke every other device.
    const cookieVal = getCookie(c, SESSION_COOKIE_NAME);
    const currentTokenHash = cookieVal ? await sha256Hex(cookieVal.split(".")[0] ?? "") : "";
    await c.env.DB.prepare(
      "UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND token_hash != ?",
    )
      .bind(new Date().toISOString(), user.id, currentTokenHash)
      .run();

    await recordAudit(c.env.DB, {
      userId: user.id,
      action: "auth.password_changed",
      entityType: "user",
      entityId: user.id,
      summary: "Changed the account password and revoked other sessions.",
    });

    return c.json({ ok: true });
  },
);

/** Confirms the address behind a single-use verification link. */
authRoutes.post(
  "/verify-email",
  rateLimit({ keyPrefix: "verify-email", limit: 20, windowMs: 10 * 60_000 }),
  async (c) => {
    const parsed = EmailVerifySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "Invalid verification token.", code: "VALIDATION_ERROR" }, 400);
    }

    const token = await consumeEmailToken(c.env.DB, {
      token: parsed.data.token,
      purpose: "verify_email",
    });
    if (!token) {
      return c.json(
        {
          error: "This verification link is invalid or has expired.",
          code: "INVALID_EMAIL_TOKEN",
        },
        401,
      );
    }

    const nowIso = new Date().toISOString();
    await c.env.DB.prepare(
      "UPDATE users SET email_verified_at = ?, updated_at = ? WHERE id = ?",
    )
      .bind(nowIso, nowIso, token.user_id)
      .run();

    await recordAudit(c.env.DB, {
      userId: token.user_id,
      action: "auth.email_verified",
      entityType: "user",
      entityId: token.user_id,
      summary: "Confirmed ownership of the account email address.",
    });

    return c.json({ ok: true, email: token.email, emailVerified: true });
  },
);

/** Re-issues the verification email for a signed-in account that has not confirmed yet. */
authRoutes.post(
  "/resend-verification",
  requireAuth,
  rateLimit({ keyPrefix: "resend-verification", limit: 3, windowMs: 60 * 60_000 }),
  async (c) => {
    const user = c.get("user")!;
    const row = await c.env.DB.prepare("SELECT email_verified_at FROM users WHERE id = ?")
      .bind(user.id)
      .first<{ email_verified_at: string | null }>();

    if (row?.email_verified_at) {
      return c.json(
        { error: "This address is already verified.", code: "EMAIL_ALREADY_VERIFIED" },
        400,
      );
    }
    if (!isEmailDeliveryConfigured(c.env)) {
      return c.json(
        { error: "Email delivery is not configured on this instance.", code: "EMAIL_TRANSPORT_NOT_CONFIGURED" },
        503,
      );
    }

    const token = await createEmailToken(c.env.DB, {
      userId: user.id,
      email: user.email,
      purpose: "verify_email",
      ttlMs: VERIFY_EMAIL_TTL_MS,
    });
    const report = await sendAuthEmail(c.env, {
      kind: "verify_email",
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      locale: user.preferredLocale,
      token,
      ttlMinutes: VERIFY_EMAIL_TTL_MS / 60_000,
    });

    await recordAudit(c.env.DB, {
      userId: user.id,
      action: "auth.verification_email_resent",
      entityType: "user",
      entityId: user.id,
      summary: "Requested a new verification email.",
    });

    return c.json({
      sent: report.delivery !== "failed",
      delivery: report.delivery,
      devVerifyUrl: isDevAuthEnabled(c.env) ? report.url : undefined,
    });
  },
);

/**
 * Starts a password reset. The answer is identical whether or not the address is
 * registered, so the endpoint cannot be used to enumerate accounts.
 */
authRoutes.post(
  "/forgot-password",
  rateLimit({ keyPrefix: "forgot-password", limit: 5, windowMs: 60 * 60_000 }),
  async (c) => {
    if (!isEmailDeliveryConfigured(c.env)) {
      return c.json(
        {
          error: "Password reset by email is not available on this instance yet.",
          code: "EMAIL_TRANSPORT_NOT_CONFIGURED",
        },
        503,
      );
    }

    const parsed = PasswordResetRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "Enter a valid email address.", code: "VALIDATION_ERROR" }, 400);
    }

    const email = parsed.data.email.toLowerCase();
    const user = await c.env.DB.prepare(
      "SELECT id, email, display_name, preferred_locale FROM users WHERE email = ?",
    )
      .bind(email)
      .first<{ id: string; email: string; display_name: string; preferred_locale: string }>();

    let devResetUrl: string | undefined;
    if (user) {
      const token = await createEmailToken(c.env.DB, {
        userId: user.id,
        email: user.email,
        purpose: "reset_password",
        ttlMs: RESET_PASSWORD_TTL_MS,
      });
      const report = await sendAuthEmail(c.env, {
        kind: "reset_password",
        userId: user.id,
        email: user.email,
        displayName: user.display_name,
        locale: user.preferred_locale,
        token,
        ttlMinutes: RESET_PASSWORD_TTL_MS / 60_000,
      });
      if (isDevAuthEnabled(c.env)) devResetUrl = report.url;

      await recordAudit(c.env.DB, {
        userId: user.id,
        action: "auth.password_reset_requested",
        entityType: "user",
        entityId: user.id,
        summary: "Requested a password reset email.",
      });
    }

    return c.json({ ok: true, ...(devResetUrl ? { devResetUrl } : {}) });
  },
);

/** Completes a reset with the single-use link token and revokes every open session. */
authRoutes.post(
  "/reset-password",
  rateLimit({ keyPrefix: "reset-password", limit: 10, windowMs: 60 * 60_000 }),
  async (c) => {
    const parsed = PasswordResetSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: "Check the new password requirements.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const token = await consumeEmailToken(c.env.DB, {
      token: parsed.data.token,
      purpose: "reset_password",
    });
    if (!token) {
      return c.json(
        {
          error: "This reset link is invalid or has expired. Request a new one.",
          code: "INVALID_EMAIL_TOKEN",
        },
        401,
      );
    }

    await savePassword(
      c.env.DB,
      token.user_id,
      parsed.data.password,
      getPasswordIterations(c.env),
    );
    await c.env.DB.prepare(
      "UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL",
    )
      .bind(new Date().toISOString(), token.user_id)
      .run();

    await recordAudit(c.env.DB, {
      userId: token.user_id,
      action: "auth.password_reset",
      entityType: "user",
      entityId: token.user_id,
      summary: "Reset the password from an emailed link and revoked all sessions.",
    });

    return c.json({ ok: true, email: token.email });
  },
);

/**
 * One-time owner bootstrap: lets the instance owner claim an existing (passwordless)
 * account by sending `AUTH_BOOTSTRAP_TOKEN`, which is disabled whenever the secret is unset.
 */
authRoutes.post(
  "/bootstrap",
  rateLimit({ keyPrefix: "bootstrap", limit: 5, windowMs: 60 * 60_000 }),
  async (c) => {
    const expected = c.env.AUTH_BOOTSTRAP_TOKEN ?? "";
    const provided = c.req.header("x-bootstrap-token") ?? "";
    const expectedHash = await sha256Hex(expected);
    const providedHash = await sha256Hex(provided);
    let diff = expectedHash.length ^ providedHash.length;
    for (let i = 0; i < Math.min(expectedHash.length, providedHash.length); i++) {
      diff |= expectedHash.charCodeAt(i) ^ providedHash.charCodeAt(i);
    }
    if (!expected || diff !== 0) {
      return c.json({ error: "Not found", code: "NOT_FOUND" }, 404);
    }

    const parsed = PasswordBootstrapSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: "Check the email address and password requirements.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const email = parsed.data.email.toLowerCase();
    if (!isAllowedOwnerEmail(c.env, email)) {
      return c.json(
        { error: "Only the configured owner email can be bootstrapped.", code: "FORBIDDEN_EMAIL" },
        403,
      );
    }

    const user = await ensureUserByEmail(c.env.DB, email);
    await savePassword(c.env.DB, user.id, parsed.data.password, getPasswordIterations(c.env));

    await recordAudit(c.env.DB, {
      userId: user.id,
      action: "auth.bootstrap_password",
      entityType: "user",
      entityId: user.id,
      summary: "Owner password set through the bootstrap token.",
    });

    return c.json({ ok: true, email, userId: user.id });
  },
);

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
