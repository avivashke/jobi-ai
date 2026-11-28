# AGENTS.md — Jobi AI Engineering Guide

This file is the canonical operating manual for any AI coding agent or engineer working on **Jobi AI**. Keep it updated at the end of every phase.

## 1. Mission & Non-Negotiable Constraints

- **Product**: **Jobi AI** — personal AI job-application agent that ingests job emails from a dedicated mailbox label (`Jobs-Agent`), matches them against a verified Career Knowledge Base, tailors truthful Hebrew/English CVs & cover letters, and applies with approval (in-app / WhatsApp) or guarded Autopilot.
- **ZERO paid APIs**: Everything must run on free tiers, free models, self-run components, and Cloudflare's free plan. See [docs/free-tier-limits.md](./docs/free-tier-limits.md) for every limit and fallback.
- **No ToS / CAPTCHA / access-control bypasses**: Never scrape with borrowed cookies, never automate LinkedIn logins, never solve or bypass CAPTCHAs, logins, or anti-bot walls.
- **Truthfulness invariant**: Generated documents may ONLY contain facts verified in the Career Knowledge Base (KB) and traced to a source. Gaps are flagged, never invented. Never silently overwrite conflicting CV data — always raise a `kb_conflicts` record for the owner to resolve.
- **Multi-user-ready single-user**: Single-user (owner) first, but **every D1 table MUST include `user_id TEXT NOT NULL`** and every query MUST filter by `user_id`.
- **Privacy & secrets**:
  - Never print or commit secrets, `.dev.vars`, personal documents, or real PII.
  - Never log full document contents; redact PII in all error logs via `@jobi/shared` `redactPii()`.
  - Respect per-document `local_only_processing` flag (Phase 2+: restricts calls to local Ollama or Cloudflare Workers AI).
- **RTL & i18n from day one**: Full Hebrew (RTL) + English (LTR). Always use CSS logical properties (`ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end`, `border-s`, `border-e`) and wrap mixed-direction literals (emails, URLs, Latin tech terms, file names, dates) in `<bdi>`.

## 2. Monorepo Structure

```text
jobi/
├── apps/
│   ├── web/          # React + TypeScript + Vite + Tailwind v4 PWA (Cloudflare Pages)
│   ├── api/          # Cloudflare Workers API (Hono, D1, R2, KV, AI, Durable Objects)
│   ├── mail-script/  # Google Apps Script mailbox intake & sender (Phase 3)
│   └── wa-bridge/    # Node.js Baileys WhatsApp bridge via Cloudflare Tunnel (Phase 5)
├── packages/
│   └── shared/       # Zod schemas, PII redactor, crypto, CV/DOCX/PDF parser, conflict detector, diff
├── docs/
│   └── free-tier-limits.md
├── .github/workflows/ci.yml
├── AGENTS.md
├── COMPLIANCE.md
└── README.md
```

## 3. Standard Commands

On Windows without a global `pnpm` binary, invoke recursive scripts via `corepack pnpm -r ...` (or `pnpm ...` once `corepack enable` is run / in CI).

```bash
# Install dependencies
corepack pnpm install

# Typecheck across all workspaces
corepack pnpm -r typecheck

# Lint
corepack pnpm lint

# Run all unit + integration tests
corepack pnpm -r test

# Golden Hebrew/English LLM eval (deterministic harness always runs)
corepack pnpm --filter @jobi/shared eval:golden

# Same eval against live free providers (needs GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY / OLLAMA_BASE_URL)
RUN_GOLDEN_EVAL=1 corepack pnpm --filter @jobi/shared eval:golden

# Production build across all workspaces
corepack pnpm -r build

# Local API dev (Wrangler + local D1/R2/KV)
corepack pnpm --filter @jobi/api db:migrate:local
corepack pnpm --filter @jobi/api dev

# Local Web dev (Vite -> proxies /api to localhost:8787)
corepack pnpm --filter @jobi/web dev
```

## 4. Coding Conventions

