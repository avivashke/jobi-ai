# Jobi AI

Personal AI job-application agent — built on a **\$0 free-tier architecture** (Cloudflare Pages + Workers + D1 + R2 + KV + Workers AI, free LLM router, Google Apps Script mailbox intake, and optional local WhatsApp approval bridge).

> **Languages**: Full **Hebrew (RTL)** and **English (LTR)** UI with CSS logical properties and bidi isolates, plus RTL-safe generated CV/cover-letter documents (Phase 4).

## Architecture Overview

- **`apps/web`** — React + TypeScript + Vite + Tailwind CSS v4 PWA deployed to Cloudflare Pages.
- **`apps/api`** — Cloudflare Workers REST API (Hono + TypeScript + Zod) backed by D1, R2, KV, and Workers AI.
- **`packages/shared`** — Shared Zod schemas, PII redaction, Web Crypto helpers (AES-GCM / HMAC-SHA256), DOCX/PDF/TXT parsers, structured CV extractor, cross-CV conflict detector, and version diff engine.
- **`apps/mail-script`** — Google Apps Script mailbox intake & sender for the `Jobs-Agent` Gmail label *(Phase 3)*.
- **`apps/wa-bridge`** — Local Node.js Baileys WhatsApp bridge exposed via Cloudflare Tunnel *(Phase 5)*.

## Safety & Compliance Notices

- **Truthfulness**: Generated documents may only include verified facts from your Knowledge Base. Conflicting dates/titles across uploaded CV versions are always flagged for manual resolution.
- **Privacy on Free-Tier LLMs**: Free third-party LLM APIs may log or train on prompts. Jobi AI redacts PII locally before external calls and provides a per-document **Local-Only Processing** toggle.
- **Unofficial WhatsApp Bridge (Phase 5)**: Uses Baileys multi-device protocol (against WhatsApp ToS, carries risk of account restriction). Strictly restricted to messaging **yourself only** ("Message Yourself") with daily caps, batching, and automatic fallback to in-app/web push/email. See [COMPLIANCE.md](./COMPLIANCE.md).

## Local Quick Start (Phase 1)

```bash
# 1. Install dependencies
corepack pnpm install

# 2. Configure local API secrets (never commit .dev.vars)
cp apps/api/.dev.vars.example apps/api/.dev.vars

# 3. Apply D1 migrations locally
corepack pnpm --filter @jobi/api db:migrate:local

# 4. Run API & Web in two terminals
corepack pnpm --filter @jobi/api dev
corepack pnpm --filter @jobi/web dev
```

Open `http://localhost:5173`. With `AUTH_DEV_MODE=true` in `apps/api/.dev.vars`, you can sign in with one click or via a local Magic Link.

## Phase 2 — Free LLM Router & Career Coach

The Career Coach is a grounded career interview, not a generic chatbot:

- **Free multi-provider router** — Cloudflare Workers AI, Google Gemini free tier, Groq/OpenRouter free models, and local Ollama over a Cloudflare Tunnel, with task-specific fallback chains, `429` quota backoff (shown as a resume time in the UI), redacted prompt caching, cheap-first confidence escalation, and automatic Zod-schema repair retries.
- **Privacy pipeline** — emails, phones, Israeli IDs and addresses are redacted locally before any external provider sees a prompt, then restored locally in the reply. Sessions marked *local-only* never leave Cloudflare Workers AI / Ollama.
- **One-tap KB suggestions** — every proposed achievement, skill, conflict or search preference arrives as a reviewable card. Nothing is written to the Knowledge Base until you approve it, and accepted facts stay marked *pending verification*.
- **Golden bilingual eval** — deterministic Hebrew/English truthfulness cases run in CI; the same set can be scored against real free providers.

```bash
# Deterministic harness (always safe, no network)
corepack pnpm --filter @jobi/shared eval:golden

# Live scoring with any configured free provider key
RUN_GOLDEN_EVAL=1 corepack pnpm --filter @jobi/shared eval:golden
```

Optional free provider secrets (Workers AI needs none — it uses the `[ai]` binding):

```bash
corepack pnpm --filter @jobi/api exec wrangler secret put GEMINI_API_KEY --env production
corepack pnpm --filter @jobi/api exec wrangler secret put GROQ_API_KEY --env production
corepack pnpm --filter @jobi/api exec wrangler secret put OPENROUTER_API_KEY --env production
corepack pnpm --filter @jobi/api exec wrangler secret put OLLAMA_BASE_URL --env production   # https://<tunnel>.trycloudflare.com
```

Apply the Phase 2 migration before deploying the coach routes: `db:migrate:local`, then `db:migrate:staging` / `db:migrate:prod`.

## Verification

```bash
corepack pnpm -r typecheck
corepack pnpm lint
corepack pnpm -r test
corepack pnpm -r build
```

See [AGENTS.md](./AGENTS.md) for full developer/agent conventions and [docs/free-tier-limits.md](./docs/free-tier-limits.md) for free-tier ceilings and fallbacks.
