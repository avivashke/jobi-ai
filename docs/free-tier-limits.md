# Free-Tier Limits & Fallback Architecture

Jobi AI is engineered to run at **\$0/month** on Cloudflare's Free Plan, free-tier LLM APIs, Google Apps Script, and self-hosted components (Docker + Cloudflare Tunnel).

This document lists every component that can hit a free-tier limit, **what happens when it does**, and **how Jobi AI degrades gracefully**.

| Component | Free-Tier Allowance | What Happens When Exceeded | Jobi AI Mitigation & Fallback |
| :--- | :--- | :--- | :--- |
| **Cloudflare Pages** | Unlimited static requests, unlimited bandwidth, 500 builds/month | New builds fail until next month; live site stays up | Only deploy on pushes to `main`/release; local builds for iteration |
| **Cloudflare Workers** | 100,000 requests/day; **10 ms CPU/request**; 128 MB RAM; 50 subrequests/req | HTTP `1027` / `429` hard stop until 00:00 UTC; CPU exceedance throws `1102` | Lightweight request handlers; browser-assisted PDF text extraction on upload to keep Worker CPU < 5 ms |
| **Cloudflare D1** | 10 databases; 500 MB/db; ~5M rows read/day, ~100k rows written/day | Query fails with quota error until daily reset | Primary store for structured KB, documents metadata, sessions, conflicts, audit logs; indexed queries on `user_id` |
| **Cloudflare R2** | 10 GB storage/mo, 1M Class A ops/mo, 10M Class B ops/mo, \$0 egress *(Note: Cloudflare requires a credit card on file to enable R2 even at \$0 usage)* | Requests fail if storage/ops exceed free tier (or billing kicks in if over 10 GB) | Originals compressed/deduplicated by SHA-256; hard app cap (max 10 MB/file, 500 MB total soft cap). If R2 is not yet enabled, optional `D1` inline storage fallback handles small files (`<= 2 MB`) |
| **Cloudflare Workers KV** | 100,000 reads/day, **1,000 writes/day**, 1 GB storage | Write throws `429` until 00:00 UTC | NEVER store sessions or audit logs in KV (those live in D1). KV holds only Phase 2 **per-provider quota flags**, written exclusively on a `429`; LLM response cache is per-isolate memory to stay far below 1,000 writes/day. KV failures fall back to in-memory state |
| **Cloudflare Workers AI** | ~10,000 Neurons/day free allowance | Returns `429` / quota error until 00:00 UTC | Primary provider for `classify`/`extract`/`match` in `LLMRouter` (Phase 2); auto-fails over to Gemini / Groq / OpenRouter / local Ollama and shows resume time in the Career Coach UI |
| **Cloudflare Durable Objects (SQLite)** | 100,000 requests/day, 13,000 GB-s/day on Free plan | Hard stop until 00:00 UTC | Used only for Approval State Machine + Autopilot guardrails (low single-user volume: tens of ops/day) |
| **Cloudflare Queues** | 10,000 ops/day, 24h retention on Free plan | Enqueue returns error until reset | Queue abstraction supports automatic fallback to a D1 `job_tasks` table drained by Cron Triggers |
| **Cloudflare Vectorize** | 5M stored dims, 30M queried dims/mo | Query/upsert errors on quota exhaustion | Embeddings abstraction falls back to D1 stored vectors + in-Worker cosine similarity (trivial for single-user KB of < 500 items) |
| **Google Gemini API (AI Studio Free)** | Model-dependent RPM/RPD free limits (no billing account) | HTTP `429` rate limit / daily quota | Cached by prompt+input hash; KV backoff state; automatic failover across provider chain; UI displays "quota exhausted, resumes at HH:MM" |
| **OpenRouter / Groq Free Models** | Strict per-minute / per-day free caps | HTTP `429` | Secondary fallback chain behind Workers AI & Gemini |
| **Local Ollama + Cloudflare Tunnel** | \$0 (hardware-bound) | Slow or offline when owner's PC sleeps | Optional last-resort provider; promoted to first choice for `local_only_processing` conversations (fallback: Workers AI) |
| **LLM response cache (Phase 2)** | In-isolate memory (no extra quota) | Cache is lost on isolate recycle, so a call may repeat | Keyed by prompt version + task + PII-redacted messages; only redacted text is cached, never raw PII |
| **Google Apps Script (Gmail)** | ~90 min/day script runtime, ~100 emails sent/day (consumer Gmail), 20,000 URLFetch/day | Trigger skips or GmailApp throws quota error until next day | Poll every 5–10 min, process only `Jobs-Agent` label, cap daily outgoing applications well below 100 (default 10/day) |
| **GitHub Actions** | 2,000 min/month (private repos) / unlimited (public repos) | Workflows queue/fail until next billing cycle | Fast pnpm-cached CI (~1–2 min/run) |
