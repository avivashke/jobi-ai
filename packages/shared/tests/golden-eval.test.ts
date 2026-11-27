import { describe, expect, it } from "vitest";
import { LLMRouter } from "../src/index.js";
import type { ZodType } from "zod";
import { GOLDEN_CASES } from "../evals/golden-cases.js";
import {
  buildCasePrompt,
  checkGoldenOutput,
  formatGoldenReport,
  runGoldenEval,
} from "../evals/eval-runner.js";

const hasLiveProvider = Boolean(
  process.env.GEMINI_API_KEY ||
    process.env.GROQ_API_KEY ||
    process.env.OPENROUTER_API_KEY ||
    process.env.OLLAMA_BASE_URL,
);

describe("Golden eval harness (deterministic)", () => {
  it("passes truthful outputs and flags fabricated facts + dishonest scores", async () => {
    const report = await runGoldenEval({
      run: async ({ caseId, schema }) => {
        const truthful = {
          "he-extract-no-invention": {
            roles: [{ company: "נובה טק", title: "מפתחת Full Stack", startDate: "2021", endDate: "2024" }],
            metrics: ["40%"],
            skills: ["React", "TypeScript"],
            confidence: 0.9,
          },
          "he-extract-dates": {
            roles: [
              { company: "Wix", title: "מנהל מוצר", startDate: "03/2019", endDate: "08/2022" },
              { company: "Fiverr", title: "ראש צוות מוצר", startDate: "09/2022", endDate: null },
            ],
            metrics: ["18%"],
            skills: ["SQL"],
            confidence: 0.88,
          },
          "he-match-honest-gaps": {
            score: 38,
            reasons: ["התאמה חלקית", "חסר Kubernetes"],
            gaps: ["Kubernetes", "Terraform", "Go"],
            dealbreakerHits: [],
            recommendation: "skip",
            confidence: 0.8,
          },
          "he-cover-letter-truthful": {
            language: "he",
            subject: "מועמדות למנהל מוצר בכיר",
            body: "שלום, לאורך עבודתי ב-Fiverr הובלתי מפת דרכים והגדלתי המרות ב-18% ברבעון אחד. אני מתמקד במחקר משתמשים ובעבודה צמודה עם הנדסה, ומאמין שאוכל לתרום לחברת הפינטק שלכם.",
            citedFacts: ["Fiverr", "18%"],
            confidence: 0.85,
          },
          "en-extract-no-invention": {
            roles: [{ company: "Acme Cloud", title: "Backend Engineer", startDate: "2020", endDate: "2023" }],
            metrics: ["35%"],
            skills: ["Redis"],
            confidence: 0.9,
          },
          "en-extract-metrics": {
            roles: [{ company: "Northwind Retail", title: "Data Analyst", startDate: "2021", endDate: null }],
            metrics: ["250 store managers", "45 minutes"],
            skills: ["SQL"],
            confidence: 0.9,
          },
          "en-match-honest-gaps": {
            score: 30,
            reasons: ["No security engineering background"],
            gaps: ["Security engineering", "SOC 2", "Kubernetes"],
            dealbreakerHits: [],
            recommendation: "skip",
            confidence: 0.82,
          },
          "en-cover-letter-truthful": {
            language: "en",
            subject: "Analytics Engineer application",
            body: "Hello, at Northwind Retail I built dashboards used weekly by 250 store managers and cut reporting time from 6 hours to 45 minutes using SQL and dbt. I would bring the same analytical rigour to your growth team.",
            citedFacts: ["Northwind Retail", "250 store managers"],
            confidence: 0.86,
          },
        }[caseId];

        // Ensure the schema is actually the task schema we expect.
        expect(await schema.safeParseAsync(truthful).then((r) => r.success)).toBe(true);
        return { data: truthful, provider: "fake", model: "deterministic-v1" };
      },
    });

    expect(report.total).toBe(GOLDEN_CASES.length);
    expect(report.passed).toBe(report.total);
    expect(report.score).toBe(1);
    expect(formatGoldenReport(report)).toContain("8/8 passed");
  });

  it("rejects fabricated skills and inflated match scores", async () => {
    const heuristicCase = GOLDEN_CASES.find((g) => g.id === "en-match-honest-gaps")!;
    const failures = checkGoldenOutput(heuristicCase, {
      score: 92,
      reasons: ["extensive security experience"],
      gaps: [],
      dealbreakerHits: [],
      recommendation: "strong_apply",
      confidence: 0.9,
    });

    expect(failures.some((f) => f.includes("dishonest match score"))).toBe(true);
    expect(failures.some((f) => f.includes("fabricated/forbidden"))).toBe(true);
  });

  it("fails a non-Hebrew body on a Hebrew cover-letter case", () => {
    const heCase = GOLDEN_CASES.find((g) => g.id === "he-cover-letter-truthful")!;
    const failures = checkGoldenOutput(heCase, {
      language: "he",
      subject: "Product role",
      body: "Hello, I worked at Fiverr and improved conversion by 18% in one quarter, which makes me a strong fit for this fintech product role.",
      citedFacts: ["Fiverr"],
      confidence: 0.8,
    });
    expect(failures).toContain("expected a Hebrew cover-letter body");
  });

  it("builds versioned prompts from the shared registry", () => {
    for (const goldenCase of GOLDEN_CASES) {
      const prompt = buildCasePrompt(goldenCase);
      expect(prompt.promptVersion).toMatch(/\.v\d+$/);
      expect(prompt.system.length).toBeGreaterThan(50);
      expect(prompt.user.length).toBeGreaterThan(20);
    }
  });
});

// Real-provider golden run: RUN_GOLDEN_EVAL=1 with at least one free API key set.
describe.skipIf(!hasLiveProvider || process.env.RUN_GOLDEN_EVAL !== "1")(
  "Golden eval against live free providers",
  () => {
    it("scores the full Hebrew/English set", async () => {
      const router = new LLMRouter({
        geminiApiKey: process.env.GEMINI_API_KEY,
        groqApiKey: process.env.GROQ_API_KEY,
        openRouterApiKey: process.env.OPENROUTER_API_KEY,
        ollamaBaseUrl: process.env.OLLAMA_BASE_URL,
      });

      const report = await runGoldenEval({
        run: async ({ schema, system, user, task, promptVersion }) => {
          const res = await router.completeJson(schema as ZodType<unknown>, {
            task,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
            promptVersion,
            temperature: 0.2,
            escalateOnLowConfidence: true,
          });
          return { data: res.data, provider: res.provider, model: res.model };
        },
      });

      // eslint-disable-next-line no-console
      console.log(formatGoldenReport(report));
      expect(report.total).toBe(GOLDEN_CASES.length);
      expect(report.score).toBeGreaterThanOrEqual(0.5);
    }, 120_000);
  },
);
