import { DEFAULT_PASSWORD_ITERATIONS, clampPasswordIterations } from "@jobi/shared";
import type { AuthMode, User } from "@jobi/shared";

export interface AppBindings {
  DB: D1Database;
  DOCS_BUCKET?: R2Bucket;
  CACHE_KV?: KVNamespace;
  AI?: unknown;
  APP_NAME?: string;
  APP_ENV?: string;
  APP_ORIGIN?: string;
  AUTH_DEV_MODE?: string;
  AUTH_BOOTSTRAP_TOKEN?: string;
  ALLOW_PUBLIC_SIGNUP?: string;
  PASSWORD_KDF_ITERATIONS?: string;
  OWNER_EMAIL?: string;
  SESSION_SECRET?: string;
  ENCRYPTION_KEY?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  // Phase 2 — free LLM router providers (set as Worker secrets, never in git).
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  OLLAMA_BASE_URL?: string;
  OLLAMA_MODEL?: string;
  OLLAMA_TUNNEL_SECRET?: string;
  WORKERS_AI_CHAT_MODEL?: string;
  WORKERS_AI_FAST_MODEL?: string;
}

export interface AppVariables {
  requestId: string;
  user: User | null;
  authMethod: AuthMode | null;
}

export type AppEnv = {
  Bindings: AppBindings;
  Variables: AppVariables;
};

export function getSessionSecret(env: AppBindings): string {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) {
    return env.SESSION_SECRET;
  }
  if (env.AUTH_DEV_MODE === "true" || env.APP_ENV === "development") {
    return "jobi-local-dev-session-secret-do-not-use-in-prod";
  }
  throw new Error("SESSION_SECRET must be configured in non-development environments");
}

export function getEncryptionKey(env: AppBindings): string {
  if (env.ENCRYPTION_KEY && env.ENCRYPTION_KEY.length >= 16) {
    return env.ENCRYPTION_KEY;
  }
  if (env.AUTH_DEV_MODE === "true" || env.APP_ENV === "development") {
    return "jobi-local-dev-encryption-key-do-not-use-in-prod";
  }
  throw new Error("ENCRYPTION_KEY must be configured in non-development environments");
}

export function isDevAuthEnabled(env: AppBindings): boolean {
  return env.AUTH_DEV_MODE === "true" && env.APP_ENV !== "production";
}

/**
 * Email + password accounts are the primary sign-in path and open to every user.
 * Set `ALLOW_PUBLIC_SIGNUP="false"` to close self-service registration again.
 */
export function isPublicSignupEnabled(env: AppBindings): boolean {
  return env.ALLOW_PUBLIC_SIGNUP !== "false";
}

export function getPasswordIterations(env: AppBindings): number {
  const configured = Number(env.PASSWORD_KDF_ITERATIONS);
  return configured > 0
    ? clampPasswordIterations(configured)
    : DEFAULT_PASSWORD_ITERATIONS;
}
