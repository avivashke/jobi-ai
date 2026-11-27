# COMPLIANCE.md — Integrations, Constraints & Risk Register

Jobi AI is designed as a **single-owner personal productivity tool** built exclusively on official, legitimate, free-tier APIs and owner-authorized workflows.

## 1. Guiding Rules

1. **No CAPTCHA / Login / Anti-Bot Bypass**: Jobi AI never solves CAPTCHAs, never bypasses login walls, and never scrapes sites using borrowed session cookies.
2. **No LinkedIn Bulk Scraping or Login Automation**: LinkedIn jobs are ingested solely via alert emails forwarded/labeled by the owner or manual URL/description paste. LinkedIn Easy Apply is always **Assisted Apply** (manual submit by the owner).
3. **Truthfulness Guarantee**: Generated CVs and cover letters may only state claims backed by verified facts in the owner's Career Knowledge Base (KB).
4. **Explicit Consent & Guardrails**: No application is ever sent without explicit owner approval or an explicitly enabled Autopilot configuration enforced server-side.
5. **Data Minimization & Privacy**:
   - Originals are stored untouched in private R2 storage and accessed only via short-lived HMAC-signed URLs.
   - Sensitive profile contact fields are encrypted at rest in D1 using AES-GCM.
   - Full document text is never written to logs; error logs pass through PII redaction (`@jobi/shared`).
   - Full JSON export and full irreversible deletion (D1 + R2 + sessions + future vectors/bridge sessions) are built in.

## 2. Integration Matrix

| Integration | Phase | Access Method | Constraints & Compliance | Known Risks & Mitigations |
| :--- | :---: | :--- | :--- | :--- |
| **Cloudflare Workers / Pages / D1 / R2 / KV** | 1 | Official Cloudflare API & `wrangler` | Free plan hard limits (no surprise billing if Workers Paid is not enabled). R2 requires card on file for \$0 activation up to 10 GB. | Hard-stop errors on daily cap exhaustion; mitigated via D1-first storage, KV write budgeting, and graceful UI messaging. |
| **Cloudflare Access / Magic Link Auth** | 1 | Official CF Access JWT (RS256 JWKS) or app-signed single-use Magic Link | Single-owner email allowlist; HttpOnly `SameSite=Lax` signed cookies. | Ensure `AUTH_DEV_MODE` is strictly `false` in staging/production. |
| **Free LLM Providers (Workers AI, Gemini AI Studio, Groq/OpenRouter Free, Ollama)** | 2 | Official REST APIs / Worker binding / local Cloudflare Tunnel | Free tiers have strict RPM/RPD quotas and **may log or train on prompts/inputs**. | Mandatory PII redaction before external calls; per-document and per-session `localOnly` flags force Ollama or Workers AI only; cached prompts/outputs are stored redacted; Career Coach proposals are never auto-applied, each one requires explicit approval and is audit-logged; clearly disclosed in Settings. |
| **Gmail Mailbox Intake (`Jobs-Agent`)** | 3 | Owner's own Google Apps Script (no third-party OAuth app verification required) + optional IMAP / CF Email Routing | Reads ONLY the dedicated `Jobs-Agent` label; HMAC-signed requests to Worker; sends email only from owner's Gmail on explicit approval. | Apps Script daily execution/mail quotas (~100 emails/day consumer Gmail); rate-limited and monitored in Mailbox Health. |
| **Public ATS Boards (Greenhouse, Lever, Ashby, Workable)** | 3 & 6 | Public job-board JSON/RSS endpoints & standard public application forms | Respect `robots.txt` and polite rate limits. Playwright runner aborts immediately on login wall, CAPTCHA, or unknown required field. | Sites may change markup or add bot checks -> automatic fallback to Assisted Apply. |
| **WhatsApp Own-Number Bridge (`apps/wa-bridge`)** | 5 | Baileys multi-device protocol on owner's host, exposed via Cloudflare Tunnel + shared secret | **Unofficial protocol — violates WhatsApp ToS and carries risk of number restriction/ban.** | Hard-coded to send ONLY to owner's own chat ("Message Yourself"); zero third-party messaging; digest batching, human delays, strict daily cap, exponential backoff; optional secondary number; automatic fallback to in-app + web push + email. |

## 3. Data Retention, Export & Deletion

- **Export**: `GET /api/account/export` streams a complete JSON snapshot of the user's profile, roles, STAR achievements, skills, education, languages, form answers, conflicts, document metadata, and audit logs.
- **Deletion**: `DELETE /api/account/data` permanently deletes all R2 objects, D1 rows, sessions, and audit logs for the authenticated `user_id` (and in future phases: Vectorize entries and bridge credentials).
