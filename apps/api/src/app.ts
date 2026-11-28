import { Hono } from "hono";
import type { AppEnv } from "./env.js";
import {
  isDevAuthEnabled,
  isEmailDeliveryConfigured,
  isPublicSignupEnabled,
} from "./env.js";
import { logError } from "./lib/logger.js";
import { resolveAuthMiddleware } from "./middleware/auth.js";
import { securityHeadersMiddleware } from "./middleware/security.js";
import { accountRoutes } from "./routes/account.js";
import { authRoutes } from "./routes/auth.js";
import { coachRoutes } from "./routes/coach.js";
import { documentRoutes } from "./routes/documents.js";
import { kbRoutes } from "./routes/kb.js";
import { mailRoutes } from "./routes/mail.js";

export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", securityHeadersMiddleware);
  app.use("/api/*", resolveAuthMiddleware);

  app.get("/api/health", async (c) => {
    let dbOk = false;
    try {
      await c.env.DB.prepare("SELECT 1 AS ok").first();
      dbOk = true;
    } catch {
      dbOk = false;
    }

    return c.json(
      {
        status: dbOk ? "ok" : "degraded",
        app: c.env.APP_NAME ?? "Jobi AI",
        env: c.env.APP_ENV ?? "development",
        phase: 2,
        bindings: {
          d1: dbOk,
          r2: Boolean(c.env.DOCS_BUCKET),
          kv: Boolean(c.env.CACHE_KV),
          ai: Boolean(c.env.AI),
        },
        auth: {
          cloudflareAccessEnabled: Boolean(
            c.env.CF_ACCESS_TEAM_DOMAIN && c.env.CF_ACCESS_AUD,
          ),
          devModeEnabled: isDevAuthEnabled(c.env),
          passwordAuthEnabled: true,
          registrationEnabled: isPublicSignupEnabled(c.env),
          emailDeliveryEnabled: isEmailDeliveryConfigured(c.env),
        },
        timestamp: new Date().toISOString(),
      },
      dbOk ? 200 : 503,
    );
  });

  app.route("/api/auth", authRoutes);
  app.route("/api/documents", documentRoutes);
  app.route("/api/kb", kbRoutes);
  app.route("/api/coach", coachRoutes);
  app.route("/api/account", accountRoutes);
  app.route("/api/mail", mailRoutes);

  app.notFound((c) => {
    return c.json({ error: "Not found", code: "NOT_FOUND" }, 404);
  });

  app.onError((err, c) => {
    logError("http.unhandled_error", err, {
      path: c.req.path,
      method: c.req.method,
      requestId: c.get("requestId"),
    });
    return c.json(
      { error: "Internal server error", code: "INTERNAL_ERROR" },
      500,
    );
  });

  return app;
}
