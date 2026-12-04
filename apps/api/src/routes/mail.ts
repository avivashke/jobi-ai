import { Hono } from "hono";
import {
  MAIL_BRIDGE_CLIENT_HEADER,
  MAIL_BRIDGE_KEY_HEADER,
  MailAckSchema,
  sha256Hex,
} from "@jobi/shared";
import type { MailOutboxMessage } from "@jobi/shared";
import type { AppBindings, AppEnv } from "../env.js";
import { logError } from "../lib/logger.js";
import { constantTimeEqual, rateLimit } from "../middleware/security.js";

const CLAIM_LIMIT = 10;
/** An unacknowledged claim is re-offered after this long, so a crashed run loses nothing. */
const CLAIM_LEASE_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;

interface OutboxRow {
  id: string;
  kind: string;
  to_email: string;
  to_name: string | null;
  subject: string;
  body_text: string;
  body_html: string;
  attempts: number;
  created_at: string;
}

async function isBridgeAuthorized(env: AppBindings, provided: string): Promise<boolean> {
  const expected = env.MAIL_BRIDGE_SECRET ?? "";
  if (expected.length < 16) return false;
  return constantTimeEqual(await sha256Hex(provided), await sha256Hex(expected));
}

/**
 * Mail bridge endpoints (server-to-server, no session cookie).
 * `apps/mail-script` (Google Apps Script + Gmail) polls `/outbox`, sends the messages
 * through the owner's Gmail account, then reports back to `/outbox/ack`.
 */
export const mailRoutes = new Hono<AppEnv>();

mailRoutes.post(
  "/outbox",
  rateLimit({ keyPrefix: "mail-outbox", limit: 120, windowMs: 60_000 }),
  async (c) => {
    const key = c.req.header(MAIL_BRIDGE_KEY_HEADER) ?? "";
    if (!(await isBridgeAuthorized(c.env, key))) {
      return c.json({ error: "Unauthorized", code: "MAIL_BRIDGE_UNAUTHORIZED" }, 401);
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const leaseCutoff = new Date(now - CLAIM_LEASE_MS).toISOString();
    const client = (c.req.header(MAIL_BRIDGE_CLIENT_HEADER) ?? "mail-bridge").slice(0, 64);

    const pending = await c.env.DB.prepare(
      `SELECT id, kind, to_email, to_name, subject, body_text, body_html, attempts, created_at
         FROM email_outbox
        WHERE status = 'pending' OR (status = 'claimed' AND claimed_at < ?)
        ORDER BY created_at ASC
        LIMIT ?`,
    )
      .bind(leaseCutoff, CLAIM_LIMIT)
      .all<OutboxRow>();

    const messages: MailOutboxMessage[] = [];
    for (const row of pending.results ?? []) {
      const claim = await c.env.DB.prepare(
        `UPDATE email_outbox
            SET status = 'claimed', claimed_at = ?, claimed_by = ?, attempts = attempts + 1, updated_at = ?
          WHERE id = ? AND (status = 'pending' OR (status = 'claimed' AND claimed_at < ?))`,
      )
        .bind(nowIso, client, nowIso, row.id, leaseCutoff)
        .run();
      if ((claim.meta?.changes ?? 0) === 0) continue;

      messages.push({
        id: row.id,
        kind: row.kind,
        toEmail: row.to_email,
        toName: row.to_name,
        subject: row.subject,
        text: row.body_text,
        html: row.body_html,
        attempts: row.attempts + 1,
        createdAt: row.created_at,
      });
    }

    const remaining = await c.env.DB.prepare(
      "SELECT COUNT(*) AS pending FROM email_outbox WHERE status = 'pending'",
    ).first<{ pending: number }>();

    return c.json({ messages, remaining: remaining?.pending ?? 0 });
  },
);

mailRoutes.post(
  "/outbox/ack",
  rateLimit({ keyPrefix: "mail-outbox-ack", limit: 120, windowMs: 60_000 }),
  async (c) => {
    const key = c.req.header(MAIL_BRIDGE_KEY_HEADER) ?? "";
    if (!(await isBridgeAuthorized(c.env, key))) {
      return c.json({ error: "Unauthorized", code: "MAIL_BRIDGE_UNAUTHORIZED" }, 401);
    }

    const parsed = MailAckSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { error: "Invalid acknowledgement payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
        400,
      );
    }

    let updated = 0;
    for (const result of parsed.data.results) {
      const nowIso = new Date().toISOString();
      if (result.ok) {
        const res = await c.env.DB.prepare(
          `UPDATE email_outbox
              SET status = 'sent', sent_at = ?, provider_message_id = ?, last_error = NULL, updated_at = ?
            WHERE id = ?`,
        )
          .bind(nowIso, result.providerMessageId ?? null, nowIso, result.id)
          .run();
        updated += res.meta?.changes ?? 0;
      } else {
        // Retry a couple of times, then park the message so one bad address cannot loop forever.
        const res = await c.env.DB.prepare(
          `UPDATE email_outbox
              SET status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'pending' END,
                  last_error = ?, updated_at = ?
            WHERE id = ?`,
        )
          .bind(MAX_ATTEMPTS, (result.error ?? "delivery failed").slice(0, 500), nowIso, result.id)
          .run();
        updated += res.meta?.changes ?? 0;
        logError("mail.bridge_delivery_failed", new Error(result.error ?? "delivery failed"), {
          outboxId: result.id,
        });
      }
    }

    return c.json({ ok: true, updated });
  },
);
