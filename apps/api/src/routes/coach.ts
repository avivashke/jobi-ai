import { Hono, type Context } from "hono";
import {
  AddAchievementToolPayloadSchema,
  buildCoachSystemPrompt,
  AddPreferenceToolPayloadSchema,
  CoachMessageSendSchema,
  CoachSessionCreateSchema,
  CoachStructuredReplySchema,
  CoachToolCallSchema,
  FlagConflictToolPayloadSchema,
  UpdateSkillToolPayloadSchema,
  LlmQuotaExhaustedError,
  normalizeSkillName,
} from "@jobi/shared";
import type {
  CoachMessage,
  CoachMode,
  CoachSession,
  CoachSuggestion,
  CoachToolCall,
  KbFullSnapshot,
  Language,
} from "@jobi/shared";
import type { AppEnv } from "../env.js";
import { recordAudit } from "../lib/audit.js";
import {
  buildLlmRouter,
  getLlmUsageToday,
  recordLlmUsage,
} from "../lib/llm.js";
import { logError } from "../lib/logger.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/security.js";
import { loadFullKbSnapshot } from "./kb.js";

const MODE_TITLES: Record<CoachMode, { he: string; en: string }> = {
  deep_dive_role: { he: "צלילה עמוקה לתפקיד", en: "Deep-dive a role" },
  find_hidden_skills: { he: "איתור כישורים נסתרים", en: "Find hidden skills" },
  interview_prep: { he: "הכנה לראיון", en: "Interview preparation" },
  improve_master_cv: { he: "שיפור קורות החיים", en: "Improve Master CV" },
};

const MODE_HINTS: Record<CoachMode, { he: string; en: string }> = {
  deep_dive_role: {
    he: "ספר לי על התפקיד האחרון שלך ומה בדיוק היית אחראי עליו.",
    en: "Tell me about your most recent role and exactly what you owned.",
  },
  find_hidden_skills: {
    he: "אילו כלים או אחריות ניהולית לא מופיעים עדיין בקורות החיים?",
    en: "Which tools or leadership responsibilities are missing from your CV?",
  },
  interview_prep: {
    he: "הדבק את תיאור המשרה ונתחיל בשאלת ראיון אמיתית.",
    en: "Paste the job posting and we will start with a realistic interview question.",
  },
  improve_master_cv: {
    he: "נתחיל מתפקיד חלש בקורות החיים ונחזק אותו עם מדדים אמיתיים.",
    en: "We will start from your thinnest role and strengthen it with real metrics.",
  },
};

interface CoachSessionRow {
  id: string;
  user_id: string;
  title: string;
  mode: string;
  target_role_id: string | null;
  target_job_text: string | null;
  local_only: number;
  language: string;
  created_at: string;
  updated_at: string;
  message_count?: number;
  pending_count?: number;
}

interface CoachMessageRow {
  id: string;
  user_id: string;
  session_id: string;
  role: string;
  content: string;
  provider: string | null;
  model: string | null;
  pii_redacted_count: number;
  created_at: string;
}

interface CoachSuggestionRow {
  id: string;
  user_id: string;
  session_id: string;
  message_id: string;
  tool_name: string;
  payload_json: string;
  rationale: string;
  status: string;
  applied_entity_id: string | null;
  created_at: string;
  resolved_at: string | null;
}

