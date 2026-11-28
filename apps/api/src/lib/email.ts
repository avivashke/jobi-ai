import type { AppBindings } from "../env.js";
import { getMailFrom, getMailTransport } from "../env.js";
import type { MailTransport } from "../env.js";
import { logError } from "./logger.js";

export type AuthEmailKind = "verify_email" | "reset_password" | "magic_link";

const ACTION_PARAM: Record<AuthEmailKind, string> = {
  verify_email: "verify_token",
  reset_password: "reset_token",
  magic_link: "magic_token",
};

interface EmailCopy {
  subject: string;
  heading: string;
  intro: string;
  cta: string;
  fallback: string;
  ignore: string;
  footer: string;
}

const COPY: Record<"he" | "en", Record<AuthEmailKind, EmailCopy>> = {
  he: {
    verify_email: {
      subject: "אימות כתובת האימייל שלך ב-Jobi AI",
      heading: "אימות כתובת האימייל",
      intro:
        "כדי להשלים את פתיחת החשבון ב-Jobi AI, יש לאמת את כתובת האימייל שאליה נשלחה ההודעה הזו.",
      cta: "אימות האימייל",
      fallback: "אם הכפתור אינו עובד, העתק את הקישור הבא לשורת הכתובת בדפדפן:",
      ignore: "אם לא פתחת חשבון, אפשר להתעלם מההודעה. לא נפתח חשבון ללא אימות.",
      footer: "הודעה אוטומטית מ-Jobi AI. אין להשיב להודעה זו.",
    },
    reset_password: {
      subject: "איפוס הסיסמה לחשבון Jobi AI",
      heading: "איפוס סיסמה",
      intro:
        "קיבלנו בקשה לאיפוס הסיסמה לחשבון שלך. לחיצה על הכפתור תאפשר לקבוע סיסמה חדשה.",
      cta: "קביעת סיסמה חדשה",
      fallback: "אם הכפתור אינו עובד, העתק את הקישור הבא לשורת הכתובת בדפדפן:",
      ignore: "אם לא ביקשת איפוס סיסמה, אפשר להתעלם מההודעה. הסיסמה הנוכחית תישאר בתוקף.",
      footer: "הודעה אוטומטית מ-Jobi AI. אין להשיב להודעה זו.",
    },
    magic_link: {
      subject: "קישור התחברות חד-פעמי ל-Jobi AI",
      heading: "התחברות מהירה",
      intro: "השתמש בקישור החד-פעמי הבא כדי להיכנס לחשבון Jobi AI.",
      cta: "כניסה לחשבון",
      fallback: "אם הכפתור אינו עובד, העתק את הקישור הבא לשורת הכתובת בדפדפן:",
      ignore: "אם לא ביקשת קישור התחברות, אפשר להתעלם מההודעה.",
      footer: "הודעה אוטומטית מ-Jobi AI. אין להשיב להודעה זו.",
    },
  },
  en: {
    verify_email: {
      subject: "Verify your Jobi AI email address",
      heading: "Verify your email address",
      intro:
        "To finish creating your Jobi AI account, confirm the email address this message was sent to.",
      cta: "Verify my email",
      fallback: "If the button does not work, copy this link into your browser:",
      ignore: "If you did not open an account, you can ignore this message. No account is created without verification.",
      footer: "Automated message from Jobi AI. Please do not reply.",
    },
    reset_password: {
      subject: "Reset your Jobi AI password",
      heading: "Reset your password",
      intro:
        "We received a request to reset the password for your account. Use the button below to choose a new one.",
      cta: "Choose a new password",
      fallback: "If the button does not work, copy this link into your browser:",
      ignore: "If you did not ask for a reset, you can ignore this message. Your current password stays valid.",
      footer: "Automated message from Jobi AI. Please do not reply.",
    },
    magic_link: {
      subject: "Your one-time Jobi AI sign-in link",
      heading: "Sign in to Jobi AI",
      intro: "Use this single-use link to sign in to your Jobi AI account.",
      cta: "Sign in",
      fallback: "If the button does not work, copy this link into your browser:",
      ignore: "If you did not request a sign-in link, you can ignore this message.",
      footer: "Automated message from Jobi AI. Please do not reply.",
    },
  },
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTtl(locale: "he" | "en", minutes: number): string {
  const hours = minutes / 60;
  if (locale === "he") {
    return Number.isInteger(hours) && hours >= 1
      ? `${hours} שעות`
      : `${minutes} דקות`;
  }
  return Number.isInteger(hours) && hours >= 1
    ? `${hours} hours`
    : `${minutes} minutes`;
}

function renderHtml(params: {
  locale: "he" | "en";
  appName: string;
  heading: string;
  intro: string;
  ctaLabel: string;
  ctaUrl: string;
  expiry: string;
  fallback: string;
  ignore: string;
  footer: string;
}): string {
  const dir = params.locale === "he" ? "rtl" : "ltr";
  const align = params.locale === "he" ? "right" : "left";
  return `<!doctype html>
<html lang="${params.locale}" dir="${dir}">
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;">
      <tr>
        <td style="padding:28px 28px 8px;text-align:${align};">
          <p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;">${escapeHtml(params.appName)}</p>
          <h1 style="margin:0;font-size:22px;line-height:1.35;color:#0f172a;">${escapeHtml(params.heading)}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:12px 28px 0;text-align:${align};">
          <p style="margin:0 0 20px;font-size:15px;line-height:1.65;color:#334155;">${escapeHtml(params.intro)}</p>
          <p style="margin:0 0 24px;">
            <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:12px;">${escapeHtml(params.ctaLabel)}</a>
          </p>
          <p style="margin:0 0 6px;font-size:13px;line-height:1.6;color:#475569;">${escapeHtml(params.expiry)}</p>
          <p style="margin:0 0 20px;font-size:13px;line-height:1.6;color:#475569;">${escapeHtml(params.fallback)}</p>
          <p style="margin:0 0 20px;font-size:12px;line-height:1.6;color:#64748b;word-break:break-all;direction:ltr;text-align:left;">${escapeHtml(params.ctaUrl)}</p>
          <p style="margin:0 0 24px;font-size:13px;line-height:1.6;color:#475569;">${escapeHtml(params.ignore)}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 28px 24px;border-top:1px solid #e2e8f0;text-align:${align};">
          <p style="margin:0;font-size:11px;line-height:1.6;color:#94a3b8;">${escapeHtml(params.footer)}</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function renderAuthEmail(params: {
  kind: AuthEmailKind;
  locale: "he" | "en";
  appName: string;
  url: string;
  ttlMinutes: number;
}): { subject: string; text: string; html: string } {
  const copy = COPY[params.locale][params.kind];
  const ttl = formatTtl(params.locale, params.ttlMinutes);
  const expiry =
    params.locale === "he" ? `הקישור תקף ל־${ttl}.` : `This link expires in ${ttl}.`;

  const text = [
    copy.heading,
    "",
    copy.intro,
    "",
    `${copy.cta}: ${params.url}`,
    "",
    expiry,
    copy.ignore,
    "",
    `— ${params.appName}`,
  ].join("\n");

  return {
    subject: copy.subject,
    text,
    html: renderHtml({
      locale: params.locale,
      appName: params.appName,
      heading: copy.heading,
      intro: copy.intro,
      ctaLabel: copy.cta,
      ctaUrl: params.url,
      expiry,
      fallback: copy.fallback,
      ignore: copy.ignore,
      footer: copy.footer,
    }),
  };
}

export type MailDelivery = "sent" | "queued" | "failed";

export interface OutboundMessage {
  kind: string;
  userId: string;
  toEmail: string;
  toName?: string | null;
  subject: string;
  text: string;
  html: string;
}

export interface DeliveryReport {
  id: string;
  delivery: MailDelivery;
  provider: MailTransport;
  error?: string;
}

/**
 * Writes the message to `email_outbox` first (auditable, retryable), then either
 * sends it immediately through Resend or leaves it queued for the Apps Script bridge.
 */
export async function queueAndDeliver(
  env: AppBindings,
  message: OutboundMessage,
): Promise<DeliveryReport> {
  const transport = getMailTransport(env);
  const provider = transport === "resend" ? "resend" : "outbox";
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO email_outbox (id, user_id, kind, to_email, to_name, subject, body_text, body_html,
                               status, provider, provider_message_id, attempts, last_error,
                               claimed_at, claimed_by, sent_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL, 0, NULL, NULL, NULL, NULL, ?, ?)`,
  )
    .bind(
      id,
      message.userId,
      message.kind,
      message.toEmail,
      message.toName ?? null,
      message.subject,
      message.text,
      message.html,
      provider,
      now,
      now,
    )
    .run();

  if (transport === "none") {
    await env.DB.prepare(
      "UPDATE email_outbox SET last_error = ?, updated_at = ? WHERE id = ?",
    )
      .bind("no mail transport configured", now, id)
      .run();
    return { id, delivery: "failed", provider: "none", error: "mail transport is not configured" };
  }

  if (transport === "outbox") {
    return { id, delivery: "queued", provider: "outbox" };
  }

  const from = getMailFrom(env);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `${from.name} <${from.email}>`,
        to: [message.toEmail],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    const sentAt = new Date().toISOString();

    if (res.ok && payload.id) {
      await env.DB.prepare(
        `UPDATE email_outbox
            SET status = 'sent', sent_at = ?, provider_message_id = ?, attempts = attempts + 1, updated_at = ?
          WHERE id = ?`,
      )
        .bind(sentAt, payload.id, sentAt, id)
        .run();
      return { id, delivery: "sent", provider: "resend" };
    }

    const error = `resend ${res.status}: ${payload.message ?? "unknown error"}`;
    await env.DB.prepare(
      `UPDATE email_outbox
          SET status = 'failed', last_error = ?, attempts = attempts + 1, updated_at = ?
        WHERE id = ?`,
    )
      .bind(error.slice(0, 500), sentAt, id)
      .run();
    logError("mail.resend_failed", new Error(error), { kind: message.kind });
    return { id, delivery: "failed", provider: "resend", error };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const failedAt = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE email_outbox
          SET status = 'failed', last_error = ?, attempts = attempts + 1, updated_at = ?
        WHERE id = ?`,
    )
      .bind(error.slice(0, 500), failedAt, id)
      .run();
    logError("mail.resend_request_failed", err, { kind: message.kind });
    return { id, delivery: "failed", provider: "resend", error };
  }
}

export function buildActionUrl(
  env: AppBindings,
  kind: AuthEmailKind,
  token: string,
): string {
  const origin = (env.APP_ORIGIN ?? "http://localhost:5173").replace(/\/+$/, "");
  return `${origin}/?${ACTION_PARAM[kind]}=${encodeURIComponent(token)}`;
}

export interface AuthEmailParams {
  kind: AuthEmailKind;
  userId: string;
  email: string;
  displayName?: string | null;
  locale?: string | null;
  token: string;
  ttlMinutes: number;
}

export type AuthEmailReport = DeliveryReport & { url: string };

/** Renders, queues and (when possible) sends one transactional auth email. */
export async function sendAuthEmail(
  env: AppBindings,
  params: AuthEmailParams,
): Promise<AuthEmailReport> {
  const locale: "he" | "en" = params.locale === "en" ? "en" : "he";
  const appName = env.APP_NAME ?? "Jobi AI";
  const url = buildActionUrl(env, params.kind, params.token);
  const rendered = renderAuthEmail({
    kind: params.kind,
    locale,
    appName,
    url,
    ttlMinutes: params.ttlMinutes,
  });

  const report = await queueAndDeliver(env, {
    kind: params.kind,
    userId: params.userId,
    toEmail: params.email,
    toName: params.displayName ?? null,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  });

  return { ...report, url };
}
