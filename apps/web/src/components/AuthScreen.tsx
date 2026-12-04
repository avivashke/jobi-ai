import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { AuthStatus, User } from "@jobi/shared";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  FileDiff,
  Globe,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from "lucide-react";
import { useI18n } from "../i18n/I18nContext.js";
import { ApiClientError, api } from "../lib/api.js";
import { Bdi } from "./Bdi.js";
import { usePwaInstall } from "./InstallAppBanner.js";
import type { JobiLegalTab } from "./LegalCompliance.js";

interface AuthScreenProps {
  authStatus: AuthStatus;
  onAuthenticated: (user: User) => void;
  onOpenLegal?: (tab: JobiLegalTab) => void;
}

type Mode = "login" | "register";
type View = "auth" | "forgot" | "reset";

/** Mirrors the server-side policy so users get instant feedback (the API stays authoritative). */
function isStrongEnough(password: string): boolean {
  const value = password.normalize("NFKC");
  return value.length >= 10 && /[A-Za-z\u0590-\u05FF]/.test(value) && /\d/.test(value);
}

export function AuthScreen({ authStatus, onAuthenticated, onOpenLegal }: AuthScreenProps) {
  const { t, locale, toggleLocale } = useI18n();
  const registrationEnabled = authStatus.registrationEnabled;

  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [token, setToken] = useState("");
  const [devMagicUrl, setDevMagicUrl] = useState<string | null>(null);
  const [magicSent, setMagicSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("auth");
  const [notice, setNotice] = useState<string | null>(null);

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

  // Password-reset links land on the app root with ?reset_token=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const resetToken = params.get("reset_token");
    if (!resetToken) return;
    setToken(resetToken);
    setView("reset");
  }, []);

  const describeError = (err: unknown, fallback: string): string => {
    if (!(err instanceof ApiClientError)) return fallback;
    switch (err.code) {
      case "EMAIL_TAKEN":
        return t.auth.errorEmailTaken;
      case "INVALID_CREDENTIALS":
        return t.auth.errorInvalidCredentials;
      case "ACCOUNT_LOCKED":
        return t.auth.errorLocked;
      case "SIGNUP_DISABLED":
        return t.auth.errorSignupDisabled;
      case "VALIDATION_ERROR":
        return t.auth.errorPasswordWeak;
      default:
        return err.message || fallback;
    }
  };

  const switchMode = (next: Mode) => {
    if (next === "register" && !registrationEnabled) return;
    setMode(next);
    setError(null);
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t.auth.errorEmailRequired);
      return;
    }
    if (!password) {
      setError(t.auth.errorInvalid);
      return;
    }
    if (mode === "register") {
      if (!isStrongEnough(password)) {
        setError(t.auth.errorPasswordWeak);
        return;
      }
      if (password !== confirmPassword) {
        setError(t.auth.errorPasswordMismatch);
        return;
      }
      if (!consentAccepted) {
        setError(
          locale === "he"
            ? "יש לאשר את מדיניות הפרטיות (תיקון 13) ותנאי השימוש לפני יצירת חשבון."
            : "Please accept the Privacy Policy (Amendment 13) and Terms of Use before registering.",
        );
        return;
      }
    }

    setBusy(true);
    try {
      const res =
        mode === "register"
          ? await api.register({
              email: trimmedEmail,
              password,
              displayName: displayName.trim() || undefined,
              preferredLocale: locale,
            })
          : await api.passwordLogin(trimmedEmail, password);
      onAuthenticated(res.user);
    } catch (err) {
      setError(describeError(err, t.auth.errorInvalid));
    } finally {
      setBusy(false);
    }
  };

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
      setError(describeError(err, t.auth.errorInvalid));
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

  const handleForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t.auth.errorEmailRequired);
      return;
    }
    setBusy(true);
    try {
      const res = await api.requestPasswordReset(trimmedEmail);
      setNotice(t.auth.forgotSent);
      // Local development has no mailbox to read, so follow the surfaced link directly.
      if (res.devResetUrl) window.location.assign(res.devResetUrl);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "EMAIL_TRANSPORT_NOT_CONFIGURED") {
        setError(t.auth.errorEmailDeliveryDisabled);
      } else {
        setError(describeError(err, t.auth.errorInvalid));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!isStrongEnough(password)) {
      setError(t.auth.errorPasswordWeak);
      return;
    }
    if (password !== confirmPassword) {
      setError(t.auth.errorPasswordMismatch);
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword(token.trim(), password);
      window.history.replaceState({}, "", window.location.pathname);
      setView("auth");
      setPassword("");
      setConfirmPassword("");
      setNotice(t.auth.resetDone);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "INVALID_EMAIL_TOKEN") {
        setError(t.auth.errorResetInvalid);
      } else {
        setError(describeError(err, t.auth.errorInvalid));
      }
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

  const isRegister = mode === "register";
  const backToSignIn = () => {
    setView("auth");
    setError(null);
    setNotice(null);
  };
  const heading =
    view === "forgot"
      ? t.auth.forgotTitle
      : view === "reset"
        ? t.auth.resetTitle
        : isRegister
          ? t.auth.registerTitle
          : t.auth.title;
  const subheading =
    view === "forgot"
      ? t.auth.forgotSubtitle
      : view === "reset"
        ? t.auth.resetSubtitle
        : isRegister
          ? t.auth.registerSubtitle
          : t.auth.subtitle;

  const { canPrompt, promptInstall } = usePwaInstall();

  return (
    <div className="min-h-dvh bg-[#f7f8fa] text-slate-900 flex flex-col">
      <a
        href="#top"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:rounded-lg focus:bg-slate-900 focus:px-4 focus:py-2 focus:text-white"
      >
        {t.skipToContent}
      </a>
      {/* Top commercial navigation bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur pt-safe">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <a href="#top" className="flex items-center gap-2.5 text-start">
            <img
              src="/icon.svg"
              alt=""
              width={36}
              height={36}
              className="w-9 h-9 rounded-xl shadow-xs shrink-0"
            />
            <span className="text-base font-bold tracking-tight text-slate-900">
              <Bdi>{t.appName}</Bdi>
            </span>
          </a>

          <nav aria-label="Landing sections" className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#how-it-works" className="hover:text-slate-950 transition">
              {t.landing.navHowItWorks}
            </a>
            <a href="#features" className="hover:text-slate-950 transition">
              {t.landing.navFeatures}
            </a>
            <a href="#privacy" className="hover:text-slate-950 transition">
              {t.landing.navPrivacy}
            </a>
          </nav>

          <div className="flex items-center gap-2">
            {canPrompt && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.install.cta}</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              <Globe className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">
                {locale === "he" ? t.switchToEnglish : t.switchToHebrew}
              </span>
              <span className="sm:hidden">{locale === "he" ? "EN" : "עב"}</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero + Auth Split Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-16 lg:py-20">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Value Proposition Column */}
            <div className="lg:col-span-7 space-y-6 text-start lg:pt-4">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.15]">
                {t.landing.heroHeadline}
              </h1>
              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
                {t.landing.heroSubtitle}
              </p>

              <ul className="space-y-3 pt-2">
                {[
                  { icon: CheckCircle2, text: t.landing.trustTruthful },
                  { icon: Cpu, text: t.landing.trustFree },
                  { icon: Smartphone, text: t.landing.trustMobile },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <li
                      key={item.text}
                      className="flex items-center gap-3 text-sm sm:text-base font-medium text-slate-800"
                    >
                      <span className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-700 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span>{item.text}</span>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Auth Card Column */}
            <div className="lg:col-span-5 w-full">
              <div className="w-full max-w-md mx-auto lg:ms-auto lg:me-0 bg-white rounded-2xl border border-slate-200/90 shadow-md shadow-slate-900/5 p-6 sm:p-8 space-y-6">
                <div className="space-y-1.5 text-start">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                    {heading}
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {subheading}
                  </p>
                </div>

                {view === "auth" && registrationEnabled && (
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={!isRegister}
                      onClick={() => switchMode("login")}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition cursor-pointer ${
                        isRegister
                          ? "text-slate-600 hover:bg-white/60"
                          : "bg-white text-slate-900 shadow-xs"
                      }`}
                    >
                      <LogIn className="w-4 h-4" aria-hidden="true" />
                      <span>{t.auth.signInTab}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isRegister}
                      onClick={() => switchMode("register")}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition cursor-pointer ${
                        isRegister
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:bg-white/60"
                      }`}
                    >
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                      <span>{t.auth.registerTab}</span>
                    </button>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
                  >
                    {notice}
                  </div>
                )}

                {authStatus.devModeEnabled && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-emerald-950">{t.auth.devLoginTitle}</p>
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

                {view === "auth" && (
                  <form onSubmit={handlePasswordSubmit} className="space-y-4">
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
                          autoComplete="email"
                          dir="ltr"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder={t.auth.emailPlaceholder}
                          className="w-full rounded-xl border border-slate-300 bg-white ps-10 pe-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                        />
                      </div>
                    </div>

                    {isRegister && (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="register-name"
                          className="block text-sm font-medium text-slate-700"
                        >
                          {t.auth.nameLabel}
                        </label>
                        <input
                          id="register-name"
                          type="text"
                          autoComplete="name"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder={t.auth.namePlaceholder}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label
                        htmlFor="login-password"
                        className="block text-sm font-medium text-slate-700"
                      >
                        {t.auth.passwordLabel}
                      </label>
                      <input
                        id="login-password"
                        type="password"
                        required
                        dir="ltr"
                        autoComplete={isRegister ? "new-password" : "current-password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t.auth.passwordPlaceholder}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                      />
                    </div>

                    {isRegister && (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="register-password-confirm"
                          className="block text-sm font-medium text-slate-700"
                        >
                          {t.auth.confirmPasswordLabel}
                        </label>
                        <input
                          id="register-password-confirm"
                          type="password"
                          required
                          dir="ltr"
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                        />
                      </div>
                    )}

                    {!isRegister && authStatus.emailDeliveryEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          setView("forgot");
                          setError(null);
                          setNotice(null);
                        }}
                        className="text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                      >
                        {t.auth.forgotPassword}
                      </button>
                    )}

                    {isRegister && (
                      <>
                        <p className="text-xs text-slate-600 leading-relaxed">{t.auth.passwordHint}</p>
                        <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={consentAccepted}
                            onChange={(e) => setConsentAccepted(e.target.checked)}
                            required
                            className="mt-0.5 h-4 w-4 accent-emerald-700 shrink-0"
                          />
                          <span>
                            {locale === "he" ? (
                              <>
                                מסירת הפרטים היא מרצון לשם ניהול מאגר הקריירה שלך (סעיף 11 לתיקון 13). קראתי ואישרתי את{" "}
                                <button
                                  type="button"
                                  onClick={() => onOpenLegal?.("privacy")}
                                  className="font-semibold text-emerald-800 underline cursor-pointer"
                                >
                                  מדיניות הפרטיות
                                </button>{" "}
                                ו
                                <button
                                  type="button"
                                  onClick={() => onOpenLegal?.("terms")}
                                  className="font-semibold text-emerald-800 underline cursor-pointer"
                                >
                                  תנאי השימוש
                                </button>
                                .
                              </>
                            ) : (
                              <>
                                Provided voluntarily to operate your career vault (Amendment 13 §11). I accept the{" "}
                                <button
                                  type="button"
                                  onClick={() => onOpenLegal?.("privacy")}
                                  className="font-semibold text-emerald-800 underline cursor-pointer"
                                >
                                  Privacy Policy
                                </button>{" "}
                                and{" "}
                                <button
                                  type="button"
                                  onClick={() => onOpenLegal?.("terms")}
                                  className="font-semibold text-emerald-800 underline cursor-pointer"
                                >
                                  Terms of Use
                                </button>
                                .
                              </>
                            )}
                          </span>
                        </label>
                      </>
                    )}

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition cursor-pointer"
                    >
                      {busy
                        ? isRegister
                          ? t.auth.registering
                          : t.auth.signingIn
                        : isRegister
                          ? t.auth.registerButton
                          : t.auth.signInButton}
                    </button>
                  </form>
                )}

                {view === "forgot" && (
                  <form onSubmit={handleForgotPassword} className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="forgot-email" className="block text-sm font-medium text-slate-700">
                        {t.auth.emailLabel}
                      </label>
                      <input
                        id="forgot-email"
                        type="email"
                        required
                        dir="ltr"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={t.auth.emailPlaceholder}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition cursor-pointer"
                    >
                      {busy ? t.auth.forgotSending : t.auth.forgotButton}
                    </button>
                    <button
                      type="button"
                      onClick={backToSignIn}
                      className="inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.auth.backToLogin}</span>
                    </button>
                  </form>
                )}

                {view === "reset" && (
                  <form onSubmit={handleResetPassword} className="space-y-4">
                    <div className="space-y-1.5">
                      <label htmlFor="reset-password" className="block text-sm font-medium text-slate-700">
                        {t.auth.newPasswordLabel}
                      </label>
                      <input
                        id="reset-password"
                        type="password"
                        required
                        dir="ltr"
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t.auth.passwordPlaceholder}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="reset-password-confirm"
                        className="block text-sm font-medium text-slate-700"
                      >
                        {t.auth.confirmPasswordLabel}
                      </label>
                      <input
                        id="reset-password-confirm"
                        type="password"
                        required
                        dir="ltr"
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                      />
                    </div>
                    <p className="text-xs text-slate-500 leading-relaxed">{t.auth.passwordHint}</p>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition cursor-pointer"
                    >
                      {busy ? t.auth.resetting : t.auth.resetButton}
                    </button>
                    <button
                      type="button"
                      onClick={backToSignIn}
                      className="inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.auth.backToLogin}</span>
                    </button>
                  </form>
                )}

                {view === "auth" && registrationEnabled && (
                  <button
                    type="button"
                    onClick={() => switchMode(isRegister ? "login" : "register")}
                    className="w-full text-center text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                  >
                    {isRegister ? t.auth.haveAccount : t.auth.noAccountYet}
                  </button>
                )}

                {view === "auth" && (
                  <details className="border-t border-slate-100 pt-4">
                    <summary className="cursor-pointer text-xs font-medium text-slate-600">
                      {t.auth.moreOptions}
                    </summary>
                    <form onSubmit={handleRequestMagicLink} className="mt-3 space-y-3">
                      <button
                        type="submit"
                        disabled={busy || !email.trim()}
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 transition cursor-pointer"
                      >
                        {busy ? t.auth.sending : t.auth.sendMagicLink}
                      </button>
                    </form>

                    {magicSent && (
                      <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                        <div>
                          <p className="text-sm font-semibold text-emerald-950">{t.auth.magicSentTitle}</p>
                          <p className="text-xs text-emerald-800 mt-0.5">{t.auth.magicSentDesc}</p>
                        </div>
                        {devMagicUrl && (
                          <div className="space-y-2">
                            <p className="text-xs font-medium text-emerald-900">{t.auth.devMagicLinkReady}</p>
                            <a
                              href={devMagicUrl}
                              className="inline-flex w-full items-center justify-center rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition"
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
                  </details>
                )}

                <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-100 pt-4">
                  {t.auth.accountsNote}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works Section */}
        <section
          id="how-it-works"
          className="border-t border-slate-200/80 bg-white py-14 sm:py-20"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2 text-start">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                {t.landing.howTitle}
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                {t.landing.howSubtitle}
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {[
                { title: t.landing.step1Title, body: t.landing.step1Body },
                { title: t.landing.step2Title, body: t.landing.step2Body },
                { title: t.landing.step3Title, body: t.landing.step3Body },
              ].map((step) => (
                <article
                  key={step.title}
                  className="rounded-2xl border border-slate-200/80 bg-[#f7f8fa] p-6 space-y-2.5 text-start"
                >
                  <h3 className="text-base font-bold text-slate-900">
                    {step.title}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {step.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Core Features Section */}
        <section id="features" className="py-14 sm:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 text-start">
              {t.landing.featuresTitle}
            </h2>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                { icon: BookOpen, title: t.landing.feat1Title, desc: t.landing.feat1Desc },
                { icon: FileDiff, title: t.landing.feat2Title, desc: t.landing.feat2Desc },
                { icon: Cpu, title: t.landing.feat3Title, desc: t.landing.feat3Desc },
                { icon: Lock, title: t.landing.feat4Title, desc: t.landing.feat4Desc },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <article
                    key={feat.title}
                    className="rounded-2xl border border-slate-200/80 bg-white p-6 space-y-3 shadow-2xs text-start"
                  >
                    <div className="w-10 h-10 rounded-xl bg-slate-900 text-emerald-400 flex items-center justify-center">
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">
                      {feat.title}
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {feat.desc}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Privacy & Free-Tier Guarantee Band */}
        <section id="privacy" className="pb-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="rounded-3xl bg-slate-900 text-slate-100 p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2 text-start max-w-3xl">
                <div className="inline-flex items-center gap-2 text-emerald-400 text-sm font-semibold">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>{t.settings.privacyTradeoffTitle}</span>
                </div>
                <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                  {t.settings.privacyTradeoffBody}
                </p>
              </div>
              <a
                href="#top"
                className="shrink-0 inline-flex items-center justify-center rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400 transition"
              >
                {t.auth.registerButton}
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200/80 bg-white py-6 pb-safe">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          <p>{t.landing.footerNote} · אביב אשכנזי (avivashke95@gmail.com)</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => onOpenLegal?.("a11y")} className="underline hover:text-slate-900 cursor-pointer">
              {locale === "he" ? 'הצהרת נגישות (ת"י 5568)' : "Accessibility (IS 5568)"}
            </button>
            <button type="button" onClick={() => onOpenLegal?.("privacy")} className="underline hover:text-slate-900 cursor-pointer">
              {locale === "he" ? "מדיניות פרטיות" : "Privacy"}
            </button>
            <button type="button" onClick={() => onOpenLegal?.("ai")} className="underline hover:text-slate-900 cursor-pointer">
              {locale === "he" ? "שקיפות AI ושוויון הזדמנויות" : "AI & Equal Employment"}
            </button>
            <span className="font-mono text-slate-600">
              <Bdi dir="ltr">jobi-web-efe.pages.dev</Bdi>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
