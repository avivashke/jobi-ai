import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CoachMode,
  CoachSuggestion,
  KbFullSnapshot,
  LlmRouterStatusResponse,
} from "@jobi/shared";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clock,
  Loader2,
  MessageSquarePlus,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useI18n } from "../i18n/I18nContext.js";
import { ApiClientError, api, type CoachSessionDetail } from "../lib/api.js";

const COACH_MODES: CoachMode[] = [
  "deep_dive_role",
  "find_hidden_skills",
  "interview_prep",
  "improve_master_cv",
];

interface CareerCoachPageProps {
  kb: KbFullSnapshot;
  onKbChanged: () => void;
}

function suggestionSummary(
  suggestion: CoachSuggestion,
  t: ReturnType<typeof useI18n>["t"],
): { title: string; detail: string } {
  const p = suggestion.payload;
  const str = (key: string): string =>
    typeof p[key] === "string" ? (p[key] as string) : "";

  switch (suggestion.toolName) {
    case "add_achievement": {
      const metrics = Array.isArray(p.metrics)
        ? (p.metrics as unknown[]).filter((m): m is string => typeof m === "string")
        : [];
      return {
        title: str("title") || t.coach.suggestionTypes.add_achievement,
        detail: [str("result"), metrics.join(" · ")].filter(Boolean).join(" — "),
      };
    }
    case "update_skill":
      return {
        title: `${str("name")} · ${str("proficiency")}`,
        detail: [str("category"), str("yearsExperience")]
          .filter(Boolean)
          .join(" · "),
      };
    case "flag_conflict":
      return {
        title: `${str("entityLabel")} · ${str("fieldName")}`,
        detail: [str("existingValue") || "—", "→", str("incomingValue")]
          .filter(Boolean)
          .join(" "),
      };
    case "add_preference":
      return {
        title: str("label") || t.coach.suggestionTypes.add_preference,
        detail: str("value"),
      };
    default:
      return { title: suggestion.toolName, detail: "" };
  }
}