function mapSession(row: CoachSessionRow): CoachSession {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    mode: (row.mode as CoachMode) ?? "deep_dive_role",
    targetRoleId: row.target_role_id,
    targetJobText: row.target_job_text,
    localOnly: row.local_only === 1,
    language: (row.language === "en" ? "en" : "he") as Language,
    messageCount: Number(row.message_count ?? 0),
    pendingSuggestionsCount: Number(row.pending_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMessage(row: CoachMessageRow, suggestions: CoachSuggestion[]): CoachMessage {
  return {
    id: row.id,
    userId: row.user_id,
    sessionId: row.session_id,
    role:
      row.role === "assistant" ? "assistant" : row.role === "system" ? "system" : "user",
    content: row.content,
    provider: row.provider,
    model: row.model,
    piiRedactedCount: Number(row.pii_redacted_count ?? 0),
    createdAt: row.created_at,
    suggestions: suggestions.filter((s) => s.messageId === row.id),
  };
}

function mapSuggestion(row: CoachSuggestionRow): CoachSuggestion {
  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.payload_json);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    userId: row.user_id,
    sessionId: row.session_id,
    messageId: row.message_id,
    toolName: row.tool_name as CoachSuggestion["toolName"],
    payload,
    rationale: row.rationale,
    status:
      row.status === "accepted"
        ? "accepted"
        : row.status === "dismissed"
          ? "dismissed"
          : "pending",
    appliedEntityId: row.applied_entity_id,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

/** Compact, PII-safe KB context for the coach system prompt (router redacts PII again). */
function buildKbContext(kb: KbFullSnapshot, preferences: Array<{ label: string; value: string }>): string {
  const lines: string[] = [];

  lines.push(`HEADLINE: ${kb.profile.headline || "(empty)"}`);
  if (kb.profile.summary) lines.push(`SUMMARY: ${kb.profile.summary}`);

  lines.push("\nROLES:");
  if (kb.roles.length === 0) lines.push("- (none yet)");
  for (const r of kb.roles) {
    const range = `${r.startDate ?? "?"} → ${r.isCurrent ? "present" : (r.endDate ?? "?")}`;
    lines.push(
      `- id=${r.id} | ${r.title} @ ${r.company} (${range}) | verified=${r.verified}${r.bullets.length ? ` | highlights: ${r.bullets.slice(0, 4).join("; ")}` : ""}`,
    );
  }

  lines.push("\nSTAR ACHIEVEMENTS:");
  if (kb.achievements.length === 0) lines.push("- (none yet)");
  for (const a of kb.achievements) {
    lines.push(
      `- ${a.title} | role=${a.roleId ?? "none"} | S: ${a.situation || "—"} | T: ${a.task || "—"} | A: ${a.action || "—"} | R: ${a.result || "—"} | metrics: ${a.metrics.join(", ") || "none"} | verified=${a.verified}`,
    );
  }

  lines.push("\nSKILLS:");
  lines.push(
    kb.skills.length === 0
      ? "- (none yet)"
      : kb.skills
          .map(
            (s) =>
              `${s.name} (${s.category}, ${s.proficiency}${s.yearsExperience != null ? `, ${s.yearsExperience}y` : ""})`,
          )
          .join("; "),
  );

  lines.push("\nEDUCATION:");
  lines.push(
    kb.education.length === 0
      ? "- (none yet)"
      : kb.education
          .map(
            (e) =>
              `${e.degree} @ ${e.institution}${e.fieldOfStudy ? ` (${e.fieldOfStudy})` : ""} ${e.startDate ?? ""}–${e.endDate ?? ""}`,
          )
          .join("; "),
  );

  lines.push(
    `\nLANGUAGES: ${kb.languages.map((l) => `${l.language} (${l.proficiency})`).join(", ") || "(none yet)"}`,
  );

  if (preferences.length > 0) {
    lines.push("\nSTORED PREFERENCES:");
    for (const p of preferences) lines.push(`- ${p.label}: ${p.value}`);
  }

  // Keep the prompt bounded (Worker CPU + token budget friendly).
  const joined = lines.join("\n");
  return joined.length > 9000 ? `${joined.slice(0, 9000)}\n...[truncated]` : joined;
}

function defaultSessionTitle(mode: CoachMode, language: Language): string {
  const label = MODE_TITLES[mode];
  const date = new Date().toISOString().slice(0, 10);
  return `${language === "he" ? label.he : label.en} · ${date}`;
}

export const coachRoutes = new Hono<AppEnv>();
coachRoutes.use("*", requireAuth);

// ---- Free LLM router status (provider chains, quota cooldowns, today's usage) ----
coachRoutes.get("/status", async (c) => {
  const user = c.get("user")!;
  const router = buildLlmRouter(c.env);
  const [status, usageToday] = await Promise.all([
    router.getStatus(),
    getLlmUsageToday(c.env.DB, user.id),
  ]);
  return c.json({ ...status, usageToday });
});

// ---- Live AI connectivity ping (verifies free Workers AI or configured env providers) ----
coachRoutes.post("/test-ai", async (c) => {
  const user = c.get("user")!;
  const body = (await c.req.json().catch(() => ({}))) as { localOnly?: boolean };
  const router = buildLlmRouter(c.env);
  try {
    const result = await router.completeText({
      task: "classify",
      localOnly: Boolean(body.localOnly),
      bypassCache: true,
      maxTokens: 32,
      temperature: 0,
      messages: [
        {
          role: "system",
          content: "Reply with exactly: OK",
        },
        {
          role: "user",
          content: "Connectivity check",
        },
      ],
    });
    await recordLlmUsage(c.env.DB, user.id, {
      cached: result.cached,
      piiRedactedCount: result.piiRedactedCount,
    });
    return c.json({
      ok: true,
      provider: result.provider,
      model: result.model,
      latencyMs: result.latencyMs,
      replyPreview: result.text.slice(0, 60),
    });
  } catch (err) {
    if (err instanceof LlmQuotaExhaustedError) {
      return c.json(
        {
          ok: false,
          code: err.code,
          error: err.message,
          resumesAt: err.resumesAt,
          resumesAtTime: err.resumesAtTime,
          attemptedProviders: err.attemptedProviders,
        },
        503,
      );
    }
    logError("coach.test_ai_failed", err, { userId: user.id });
    return c.json(
      {
        ok: false,
        code: "AI_TEST_FAILED",
        error: "AI connectivity check failed.",
      },
      502,
    );
  }
});

// ---- Sessions ----
coachRoutes.get("/sessions", async (c) => {
  const user = c.get("user")!;
  const rows = await c.env.DB.prepare(
    `SELECT s.*,
            (SELECT COUNT(*) FROM coach_messages m WHERE m.session_id = s.id) AS message_count,
            (SELECT COUNT(*) FROM coach_suggestions g
               WHERE g.session_id = s.id AND g.status = 'pending') AS pending_count
     FROM coach_sessions s
     WHERE s.user_id = ?
     ORDER BY s.updated_at DESC
     LIMIT 50`,
  )
    .bind(user.id)
    .all<CoachSessionRow>();

  return c.json({ sessions: (rows.results ?? []).map(mapSession) });
});

coachRoutes.post(
  "/sessions",
  rateLimit({ keyPrefix: "coach-session", limit: 20, windowMs: 60_000 }),
  async (c) => {
  const user = c.get("user")!;
  const parsed = CoachSessionCreateSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json(
      { error: "Invalid coach session payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
      400,
    );
  }

  const d = parsed.data;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const title = d.title?.trim() || defaultSessionTitle(d.mode, d.language);

  if (d.targetRoleId) {
    const role = await c.env.DB.prepare(
      "SELECT id FROM kb_roles WHERE id = ? AND user_id = ?",
    )
      .bind(d.targetRoleId, user.id)
      .first<{ id: string }>();
    if (!role) {
      return c.json({ error: "Target role not found", code: "NOT_FOUND" }, 404);
    }
  }

  await c.env.DB.prepare(
    `INSERT INTO coach_sessions
       (id, user_id, title, mode, target_role_id, target_job_text, local_only, language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      user.id,
      title,
      d.mode,
      d.targetRoleId ?? null,
      d.targetJobText ?? null,
      d.localOnly ? 1 : 0,
      d.language,
      now,
      now,
    )
    .run();

  await recordAudit(c.env.DB, {
    userId: user.id,
    action: "coach.session_created",
    entityType: "coach_session",
    entityId: id,
    summary: `Started Career Coach session (${d.mode}, localOnly=${d.localOnly}).`,
  });

  return c.json(
    {
      session: mapSession({
        id,
        user_id: user.id,
        title,
        mode: d.mode,
        target_role_id: d.targetRoleId ?? null,
        target_job_text: d.targetJobText ?? null,
        local_only: d.localOnly ? 1 : 0,
        language: d.language,
        created_at: now,
        updated_at: now,
        message_count: 0,
        pending_count: 0,
      }),
      openingHint: MODE_HINTS[d.mode][d.language],
    },
    201,
  );
});

coachRoutes.get("/sessions/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");

  const sessionRow = await c.env.DB.prepare(
    "SELECT * FROM coach_sessions WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<CoachSessionRow>();
  if (!sessionRow) {
    return c.json({ error: "Coach session not found", code: "NOT_FOUND" }, 404);
  }
  const session = mapSession(sessionRow);

  const [messageRows, suggestionRows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT * FROM coach_messages WHERE session_id = ? AND user_id = ?
       ORDER BY created_at ASC LIMIT 200`,
    )
      .bind(id, user.id)
      .all<CoachMessageRow>(),
    c.env.DB.prepare(
      `SELECT * FROM coach_suggestions WHERE session_id = ? AND user_id = ?
       ORDER BY created_at ASC`,
    )
      .bind(id, user.id)
      .all<CoachSuggestionRow>(),
  ]);

  const suggestions = (suggestionRows.results ?? []).map(mapSuggestion);
  const messages = (messageRows.results ?? []).map((m) => mapMessage(m, suggestions));

  return c.json({
    session: mapSession({
      ...sessionRow,
      message_count: messages.length,
      pending_count: suggestions.filter((s) => s.status === "pending").length,
    }),
    messages,
    suggestions,
    openingHint: MODE_HINTS[session.mode][session.language],
  });
});