- **TypeScript strict mode** (`strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`).
- **Zod at every boundary**: Every HTTP request body, query param, LLM response, webhook payload, and external input is validated with Zod schemas defined in `@jobi/shared`.
- **Cloudflare Free Plan awareness**:
  - Worker CPU budget is **10 ms/request** on Free Plan — avoid heavy synchronous loops in Workers; keep DOCX/PDF extraction lightweight and support browser-assisted PDF text extraction on upload.
  - KV write cap is **1,000 writes/day** — store sessions, KB data, documents, and audit logs in **D1**, not KV. Reserve KV for low-write caches and quota-backoff flags.
  - R2 has 10 GB free storage (requires card on file for \$0 activation); support an optional D1 inline-blob fallback for small files (`<= 2 MB`) when `DOCS_BUCKET` is absent in local/minimal setups.
- **Security**:
  - Encrypt sensitive contact fields in D1 using AES-GCM (`ENCRYPTION_KEY`).
  - Serve original uploaded files only through short-lived HMAC-signed URLs (`/api/documents/:id/download?token=...&exp=...`).
  - Enforce strict CSP and security headers on API & Pages responses.
- **Git discipline**: Commit small, push often, never commit `.dev.vars`, `.wrangler/`, or personal files.

## 5. Definition of Done (Every Phase)

Before declaring any phase complete:
1. `corepack pnpm typecheck` passes with 0 errors.
2. `corepack pnpm lint` passes with 0 errors.
3. `corepack pnpm test` passes (unit + integration tests covering new logic & edge cases).
4. `corepack pnpm build` succeeds cleanly.
5. UI visually verified in both Hebrew (RTL) and English (LTR) with empty/loading/error states.
6. `AGENTS.md`, `COMPLIANCE.md`, and `docs/free-tier-limits.md` updated for any new integrations or bindings.
7. Phase report delivered: what works, what is mocked, what needs owner input, 5-minute test checklist, then commit, push, and deploy.

## 6. Phase Progress Tracker

- [x] **Phase 1 (Complete)**: Monorepo scaffold, Cloudflare Access + Magic Link auth, Upload Center (R2 + fallback), DOCX/PDF/TXT parsing, Career Knowledge Base (STAR achievements, roles, skills, education, languages, form answers, conflict detection & resolution), CV Version Library with version diff, Hebrew RTL / English LTR PWA UI.
- [x] **Phase 2.5 — Multi-user accounts (Complete)**: self-service email + password sign-up for any user, PBKDF2-HMAC-SHA256 password hashing (per-user salt + iteration count, `packages/shared/src/crypto/password.ts`), per-account session cookies, brute-force lockout, password change with other-session revocation, owner bootstrap token, and `ALLOW_PUBLIC_SIGNUP` switch. Migration `apps/api/migrations/0003_multi_user_auth.sql`.
- [x] **Phase 2 (Complete)**: Free LLM Router (`packages/shared/src/llm/router.ts`: Workers AI, Gemini free tier, Groq/OpenRouter OpenAI-compatible, Ollama via Tunnel; task chains, 429 cooldown + resume time, redacted prompt cache, cheap-first confidence escalation, Zod validation with one repair retry, embeddings + cosine fallback), bilingual golden eval (`packages/shared/evals`, gated live run), and Career Coach chat (`/api/coach/*`, D1 `coach_*`/`kb_preferences`/`llm_usage_daily`) with one-tap KB suggestions, per-provider status panel, and strict `localOnly` privacy routing.
- [x] **Phase 3.0 — Real email delivery (Complete)**: every auth email (verification, password reset, magic link) is queued in D1 `email_outbox` and delivered by the Gmail bridge in `apps/mail-script` (Google Apps Script, `GmailApp`, no provider cost, no custom domain), or sent directly through Resend when `RESEND_API_KEY` + `MAIL_FROM_EMAIL` are set. Single-use tokens live in `auth_email_tokens` (hashed, purpose-scoped, 24 h verify / 60 min reset). Migration `apps/api/migrations/0004_email_delivery.sql`.
- [ ] **Phase 3**: Mailbox Agent (`apps/mail-script` Apps Script + IMAP/Email Routing docs, Gmail filter XML, parser, job extraction, dedupe, Search Profiles, two-stage matching & scoring).
- [ ] **Phase 4**: Tailored CV + cover letter generator, truthfulness checker (claim -> KB source), Hebrew RTL PDF/DOCX rendering.
- [ ] **Phase 5**: Approval state machine (Durable Object), in-app + web push notifications, `apps/wa-bridge` (Baileys, own-chat only, safety caps, Cloudflare Tunnel).
- [ ] **Phase 6**: Submission methods (Gmail via Apps Script, Playwright public ATS runner, Assisted Apply), reply detection, Autopilot guardrails, tracking dashboard, hardening & Playwright E2E.

