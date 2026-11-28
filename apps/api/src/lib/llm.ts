import {
  DEFAULT_TASK_CHAINS,
  LLMRouter,
  MemoryCacheStore,
  MemoryQuotaStore,
  parseProviderChain,
  type CacheEntry,
  type LlmProviderId,
  type LlmTask,
  type QuotaRecord,
  type QuotaStore,
  type WorkersAiBinding,
} from "@jobi/shared";
import type { AppBindings } from "../env.js";
import { logError } from "./logger.js";

/**
 * KV-backed quota flags.
 *
 * KV is capped at 1,000 writes/day on the Free plan, so we only ever write here
 * when a provider actually returns 429/quota exhaustion. Reads are free-tier safe.
 */
class KvQuotaStore implements QuotaStore {
  constructor(private readonly kv: KVNamespace | undefined) {}

  async get(provider: LlmProviderId): Promise<QuotaRecord | null> {
    if (!this.kv) return null;
    try {
      const raw: unknown = await this.kv.get(`llm:quota:${provider}`, "json");
      if (!raw || typeof raw !== "object") return null;
      const rec = raw as Partial<QuotaRecord>;
      if (
        typeof rec.exhaustedUntilMs !== "number" ||
        rec.exhaustedUntilMs <= Date.now()
      ) {
        return null;
      }
      return {
        exhaustedUntilMs: rec.exhaustedUntilMs,
        consecutiveHits:
          typeof rec.consecutiveHits === "number" ? rec.consecutiveHits : 1,
        lastError: typeof rec.lastError === "string" ? rec.lastError : "",
      };
    } catch {
      return null;
    }
  }

  async set(
    provider: LlmProviderId,
    record: QuotaRecord,
    ttlSeconds: number,
  ): Promise<void> {
    if (!this.kv) return;
    try {
      await this.kv.put(`llm:quota:${provider}`, JSON.stringify(record), {
        expirationTtl: Math.max(60, Math.min(ttlSeconds, 60 * 60 * 24)),
      });
    } catch (err) {
      // KV write cap reached — backoff state simply falls back to in-isolate memory.
      logError("llm.kv_quota_write_failed", err, { provider });
      await memoryQuotaStore.set(provider, record);
    }
  }
}

// Per-isolate fallbacks so a KV outage/write-cap never breaks the router.
const memoryQuotaStore = new MemoryQuotaStore();
const memoryCacheStore = new MemoryCacheStore();

function resolveEnvChains(
  env: AppBindings,
): Partial<Record<LlmTask, LlmProviderId[]>> | undefined {
  const primaryList = parseProviderChain(env.LLM_PRIMARY_PROVIDER);
  const primary = primaryList?.[0];

  const perTask: Partial<Record<LlmTask, LlmProviderId[]>> = {
    classify: parseProviderChain(env.LLM_CHAIN_CLASSIFY),
    extract: parseProviderChain(env.LLM_CHAIN_EXTRACT),
    match: parseProviderChain(env.LLM_CHAIN_MATCH),
    write: parseProviderChain(env.LLM_CHAIN_WRITE),
    chat: parseProviderChain(env.LLM_CHAIN_CHAT),
    embed: parseProviderChain(env.LLM_CHAIN_EMBED),
  };

  const hasExplicitTask = Object.values(perTask).some(Boolean);
  if (!primary && !hasExplicitTask) return undefined;

  const result: Partial<Record<LlmTask, LlmProviderId[]>> = {};
  const tasks: LlmTask[] = [
    "classify",
    "extract",
    "match",
    "write",
    "chat",
    "embed",
  ];
  for (const task of tasks) {
    const base = perTask[task] ?? DEFAULT_TASK_CHAINS[task];
    if (primary && !perTask[task]) {
      result[task] = [primary, ...base.filter((p) => p !== primary)];
    } else if (perTask[task]) {
      result[task] = perTask[task];
    }
  }
  return result;
}

export function buildLlmRouter(env: AppBindings): LLMRouter {
  return new LLMRouter(
    {
      workersAi: (env.AI as WorkersAiBinding | undefined) ?? undefined,
      workersAiChatModel: env.WORKERS_AI_CHAT_MODEL,
      workersAiFastModel: env.WORKERS_AI_FAST_MODEL,
      workersAiEmbedModel: env.WORKERS_AI_EMBED_MODEL,
      geminiApiKey: env.GEMINI_API_KEY,
      geminiModel: env.GEMINI_MODEL,
      geminiEmbedModel: env.GEMINI_EMBED_MODEL,
      groqApiKey: env.GROQ_API_KEY,
      groqModel: env.GROQ_MODEL,
      openRouterApiKey: env.OPENROUTER_API_KEY,
      openRouterModel: env.OPENROUTER_MODEL,
      ollamaBaseUrl: env.OLLAMA_BASE_URL,
      ollamaModel: env.OLLAMA_MODEL,
      ollamaEmbedModel: env.OLLAMA_EMBED_MODEL,
      ollamaTunnelSecret: env.OLLAMA_TUNNEL_SECRET,
      customAiBaseUrl: env.CUSTOM_AI_BASE_URL,
      customAiApiKey: env.CUSTOM_AI_API_KEY,
      customAiModel: env.CUSTOM_AI_MODEL,
      customAiLabel: env.CUSTOM_AI_LABEL,
      customAiEmbedModel: env.CUSTOM_AI_EMBED_MODEL,
      customAiLocalSafe: env.CUSTOM_AI_LOCAL_SAFE === "true",
      chains: resolveEnvChains(env),
    },
    {
      quotaStore: new KvQuotaStore(env.CACHE_KV),
      cacheStore: memoryCacheStore,
    },
  );
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface LlmUsageToday {
  totalCalls: number;
  cacheHits: number;
  piiRedactions: number;
}

export async function recordLlmUsage(
  db: D1Database,
  userId: string,
  delta: {
    cached: boolean;
    piiRedactedCount: number;
  },
): Promise<void> {
  try {
    const now = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO llm_usage_daily (user_id, day, total_calls, cache_hits, pii_redactions, updated_at)
         VALUES (?, ?, 1, ?, ?, ?)
         ON CONFLICT(user_id, day) DO UPDATE SET
           total_calls = total_calls + 1,
           cache_hits = cache_hits + excluded.cache_hits,
           pii_redactions = pii_redactions + excluded.pii_redactions,
           updated_at = excluded.updated_at`,
      )
      .bind(
        userId,
        todayUtc(),
        delta.cached ? 1 : 0,
        Math.max(0, delta.piiRedactedCount),
        now,
      )
      .run();
  } catch (err) {
    logError("llm.usage_record_failed", err, { userId });
  }
}

export async function getLlmUsageToday(
  db: D1Database,
  userId: string,
): Promise<LlmUsageToday> {
  try {
    const row = await db
      .prepare(
        `SELECT total_calls, cache_hits, pii_redactions
         FROM llm_usage_daily WHERE user_id = ? AND day = ?`,
      )
      .bind(userId, todayUtc())
      .first<{
        total_calls: number;
        cache_hits: number;
        pii_redactions: number;
      }>();
    return {
      totalCalls: Number(row?.total_calls ?? 0),
      cacheHits: Number(row?.cache_hits ?? 0),
      piiRedactions: Number(row?.pii_redactions ?? 0),
    };
  } catch {
    return { totalCalls: 0, cacheHits: 0, piiRedactions: 0 };
  }
}

/** Small helper so route handlers can type cache entries without importing router internals. */
export type LlmCacheEntry = CacheEntry;
