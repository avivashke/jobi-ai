import { redactForLogs } from "@jobi/shared";

export async function recordAudit(
  db: D1Database,
  params: {
    userId: string;
    action: string;
    entityType?: string | null;
    entityId?: string | null;
    summary: string;
  },
): Promise<void> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const safeSummary = redactForLogs(params.summary, 300);

  await db
    .prepare(
      `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      params.userId,
      params.action,
      params.entityType ?? null,
      params.entityId ?? null,
      safeSummary,
      now,
    )
    .run();
}