## 6.0 Auth API Surface (Multi-user accounts)

| Method & path | Purpose |
| :--- | :--- |
| `GET /api/auth/status` | Session state, `authMode`, `passwordAuthEnabled`, `registrationEnabled`, `emailDeliveryEnabled`, `emailVerified` |
| `POST /api/auth/register` | Self-service sign-up (`ALLOW_PUBLIC_SIGNUP`, default on) → 201 + session cookie |
| `POST /api/auth/login` | Email + password sign-in; generic 401, 429 after 8 failures (15 min lock) |
| `POST /api/auth/password` | Authenticated password change; revokes every other session |
| `POST /api/auth/verify-email` | Consumes a single-use verification token and stamps `users.email_verified_at` |
| `POST /api/auth/resend-verification` | Authenticated re-send of the verification email (max 3/hour) |
| `POST /api/auth/forgot-password` | Starts a reset; always answers `{ok:true}` so accounts cannot be enumerated (503 when no transport is configured) |
| `POST /api/auth/reset-password` | Consumes the reset token, saves the new password and revokes every session |
| `POST /api/mail/outbox` / `POST /api/mail/outbox/ack` | Mail bridge only: claims up to 10 pending messages and records delivery results (shared key in `x-jobi-mail-key`, `MAIL_BRIDGE_SECRET`) |
| `POST /api/auth/bootstrap` | One-time owner password claim, requires `AUTH_BOOTSTRAP_TOKEN` header `x-bootstrap-token`; disabled when the secret is unset |
| `POST /api/auth/logout` | Revokes the current session |

Rules that must not regress:
- Passwords are only ever stored as PBKDF2-HMAC-SHA256 (`hash`, `salt`, `iterations` columns) — never plaintext, never logged. Cloudflare Workers rejects PBKDF2 above **100,000** iterations, so 100k is the enforced default and ceiling; brute-force resistance comes from the 8-failure lockout plus IP rate limiting.
- Every table read/write stays scoped by `user_id`; there is no shared workspace between accounts.
- Auth email never blocks account creation: messages are written to `email_outbox` first, so a Gmail/Resend outage delays delivery instead of failing sign-up or reset.
- Email tokens are stored as SHA-256 hashes only, are single-use, and a newer token invalidates the older unconsumed one of the same purpose.
- `POST /api/auth/magic-link` and `POST /api/auth/forgot-password` return 503 `EMAIL_TRANSPORT_NOT_CONFIGURED` (before writing a token row) when neither `MAIL_BRIDGE_SECRET` nor `RESEND_API_KEY` + `MAIL_FROM_EMAIL` is configured.
- The bridge endpoints bypass session auth but require the shared key; rotating `MAIL_BRIDGE_SECRET` (and the Apps Script property) revokes the old bridge immediately.
- `AUTH_DEV_MODE=true` remains local-only (`APP_ENV !== "production"`) for one-click dev login.

## 6.1 Phase 2 API Surface (Career Coach & Free LLM Router)

