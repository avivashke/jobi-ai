import type { ZodType } from "zod";
import { sha256Hex } from "../crypto/index.js";
import { redactForLogs, redactPii, restorePii } from "../privacy/pii.js";
import type {
  LlmProviderId,
  LlmProviderStatus,
  LlmTask,
} from "../schemas/llm.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface WorkersAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface OpenAiCompatProviderConfig {
  id: "groq" | "openrouter" | "custom";
  label: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  extraHeaders?: Record<string, string>;
}

export interface LlmRouterConfig {
  workersAi?: WorkersAiBinding;
  workersAiChatModel?: string;
  workersAiFastModel?: string;
  workersAiEmbedModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  geminiEmbedModel?: string;
  groqApiKey?: string;
  groqModel?: string;
  openRouterApiKey?: string;
  openRouterModel?: string;
  customAiBaseUrl?: string;
  customAiApiKey?: string;
  customAiModel?: string;
  customAiLabel?: string;
  customAiEmbedModel?: string;
  customAiLocalSafe?: boolean;
  openAiCompatProviders?: OpenAiCompatProviderConfig[];
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  ollamaEmbedModel?: string;
  ollamaTunnelSecret?: string;
  chains?: Partial<Record<LlmTask, LlmProviderId[]>>;
  confidenceEscalationThreshold?: number;
  fetchImpl?: typeof fetch;
}

export interface QuotaRecord {
  exhaustedUntilMs: number;
  consecutiveHits: number;
  lastError: string;
}

export interface QuotaStore {
  get(provider: LlmProviderId): Promise<QuotaRecord | null>;
  set(provider: LlmProviderId, record: QuotaRecord, ttlSeconds: number): Promise<void>;
}

export interface CacheEntry {
  text: string;
  provider: LlmProviderId;
  model: string;
}

export interface CacheStore {
  get(key: string): Promise<CacheEntry | null>;
  set(key: string, entry: CacheEntry, ttlSeconds: number): Promise<void>;
}

export interface LlmCompletionRequest {
  task: Exclude<LlmTask, "embed">;
  messages: ChatMessage[];
  localOnly?: boolean;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  cacheTtlSeconds?: number;
  promptVersion?: string;
  bypassCache?: boolean;
}

export interface LlmCompletionResult {
  text: string;
  provider: LlmProviderId;
  model: string;
  cached: boolean;
  escalated: boolean;
  piiRedactedCount: number;
  latencyMs: number;
}

export interface LlmJsonResult<T> extends LlmCompletionResult {
  data: T;
  repaired: boolean;
}

export interface LlmEmbedResult {
  vector: number[];
  provider: LlmProviderId;
  model: string;
  cached: boolean;
  latencyMs: number;
}

export class LlmQuotaExhaustedError extends Error {
  code = "LLM_QUOTA_EXHAUSTED" as const;
  resumesAt: string | null;
  resumesAtTime: string | null;
  attemptedProviders: LlmProviderId[];

  constructor(
    message: string,
    opts: {
      resumesAt: string | null;
      resumesAtTime: string | null;
      attemptedProviders: LlmProviderId[];
    },
  ) {
    super(message);
    this.resumesAt = opts.resumesAt;
    this.resumesAtTime = opts.resumesAtTime;
    this.attemptedProviders = opts.attemptedProviders;
  }
}

class ProviderCallError extends Error {
  status: number;
  isQuota: boolean;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    opts: { status: number; isQuota: boolean; retryAfterSeconds?: number },
  ) {
    super(message);
    this.status = opts.status;
    this.isQuota = opts.isQuota;
    this.retryAfterSeconds = opts.retryAfterSeconds;
  }
}

export const DEFAULT_TASK_CHAINS: Record<LlmTask, LlmProviderId[]> = {
  classify: ["workers_ai", "groq", "gemini", "openrouter", "custom", "ollama"],
  extract: ["workers_ai", "gemini", "groq", "openrouter", "custom", "ollama"],
  match: ["workers_ai", "gemini", "groq", "openrouter", "custom", "ollama"],
  write: ["gemini", "groq", "openrouter", "custom", "workers_ai", "ollama"],
  chat: ["gemini", "groq", "openrouter", "custom", "workers_ai", "ollama"],
  embed: ["workers_ai", "gemini", "custom", "ollama"],
};

const VALID_PROVIDER_IDS = new Set<LlmProviderId>([
  "workers_ai",
  "gemini",
  "groq",
  "openrouter",
  "ollama",
  "custom",
]);

/**
 * Parses a comma-separated provider chain from Worker/API env vars
 * (e.g. `LLM_CHAIN_CHAT="custom,gemini,workers_ai"`). Invalid entries are ignored.
 */
export function parseProviderChain(raw?: string): LlmProviderId[] | undefined {
  if (!raw?.trim()) return undefined;
  const parsed = raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((id): id is LlmProviderId => VALID_PROVIDER_IDS.has(id as LlmProviderId));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : undefined;
}

