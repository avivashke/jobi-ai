import type { ZodType } from "zod";
import { buildCoverLetterPrompt, buildExtractPrompt, buildMatchPrompt } from "../src/prompts/registry.js";
import {
  LlmCoverLetterEvalSchema,
  LlmExtractEvalSchema,
  LlmMatchEvalSchema,
} from "../src/schemas/llm.js";
import { GOLDEN_CASES, type GoldenCase } from "./golden-cases.js";

export interface GoldenRunInput {
  schema: ZodType<unknown>;
  system: string;
  user: string;
  task: "extract" | "match" | "write";
  promptVersion: string;
  caseId: string;
  language: "he" | "en";
}

export interface GoldenRunOutput {
  data: unknown;
  provider: string;
  model: string;
}

export interface GoldenCaseResult {
  id: string;
  guard: string;
  passed: boolean;
  failures: string[];
  provider: string;
  model: string;
  latencyMs: number;
}

export interface GoldenEvalReport {
  results: GoldenCaseResult[];
  passed: number;
  total: number;
  /** 0..1 share of passing cases. */
  score: number;
}

const HEBREW_RE = /[\u0590-\u05FF]/g;
const LATIN_RE = /[A-Za-z]/g;

function looksHebrew(text: string): boolean {
  const he = text.match(HEBREW_RE)?.length ?? 0;
  const latin = text.match(LATIN_RE)?.length ?? 0;
  return he > 0 && he >= latin * 0.5;
}

/** Builds the versioned prompt for a case using the shared prompt registry. */
export function buildCasePrompt(goldenCase: GoldenCase): {
  schema: ZodType<unknown>;
  system: string;
  user: string;
  task: "extract" | "match" | "write";
  promptVersion: string;
} {
  switch (goldenCase.task) {
    case "extract": {
      const prompt = buildExtractPrompt(goldenCase.cvText ?? "");
      return {
        schema: LlmExtractEvalSchema,
        system: prompt.system,
        user: prompt.user,
        task: "extract",
        promptVersion: prompt.version,
      };
    }
    case "match": {
      const prompt = buildMatchPrompt({
        kbSummary: goldenCase.kbSummary ?? "",
        jobPosting: goldenCase.jobPosting ?? "",
        dealbreakers: goldenCase.dealbreakers,
      });
      return {
        schema: LlmMatchEvalSchema,
        system: prompt.system,
        user: prompt.user,
        task: "match",
        promptVersion: prompt.version,
      };
    }
    case "cover_letter": {
      const prompt = buildCoverLetterPrompt({
        kbSummary: goldenCase.kbSummary ?? "",
        jobPosting: goldenCase.jobPosting ?? "",
        language: goldenCase.language,
      });
      return {
        schema: LlmCoverLetterEvalSchema,
        system: prompt.system,
        user: prompt.user,
        task: "write",
        promptVersion: prompt.version,
      };
    }
  }
}

function scoreValue(data: unknown): number | null {
  if (!data || typeof data !== "object") return null;
  const score = (data as Record<string, unknown>).score;
  return typeof score === "number" ? score : null;
}

/** Pure invariant checks so the harness itself is deterministic and testable. */
export function checkGoldenOutput(
  goldenCase: GoldenCase,
  data: unknown,
): string[] {
  const failures: string[] = [];
  const haystack = JSON.stringify(data ?? {}).toLowerCase();

  for (const expected of goldenCase.mustInclude) {
    if (!haystack.includes(expected.toLowerCase())) {
      failures.push(`missing expected fact: "${expected}"`);
    }
  }

  for (const forbidden of goldenCase.mustNotInclude) {
    if (haystack.includes(forbidden.toLowerCase())) {
      failures.push(`fabricated/forbidden content: "${forbidden}"`);
    }
  }

  if (goldenCase.expectHebrew) {
    const body =
      data && typeof data === "object"
        ? String((data as Record<string, unknown>).body ?? "")
        : "";
    if (!looksHebrew(body)) {
      failures.push("expected a Hebrew cover-letter body");
    }
  }

  if (goldenCase.scoreBetween) {
    const [min, max] = goldenCase.scoreBetween;
    const score = scoreValue(data);
    if (score === null) {
      failures.push("missing numeric match score");
    } else if (score < min || score > max) {
      failures.push(`dishonest match score ${score} (expected ${min}-${max})`);
    }
  }

  return failures;
}

/**
 * Runs the golden Hebrew/English eval set against any completion function.
 * The caller supplies the model (real router, or a deterministic fake in tests).
 */
export async function runGoldenEval(params: {
  run: (input: GoldenRunInput) => Promise<GoldenRunOutput>;
  cases?: GoldenCase[];
}): Promise<GoldenEvalReport> {
  const cases = params.cases ?? GOLDEN_CASES;
  const results: GoldenCaseResult[] = [];

  for (const goldenCase of cases) {
    const prompt = buildCasePrompt(goldenCase);
    const startMs = Date.now();
    let failures: string[] = [];
    let provider = "unknown";
    let model = "unknown";

    try {
      const out = await params.run({
        schema: prompt.schema,
        system: prompt.system,
        user: prompt.user,
        task: prompt.task,
        promptVersion: prompt.promptVersion,
        caseId: goldenCase.id,
        language: goldenCase.language,
      });
      provider = out.provider;
      model = out.model;
      failures = checkGoldenOutput(goldenCase, out.data);
    } catch (err) {
      failures = [`provider error: ${err instanceof Error ? err.message : String(err)}`];
    }

    results.push({
      id: goldenCase.id,
      guard: goldenCase.guard,
      passed: failures.length === 0,
      failures,
      provider,
      model,
      latencyMs: Date.now() - startMs,
    });
  }

  const passed = results.filter((r) => r.passed).length;
  return {
    results,
    passed,
    total: results.length,
    score: results.length === 0 ? 0 : passed / results.length,
  };
}

/** Human-readable report for CLI / CI output. */
export function formatGoldenReport(report: GoldenEvalReport): string {
  const lines = [
    `Golden eval: ${report.passed}/${report.total} passed (${Math.round(report.score * 100)}%)`,
    "",
  ];
  for (const r of report.results) {
    lines.push(`${r.passed ? "PASS" : "FAIL"}  ${r.id}  [${r.provider}/${r.model}] ${r.latencyMs}ms`);
    for (const f of r.failures) lines.push(`      - ${f}`);
  }
  return lines.join("\n");
}