| Method & path | Purpose |
| :--- | :--- |
| `GET /api/coach/status` | Provider chains, configured/exhausted state, next resume time, today's calls/cache hits/PII redactions |
| `POST /api/coach/test-ai` | Live AI connectivity ping against active free/custom provider chain |
| `GET/POST /api/coach/sessions` | List / create coaching sessions (mode, focus role, pasted job, `localOnly`, language) |
| `GET/DELETE /api/coach/sessions/:id` | Thread with messages + suggestions / delete session |
| `POST /api/coach/sessions/:id/messages` | Chat turn: KB-grounded system prompt, router call, stored assistant reply + proposed KB changes |
| `POST /api/coach/suggestions/:id/accept` | Apply one validated KB change (achievement / skill / conflict / preference) and audit it |
| `POST /api/coach/suggestions/:id/dismiss` | Discard a proposal without touching the KB |

Rules that must not regress:
- Suggestions are **never** applied automatically; the KB only changes through `accept`, which re-validates the stored payload with Zod and checks `roleId` ownership.
- Accepted facts are stored as `verified = 0` (pending verification) so the truthfulness checker still gates generated documents.
- `localOnly` filters the chain to `ollama` + `workers_ai` (and `custom` only when `CUSTOM_AI_LOCAL_SAFE=true`) before any request leaves the Worker.
- Provider keys are Worker secrets only: `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OLLAMA_BASE_URL`, optional `OLLAMA_TUNNEL_SECRET`, `CUSTOM_AI_BASE_URL`/`CUSTOM_AI_API_KEY`/`CUSTOM_AI_MODEL`/`CUSTOM_AI_LABEL`/`CUSTOM_AI_EMBED_MODEL`/`CUSTOM_AI_LOCAL_SAFE`, `LLM_PRIMARY_PROVIDER`/`LLM_CHAIN_*`, and `*_MODEL` overrides. Workers AI uses the `[ai]` binding.
- Response cache is per-isolate memory; only PII-redacted prompts/outputs may be cached. KV carries quota flags only (429 writes).

## 7. Provisioned Cloudflare Resources (Do Not Touch Pre-Existing Account Resources)

- **Account**: `Avivashke95@gmail.com's Account` (never touch pre-existing `gefen-ai-app`, `alta-db`, `claimai-*`, or `lamdaa.org`).
- **Web PWA (Cloudflare Pages)**: `jobi-web`
  - Production: `https://jobi-web-efe.pages.dev` (same-origin `/api/*` via Pages Function + Service Binding to `jobi-api-prod`)
  - Staging: `https://staging.jobi-web-efe.pages.dev` (Service Binding to `jobi-api-staging`)
- **API Workers**: `jobi-api-prod`, `jobi-api-staging`
- **D1 Databases**: `jobi-db-prod`, `jobi-db-staging`
- **KV Namespaces**: `jobi-cache-prod`, `jobi-cache-staging`
- **R2 Storage**: Not yet activated on this free account (`code: 10042`); Phase 1 uses the built-in D1 inline fallback (`<= 2 MB`). Once R2 is activated in Cloudflare Dashboard, create `jobi-docs-staging` / `jobi-docs-prod` and uncomment `r2_buckets` in `apps/api/wrangler.toml`.
- **Multi-user auth migration**: `apps/api/migrations/0003_multi_user_auth.sql` must be applied before deploying password auth (`db:migrate:staging` / `db:migrate:prod`).
- **Phase 2 migration**: `apps/api/migrations/0002_phase2_coach.sql` (`coach_sessions`, `coach_messages`, `coach_suggestions`, `kb_preferences`, `llm_usage_daily`) must be applied locally (`db:migrate:local`) and remotely (`db:migrate:staging`, `db:migrate:prod`) before deploying the coach routes.
- **Phase 2 secrets**: optional free providers are set per environment with `wrangler secret put GEMINI_API_KEY|GROQ_API_KEY|OPENROUTER_API_KEY|OLLAMA_BASE_URL --env production`. Never add them to `wrangler.toml`, `.dev.vars` in git, or the repo.