const LOCAL_SAFE_PROVIDERS = new Set<LlmProviderId>(["ollama", "workers_ai"]);

export function formatTimeHHMM(epochMs: number): string {
  const d = new Date(epochMs);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC`;
}

export function extractJsonSubstring(raw: string): string {
  const trimmed = raw.trim();
  // Strip ```json ... ``` markdown fences if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf("{");
  const firstBracket = candidate.indexOf("[");
  const start =
    firstBrace === -1
      ? firstBracket
      : firstBracket === -1
        ? firstBrace
        : Math.min(firstBrace, firstBracket);
  if (start === -1) return candidate;

  const openChar = candidate[start];
  const closeChar = openChar === "{" ? "}" : "]";
  const end = candidate.lastIndexOf(closeChar);
  if (end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate.slice(start);
}

export class MemoryQuotaStore implements QuotaStore {
  private map = new Map<LlmProviderId, QuotaRecord>();
  async get(provider: LlmProviderId): Promise<QuotaRecord | null> {
    const item = this.map.get(provider);
    if (!item) return null;
    if (item.exhaustedUntilMs <= Date.now()) {
      this.map.delete(provider);
      return null;
    }
    return item;
  }
  async set(provider: LlmProviderId, record: QuotaRecord): Promise<void> {
    this.map.set(provider, record);
  }
}

export class MemoryCacheStore implements CacheStore {
  private map = new Map<string, { entry: CacheEntry; expiresAt: number }>();
  async get(key: string): Promise<CacheEntry | null> {
    const hit = this.map.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
      this.map.delete(key);
      return null;
    }
    return hit.entry;
  }
  async set(key: string, entry: CacheEntry, ttlSeconds: number): Promise<void> {
    this.map.set(key, { entry, expiresAt: Date.now() + ttlSeconds * 1000 });
  }
}

/**
 * Multi-provider zero-cost LLM Router with:
 * - Task-specific fallback chains (Workers AI, Gemini Free, Groq, OpenRouter Free, local Ollama)
 * - Automatic PII redaction before external calls & local restoration after
 * - Strict `localOnly` privacy enforcement (Ollama / Workers AI only)
 * - Per-provider 429/quota tracking with backoff & human-readable resume time
 * - Prompt+input SHA-256 caching
 * - Cheap-first confidence escalation
 * - Zod schema validation with automatic repair retry
 */
export class LLMRouter {
  private readonly cfg: LlmRouterConfig;
  private readonly quotaStore: QuotaStore;
  private readonly cacheStore: CacheStore;
  private readonly fetchFn: typeof fetch;
  private readonly chains: Record<LlmTask, LlmProviderId[]>;
  private readonly escalationThreshold: number;

  constructor(
    config: LlmRouterConfig,
    deps?: { quotaStore?: QuotaStore; cacheStore?: CacheStore },
  ) {
    this.cfg = config;
    this.quotaStore = deps?.quotaStore ?? new MemoryQuotaStore();
    this.cacheStore = deps?.cacheStore ?? new MemoryCacheStore();
    this.fetchFn = config.fetchImpl ?? ((...args) => fetch(...args));
    this.escalationThreshold = config.confidenceEscalationThreshold ?? 0.72;
    this.chains = {
      classify: config.chains?.classify ?? DEFAULT_TASK_CHAINS.classify,
      extract: config.chains?.extract ?? DEFAULT_TASK_CHAINS.extract,
      match: config.chains?.match ?? DEFAULT_TASK_CHAINS.match,
      write: config.chains?.write ?? DEFAULT_TASK_CHAINS.write,
      chat: config.chains?.chat ?? DEFAULT_TASK_CHAINS.chat,
      embed: config.chains?.embed ?? DEFAULT_TASK_CHAINS.embed,
    };
  }

  getChains(): Record<LlmTask, LlmProviderId[]> {
    return { ...this.chains };
  }

  private isLocalSafe(provider: LlmProviderId): boolean {
    if (LOCAL_SAFE_PROVIDERS.has(provider)) return true;
    if (provider === "custom" && this.cfg.customAiLocalSafe) return true;
    return false;
  }

  private getOpenAiCompat(id: "groq" | "openrouter" | "custom"): OpenAiCompatProviderConfig {
    const custom = this.cfg.openAiCompatProviders?.find((p) => p.id === id);
    if (custom) return custom;
    if (id === "groq") {
      return {
        id: "groq",
        label: "Groq (Free Tier)",
        baseUrl: "https://api.groq.com/openai/v1",
        apiKey: this.cfg.groqApiKey,
        model: this.cfg.groqModel ?? "llama-3.3-70b-versatile",
      };
    }
    if (id === "custom") {
      return {
        id: "custom",
        label: this.cfg.customAiLabel?.trim() || "Custom OpenAI-Compatible AI",
        baseUrl: (this.cfg.customAiBaseUrl ?? "").trim(),
        apiKey: this.cfg.customAiApiKey,
        model: this.cfg.customAiModel?.trim() || "gpt-4o-mini",
      };
    }
    return {
      id: "openrouter",
      label: "OpenRouter (Free Models)",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: this.cfg.openRouterApiKey,
      model: this.cfg.openRouterModel ?? "meta-llama/llama-3.3-70b-instruct:free",
      extraHeaders: {
        "HTTP-Referer": "https://jobi-web-efe.pages.dev",
        "X-Title": "Jobi AI",
      },
    };
  }

  private isConfigured(provider: LlmProviderId): boolean {
    switch (provider) {
      case "workers_ai":
        return Boolean(this.cfg.workersAi);
      case "gemini":
        return Boolean(this.cfg.geminiApiKey?.trim());
      case "groq":
        return Boolean(this.getOpenAiCompat("groq").apiKey?.trim());
      case "openrouter":
        return Boolean(this.getOpenAiCompat("openrouter").apiKey?.trim());
      case "ollama":
        return Boolean(this.cfg.ollamaBaseUrl?.trim());
      case "custom": {
        const c = this.getOpenAiCompat("custom");
        return Boolean(c.baseUrl && (c.apiKey?.trim() || this.cfg.customAiLocalSafe));
      }
    }
  }

  private getModelFor(provider: LlmProviderId, task: LlmTask): string {
    if (task === "embed") {
      if (provider === "workers_ai") {
        return this.cfg.workersAiEmbedModel ?? "@cf/baai/bge-m3";
      }
      if (provider === "gemini") {
        return this.cfg.geminiEmbedModel ?? "text-embedding-004";
      }
      if (provider === "ollama") {
        return this.cfg.ollamaEmbedModel ?? "nomic-embed-text";
      }
      if (provider === "custom") {
        return this.cfg.customAiEmbedModel?.trim() || "text-embedding-3-small";
      }
    }

    switch (provider) {
      case "workers_ai":
        return task === "classify" || task === "extract"
          ? (this.cfg.workersAiFastModel ?? "@cf/meta/llama-3.1-8b-instruct")
          : (this.cfg.workersAiChatModel ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
      case "gemini":
        return this.cfg.geminiModel ?? "gemini-2.5-flash";
      case "groq":
        return this.getOpenAiCompat("groq").model;
      case "openrouter":
        return this.getOpenAiCompat("openrouter").model;
      case "ollama":
        return this.cfg.ollamaModel ?? "llama3.2";
      case "custom":
        return this.getOpenAiCompat("custom").model;
    }
  }

  async getStatus(): Promise<{
    providers: LlmProviderStatus[];
    chains: Record<LlmTask, LlmProviderId[]>;
    allExternalExhausted: boolean;
    allExhausted: boolean;
    nextResumeAt: string | null;
    nextResumeTime: string | null;
  }> {
    const allIds: LlmProviderId[] = [
      "workers_ai",
      "gemini",
      "groq",
      "openrouter",
      "ollama",
      "custom",
    ];
    const customLabel = this.getOpenAiCompat("custom").label;
    const labels: Record<LlmProviderId, string> = {
      workers_ai: "Cloudflare Workers AI (Free Daily Neurons)",
      gemini: "Google Gemini API (AI Studio Free)",
      groq: "Groq (OpenAI-Compatible Free)",
      openrouter: "OpenRouter (Free Models)",
      ollama: "Local Ollama (Cloudflare Tunnel)",
      custom: customLabel,
    };

    const now = Date.now();
    const providers: LlmProviderStatus[] = [];

    for (const id of allIds) {
      const configured = this.isConfigured(id);
      const q = await this.quotaStore.get(id);
      const quotaExhausted = Boolean(q && q.exhaustedUntilMs > now);
      providers.push({
        id,
        label: labels[id],
        configured,
        localSafe: this.isLocalSafe(id),
        model: this.getModelFor(id, "chat"),
        quotaExhausted,
        resumesAt: quotaExhausted && q ? new Date(q.exhaustedUntilMs).toISOString() : null,
        resumesAtTime: quotaExhausted && q ? formatTimeHHMM(q.exhaustedUntilMs) : null,
        lastError: q?.lastError ?? null,
      });
    }

    const configuredProviders = providers.filter((p) => p.configured);
    const configuredExternal = configuredProviders.filter((p) => !p.localSafe);
    const allExternalExhausted =
      configuredExternal.length > 0 &&
      configuredExternal.every((p) => p.quotaExhausted);
    const allExhausted =
      configuredProviders.length > 0 &&
      configuredProviders.every((p) => p.quotaExhausted);

    const soonestMs = configuredProviders
      .filter((p) => p.quotaExhausted && p.resumesAt)
      .map((p) => Date.parse(p.resumesAt!))
      .sort((a, b) => a - b)[0];

    return {
      providers,
      chains: this.getChains(),
      allExternalExhausted,
      allExhausted,
      nextResumeAt: soonestMs ? new Date(soonestMs).toISOString() : null,
      nextResumeTime: soonestMs ? formatTimeHHMM(soonestMs) : null,
    };
  }

  private resolveCandidates(task: LlmTask, localOnly: boolean): LlmProviderId[] {
    const chain = this.chains[task] ?? DEFAULT_TASK_CHAINS[task];
    const filtered = localOnly
      ? chain.filter((p) => this.isLocalSafe(p))
      : chain;
    // Prefer Ollama first when localOnly is explicitly requested and Ollama is configured
    if (localOnly && this.isConfigured("ollama")) {
      const rest = filtered.filter((p) => p !== "ollama");
      const ordered: LlmProviderId[] = ["ollama", ...rest];
      return ordered.filter((p) => this.isConfigured(p));
    }
    return filtered.filter((p) => this.isConfigured(p));
  }

  private redactMessages(messages: ChatMessage[]): {
    redactedMessages: ChatMessage[];
    placeholders: Record<string, string>;
    totalRedacted: number;
  } {
    // Combine with unique delimiter so placeholder numbering stays consistent across all turns
    const sentinel = "\n<<<JOBI_MSG_SPLIT>>>\n";
    const joined = messages.map((m) => m.content).join(sentinel);
    const res = redactPii(joined);
    const split = res.redacted.split(sentinel);
    const totalRedacted =
      res.stats.emails +
      res.stats.phones +
      res.stats.idNumbers +
      res.stats.addresses;
    const redactedMessages = messages.map((m, idx) => ({
      role: m.role,
      content: split[idx] ?? m.content,
    }));
    return {
      redactedMessages,
      placeholders: res.placeholders,
      totalRedacted,
    };
  }

  private async markQuotaExhausted(
    provider: LlmProviderId,
    err: ProviderCallError,
  ): Promise<number> {
    const prev = await this.quotaStore.get(provider);
    const hits = (prev?.consecutiveHits ?? 0) + 1;
    // Exponential backoff: 5m -> 15m -> 45m -> 120m (or provider's Retry-After)
    const computedBackoffSec = Math.min(7200, 300 * Math.pow(3, Math.min(hits - 1, 3)));
    const ttlSeconds = Math.max(
      60,
      err.retryAfterSeconds ?? computedBackoffSec,
    );
    const exhaustedUntilMs = Date.now() + ttlSeconds * 1000;
    await this.quotaStore.set(
      provider,
      {
        exhaustedUntilMs,
        consecutiveHits: hits,
        lastError: redactForLogs(err.message, 180),
      },
      ttlSeconds,
    );
    return exhaustedUntilMs;
  }

  private parseRetryAfter(headers: Headers): number | undefined {
    const ra = headers.get("retry-after");
    if (!ra) return undefined;
    const asNum = Number(ra);
    if (Number.isFinite(asNum) && asNum > 0) return Math.ceil(asNum);
    const asDate = Date.parse(ra);
    if (Number.isFinite(asDate) && asDate > Date.now()) {
      return Math.ceil((asDate - Date.now()) / 1000);
    }
    return undefined;
  }

  private async callProvider(
    provider: LlmProviderId,
    model: string,
    messages: ChatMessage[],
    opts: { temperature: number; maxTokens: number; jsonMode: boolean },
  ): Promise<string> {
    switch (provider) {
      case "workers_ai": {
        if (!this.cfg.workersAi) {
          throw new ProviderCallError("Workers AI binding unavailable", {
            status: 503,
            isQuota: false,
          });
        }
        try {
          const payload: Record<string, unknown> = {
            messages,
            max_tokens: opts.maxTokens,
            temperature: opts.temperature,
          };
          if (opts.jsonMode) {
            payload.response_format = { type: "json_object" };
          }
          const raw = (await this.cfg.workersAi.run(model, payload)) as
            | { response?: unknown; choices?: Array<{ message?: { content?: string } }> }
            | string;
          if (typeof raw === "string") return raw;
          if (typeof raw?.response === "string") return raw.response;
          if (raw?.response && typeof raw.response === "object") {
            return JSON.stringify(raw.response);
          }
          const choice = raw?.choices?.[0]?.message?.content;
          if (typeof choice === "string") return choice;
          throw new Error("Workers AI returned empty response");
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const isQuota = /429|quota|limit|neurons|exceeded|rate/i.test(msg);
          throw new ProviderCallError(`Workers AI error: ${msg}`, {
            status: isQuota ? 429 : 502,
            isQuota,
          });
        }
      }

      case "gemini": {
        const apiKey = this.cfg.geminiApiKey;
        if (!apiKey) {
          throw new ProviderCallError("Gemini API key missing", {
            status: 401,
            isQuota: false,
          });
        }
        const systemParts = messages
          .filter((m) => m.role === "system")
          .map((m) => ({ text: m.content }));
        const contents = messages
          .filter((m) => m.role !== "system")
          .map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          }));

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const body: Record<string, unknown> = {
          contents: contents.length > 0 ? contents : [{ role: "user", parts: [{ text: "Hello" }] }],
          generationConfig: {
            temperature: opts.temperature,
            maxOutputTokens: opts.maxTokens,
            ...(opts.jsonMode ? { responseMimeType: "application/json" } : {}),
          },
        };
        if (systemParts.length > 0) {
          body.systemInstruction = { parts: systemParts };
        }

        const res = await this.fetchFn(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          const isQuota = res.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(text);
          throw new ProviderCallError(`Gemini HTTP ${res.status}: ${text.slice(0, 160)}`, {
            status: res.status,
            isQuota,
            retryAfterSeconds: this.parseRetryAfter(res.headers),
          });
        }
        const data = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const out =
          data.candidates?.[0]?.content?.parts
            ?.map((p) => p.text ?? "")
            .join("") ?? "";
        if (!out.trim()) {
          throw new ProviderCallError("Gemini returned empty text", {
            status: 502,
            isQuota: false,
          });
        }
        return out;
      }

      case "groq":
      case "openrouter":
      case "custom": {
        const compat = this.getOpenAiCompat(provider);
        if (!compat.baseUrl) {
          throw new ProviderCallError(`${compat.label} base URL missing`, {
            status: 503,
            isQuota: false,
          });
        }
        if (!compat.apiKey && !(provider === "custom" && this.cfg.customAiLocalSafe)) {
          throw new ProviderCallError(`${compat.label} API key missing`, {
            status: 401,
            isQuota: false,
          });
        }
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          ...(compat.extraHeaders ?? {}),
        };
        if (compat.apiKey) {
          headers.Authorization = `Bearer ${compat.apiKey}`;
        }
        const res = await this.fetchFn(`${compat.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model,
            messages,
            temperature: opts.temperature,
            max_tokens: opts.maxTokens,
            ...(opts.jsonMode ? { response_format: { type: "json_object" } } : {}),
          }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          const isQuota = res.status === 429 || /rate_limit|quota|credits/i.test(text);
          throw new ProviderCallError(
            `${compat.label} HTTP ${res.status}: ${text.slice(0, 160)}`,
            {
              status: res.status,
              isQuota,
              retryAfterSeconds: this.parseRetryAfter(res.headers),
            },
          );
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const out = data.choices?.[0]?.message?.content ?? "";
        if (!out.trim()) {
          throw new ProviderCallError(`${compat.label} returned empty response`, {
            status: 502,
            isQuota: false,
          });
        }
        return out;
      }

      case "ollama": {
        const baseUrl = this.cfg.ollamaBaseUrl?.replace(/\/+$/, "");
        if (!baseUrl) {
          throw new ProviderCallError("Ollama base URL missing", {
            status: 503,
            isQuota: false,
          });
        }
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (this.cfg.ollamaTunnelSecret) {
          headers["X-Jobi-Tunnel-Secret"] = this.cfg.ollamaTunnelSecret;
        }
        const res = await this.fetchFn(`${baseUrl}/api/chat`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model,
            messages,
            stream: false,
            ...(opts.jsonMode ? { format: "json" } : {}),
            options: {
              temperature: opts.temperature,
              num_predict: opts.maxTokens,
            },
          }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new ProviderCallError(`Ollama HTTP ${res.status}: ${text.slice(0, 160)}`, {
            status: res.status,
            isQuota: res.status === 429,
          });
        }
        const data = (await res.json()) as { message?: { content?: string } };
        const out = data.message?.content ?? "";
        if (!out.trim()) {
          throw new ProviderCallError("Ollama returned empty response", {
            status: 502,
            isQuota: false,
          });
        }
        return out;
      }
    }
  }

  async completeText(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    const startMs = Date.now();
    const localOnly = Boolean(request.localOnly);
    const candidates = this.resolveCandidates(request.task, localOnly);

    // Always run PII redaction once so cache keys and external payloads never contain raw PII
    const { redactedMessages, placeholders, totalRedacted } =
      this.redactMessages(request.messages);

    const cacheKey = await sha256Hex(
      JSON.stringify({
        task: request.task,
        localOnly,
        jsonMode: Boolean(request.jsonMode),
        promptVersion: request.promptVersion ?? "v1",
        messages: redactedMessages,
      }),
    );

    if (!request.bypassCache) {
      const cached = await this.cacheStore.get(cacheKey);
      if (cached) {
        return {
          text: restorePii(cached.text, placeholders),
          provider: cached.provider,
          model: cached.model,
          cached: true,
          escalated: false,
          piiRedactedCount: totalRedacted,
          latencyMs: Date.now() - startMs,
        };
      }
    }

    if (candidates.length === 0) {
      throw new LlmQuotaExhaustedError(
        localOnly
          ? "No local-safe LLM provider (Ollama or Cloudflare Workers AI) is configured."
          : "No free LLM providers are configured.",
        { resumesAt: null, resumesAtTime: null, attemptedProviders: [] },
      );
    }

    const now = Date.now();
    const attempted: LlmProviderId[] = [];
    let soonestResumeMs: number | null = null;
    let lastErrMessage = "All providers failed";

    for (const provider of candidates) {
      const quotaRec = await this.quotaStore.get(provider);
      if (quotaRec && quotaRec.exhaustedUntilMs > now) {
        if (soonestResumeMs === null || quotaRec.exhaustedUntilMs < soonestResumeMs) {
          soonestResumeMs = quotaRec.exhaustedUntilMs;
        }
        continue;
      }

      attempted.push(provider);
      const model = this.getModelFor(provider, request.task);
      const isExternal = !this.isLocalSafe(provider);
      const payloadMessages = isExternal ? redactedMessages : request.messages;

      try {
        const rawText = await this.callProvider(provider, model, payloadMessages, {
          temperature: request.temperature ?? (request.jsonMode ? 0.2 : 0.6),
          maxTokens: request.maxTokens ?? 1400,
          jsonMode: Boolean(request.jsonMode),
        });

        // Cache redacted representation so cached rows never store raw PII
        const cacheSafeText = isExternal ? rawText : redactPii(rawText).redacted;
        const ttl = request.cacheTtlSeconds ?? 60 * 60 * 12;
        if (ttl > 0 && !request.bypassCache) {
          await this.cacheStore.set(
            cacheKey,
            { text: cacheSafeText, provider, model },
            ttl,
          );
        }

        const restored = isExternal ? restorePii(rawText, placeholders) : rawText;
        return {
          text: restored,
          provider,
          model,
          cached: false,
          escalated: false,
          piiRedactedCount: isExternal ? totalRedacted : 0,
          latencyMs: Date.now() - startMs,
        };
      } catch (err) {
        const callErr =
          err instanceof ProviderCallError
            ? err
            : new ProviderCallError(
                err instanceof Error ? err.message : String(err),
                { status: 500, isQuota: false },
              );
        lastErrMessage = callErr.message;
        if (callErr.isQuota) {
          const until = await this.markQuotaExhausted(provider, callErr);
          if (soonestResumeMs === null || until < soonestResumeMs) {
            soonestResumeMs = until;
          }
        }
      }
    }

    const resumesAt = soonestResumeMs
      ? new Date(soonestResumeMs).toISOString()
      : null;
    const resumesAtTime = soonestResumeMs
      ? formatTimeHHMM(soonestResumeMs)
      : null;

    throw new LlmQuotaExhaustedError(
      resumesAtTime
        ? `Free LLM quota exhausted, resumes at ${resumesAtTime}`
        : `All LLM providers unavailable: ${redactForLogs(lastErrMessage, 140)}`,
      {
        resumesAt,
        resumesAtTime,
        attemptedProviders: attempted,
      },
    );
  }

  /**
   * Schema-validated JSON completion with:
   * 1. Automatic repair retry when JSON parsing or Zod validation fails.
   * 2. Optional cheap-first escalation when parsed `confidence` is below threshold.
   */
  async completeJson<T>(
    schema: ZodType<T>,
    request: Omit<LlmCompletionRequest, "jsonMode"> & {
      escalateOnLowConfidence?: boolean;
    },
  ): Promise<LlmJsonResult<T>> {
    const startMs = Date.now();
    const localOnly = Boolean(request.localOnly);
    const candidates = this.resolveCandidates(request.task, localOnly);
    const { redactedMessages, placeholders, totalRedacted } =
      this.redactMessages(request.messages);

    const cacheKey = await sha256Hex(
      JSON.stringify({
        task: request.task,
        localOnly,
        jsonMode: true,
        promptVersion: request.promptVersion ?? "v1",
        messages: redactedMessages,
      }),
    );

    if (!request.bypassCache) {
      const cached = await this.cacheStore.get(cacheKey);
      if (cached) {
        const restored = restorePii(cached.text, placeholders);
        const parsed = schema.safeParse(JSON.parse(restored));
        if (parsed.success) {
          return {
            text: restored,
            data: parsed.data,
            provider: cached.provider,
            model: cached.model,
            cached: true,
            escalated: false,
            repaired: false,
            piiRedactedCount: totalRedacted,
            latencyMs: Date.now() - startMs,
          };
        }
      }
    }

    if (candidates.length === 0) {
      throw new LlmQuotaExhaustedError(
        localOnly
          ? "No local-safe LLM provider (Ollama or Cloudflare Workers AI) is configured."
          : "No free LLM providers are configured.",
        { resumesAt: null, resumesAtTime: null, attemptedProviders: [] },
      );
    }

    const now = Date.now();
    const attempted: LlmProviderId[] = [];
    let soonestResumeMs: number | null = null;
    let lastErrMessage = "All providers failed";
    let lowConfidenceCandidate: LlmJsonResult<T> | null = null;

    for (const provider of candidates) {
      const quotaRec = await this.quotaStore.get(provider);
      if (quotaRec && quotaRec.exhaustedUntilMs > now) {
        if (soonestResumeMs === null || quotaRec.exhaustedUntilMs < soonestResumeMs) {
          soonestResumeMs = quotaRec.exhaustedUntilMs;
        }
        continue;
      }

      attempted.push(provider);
      const model = this.getModelFor(provider, request.task);
      const isExternal = !LOCAL_SAFE_PROVIDERS.has(provider);
      const baseMessages = isExternal ? redactedMessages : request.messages;

      try {
        let rawText = await this.callProvider(provider, model, baseMessages, {
          temperature: request.temperature ?? 0.2,
          maxTokens: request.maxTokens ?? 1600,
          jsonMode: true,
        });

        let repaired = false;
        const tryValidate = (raw: string) => {
          const restored = isExternal ? restorePii(raw, placeholders) : raw;
          const jsonStr = extractJsonSubstring(restored);
          let obj: unknown;
          try {
            obj = JSON.parse(jsonStr);
          } catch (e) {
            return {
              ok: false as const,
              errorText: `Invalid JSON syntax: ${e instanceof Error ? e.message : "parse error"}`,
            };
          }
          const zodRes = schema.safeParse(obj);
          if (!zodRes.success) {
            return {
              ok: false as const,
              errorText: `Schema validation failed: ${JSON.stringify(zodRes.error.flatten().fieldErrors)}`,
            };
          }
          return { ok: true as const, data: zodRes.data, restoredJson: JSON.stringify(zodRes.data) };
        };

        let validation = tryValidate(rawText);
        if (!validation.ok) {
          // One automatic repair pass on the same provider
          const repairMessages: ChatMessage[] = [
            ...baseMessages,
            { role: "assistant", content: rawText.slice(0, 2000) },
            {
              role: "user",
              content: `Your previous output did not match the required JSON schema (${validation.errorText}). Return ONLY corrected valid JSON matching the schema with no commentary or code fences.`,
            },
          ];
          rawText = await this.callProvider(provider, model, repairMessages, {
            temperature: 0.1,
            maxTokens: request.maxTokens ?? 1600,
            jsonMode: true,
          });
          repaired = true;
          validation = tryValidate(rawText);
        }

        if (!validation.ok) {
          lastErrMessage = `${provider} failed schema validation after repair: ${validation.errorText}`;
          continue;
        }

        const result: LlmJsonResult<T> = {
          text: validation.restoredJson,
          data: validation.data,
          provider,
          model,
          cached: false,
          escalated: lowConfidenceCandidate !== null,
          repaired,
          piiRedactedCount: isExternal ? totalRedacted : 0,
          latencyMs: Date.now() - startMs,
        };

        // Cheap-first escalation check
        const conf =
          typeof (validation.data as Record<string, unknown>)?.confidence ===
          "number"
            ? Number((validation.data as Record<string, unknown>).confidence)
            : 1;

        const hasMoreProviders =
          candidates.indexOf(provider) < candidates.length - 1;
        if (
          request.escalateOnLowConfidence &&
          lowConfidenceCandidate === null &&
          conf < this.escalationThreshold &&
          hasMoreProviders
        ) {
          lowConfidenceCandidate = result;
          continue;
        }

        const cacheSafe = redactPii(validation.restoredJson).redacted;
        const ttl = request.cacheTtlSeconds ?? 60 * 60 * 12;
        if (ttl > 0 && !request.bypassCache) {
          await this.cacheStore.set(
            cacheKey,
            { text: cacheSafe, provider, model },
            ttl,
          );
        }

        return result;
      } catch (err) {
        const callErr =
          err instanceof ProviderCallError
            ? err
            : new ProviderCallError(
                err instanceof Error ? err.message : String(err),
                { status: 500, isQuota: false },
              );
        lastErrMessage = callErr.message;
        if (callErr.isQuota) {
          const until = await this.markQuotaExhausted(provider, callErr);
          if (soonestResumeMs === null || until < soonestResumeMs) {
            soonestResumeMs = until;
          }
        }
      }
    }

    // If escalation failed due to downstream errors/quota, safely return the valid first-stage result
    if (lowConfidenceCandidate) {
      return lowConfidenceCandidate;
    }

    const resumesAt = soonestResumeMs
      ? new Date(soonestResumeMs).toISOString()
      : null;
    const resumesAtTime = soonestResumeMs
      ? formatTimeHHMM(soonestResumeMs)
      : null;

    throw new LlmQuotaExhaustedError(
      resumesAtTime
        ? `Free LLM quota exhausted, resumes at ${resumesAtTime}`
        : `All LLM providers unavailable: ${redactForLogs(lastErrMessage, 140)}`,
      {
        resumesAt,
        resumesAtTime,
        attemptedProviders: attempted,
      },
    );
  }

  async embed(params: {
    text: string;
    localOnly?: boolean;
  }): Promise<LlmEmbedResult> {
    const startMs = Date.now();
    const localOnly = Boolean(params.localOnly);
    const candidates = this.resolveCandidates("embed", localOnly);
    const { redacted } = redactPii(params.text);

    const cacheKey = await sha256Hex(`embed:${localOnly}:${redacted}`);
    const cached = await this.cacheStore.get(cacheKey);
    if (cached) {
      try {
        const vector = JSON.parse(cached.text) as number[];
        if (Array.isArray(vector) && vector.length > 0) {
          return {
            vector,
            provider: cached.provider,
            model: cached.model,
            cached: true,
            latencyMs: Date.now() - startMs,
          };
        }
      } catch {
        // ignore bad cache
      }
    }

    const now = Date.now();
    const attempted: LlmProviderId[] = [];
    let soonestResumeMs: number | null = null;

    for (const provider of candidates) {
      const quotaRec = await this.quotaStore.get(provider);
      if (quotaRec && quotaRec.exhaustedUntilMs > now) {
        if (soonestResumeMs === null || quotaRec.exhaustedUntilMs < soonestResumeMs) {
          soonestResumeMs = quotaRec.exhaustedUntilMs;
        }
        continue;
      }

      attempted.push(provider);
      const model = this.getModelFor(provider, "embed");
      const input = this.isLocalSafe(provider) ? params.text : redacted;

      try {
        let vector: number[] = [];

        if (provider === "workers_ai" && this.cfg.workersAi) {
          const out = (await this.cfg.workersAi.run(model, {
            text: [input],
          })) as { data?: number[][] };
          vector = out.data?.[0] ?? [];
        } else if (provider === "gemini" && this.cfg.geminiApiKey) {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(this.cfg.geminiApiKey)}`;
          const res = await this.fetchFn(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              content: { parts: [{ text: input }] },
            }),
          });
          if (!res.ok) {
            throw new ProviderCallError(`Gemini embed HTTP ${res.status}`, {
              status: res.status,
              isQuota: res.status === 429,
              retryAfterSeconds: this.parseRetryAfter(res.headers),
            });
          }
          const data = (await res.json()) as {
            embedding?: { values?: number[] };
          };
          vector = data.embedding?.values ?? [];
        } else if (provider === "custom" && this.cfg.customAiBaseUrl) {
          const compat = this.getOpenAiCompat("custom");
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            ...(compat.extraHeaders ?? {}),
          };
          if (compat.apiKey) {
            headers.Authorization = `Bearer ${compat.apiKey}`;
          }
          const res = await this.fetchFn(
            `${compat.baseUrl.replace(/\/+$/, "")}/embeddings`,
            {
              method: "POST",
              headers,
              body: JSON.stringify({ model, input }),
            },
          );
          if (!res.ok) {
            throw new ProviderCallError(`${compat.label} embed HTTP ${res.status}`, {
              status: res.status,
              isQuota: res.status === 429,
              retryAfterSeconds: this.parseRetryAfter(res.headers),
            });
          }
          const data = (await res.json()) as {
            data?: Array<{ embedding?: number[] }>;
          };
          vector = data.data?.[0]?.embedding ?? [];
        } else if (provider === "ollama" && this.cfg.ollamaBaseUrl) {
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
          };
          if (this.cfg.ollamaTunnelSecret) {
            headers["X-Jobi-Tunnel-Secret"] = this.cfg.ollamaTunnelSecret;
          }
          const res = await this.fetchFn(
            `${this.cfg.ollamaBaseUrl.replace(/\/+$/, "")}/api/embeddings`,
            {
              method: "POST",
              headers,
              body: JSON.stringify({ model, prompt: input }),
            },
          );
          if (!res.ok) {
            throw new ProviderCallError(`Ollama embed HTTP ${res.status}`, {
              status: res.status,
              isQuota: res.status === 429,
            });
          }
          const data = (await res.json()) as { embedding?: number[] };
          vector = data.embedding ?? [];
        }

        if (vector.length > 0) {
          await this.cacheStore.set(
            cacheKey,
            { text: JSON.stringify(vector), provider, model },
            60 * 60 * 24 * 7,
          );
          return {
            vector,
            provider,
            model,
            cached: false,
            latencyMs: Date.now() - startMs,
          };
        }
      } catch (err) {
        const callErr =
          err instanceof ProviderCallError
            ? err
            : new ProviderCallError(
                err instanceof Error ? err.message : String(err),
                { status: 500, isQuota: false },
              );
        if (callErr.isQuota) {
          const until = await this.markQuotaExhausted(provider, callErr);
          if (soonestResumeMs === null || until < soonestResumeMs) {
            soonestResumeMs = until;
          }
        }
      }
    }

    const resumesAt = soonestResumeMs
      ? new Date(soonestResumeMs).toISOString()
      : null;
    const resumesAtTime = soonestResumeMs
      ? formatTimeHHMM(soonestResumeMs)
      : null;

    throw new LlmQuotaExhaustedError(
      resumesAtTime
        ? `Embedding quota exhausted, resumes at ${resumesAtTime}`
        : "No embedding provider available.",
      { resumesAt, resumesAtTime, attemptedProviders: attempted },
    );
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
