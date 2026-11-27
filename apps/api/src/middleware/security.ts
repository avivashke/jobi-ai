import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env.js";

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Security headers + strict CSP + origin-restricted CORS.
 */
export const securityHeadersMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set("requestId", requestId);

  const origin = c.req.header("Origin");
  const allowedOrigin = c.env.APP_ORIGIN ?? "http://localhost:5173";
  const allowOrigins = new Set(
    allowedOrigin
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );

  if (origin && allowOrigins.has(origin)) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Credentials", "true");
    c.header("Vary", "Origin");
  }

  if (c.req.method === "OPTIONS") {
    c.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
    c.header("Access-Control-Max-Age", "600");
    return c.body(null, 204);
  }

  await next();

  c.header("X-Request-Id", requestId);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
};

/**
 * Lightweight isolate-level rate limiter (keeps KV write usage at zero).
 */
export function rateLimit(opts: {
  keyPrefix: string;
  limit: number;
  windowMs: number;
}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ip =
      c.req.header("CF-Connecting-IP") ??
      c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ??
      "local";
    const key = `${opts.keyPrefix}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + opts.windowMs });
    } else {
      bucket.count += 1;
      if (bucket.count > opts.limit) {
        const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
        c.header("Retry-After", String(retrySec));
        return c.json(
          { error: "Too many requests. Please retry shortly.", code: "RATE_LIMITED" },
          429,
        );
      }
    }

    // Prevent unbounded memory growth
    if (rateBuckets.size > 2000) {
      for (const [k, v] of rateBuckets) {
        if (v.resetAt <= now) rateBuckets.delete(k);
      }
    }

    await next();
  };
}
