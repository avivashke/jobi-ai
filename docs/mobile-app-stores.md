# Deploying Jobi AI to Cloudflare Pages, Google Play & Apple App Store

Jobi AI is built as an installable Progressive Web App (PWA) hosted on **Cloudflare Pages** (`jobi-web`) with a same-origin `/api/*` Service Binding to **Cloudflare Workers** (`jobi-api-prod`), and pre-configured for native mobile store packaging.

---

## 1. Deploy Web (Cloudflare Pages) & API (Cloudflare Workers)

### Option A — Automated via GitHub Actions (Recommended)
1. In GitHub → **Settings → Secrets and variables → Actions**, add:
   - `CLOUDFLARE_API_TOKEN` (Cloudflare API token with Workers Scripts Edit, Cloudflare Pages Edit, D1 Edit, Workers KV Edit)
   - `CLOUDFLARE_ACCOUNT_ID`
2. Open **Actions → CI & Deploy → Run workflow** and choose `deploy_env: production` (or `staging`).

### Option B — Direct from CLI
```bash
pnpm install
pnpm build

# Apply D1 migrations & deploy Worker API
pnpm --filter @jobi/api exec wrangler d1 migrations apply jobi-db-prod --env production --remote
pnpm --filter @jobi/api exec wrangler deploy --env production

# Deploy Cloudflare Pages (dist + functions/api proxy + SEO + PWA assets)
cd apps/web
pnpm dlx wrangler@4 pages deploy dist --project-name jobi-web --branch main
```

---

## 2. Adding or Switching AI Providers Later via Worker Variables

Cloudflare **Workers AI** is bound automatically (`[ai]` in `apps/api/wrangler.toml`) and works for free with zero API keys.
To add extra free providers or any future OpenAI-compatible API later without changing code, run:

```bash
# Optional free cloud providers
wrangler secret put GEMINI_API_KEY --env production
wrangler secret put GROQ_API_KEY --env production
wrangler secret put OPENROUTER_API_KEY --env production
wrangler secret put OLLAMA_BASE_URL --env production

# Any custom OpenAI-compatible API (OpenAI, DeepSeek, Mistral, Together, vLLM, etc.)
wrangler secret put CUSTOM_AI_BASE_URL --env production   # e.g. https://api.openai.com/v1
wrangler secret put CUSTOM_AI_API_KEY --env production
wrangler secret put CUSTOM_AI_MODEL --env production      # e.g. gpt-4o-mini
wrangler secret put CUSTOM_AI_LABEL --env production      # e.g. OpenAI GPT-4o Mini

# Optional: promote a provider to #1 across all tasks (or override per task)
wrangler secret put LLM_PRIMARY_PROVIDER --env production # custom | gemini | groq | workers_ai | openrouter | ollama
wrangler secret put LLM_CHAIN_CHAT --env production       # e.g. custom,gemini,workers_ai
```

Verify live connectivity any time inside **Settings → Test live AI connection** (`POST /api/coach/test-ai`).

---

## 3. Google Play Store (Android)

### Path A — Trusted Web Activity (TWA) via Bubblewrap (Fastest, 0 native code)
1. Install Bubblewrap: `npm i -g @bubblewrap/cli`
2. Initialize from the live manifest:
   ```bash
   bubblewrap init --manifest=https://jobi-web-efe.pages.dev/manifest.webmanifest
   ```
3. Build signed `.aab`: `bubblewrap build`
4. Copy the SHA-256 fingerprint from Google Play Console (**App integrity → App signing**) into `apps/web/public/.well-known/assetlinks.json` and redeploy Cloudflare Pages so Android removes the browser URL bar.

### Path B — Capacitor Native Wrapper (Shared with iOS)
1. From `apps/web`, install Capacitor (`pnpm add @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios`).
2. `apps/web/capacitor.config.ts` is already configured with `appId: "ai.jobi.app"`, `appName: "Jobi AI"`, and `webDir: "dist"`.
3. Run:
   ```bash
   pnpm build
   npx cap add android
   npx cap sync android
   npx cap open android
   ```
4. Generate a signed App Bundle (`.aab`) in Android Studio and upload to Google Play Console.

---

## 4. Apple App Store (iOS)

1. On macOS with Xcode installed, from `apps/web`:
   ```bash
   pnpm build
   npx cap add ios
   npx cap sync ios
   npx cap open ios
   ```
2. Update `TEAM_ID` in `apps/web/public/.well-known/apple-app-site-association` with your Apple Developer Team ID and redeploy Cloudflare Pages for Universal Links.
3. In Xcode, select your Apple Developer Team, verify App Icons & Bundle Identifier (`ai.jobi.app`), archive (**Product → Archive**), and upload to App Store Connect.
