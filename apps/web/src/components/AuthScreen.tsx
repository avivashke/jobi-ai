import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { AuthStatus, User } from "@jobi/shared";
import { Globe, KeyRound, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { useI18n } from "../i18n/I18nContext.js";
import { ApiClientError, api } from "../lib/api.js";
import { Bdi } from "./Bdi.js";

interface AuthScreenProps {
  authStatus: AuthStatus;
  onAuthenticated: (user: User) => void;
}

export function AuthScreen({ authStatus, onAuthenticated }: AuthScreenProps) {
  const { t, locale, toggleLocale } = useI18n();
  const [email, setEmail] = useState("owner@jobi.local");
  const [token, setToken] = useState("");
  const [devMagicUrl, setDevMagicUrl] = useState<string | null>(null);
  const [magicSent, setMagicSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-verify if redirected back with ?magic_token=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get("magic_token");
    if (!urlToken) return;
    setBusy(true);
    setError(null);
    api
      .verifyMagicLink(urlToken)
      .then((res) => {
        window.history.replaceState({}, "", window.location.pathname);
        onAuthenticated(res.user);
      })
      .catch((err) => {
        setError(err instanceof ApiClientError ? err.message : t.auth.errorInvalid);
      })
      .finally(() => setBusy(false));
  }, [onAuthenticated, t.auth.errorInvalid]);

  const handleRequestMagicLink = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.requestMagicLink(email.trim());
      setMagicSent(true);
      if (res.devToken) {
        setToken(res.devToken);
      }
      if (res.devMagicUrl) {
        setDevMagicUrl(res.devMagicUrl);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t.auth.errorInvalid);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyToken = async (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.verifyMagicLink(token.trim());
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t.auth.errorInvalid);
    } finally {
      setBusy(false);
    }
  };

  const handleDevLogin = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.devLogin();
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t.auth.errorInvalid);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-gradient-to-b from-slate-50 via-white to-indigo-50/40 flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-slate-900 text-indigo-300 flex items-center justify-center shadow-sm">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </div>
          <span className="font-bold text-slate-900 text-lg">
            <Bdi>{t.appName}</Bdi>
          </span>
        </div>
        <button
          type="button"
          onClick={toggleLocale}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
        >
          <Globe className="w-4 h-4" aria-hidden="true" />
          <span>{locale === "he" ? t.switchToEnglish : t.switchToHebrew}</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-2 text-start">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              {t.phaseBadge}
            </span>
            <h1 className="text-2xl font-bold text-slate-900">{t.auth.title}</h1>
            <p className="text-sm text-slate-600 leading-relaxed">{t.auth.subtitle}</p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          {authStatus.devModeEnabled && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-emerald-950">
                  {t.auth.devLoginTitle}
                </p>
                <p className="text-xs text-emerald-800">{t.auth.devLoginDesc}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleDevLogin}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition cursor-pointer"
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>{t.auth.devLoginButton}</span>
              </button>
            </div>
          )}

          <form onSubmit={handleRequestMagicLink} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-slate-700"
              >
                {t.auth.emailLabel}
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-email"
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.auth.emailPlaceholder}
                  className="w-full rounded-xl border border-slate-300 bg-white ps-10 pe-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition cursor-pointer"
            >
              {busy ? t.auth.sending : t.auth.sendMagicLink}
            </button>
          </form>

          {magicSent && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3">
              <div>
                <p className="text-sm font-semibold text-indigo-950">
                  {t.auth.magicSentTitle}
                </p>
                <p className="text-xs text-indigo-800 mt-0.5">{t.auth.magicSentDesc}</p>
              </div>
              {devMagicUrl && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-indigo-900">
                    {t.auth.devMagicLinkReady}
                  </p>
                  <a
                    href={devMagicUrl}
                    className="inline-flex w-full items-center justify-center rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition"
                  >
                    {t.auth.openDevMagicLink}
                  </a>
                </div>
              )}
              <form onSubmit={handleVerifyToken} className="space-y-2 pt-1">
                <label
                  htmlFor="magic-token"
                  className="block text-xs font-medium text-slate-700"
                >
                  {t.auth.orPasteToken}
                </label>
                <input
                  id="magic-token"
                  type="text"
                  dir="ltr"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
                <button
                  type="submit"
                  disabled={busy || !token.trim()}
                  className="w-full rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50 cursor-pointer"
                >
                  {t.auth.verifyToken}
                </button>
              </form>
            </div>
          )}

          <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-100 pt-4">
            {t.auth.cfAccessNote}
          </p>
        </div>
      </main>
    </div>
  );
}