coachRoutes.delete("/sessions/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");

  const sessionRow = await c.env.DB.prepare(
    "SELECT id, title FROM coach_sessions WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<{ id: string; title: string }>();
  if (!sessionRow) {
    return c.json({ error: "Coach session not found", code: "NOT_FOUND" }, 404);
  }

  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM coach_suggestions WHERE session_id = ? AND user_id = ?").bind(id, user.id),
    c.env.DB.prepare("DELETE FROM coach_messages WHERE session_id = ? AND user_id = ?").bind(id, user.id),
    c.env.DB.prepare("DELETE FROM coach_sessions WHERE id = ? AND user_id = ?").bind(id, user.id),
  ]);

  await recordAudit(c.env.DB, {
    userId: user.id,
    action: "coach.session_deleted",
    entityType: "coach_session",
    entityId: id,
    summary: "Deleted a Career Coach session and its messages.",
  });

  return c.json({ ok: true });
});

// ---- Chat turn ----
coachRoutes.post(
  "/sessions/:id/messages",
  rateLimit({ keyPrefix: "coach-msg", limit: 30, windowMs: 60_000 }),
  async (c) => {
  const user = c.get("user")!;
  const sessionId = c.req.param("id");

  const parsed = CoachMessageSendSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "Invalid coach message", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
      400,
    );
  }

  const sessionRow = await c.env.DB.prepare(
    "SELECT * FROM coach_sessions WHERE id = ? AND user_id = ?",
  )
    .bind(sessionId, user.id)
    .first<CoachSessionRow>();
  if (!sessionRow) {
    return c.json({ error: "Coach session not found", code: "NOT_FOUND" }, 404);
  }
  const session = mapSession(sessionRow);
  const localOnly = parsed.data.localOnly ?? session.localOnly;

  const now = new Date().toISOString();
  const userMessageId = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO coach_messages (id, user_id, session_id, role, content, provider, model, pii_redacted_count, created_at)
     VALUES (?, ?, ?, 'user', ?, NULL, NULL, 0, ?)`,
  )
    .bind(userMessageId, user.id, sessionId, parsed.data.content, now)
    .run();

  const [kb, prefRows, historyRows] = await Promise.all([
    loadFullKbSnapshot(c.env, user.id),
    c.env.DB.prepare(
      "SELECT label, value FROM kb_preferences WHERE user_id = ? ORDER BY updated_at DESC LIMIT 25",
    )
      .bind(user.id)
      .all<{ label: string; value: string }>(),
    c.env.DB.prepare(
      `SELECT role, content FROM coach_messages
       WHERE session_id = ? AND user_id = ?
       ORDER BY created_at DESC LIMIT 12`,
    )
      .bind(sessionId, user.id)
      .all<{ role: string; content: string }>(),
  ]);

  let targetRoleContext: string | null = null;
  if (session.targetRoleId) {
    const role = kb.roles.find((r) => r.id === session.targetRoleId);
    if (role) {
      targetRoleContext = `${role.title} @ ${role.company} (${role.startDate ?? "?"} → ${role.isCurrent ? "present" : (role.endDate ?? "?")})
