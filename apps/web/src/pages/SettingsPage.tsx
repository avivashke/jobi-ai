import { useEffect, useState } from "react";
import type {
  AuditLogEntry,
  AuthStatus,
  LlmRouterStatusResponse,
} from "@jobi/shared";
import {
  CheckCircle2,
  Cpu,
  Download,
  Globe,
  History,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import { Bdi } from "../components/Bdi.js";
import { useI18n } from "../i18n/I18nContext.js";
import { ApiClientError, api } from "../lib/api.js";

interface SettingsPageProps {
  authStatus: AuthStatus;
  onLocaleSelect: (next: "he" | "en") => void;
  onAccountDeleted: () => void;
}

export function SettingsPage({
  authStatus,
  onLocaleSelect,
  onAccountDeleted,
}: SettingsPageProps) {
  const { t, locale } = useI18n();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [health, setHealth] = useState<{
    status: string;
    env: string;
    bindings: { d1: boolean; r2: boolean; kv: boolean; ai: boolean };
  } | null>(null);
  const [aiStatus, setAiStatus] = useState<LlmRouterStatusResponse | null>(null);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([
      api.getAuditLogs(),
      api.getHealth(),
      api.getCoachStatus().catch(() => null),
    ])
      .then(([logRes, healthRes, coachRes]) => {
        setLogs(logRes.logs);
        setHealth(healthRes);
        if (coachRes) setAiStatus(coachRes);
      })
      .catch(() => {
        // non-fatal
      });
  }, []);

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await api.testAiConnection(false);
      setAiTestResult({
        ok: true,
        message: `${t.settings.aiTestSuccess} (${res.provider} · ${res.model} · ${res.latencyMs}ms)`,
      });
      const refreshed = await api.getCoachStatus().catch(() => null);
      if (refreshed) setAiStatus(refreshed);
    } catch (err) {
      setAiTestResult({
        ok: false,
        message:
          err instanceof ApiClientError ? err.message : t.settings.aiTestFailed,
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleDeleteAll = async () => {
    if (deleteConfirm !== "DELETE_ALL_MY_DATA") return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteAllData();
      onAccountDeleted();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Deletion failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">{t.settings.title}</h1>
        <p className="text-sm text-slate-600">{t.settings.subtitle}</p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {/* Language & Auth grid */}
      <div className="grid md:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-indigo-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">
              {t.settings.languageCard}
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {t.settings.languageDesc}
          </p>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => onLocaleSelect("he")}
              className={`flex-1 rounded-xl px-4 py-2 text-sm font-semibold border transition cursor-pointer ${
                locale === "he"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              עברית (RTL)
            </button>
            <button
              type="button"
              onClick={() => onLocaleSelect("en")}
              className={`flex-1 rounded-xl px-4 py-2 text-sm font-semibold border transition cursor-pointer ${
                locale === "en"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              English (LTR)
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">
              {t.settings.authCard}
            </h2>
          </div>
          <dl className="text-xs space-y-1.5 text-slate-600">
            <div className="flex justify-between gap-2">
              <dt>{t.settings.authMethod}:</dt>
              <dd className="font-mono font-semibold text-slate-900">
                <Bdi dir="ltr">{authStatus.authMode}</Bdi>
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Cloudflare Access:</dt>
              <dd className="font-semibold text-slate-900">
                {authStatus.cloudflareAccessEnabled ? "Enabled" : "Not configured"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Owner:</dt>
              <dd className="font-mono text-slate-900">
                <Bdi dir="ltr">{authStatus.user?.email ?? "—"}</Bdi>
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Free-Tier Privacy Disclosure */}
      <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 space-y-2">
        <div className="flex items-center gap-2 text-amber-950">
          <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
          <h2 className="text-base font-bold">{t.settings.privacyTradeoffTitle}</h2>
        </div>
        <p className="text-xs sm:text-sm text-amber-900 leading-relaxed">
          {t.settings.privacyTradeoffBody}
        </p>
      </section>

      {/* Bindings health */}
      {health && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-slate-700" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">
              {t.settings.freeTierCard}
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            {(
              [
                ["D1 Database", health.bindings.d1],
                ["R2 Object Storage", health.bindings.r2],
                ["Workers KV", health.bindings.kv],
                ["Workers AI", health.bindings.ai],
              ] as const
            ).map(([name, ok]) => (
              <div
                key={name}
                className="rounded-xl border border-slate-200 px-3 py-2.5 flex items-center justify-between"
              >
                <span className="font-medium text-slate-700">
                  <Bdi dir="ltr">{name}</Bdi>
                </span>
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    ok ? "bg-emerald-500" : "bg-amber-400"
                  }`}
                  title={ok ? "Bound" : "Fallback / Unbound"}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Free AI Providers & Worker Env Extensibility */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Cpu className="w-5 h-5 text-emerald-700" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900">
                {t.settings.aiSectionTitle}
              </h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t.settings.aiSectionDesc}
            </p>
          </div>
          <button
            type="button"
            disabled={testingAi}
            onClick={() => void handleTestAi()}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{testingAi ? t.settings.aiTesting : t.settings.aiTestBtn}</span>
          </button>
        </div>

        {aiTestResult && (
          <div
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${
              aiTestResult.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{aiTestResult.message}</span>
          </div>
        )}

        {aiStatus && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {aiStatus.providers.map((p) => (
              <div
                key={p.id}
                className={`rounded-xl border p-3 space-y-1 ${
                  p.configured
                    ? "border-emerald-200/80 bg-emerald-50/30"
                    : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 truncate">
                    <Bdi dir="ltr">{p.label}</Bdi>
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      p.configured
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-200/80 text-slate-600"
                    }`}
                  >
                    {p.configured
                      ? t.settings.aiConfigured
                      : t.settings.aiNotConfigured}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-slate-500 truncate">
                  <Bdi dir="ltr">{p.model}</Bdi>
                </p>
              </div>
            ))}
          </div>
        )}

        <details className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-800">
            {t.settings.aiEnvGuideTitle}
          </summary>
          <p className="mt-2 text-slate-600 leading-relaxed">
            {t.settings.aiEnvGuideDesc}
          </p>
          <pre
            dir="ltr"
            className="mt-2 overflow-x-auto rounded-lg bg-slate-900 text-slate-100 p-3 text-[11px] font-mono leading-relaxed"
          >{`# Free cloud providers (optional fallbacks):
GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY / OLLAMA_BASE_URL

# Any future OpenAI-compatible API (OpenAI, DeepSeek, Mistral, Together, vLLM):
CUSTOM_AI_BASE_URL=https://api.openai.com/v1
CUSTOM_AI_API_KEY=...
CUSTOM_AI_MODEL=gpt-4o-mini
CUSTOM_AI_LABEL=Custom AI
LLM_PRIMARY_PROVIDER=custom`}</pre>
        </details>
      </section>

      {/* Audit Logs */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-slate-700" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900">
            {t.settings.auditTitle}
          </h2>
        </div>
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500">—</p>
        ) : (
          <ul className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
            {logs.slice(0, 25).map((entry) => (
              <li
                key={entry.id}
                className="py-2 flex flex-wrap items-baseline justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <span className="font-mono text-[11px] font-semibold text-indigo-700">
                    <Bdi dir="ltr">{entry.action}</Bdi>
                  </span>
                  <p className="text-slate-700">{entry.summary}</p>
                </div>
                <time className="text-[11px] text-slate-400 font-mono">
                  <Bdi dir="ltr">
                    {new Date(entry.createdAt).toLocaleString()}
                  </Bdi>
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Export + Danger Zone */}
      <div className="grid md:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs">
          <h2 className="text-base font-bold text-slate-900">
            {t.settings.exportTitle}
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            {t.settings.exportDesc}
          </p>
          <a
            href={api.getExportUrl()}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition"
          >
            <Download className="w-4 h-4" />
            <span>{t.settings.exportBtn}</span>
          </a>
        </section>

        <section className="rounded-2xl border border-rose-200 bg-rose-50/40 p-5 space-y-3">
          <h2 className="text-base font-bold text-rose-900">
            {t.settings.dangerTitle}
          </h2>
          <p className="text-xs text-rose-800 leading-relaxed">
            {t.settings.dangerDesc}
          </p>
          <label className="block space-y-1 text-xs font-medium text-rose-900">
            <span>{t.settings.dangerPrompt}</span>
            <input
              type="text"
              dir="ltr"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="DELETE_ALL_MY_DATA"
              className="w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-mono"
            />
          </label>
          <button
            type="button"
            disabled={busy || deleteConfirm !== "DELETE_ALL_MY_DATA"}
            onClick={handleDeleteAll}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t.settings.dangerBtn}</span>
          </button>
        </section>
      </div>
    </div>
  );
}
