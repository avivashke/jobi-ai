# Jobi AI — Personal AI Job-Application Agent

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Cloudflare%20Pages-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://jobi-web-efe.pages.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8%20Monorepo-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1%20%2B%20R2%20%2B%20KV%20%2B%20AI-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![Hono](https://img.shields.io/badge/Hono-REST%20API-E36002?style=flat-square&logo=hono&logoColor=white)](https://hono.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](./LICENSE)

A privacy-first, bilingual (**Hebrew RTL & English LTR**) personal AI job-application agent engineered on a **\$0 free-tier Cloudflare edge architecture** (Pages, Workers, D1, R2, KV, and Workers AI). Combines a grounded Career Coach, multi-provider free LLM router with automatic PII redaction, verified CV Knowledge Base with cross-document conflict detection, Gmail intake, and an optional human-in-the-loop WhatsApp approval bridge.

**Live App:** [jobi-web-efe.pages.dev](https://jobi-web-efe.pages.dev)

---

## Architecture Overview

Built as a `pnpm` TypeScript monorepo:

| Workspace | Stack & Responsibility |
| --- | --- |
| `apps/web` | React + TypeScript + Vite + Tailwind CSS v4 PWA on **Cloudflare Pages** with full Hebrew (RTL) & English (LTR) support using CSS logical properties and bidi isolates |
| `apps/api` | **Cloudflare Workers** REST API (Hono + TypeScript + Zod) backed by **D1** (SQL), **R2** (documents), **KV** (sessions/cache), and **Workers AI** |
| `packages/shared` | Shared Zod schemas, local PII redaction/restoration pipeline, Web Crypto helpers (`AES-GCM` / `HMAC-SHA256`), DOCX/PDF/TXT parsers, structured CV extractor, cross-CV conflict detector, and version diff engine |
| `apps/mail-script` | Google Apps Script mailbox intake & sender for the `Jobs-Agent` Gmail label |
| `apps/wa-bridge` | Optional local Node.js Baileys WhatsApp self-approval bridge exposed via Cloudflare Tunnel |

---

## Key Engineering Highlights

- **Free Multi-Provider LLM Router:** Routes across **Cloudflare Workers AI**, Google Gemini free tier, Groq, OpenRouter, and local Ollama over Cloudflare Tunnel with task-specific fallback chains, `429` quota backoff tracking, redacted prompt caching, cheap-first confidence escalation, and automatic Zod-schema repair retries.
- **Local PII Redaction & Grounded Truthfulness:**
  - Emails, phone numbers, Israeli IDs, and addresses are redacted locally before external LLM calls and restored on return.
  - Per-document **Local-Only Processing** toggle keeps sensitive resumes strictly on Cloudflare Workers AI or local Ollama.
  - Generated CVs and cover letters may only cite verified facts from the Knowledge Base; conflicting dates or titles across uploaded CV versions are flagged for manual resolution.
- **One-Tap Knowledge Base Approval Cards:** Career Coach interview insights arrive as reviewable cards—nothing is written to the Knowledge Base without explicit user approval.
- **Golden Bilingual Evaluation Suite:** Deterministic Hebrew/English truthfulness tests run in CI (`eval:golden`), and the same harness can benchmark live free-tier providers.
- **Compliance-First Design:** Documented safety guardrails and ToS notices in [`COMPLIANCE.md`](./COMPLIANCE.md) and free-tier ceiling analysis in [`docs/free-tier-limits.md`](./docs/free-tier-limits.md).

---

## Local Quick Start

```bash
# 1. Install monorepo dependencies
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

---

## Verification & Quality Gates

```bash
corepack pnpm -r typecheck
corepack pnpm lint
corepack pnpm -r test
corepack pnpm -r build

# Deterministic bilingual truthfulness eval (no network required)
corepack pnpm --filter @jobi/shared eval:golden

# Live scoring against configured free providers
RUN_GOLDEN_EVAL=1 corepack pnpm --filter @jobi/shared eval:golden
```

---

## Production Secrets (Optional External Free Providers)

Cloudflare Workers AI runs automatically through the `[ai]` binding with zero API keys. To add fallback free-tier providers:

```bash
corepack pnpm --filter @jobi/api exec wrangler secret put GEMINI_API_KEY --env production
corepack pnpm --filter @jobi/api exec wrangler secret put GROQ_API_KEY --env production
corepack pnpm --filter @jobi/api exec wrangler secret put OPENROUTER_API_KEY --env production
corepack pnpm --filter @jobi/api exec wrangler secret put OLLAMA_BASE_URL --env production
```

Apply migrations before deploying updates: `pnpm db:migrate:staging` / `pnpm db:migrate:prod`.

---

## Documentation & License

- [`AGENTS.md`](./AGENTS.md) — Monorepo architecture & engineering conventions
- [`COMPLIANCE.md`](./COMPLIANCE.md) — Privacy, truthfulness & bridge safety rules
- [`docs/free-tier-limits.md`](./docs/free-tier-limits.md) — Free-tier ceilings & fallback strategy

Licensed under the [MIT License](./LICENSE).
