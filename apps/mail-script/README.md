# `@jobi/mail-script` — Jobi AI mail bridge (Phase 3.0)

Google Apps Script that delivers the app's transactional email through the owner's Gmail
account, so Jobi AI needs **no paid email provider and no custom domain**.

## How it works

1. The API writes every verification / password-reset / magic-link message to the D1 table
   `email_outbox` (status `pending`). Nothing is sent until the bridge picks it up, so no
   message is lost if Gmail or the script is temporarily unavailable.
2. A 5-minute Apps Script trigger calls `POST /api/mail/outbox` with the shared bridge key,
   which claims up to 10 messages and marks them `claimed`.
3. The script sends each message with `GmailApp.sendEmail` and reports the outcome to
   `POST /api/mail/outbox/ack` (`sent`, or retried up to 3 attempts against a bad address).

The API is unchanged if you later switch to a provider: set `RESEND_API_KEY` and
`MAIL_FROM_EMAIL` as Worker secrets and the API sends directly instead of queueing.

## Setup (once, ~5 minutes)

1. Open <https://script.google.com> → **New project**, and name it `Jobi AI Mail Bridge`.
2. Replace the contents of `Code.gs` with this folder's `Code.gs`, and set the manifest
   (Project Settings → *Show "appsscript.json" manifest file*) to this folder's
   `appsscript.json`.
3. Project Settings → **Script Properties** → add:

   | Property | Value |
   | :--- | :--- |
   | `JOBI_API_BASE` | `https://jobi-api-prod.avivashke95.workers.dev` |
   | `JOBI_MAIL_BRIDGE_KEY` | the `MAIL_BRIDGE_SECRET` value you set on the Worker |
   | `JOBI_FROM_NAME` | `Jobi AI` (optional) |
   | `JOBI_GMAIL_ALIAS` | a verified Gmail "send as" alias (optional) |

4. Run `sendTestEmail` once and approve the OAuth prompt (Gmail send + external requests).
5. Run `installTrigger` once to schedule `sendPendingJobiEmails` every 5 minutes.

## Limits

Consumer Gmail allows ~100 recipients/day (~1,500 for Workspace); each App Script run
handles 10 messages. That is far beyond the auth-email volume of this app, and the outbox
keeps everything queued if the daily quota is exhausted.
