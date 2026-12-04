import { Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import { z } from "zod";
import type { AppEnv } from "../env.js";
import { deleteOriginalFile } from "../lib/storage.js";
import { SESSION_COOKIE_NAME, requireAuth } from "../middleware/auth.js";
import { loadFullKbSnapshot } from "./kb.js";

const DeleteAccountSchema = z.object({
  confirm: z.literal("DELETE_ALL_MY_DATA"),
});

export const accountRoutes = new Hono<AppEnv>();
accountRoutes.use("*", requireAuth);

accountRoutes.get("/audit-logs", async (c) => {
  const user = c.get("user")!;
  const rows = await c.env.DB.prepare(
    `SELECT id, user_id, action, entity_type, entity_id, summary, created_at
     FROM audit_logs
     WHERE user_id = ?
     ORDER BY created_at DESC
     LIMIT 100`,
  )
    .bind(user.id)
    .all<{
      id: string;
      user_id: string;
      action: string;
      entity_type: string | null;
      entity_id: string | null;
      summary: string;
      created_at: string;
    }>();

  return c.json({
    logs: (rows.results ?? []).map((r) => ({
      id: r.id,
      userId: r.user_id,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      summary: r.summary,
      createdAt: r.created_at,
    })),
  });
});

accountRoutes.get("/export", async (c) => {
  const user = c.get("user")!;
  const safeAll = async (sql: string, param: string) => {
    try {
      const r = await c.env.DB.prepare(sql).bind(param).all();
      return r.results ?? [];
    } catch {
      return [];
    }
  };
  const [kb, docs, logs, coachSessions, coachMessages, coachSuggestions, kbPreferences, llmUsage] =
    await Promise.all([
      loadFullKbSnapshot(c.env, user.id),
      c.env.DB.prepare(
        `SELECT id, doc_type, title, original_filename, mime_type, size_bytes, sha256,
                storage_mode, external_url, version_label, target_role, language,
                is_master, local_only_processing, attach_enabled, relevance_tags_json,
                parse_status, extracted_text, created_at, updated_at
         FROM documents WHERE user_id = ? ORDER BY created_at DESC`,
      )
        .bind(user.id)
        .all(),
      c.env.DB.prepare(
        `SELECT id, action, entity_type, entity_id, summary, created_at
         FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`,
      )
        .bind(user.id)
        .all(),
      safeAll(
        "SELECT id, title, mode, target_role_id, target_job_text, local_only, language, created_at, updated_at FROM coach_sessions WHERE user_id = ? ORDER BY created_at DESC",
        user.id,
      ),
      safeAll(
        "SELECT id, session_id, role, content, provider, model, pii_redacted_count, created_at FROM coach_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 1000",
        user.id,
      ),
      safeAll(
        "SELECT id, session_id, tool_name, rationale, status, created_at, resolved_at FROM coach_suggestions WHERE user_id = ? ORDER BY created_at DESC LIMIT 500",
        user.id,
      ),
      safeAll(
        "SELECT id, pref_key, label, value, category, updated_at FROM kb_preferences WHERE user_id = ?",
        user.id,
      ),
      safeAll(
        "SELECT day, calls, cached_hits, pii_redacted FROM llm_usage_daily WHERE user_id = ? ORDER BY day DESC LIMIT 90",
        user.id,
      ),
    ]);

  const exportPayload = {
    exportedAt: new Date().toISOString(),
    app: "Jobi AI",
    controller: "אביב אשכנזי (Aviv Ashkenazi · avivashke95@gmail.com)",
    schemaVersion: "1.1.0",
    user,
    knowledgeBase: kb,
    documents: docs.results ?? [],
    coachSessions,
    coachMessages,
    coachSuggestions,
    kbPreferences,
    llmUsage,
    auditLogs: logs.results ?? [],
  };

  c.header("Content-Disposition", 'attachment; filename="jobi-ai-export.json"');
  return c.json(exportPayload);
});

accountRoutes.delete("/data", async (c) => {
  const user = c.get("user")!;
  const parsed = DeleteAccountSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      {
        error: 'Confirmation required: send { "confirm": "DELETE_ALL_MY_DATA" }',
        code: "CONFIRMATION_REQUIRED",
      },
      400,
    );
  }

  // 1. Delete all R2 objects owned by this user
  const docs = await c.env.DB.prepare(
    "SELECT storage_mode, r2_key FROM documents WHERE user_id = ?",
  )
    .bind(user.id)
    .all<{ storage_mode: string; r2_key: string | null }>();

  for (const doc of docs.results ?? []) {
    await deleteOriginalFile(c.env, {
      storageMode: doc.storage_mode,
      r2Key: doc.r2_key,
    });
  }

  // 2. Delete all D1 records for this user across all Phase 1–3 tables
  const coreTables = [
    "audit_logs",
    "kb_conflicts",
    "kb_form_answers",
    "kb_languages",
    "kb_education",
    "kb_skills",
    "kb_achievements",
    "kb_roles",
    "kb_profiles",
    "documents",
    "auth_sessions",
    "auth_magic_links",
  ];
  for (const table of coreTables) {
    await c.env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`)
      .bind(user.id)
      .run();
  }
  const optionalTables = [
    "coach_suggestions",
    "coach_messages",
    "coach_sessions",
    "kb_preferences",
    "llm_usage_daily",
    "auth_email_tokens",
  ];
  for (const table of optionalTables) {
    try {
      await c.env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`)
        .bind(user.id)
        .run();
    } catch {
      // Table may not exist in older minimal test schemas
    }
  }
  try {
    await c.env.DB.prepare("DELETE FROM email_outbox WHERE LOWER(to_email) = LOWER(?)")
      .bind(user.email)
      .run();
  } catch {}
  await c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id).run();

  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
  return c.json({ deleted: true });
});