export function CareerCoachPage({ kb, onKbChanged }: CareerCoachPageProps) {
  const { t, locale } = useI18n();

  const [sessions, setSessions] = useState<CoachSessionDetail["session"][]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CoachSessionDetail | null>(null);
  const [status, setStatus] = useState<LlmRouterStatusResponse | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showStatus, setShowStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [busySuggestionId, setBusySuggestionId] = useState<string | null>(null);

  const [mode, setMode] = useState<CoachMode>("deep_dive_role");
  const [targetRoleId, setTargetRoleId] = useState("");
  const [targetJobText, setTargetJobText] = useState("");
  const [localOnly, setLocalOnly] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await api.getCoachStatus());
    } catch {
      // status panel is non-fatal
    }
  }, []);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await api.listCoachSessions();
      setSessions(res.sessions);
      setActiveId((prev) => prev ?? res.sessions[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t.coach.loadError);
    } finally {
      setLoadingSessions(false);
    }
  }, [t.coach.loadError]);

  useEffect(() => {
    void loadSessions();
    void refreshStatus();
  }, [loadSessions, refreshStatus]);

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    void api
      .getCoachSession(activeId)
      .then((res) => {
        if (!cancelled) {
          setDetail(res);
          setFollowUps([]);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiClientError ? err.message : t.coach.loadError);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, t.coach.loadError]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [detail?.messages.length, sending]);

  const handleCreate = async () => {
    setCreating(true);
    setError(null);
    try {
      const res = await api.createCoachSession({
        mode,
        targetRoleId: targetRoleId || null,
        targetJobText: targetJobText.trim() ? targetJobText.trim() : null,
        localOnly,
        language: locale,
      });
      setSessions((prev) => [res.session, ...prev]);
      setActiveId(res.session.id);
      setShowNew(false);
      setTargetJobText("");
      await refreshStatus();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t.coach.loadError);
    } finally {
      setCreating(false);
    }
  };

  const handleSend = async () => {
    const content = draft.trim();
    if (!content || !activeId || sending) return;
    setSending(true);
    setError(null);
    setDraft("");
    try {
      const res = await api.sendCoachMessage(activeId, {
        content,
        localOnly: detail?.session.localOnly,
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              messages: [...prev.messages, res.userMessage, res.assistantMessage],
              suggestions: [...prev.suggestions, ...res.assistantMessage.suggestions],
            }
          : prev,
      );
      setFollowUps(res.followUpQuestions);
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeId
            ? {
                ...s,
                updatedAt: res.assistantMessage.createdAt,
                messageCount: s.messageCount + 2,
                pendingSuggestionsCount:
                  s.pendingSuggestionsCount + res.assistantMessage.suggestions.length,
              }
            : s,
        ),
      );
      await refreshStatus();
    } catch (err) {
      setDraft(content);
      setError(
        err instanceof ApiClientError
          ? err.status === 429
            ? `${t.coach.quotaTitle}: ${err.message}`
            : err.message
          : t.coach.sendError,
      );
    } finally {
      setSending(false);
    }
  };

  const handleSuggestion = async (
    suggestion: CoachSuggestion,
    action: "accept" | "dismiss",
  ) => {
    setBusySuggestionId(suggestion.id);
    setError(null);
    try {
      if (action === "accept") {
        await api.acceptCoachSuggestion(suggestion.id);
        onKbChanged();
      } else {
        await api.dismissCoachSuggestion(suggestion.id);
      }
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              suggestions: prev.suggestions.map((s) =>
                s.id === suggestion.id
                  ? { ...s, status: action === "accept" ? "accepted" : "dismissed" }
                  : s,
              ),
            }
          : prev,
      );
      setSessions((prev) =>
        prev.map((s) =>
          s.id === suggestion.sessionId
            ? {
                ...s,
                pendingSuggestionsCount: Math.max(0, s.pendingSuggestionsCount - 1),
              }
            : s,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t.coach.loadError);
    } finally {
      setBusySuggestionId(null);
    }
  };

  const handleDeleteSession = async (id: string) => {
    if (!globalThis.confirm(t.coach.confirmDelete)) return;
    try {
      await api.deleteCoachSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeId === id) {
        setActiveId(null);
        setDetail(null);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t.coach.loadError);
    }
  };

  const activeSession = detail?.session ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900">{t.coach.title}</h1>
          <p className="text-sm text-slate-600 max-w-2xl">{t.coach.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowStatus((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            {t.coach.providerTitle}
          </button>
          <button
            type="button"
            onClick={() => setShowNew((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {t.coach.newSession}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {status && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
              {t.coach.usageToday}: {status.usageToday.totalCalls}
            </span>
            <span>
              {t.coach.cacheHits}: {status.usageToday.cacheHits}
            </span>
            <span>
              {t.coach.piiRedactions}: {status.usageToday.piiRedactions}
            </span>
            <span className="inline-flex items-center gap-1">
              {[...status.providers].filter((p) => p.configured).length}/{status.providers.length}{" "}
              {t.coach.configured}
            </span>
            {status.allExhausted && (
              <span className="font-semibold text-rose-700">
                {t.coach.allExhausted}
                {status.nextResumeTime ? ` (${status.nextResumeTime})` : ""}
              </span>
            )}
          </div>

          {showStatus && (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 pt-3 border-t border-slate-100">
              {status.providers.map((p) => (
                <li
                  key={p.id}
                  className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 truncate">
                      {p.label}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate" dir="ltr">
                      {p.model}
                    </p>
                  </div>
                  <div className="text-end shrink-0">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        p.quotaExhausted
                          ? "bg-rose-100 text-rose-700"
                          : p.configured
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {p.quotaExhausted
                        ? t.coach.exhausted
                        : p.configured
                          ? t.coach.configured
                          : t.coach.notConfigured}
                    </span>
                    {p.quotaExhausted && p.resumesAtTime && (
                      <p className="mt-1 text-[10px] text-slate-500 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {t.coach.resumesAt} {p.resumesAtTime}
                      </p>
                    )}
                    {p.localSafe && (
                      <p className="mt-0.5 text-[10px] text-emerald-700 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                        {t.coach.localSafe}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {showNew && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4 shadow-2xs">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-5 h-5 text-indigo-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">{t.coach.newSession}</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold text-slate-700">{t.coach.mode}</span>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as CoachMode)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 cursor-pointer"
              >
                {COACH_MODES.map((m) => (
                  <option key={m} value={m}>
                    {t.coach.modes[m]}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold text-slate-700">
                {t.coach.targetRole}
              </span>
              <select
                value={targetRoleId}
                onChange={(e) => setTargetRoleId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 cursor-pointer"
              >
                <option value="">{t.coach.targetRoleNone}</option>
                {kb.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} @ {r.company}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-slate-700">
              {t.coach.targetJob}
            </span>
            <textarea
              value={targetJobText}
              onChange={(e) => setTargetJobText(e.target.value)}
              rows={4}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
              placeholder={t.coach.targetJobPlaceholder}
            />
          </label>

          <label className="flex items-start gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={localOnly}
              onChange={(e) => setLocalOnly(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold">{t.coach.localOnly}</span>
              <span className="block text-slate-500">{t.coach.localOnlyHint}</span>
            </span>
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {creating && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {creating ? t.coach.starting : t.coach.start}
            </button>
          </div>
        </section>
      )}

      <div className="grid lg:grid-cols-[280px_1fr] gap-4 items-start">
        {/* Session list */}
        <aside className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs space-y-2">
          <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {t.coach.sessions}
          </p>
          {loadingSessions ? (
            <p className="px-1 py-4 text-xs text-slate-500">{t.loading}</p>
          ) : sessions.length === 0 ? (
            <p className="px-1 py-4 text-xs text-slate-500">{t.coach.noSessions}</p>
          ) : (
            <ul className="space-y-1">
              {sessions.map((s) => (
                <li key={s.id}>
                  <div
                    className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 ${
                      activeId === s.id ? "bg-slate-900 text-white" : "hover:bg-slate-100"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveId(s.id)}
                      className="flex-1 min-w-0 text-start cursor-pointer"
                    >
                      <span className="block truncate text-xs font-semibold">
                        {s.title}
                      </span>
                      <span
                        className={`block text-[10px] ${
                          activeId === s.id ? "text-slate-300" : "text-slate-500"
                        }`}
                      >
                        {t.coach.modes[s.mode]} · {s.messageCount}
                        {s.pendingSuggestionsCount > 0 && (
                          <span className="ms-1 font-bold text-amber-600">
                            {s.pendingSuggestionsCount}
                          </span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSession(s.id)}
                      title={t.coach.deleteSession}
                      aria-label={t.coach.deleteSession}
                      className={`p-1 rounded-md cursor-pointer ${
                        activeId === s.id
                          ? "text-slate-400 hover:text-white"
                          : "text-slate-400 hover:text-rose-600"
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <p className="px-1 pt-2 text-[11px] leading-relaxed text-slate-500 border-t border-slate-100">
            {t.coach.hint}
          </p>
        </aside>

        {/* Thread */}
        <section className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs flex flex-col min-h-[420px] lg:min-h-[560px]">
          {!activeId ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
              <MessageSquarePlus className="w-8 h-8 text-slate-300" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-700">{t.coach.noSessions}</p>
              <button
                type="button"
                onClick={() => setShowNew(true)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                {t.coach.newSession}
              </button>
            </div>
          ) : (
            <>
              {loadingDetail && !detail ? (
                <div className="flex-1 flex items-center justify-center text-sm text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  {t.loading}
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {activeSession && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                        {t.coach.modes[activeSession.mode]}
                      </span>
                      {activeSession.localOnly && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                          {t.coach.localOnlyBadge}
                        </span>
                      )}
                      {activeSession.targetRoleId && (
                        <span className="truncate">
                          {kb.roles.find((r) => r.id === activeSession.targetRoleId)?.title}
                        </span>
                      )}
                    </div>
                  )}

                  {detail && detail.messages.length === 0 && (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center">
                      <p className="text-xs font-semibold text-slate-700">
                        {t.coach.emptyThread}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">{detail.openingHint}</p>
                    </div>
                  )}

                  {detail?.messages.map((m) => (
                    <article
                      key={m.id}
                      className={`flex ${m.role === "assistant" ? "justify-start" : "justify-end"}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                          m.role === "assistant"
                            ? "bg-slate-100 text-slate-900"
                            : "bg-slate-900 text-white"
                        }`}
                      >
                        {m.content}

                        {m.role === "assistant" && m.provider && (
                          <p
                            className="mt-2 text-[10px] text-slate-500 inline-flex items-center gap-1"
                            dir="ltr"
                          >
                            <Zap className="w-3 h-3" aria-hidden="true" />
                            {m.provider} · {m.model}
                            {m.piiRedactedCount > 0 && (
                              <span className="ms-1">
                                · {m.piiRedactedCount} PII
                              </span>
                            )}
                          </p>
                        )}

                        {m.suggestions.length > 0 && (
                          <div className="mt-3 space-y-2">
                            {m.suggestions.map((s) => {
                              const summary = suggestionSummary(s, t);
                              const resolved = s.status !== "pending";
                              return (
                                <div
                                  key={s.id}
                                  className={`rounded-xl border p-3 bg-white ${
                                    s.status === "accepted"
                                      ? "border-emerald-200"
                                      : s.status === "dismissed"
                                        ? "border-slate-200 opacity-70"
                                        : "border-amber-200"
                                  }`}
                                >
                                  <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wide">
                                    {t.coach.suggestionTitle}
                                  </p>
                                  <p className="mt-1 text-xs font-semibold text-slate-900">
                                    {summary.title}
                                  </p>
                                  {summary.detail && (
                                    <p className="mt-0.5 text-xs text-slate-700">
                                      {summary.detail}
                                    </p>
                                  )}
                                  <p className="mt-1 text-[11px] text-slate-500">
                                    {s.rationale}
                                  </p>
                                  <p className="mt-1 text-[10px] text-slate-400">
                                    {t.coach.needsVerification}
                                  </p>

                                  {resolved ? (
                                    <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                      {s.status === "accepted"
                                        ? t.coach.applied
                                        : t.coach.dismissed}
                                    </p>
                                  ) : (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() => void handleSuggestion(s, "accept")}
                                        disabled={busySuggestionId === s.id}
                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                                      >
                                        {busySuggestionId === s.id ? (
                                          <Loader2
                                            className="w-3.5 h-3.5 animate-spin"
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                        )}
                                        {t.coach.accept}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleSuggestion(s, "dismiss")}
                                        disabled={busySuggestionId === s.id}
                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                                      >
                                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                                        {t.coach.dismiss}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </article>
                  ))}

                  {sending && (
                    <div className="flex justify-start">
                      <div className="rounded-2xl bg-slate-100 px-4 py-2.5 text-sm text-slate-600 inline-flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        {t.coach.thinking}
                      </div>
                    </div>
                  )}

                  {followUps.length > 0 && !sending && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500">
                        {t.coach.followUps}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {followUps.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => setDraft(q)}
                            className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div ref={threadEndRef} />
                </div>
              )}

              <div className="border-t border-slate-200/80 p-3 space-y-2">
                <div className="flex items-end gap-2">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    rows={2}
                    placeholder={t.coach.composerPlaceholder}
                    className="flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={sending || draft.trim().length === 0}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden="true" />
                    )}
                    {t.coach.send}
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 inline-flex items-center gap-1">
                  <ChevronDown className="w-3 h-3 rotate-180" aria-hidden="true" />
                  {t.coach.sendHint}
                </p>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
