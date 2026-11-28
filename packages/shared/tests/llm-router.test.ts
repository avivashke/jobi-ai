import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  LLMRouter,
  LlmQuotaExhaustedError,
  MemoryCacheStore,
  MemoryQuotaStore,
  cosineSimilarity,
  parseProviderChain,
} from "../src/index.js";

describe("LLMRouter (Free Multi-Provider Fallback, Privacy, Caching & Repair)", () => {
  it("redacts PII before external Gemini calls and restores placeholders locally", async () => {
    let seenOutboundBody = "";
    const mockFetch: typeof fetch = async (_url, init) => {
      seenOutboundBody = String(init?.body ?? "");
      // Echo back the redacted placeholder in response
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: "Reach out to [PII_EMAIL_1] or call [PII_PHONE_1] right away.",
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const router = new LLMRouter({
      geminiApiKey: "fake-free-key",
      fetchImpl: mockFetch,
    });

    const res = await router.completeText({
      task: "write",
      messages: [
        {
          role: "user",
          content: "Draft intro for dana@example.com, phone 054-123-4567.",
        },
      ],
    });

    expect(seenOutboundBody).not.toContain("dana@example.com");
    expect(seenOutboundBody).not.toContain("054-123-4567");
    expect(seenOutboundBody).toContain("[PII_EMAIL_1]");
    expect(seenOutboundBody).toContain("[PII_PHONE_1]");
    expect(res.piiRedactedCount).toBe(2);
    expect(res.text).toContain("dana@example.com");
    expect(res.text).toContain("054-123-4567");
  });

  it("enforces localOnly=true strictly (never calls external Gemini/Groq/OpenRouter)", async () => {
    let externalCalled = false;
    const mockFetch: typeof fetch = async (url) => {
      const s = String(url);
      if (s.includes("googleapis") || s.includes("groq") || s.includes("openrouter")) {
        externalCalled = true;
      }
      return new Response(
        JSON.stringify({ message: { content: "Local Ollama reply" } }),
        { status: 200 },
      );
    };

    const router = new LLMRouter({
      geminiApiKey: "fake-gemini-key",
      groqApiKey: "fake-groq-key",
      ollamaBaseUrl: "https://ollama.example.trycloudflare.com",
      fetchImpl: mockFetch,
    });

    const res = await router.completeText({
      task: "write",
      localOnly: true,
      messages: [{ role: "user", content: "Sensitive CV text" }],
    });

    expect(externalCalled).toBe(false);
    expect(res.provider).toBe("ollama");
    expect(res.text).toBe("Local Ollama reply");
  });

  it("tracks 429 quota exhaustion in QuotaStore, fails over automatically, and reports resumesAt when all exhausted", async () => {
    const quotaStore = new MemoryQuotaStore();
    let geminiCalls = 0;

    const mockFetch: typeof fetch = async (url) => {
      const s = String(url);
      if (s.includes("googleapis")) {
        geminiCalls++;
        return new Response("RESOURCE_EXHAUSTED", {
          status: 429,
          headers: { "Retry-After": "120" },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Recovered via Groq" } }],
        }),
        { status: 200 },
      );
    };

    const router = new LLMRouter(
      {
        geminiApiKey: "fake-gemini",
        groqApiKey: "fake-groq",
        fetchImpl: mockFetch,
      },
      { quotaStore },
    );

    // First call hits Gemini 429 -> falls back to Groq
    const res1 = await router.completeText({
      task: "write",
      bypassCache: true,
      messages: [{ role: "user", content: "Write pitch" }],
    });
    expect(res1.provider).toBe("groq");
    expect(geminiCalls).toBe(1);

    // Second call skips backed-off Gemini automatically!
    const res2 = await router.completeText({
      task: "write",
      bypassCache: true,
      messages: [{ role: "user", content: "Write another pitch" }],
    });
    expect(res2.provider).toBe("groq");
    expect(geminiCalls).toBe(1);

    const status = await router.getStatus();
    const geminiStatus = status.providers.find((p) => p.id === "gemini");
    expect(geminiStatus?.quotaExhausted).toBe(true);
    expect(geminiStatus?.resumesAtTime).toMatch(/^\d{2}:\d{2} UTC$/);

    // When all configured providers hit 429, throws LlmQuotaExhaustedError with resumesAtTime
    const exhaustedRouter = new LLMRouter(
      {
        geminiApiKey: "fake-gemini",
        fetchImpl: async () =>
          new Response("429", { status: 429, headers: { "Retry-After": "180" } }),
      },
      { quotaStore: new MemoryQuotaStore() },
    );

    await expect(
      exhaustedRouter.completeText({
        task: "write",
        messages: [{ role: "user", content: "Hello" }],
      }),
    ).rejects.toThrowError(LlmQuotaExhaustedError);
  });

  it("caches prompt+input hash responses and avoids duplicate provider calls", async () => {
    let calls = 0;
    const router = new LLMRouter(
      {
        workersAi: {
          async run() {
            calls++;
            return { response: "Classified as job_alert" };
          },
        },
      },
      { cacheStore: new MemoryCacheStore() },
    );

    const first = await router.completeText({
      task: "classify",
      messages: [{ role: "user", content: "New Software Engineer jobs in Tel Aviv" }],
    });
    const second = await router.completeText({
      task: "classify",
      messages: [{ role: "user", content: "New Software Engineer jobs in Tel Aviv" }],
    });

    expect(calls).toBe(1);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.text).toBe("Classified as job_alert");
  });

  it("auto-repairs malformed JSON responses and escalates when confidence is low", async () => {
    const Schema = z.object({
      score: z.number().min(0).max(100),
      confidence: z.number().min(0).max(1),
    });

    let workersCalls = 0;
    let geminiCalls = 0;

    const router = new LLMRouter({
      workersAi: {
        async run() {
          workersCalls++;
          if (workersCalls === 1) {
            return { response: "not valid json at all!" };
          }
          // Repair attempt succeeds but with low confidence -> triggers escalation to Gemini!
          return { response: JSON.stringify({ score: 65, confidence: 0.45 }) };
        },
      },
      geminiApiKey: "fake-gemini",
      fetchImpl: async () => {
        geminiCalls++;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ score: 88, confidence: 0.92 }) }],
                },
              },
            ],
          }),
          { status: 200 },
        );
      },
    });

    const result = await router.completeJson(Schema, {
      task: "match",
      escalateOnLowConfidence: true,
      messages: [{ role: "user", content: "Match candidate to Senior TypeScript role" }],
    });

    expect(workersCalls).toBe(2); // Initial bad JSON + 1 repair retry
    expect(geminiCalls).toBe(1); // Escalated because Workers AI confidence 0.45 < 0.72
    expect(result.provider).toBe("gemini");
    expect(result.escalated).toBe(true);
    expect(result.data.score).toBe(88);
  });

  it("computes embeddings and cosine similarity cleanly", async () => {
    const router = new LLMRouter({
      workersAi: {
        async run() {
          return { data: [[0.6, 0.8, 0]] };
        },
      },
    });
    const emb = await router.embed({ text: "TypeScript React Cloudflare" });
    expect(emb.provider).toBe("workers_ai");
    expect(cosineSimilarity(emb.vector, [0.6, 0.8, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it("supports a custom OpenAI-compatible AI provider configured via env vars", async () => {
    let seenUrl = "";
    let seenAuth = "";
    const router = new LLMRouter({
      customAiBaseUrl: "https://api.example-ai.test/v1",
      customAiApiKey: "sk-test-key",
      customAiModel: "custom-model-1",
      customAiLabel: "Example Custom AI",
      chains: {
        chat: parseProviderChain("custom,workers_ai,invalid_id"),
      },
      fetchImpl: async (url, init) => {
        seenUrl = String(url);
        const h = init?.headers as Record<string, string>;
        seenAuth = h.Authorization ?? "";
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "OK from custom AI" } }],
          }),
          { status: 200 },
        );
      },
    });

    const status = await router.getStatus();
    const customStatus = status.providers.find((p) => p.id === "custom");
    expect(customStatus?.configured).toBe(true);
    expect(customStatus?.label).toBe("Example Custom AI");
    expect(status.chains.chat).toEqual(["custom", "workers_ai"]);

    const res = await router.completeText({
      task: "chat",
      messages: [{ role: "user", content: "Hello" }],
    });
    expect(res.provider).toBe("custom");
    expect(res.model).toBe("custom-model-1");
    expect(res.text).toBe("OK from custom AI");
    expect(seenUrl).toBe("https://api.example-ai.test/v1/chat/completions");
    expect(seenAuth).toBe("Bearer sk-test-key");
  });
});