${role.bullets.map((b) => `- ${b}`).join("\n")}`;
    }
  }

  const systemPrompt = buildCoachSystemPromptSafely({
    mode: session.mode,
    language: session.language,
    kbContext: buildKbContext(kb, prefRows.results ?? []),
    targetRoleContext,
    targetJobText: session.targetJobText,
  });

  const history = (historyRows.results ?? []).reverse().map((m) => ({
    role: (m.role === "assistant" ? "assistant" : "user") as "assistant" | "user",
    content: m.content,
  }));

  const router = buildLlmRouter(c.env);

  try {
    const result = await router.completeJson(CoachStructuredReplySchema, {
      task: "chat",
      localOnly,
      messages: [
        { role: "system", content: systemPrompt.system },
        ...history,
      ],
      promptVersion: systemPrompt.version,
      temperature: 0.6,
      maxTokens: 1400,
      escalateOnLowConfidence: true,
    });

    const assistantMessageId = crypto.randomUUID();
    const assistantNow = new Date().toISOString();

    await c.env.DB.prepare(
      `INSERT INTO coach_messages
         (id, user_id, session_id, role, content, provider, model, pii_redacted_count, created_at)
       VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?)`,
    )
      .bind(
        assistantMessageId,
        user.id,
        sessionId,
        result.data.reply,
        result.provider,
        result.model,
        result.piiRedactedCount,
        assistantNow,
      )
      .run();

    const createdSuggestions: CoachSuggestion[] = [];
    for (const suggestion of (result.data.suggestions ?? []).slice(0, 5)) {
      const suggestionId = crypto.randomUUID();
      await c.env.DB.prepare(
        `INSERT INTO coach_suggestions
           (id, user_id, session_id, message_id, tool_name, payload_json, rationale, status, applied_entity_id, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, NULL)`,
      )
        .bind(
          suggestionId,
          user.id,
          sessionId,
          assistantMessageId,
          suggestion.toolName,
          JSON.stringify(suggestion.payload),
          suggestion.rationale,
          assistantNow,
        )
        .run();
      createdSuggestions.push({
        id: suggestionId,
        userId: user.id,
        sessionId,
        messageId: assistantMessageId,
        toolName: suggestion.toolName,
        payload: suggestion.payload as Record<string, unknown>,
        rationale: suggestion.rationale,
        status: "pending",
        appliedEntityId: null,
        createdAt: assistantNow,
        resolvedAt: null,
      });
    }

    await c.env.DB.prepare(
      "UPDATE coach_sessions SET updated_at = ?, local_only = ? WHERE id = ? AND user_id = ?",
    )
      .bind(assistantNow, localOnly ? 1 : 0, sessionId, user.id)
      .run();

    await recordLlmUsage(c.env.DB, user.id, {
      cached: result.cached,
      piiRedactedCount: result.piiRedactedCount,
    });

    await recordAudit(c.env.DB, {
      userId: user.id,
      action: "coach.message_sent",
      entityType: "coach_session",
      entityId: sessionId,
      summary: `Coach reply from ${result.provider} (${result.model}), piiRedacted=${result.piiRedactedCount}, suggestions=${createdSuggestions.length}.`,
    });

    return c.json({
      userMessage: {
        id: userMessageId,
        userId: user.id,
        sessionId,
        role: "user" as const,
        content: parsed.data.content,
        provider: null,
        model: null,
        piiRedactedCount: 0,
        createdAt: now,
        suggestions: [],
      },
      assistantMessage: {
        id: assistantMessageId,
        userId: user.id,
        sessionId,
        role: "assistant" as const,
        content: result.data.reply,
        provider: result.provider,
        model: result.model,
        piiRedactedCount: result.piiRedactedCount,
        createdAt: assistantNow,
        suggestions: createdSuggestions,
      },
      followUpQuestions: result.data.followUpQuestions ?? [],
      meta: {
        provider: result.provider,
        model: result.model,
        cached: result.cached,
        escalated: result.escalated,
        repaired: result.repaired,
        latencyMs: result.latencyMs,
        piiRedactedCount: result.piiRedactedCount,
        localOnly,
      },
    });
  } catch (err) {
    // Keep the user's message (they can retry) but explain the failure honestly.
    if (err instanceof LlmQuotaExhaustedError) {
      // `resumesAtTime` is only set when providers reported a real quota reset;
      // otherwise every provider was simply unreachable/misconfigured.
      const quotaExhausted = Boolean(err.resumesAtTime);
      return c.json(
        {
          error: err.message,
          code: quotaExhausted ? err.code : "LLM_UNAVAILABLE",
          resumesAt: err.resumesAt,
          resumesAtTime: err.resumesAtTime,
          attemptedProviders: err.attemptedProviders,
        },
        quotaExhausted ? 429 : 503,
      );
    }
    logError("coach.completion_failed", err, { sessionId });
    return c.json(
      {
        error:
          "The Career Coach could not reach a free LLM provider. Try again, or enable local-only mode with Ollama / Workers AI.",
        code: "LLM_UNAVAILABLE",
      },
      503,
    );
  }
});

// ---- One-tap KB suggestions ----
async function resolveSuggestion(
  c: Context<AppEnv>,
  status: "accepted" | "dismissed",
) {
  const user = c.get("user")!;
  const id = c.req.param("id");

  const row = await c.env.DB.prepare(
    "SELECT * FROM coach_suggestions WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<CoachSuggestionRow>();
  if (!row) {
    return c.json({ error: "Suggestion not found", code: "NOT_FOUND" }, 404);
  }
  if (row.status !== "pending") {
    return c.json({ error: "Suggestion already resolved", code: "ALREADY_RESOLVED" }, 409);
  }

  const now = new Date().toISOString();

  if (status === "dismissed") {
    await c.env.DB.prepare(
      "UPDATE coach_suggestions SET status = 'dismissed', resolved_at = ? WHERE id = ? AND user_id = ?",
    )
      .bind(now, id, user.id)
      .run();
    return c.json({ ok: true, status: "dismissed", appliedEntityId: null });
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(row.payload_json);
  } catch {
    return c.json({ error: "Stored suggestion payload is corrupted", code: "INVALID_PAYLOAD" }, 422);
  }

  const parsedCall = CoachToolCallSchema.safeParse({
    toolName: row.tool_name,
    rationale: row.rationale,
    payload: parsedPayload,
  });
  if (!parsedCall.success) {
    return c.json(
      {
        error: "Suggestion payload no longer matches the schema",
        code: "VALIDATION_ERROR",
        details: parsedCall.error.flatten(),
      },
      422,
    );
  }

  const call: CoachToolCall = parsedCall.data;
  let appliedEntityId: string | null = null;

  switch (call.toolName) {
    case "add_achievement": {
      const d = AddAchievementToolPayloadSchema.parse(call.payload);
      appliedEntityId = crypto.randomUUID();

      let roleId: string | null = null;
      if (d.roleId) {
        const role = await c.env.DB.prepare(
          "SELECT id FROM kb_roles WHERE id = ? AND user_id = ?",
        )
          .bind(d.roleId, user.id)
          .first<{ id: string }>();
        roleId = role?.id ?? null;
      }

      await c.env.DB.prepare(
        `INSERT INTO kb_achievements
           (id, user_id, role_id, title, situation, task, action, result, metrics_json, skills_json,
            source_document_id, source_excerpt, confidence, verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0.9, 0, ?, ?)`,
      )
        .bind(
          appliedEntityId,
          user.id,
          roleId,
          d.title,
          d.situation,
          d.task,
          d.action,
          d.result,
          JSON.stringify(d.metrics),
          JSON.stringify(d.skills),
          "Career Coach conversation (pending verification)",
          now,
          now,
        )
        .run();
      break;
    }

    case "update_skill": {
      const d = UpdateSkillToolPayloadSchema.parse(call.payload);
      const existing = await c.env.DB.prepare(
        "SELECT id FROM kb_skills WHERE user_id = ? AND normalized_name = ?",
      )
        .bind(user.id, normalizeSkillName(d.name))
        .first<{ id: string }>();

      appliedEntityId = existing?.id ?? crypto.randomUUID();
      await c.env.DB.prepare(
        `INSERT INTO kb_skills
           (id, user_id, name, normalized_name, category, proficiency, years_experience,
            source_document_id, confidence, verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0.9, 0, ?, ?)
         ON CONFLICT(user_id, normalized_name) DO UPDATE SET
           name = excluded.name,
           category = excluded.category,
           proficiency = excluded.proficiency,
           years_experience = excluded.years_experience,
           updated_at = excluded.updated_at`,
      )
        .bind(
          appliedEntityId,
          user.id,
          d.name,
          normalizeSkillName(d.name),
          d.category,
          d.proficiency,
          d.yearsExperience ?? null,
          now,
          now,
        )
        .run();
      break;
    }

    case "flag_conflict": {
      const d = FlagConflictToolPayloadSchema.parse(call.payload);
      appliedEntityId = crypto.randomUUID();
      await c.env.DB.prepare(
        `INSERT INTO kb_conflicts
           (id, user_id, entity_type, entity_id, entity_label, field_name,
            existing_value, incoming_value, existing_source_doc_id, incoming_source_doc_id,
            status, resolved_value, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'open', NULL, ?, NULL)`,
      )
        .bind(
          appliedEntityId,
          user.id,
          d.entityType,
          d.entityId,
          d.entityLabel,
          d.fieldName,
          d.existingValue ?? null,
          d.incomingValue,
          now,
        )
        .run();
      break;
    }

    case "add_preference": {
      const d = AddPreferenceToolPayloadSchema.parse(call.payload);
      const existing = await c.env.DB.prepare(
        "SELECT id FROM kb_preferences WHERE user_id = ? AND pref_key = ?",
      )
        .bind(user.id, d.prefKey)
        .first<{ id: string }>();

      appliedEntityId = existing?.id ?? crypto.randomUUID();
      await c.env.DB.prepare(
        `INSERT INTO kb_preferences
           (id, user_id, pref_key, label, value, category, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'coach', ?, ?)
         ON CONFLICT(user_id, pref_key) DO UPDATE SET
           label = excluded.label,
           value = excluded.value,
           category = excluded.category,
           source = excluded.source,
           updated_at = excluded.updated_at`,
      )
        .bind(
          appliedEntityId,
          user.id,
          d.prefKey,
          d.label,
          d.value,
          d.category,
          now,
          now,
        )
        .run();
      break;
    }
  }

  await c.env.DB.prepare(
    "UPDATE coach_suggestions SET status = 'accepted', applied_entity_id = ?, resolved_at = ? WHERE id = ? AND user_id = ?",
  )
    .bind(appliedEntityId, now, id, user.id)
    .run();

  await recordAudit(c.env.DB, {
    userId: user.id,
    action: `coach.suggestion_${call.toolName}_applied`,
    entityType: "coach_suggestion",
    entityId: id,
    summary: `Applied Career Coach ${call.toolName} suggestion to the Career Knowledge Base.`,
  });

  return c.json({ ok: true, status: "accepted", appliedEntityId });
}

coachRoutes.post("/suggestions/:id/accept", async (c) => resolveSuggestion(c, "accepted"));
coachRoutes.post("/suggestions/:id/dismiss", async (c) => resolveSuggestion(c, "dismissed"));

function buildCoachSystemPromptSafely(params: Parameters<typeof buildCoachSystemPrompt>[0]) {
  return buildCoachSystemPrompt(params);
}
