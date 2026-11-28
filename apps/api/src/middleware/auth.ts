import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { hmacVerify, sha256Hex } from "@jobi/shared";
import type { Language, User } from "@jobi/shared";
import type { AppBindings, AppEnv } from "../env.js";
import { getSessionSecret } from "../env.js";
import { verifyCloudflareAccessJwt } from "../lib/cf-access.js";

export const SESSION_COOKIE_NAME = "jobi_session";

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  preferred_locale: string;
  created_at: string;
  updated_at: string;
}

export function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    preferredLocale: (row.preferred_locale === "en" ? "en" : "he") as Language,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function isAllowedOwnerEmail(env: AppBindings, email: string): boolean {
  const configured = env.OWNER_EMAIL?.trim().toLowerCase();
  if (!configured) return true;
  return configured
    .split(",")
    .map((s) => s.trim())
    .includes(email.trim().toLowerCase());
}

export async function ensureUserByEmail(
  db: D1Database,
  email: string,
  defaultDisplayName?: string,
): Promise<User> {
  const normalized = email.trim().toLowerCase();
  const existing = await db
    .prepare("SELECT * FROM users WHERE email = ?")
    .bind(normalized)
    .first<UserRow>();
  if (existing) {
    return mapUserRow(existing);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const displayName =
    defaultDisplayName?.trim() || normalized.split("@")[0] || "Owner";

  await db
    .prepare(
      `INSERT INTO users (id, email, display_name, preferred_locale, created_at, updated_at)
       VALUES (?, ?, ?, 'he', ?, ?)`,
    )
    .bind(id, normalized, displayName, now, now)
    .run();

  await db
    .prepare(
      `INSERT OR IGNORE INTO kb_profiles (user_id, headline, summary, preferred_languages_json, encrypted_contact, updated_at)
       VALUES (?, '', '', '["he","en"]', '', ?)`,
    )
    .bind(id, now)
    .run();

  return {
    id,
    email: normalized,
    displayName,
    preferredLocale: "he",
    createdAt: now,
    updatedAt: now,
  };
}

export const resolveAuthMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("user", null);
  c.set("authMethod", null);

  // 1. Cloudflare Access JWT (when configured)
  const cfJwt = c.req.header("Cf-Access-Jwt-Assertion");
  if (cfJwt && c.env.CF_ACCESS_TEAM_DOMAIN && c.env.CF_ACCESS_AUD) {
    try {
      const verified = await verifyCloudflareAccessJwt(
        cfJwt,
        c.env.CF_ACCESS_TEAM_DOMAIN,
        c.env.CF_ACCESS_AUD,
        c.env.CACHE_KV,
      );
      if (verified && isAllowedOwnerEmail(c.env, verified.email)) {
        const user = await ensureUserByEmail(c.env.DB, verified.email);
        c.set("user", user);
        c.set("authMethod", "cloudflare_access");
        await next();
        return;
      }
    } catch {
      // Fall through to cookie auth
    }
  }

  // 2. Signed session cookie (magic_link / dev_mode)
  const cookieVal = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieVal) {
    const dotIdx = cookieVal.indexOf(".");
    if (dotIdx > 8) {
      const rawToken = cookieVal.slice(0, dotIdx);
      const signature = cookieVal.slice(dotIdx + 1);
      try {
        const secret = getSessionSecret(c.env);
        const sigOk = await hmacVerify(secret, rawToken, signature);
        if (sigOk) {
          const tokenHash = await sha256Hex(rawToken);
          const nowIso = new Date().toISOString();
          const row = await c.env.DB.prepare(
            `SELECT s.id AS session_id, s.auth_method, s.expires_at, s.revoked_at,
                    u.id, u.email, u.display_name, u.preferred_locale, u.created_at, u.updated_at
             FROM auth_sessions s
             INNER JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ?`,
          )
            .bind(tokenHash)
            .first<
              UserRow & {
                session_id: string;
                auth_method: string;
                expires_at: string;
                revoked_at: string | null;
              }
            >();

          if (row && !row.revoked_at && row.expires_at > nowIso) {
            c.set("user", mapUserRow(row));
            c.set(
              "authMethod",
              row.auth_method === "dev_mode"
                ? "dev_mode"
                : row.auth_method === "password"
                  ? "password"
                  : "magic_link",
            );
          }
        }
      } catch {
        // Invalid cookie
      }
    }
  }

  await next();
};

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get("user");
  if (!user) {
    return c.json({ error: "Authentication required", code: "UNAUTHORIZED" }, 401);
  }
  await next();
};
