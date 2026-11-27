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
  const [kb, docs, logs] = await Promise.all([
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
  ]);

  const exportPayload = {
    exportedAt: new Date().toISOString(),
    app: "Jobi AI",
    schemaVersion: "1.0.0",
    user,
    knowledgeBase: kb,
    documents: docs.results ?? [],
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

  // 2. Delete all D1 records for this user (explicitly across all tables)
  const tables = [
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
  for (const table of tables) {
    await c.env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`)
      .bind(user.id)
      .run();
  }
  await c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id).run();

  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
  return c.json({ deleted: true });
});
