import { useState } from "react";
import type { FormEvent } from "react";
import { redactPii } from "@jobi/shared";
import type {
  FormAnswerCategory,
  KbFullSnapshot,
  LanguageProficiency,
  SkillCategory,
  SkillProficiency,
} from "@jobi/shared";
import {
  AlertTriangle,
  Award,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  UserCircle2,
  Wrench,
} from "lucide-react";
import { Bdi } from "../components/Bdi.js";
import { useI18n } from "../i18n/I18nContext.js";
import { ApiClientError, api } from "../lib/api.js";

type KbTab =
  | "profile"
  | "roles"
  | "achievements"
  | "skills"
  | "education"
  | "formAnswers";

interface KnowledgeBasePageProps {
  kb: KbFullSnapshot;
  onRefresh: () => Promise<void>;
}

export function KnowledgeBasePage({ kb, onRefresh }: KnowledgeBasePageProps) {
  const { t, locale } = useI18n();
  const [activeTab, setActiveTab] = useState<KbTab>("profile");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  // Conflict custom values map
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  // Profile form state
  const [headline, setHeadline] = useState(kb.profile.headline);
  const [summary, setSummary] = useState(kb.profile.summary);
  const [fullName, setFullName] = useState(kb.profile.contact.fullName ?? "");
  const [email, setEmail] = useState(kb.profile.contact.email ?? "");
  const [phone, setPhone] = useState(kb.profile.contact.phone ?? "");
  const [location, setLocation] = useState(kb.profile.contact.location ?? "");
  const [linkedinUrl, setLinkedinUrl] = useState(kb.profile.contact.linkedinUrl ?? "");
  const [githubUrl, setGithubUrl] = useState(kb.profile.contact.githubUrl ?? "");
  const [portfolioUrl, setPortfolioUrl] = useState(kb.profile.contact.portfolioUrl ?? "");

  // New Role form
  const [roleCompany, setRoleCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [roleStart, setRoleStart] = useState("");
  const [roleEnd, setRoleEnd] = useState("");
  const [roleCurrent, setRoleCurrent] = useState(false);
  const [roleBullets, setRoleBullets] = useState("");

  // New STAR Achievement form
  const [achTitle, setAchTitle] = useState("");
  const [achRoleId, setAchRoleId] = useState("");
  const [achSituation, setAchSituation] = useState("");
  const [achTask, setAchTask] = useState("");
  const [achAction, setAchAction] = useState("");
  const [achResult, setAchResult] = useState("");
  const [achMetrics, setAchMetrics] = useState("");

  // New Skill form
  const [skillName, setSkillName] = useState("");
  const [skillCategory, setSkillCategory] = useState<SkillCategory>("programming");
  const [skillProficiency, setSkillProficiency] = useState<SkillProficiency>("advanced");

  // New Education & Language forms
  const [eduInst, setEduInst] = useState("");
  const [eduDegree, setEduDegree] = useState("");
  const [eduField, setEduField] = useState("");
  const [eduStart, setEduStart] = useState("");
  const [eduEnd, setEduEnd] = useState("");
  const [langName, setLangName] = useState("");
  const [langProf, setLangProf] = useState<LanguageProficiency>("fluent");

  // New Stored Form Answer
  const [ansKey, setAnsKey] = useState("");
  const [ansLabel, setAnsLabel] = useState("");
  const [ansValue, setAnsValue] = useState("");
  const [ansCategory, setAnsCategory] = useState<FormAnswerCategory>("availability");

  const openConflicts = kb.conflicts.filter((c) => c.status === "open");

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onRefresh();
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2000);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    void runAction(async () => {
      await api.updateProfile({
        headline,
        summary,
        contact: {
          fullName,
          email,
          phone,
          location,
          linkedinUrl,
          githubUrl,
          portfolioUrl,
        },
      });
    });
  };

  const handleAddRole = (e: FormEvent) => {
    e.preventDefault();
    void runAction(async () => {
      await api.createRole({
        company: roleCompany,
        title: roleTitle,
        startDate: roleStart || null,
        endDate: roleCurrent ? "Present" : roleEnd || null,
        isCurrent: roleCurrent,
        bullets: roleBullets
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
        confidence: 1,
        verified: true,
      });
      setRoleCompany("");
      setRoleTitle("");
      setRoleStart("");
      setRoleEnd("");
      setRoleCurrent(false);
      setRoleBullets("");
    });
  };

  const handleAddAchievement = (e: FormEvent) => {
    e.preventDefault();
    void runAction(async () => {
      await api.createAchievement({
        roleId: achRoleId || null,
        title: achTitle,
        situation: achSituation,
        task: achTask,
        action: achAction,
        result: achResult,
        metrics: achMetrics
          .split(",")
          .map((m) => m.trim())
          .filter(Boolean),
        skills: [],
        confidence: 1,
        verified: true,
      });
      setAchTitle("");
      setAchSituation("");
      setAchTask("");
      setAchAction("");
      setAchResult("");
      setAchMetrics("");
    });
  };

  const handleAddSkill = (e: FormEvent) => {
    e.preventDefault();
    void runAction(async () => {
      await api.createSkill({
        name: skillName,
        category: skillCategory,
        proficiency: skillProficiency,
        confidence: 1,
        verified: true,
      });
      setSkillName("");
    });
  };

  const handleAddEducation = (e: FormEvent) => {
    e.preventDefault();
    void runAction(async () => {
      await api.createEducation({
        institution: eduInst,
        degree: eduDegree,
        fieldOfStudy: eduField || null,
        startDate: eduStart || null,
        endDate: eduEnd || null,
        confidence: 1,
        verified: true,
      });
      setEduInst("");
      setEduDegree("");
      setEduField("");
      setEduStart("");
      setEduEnd("");
    });
  };

  const handleAddLanguage = (e: FormEvent) => {
    e.preventDefault();
    void runAction(async () => {
      await api.createLanguage({
        language: langName,
        proficiency: langProf,
        verified: true,
      });
      setLangName("");
    });
  };

  const handleAddFormAnswer = (e: FormEvent) => {
    e.preventDefault();
    void runAction(async () => {
      await api.createFormAnswer({
        answerKey: ansKey,
        label: ansLabel,
        value: ansValue,
        category: ansCategory,
        verified: true,
      });
      setAnsKey("");
      setAnsLabel("");
      setAnsValue("");
    });
  };

  const piiPreviewSample = [fullName, email, phone, location]
    .filter(Boolean)
    .join(" | ");
  const redactedPreview = piiPreviewSample
    ? redactPii(piiPreviewSample).redacted
    : "";

  const tabs: Array<{ id: KbTab; label: string; icon: typeof UserCircle2; count?: number }> = [
    { id: "profile", label: t.kb.tabs.profile, icon: UserCircle2 },
    { id: "roles", label: t.kb.tabs.roles, icon: Briefcase, count: kb.roles.length },
    {
      id: "achievements",
      label: t.kb.tabs.achievements,
      icon: Award,
      count: kb.achievements.length,
    },
    { id: "skills", label: t.kb.tabs.skills, icon: Wrench, count: kb.skills.length },
    {
      id: "education",
      label: t.kb.tabs.education,
      icon: GraduationCap,
      count: kb.education.length + kb.languages.length,
    },
    {
      id: "formAnswers",
      label: t.kb.tabs.formAnswers,
      icon: ClipboardList,
      count: kb.formAnswers.length,
    },
  ];

  const formTemplates =
    locale === "he"
      ? [
          {
            key: "notice_period",
            label: "תקופת הודעה מוקדמת",
            category: "availability" as FormAnswerCategory,
          },
          {
            key: "salary_expectations",
            label: "ציפיות שכר (ברוטו חודשי)",
            category: "compensation" as FormAnswerCategory,
          },
          {
            key: "work_authorization",
            label: "אישור עבודה / אזרחות",
            category: "work_authorization" as FormAnswerCategory,
          },
          {
            key: "work_mode",
            label: "העדפת עבודה (היברידי / מרחוק / משרד)",
            category: "logistics" as FormAnswerCategory,
          },
        ]
      : [
          {
            key: "notice_period",
            label: "Notice period / Earliest start date",
            category: "availability" as FormAnswerCategory,
          },
          {
            key: "salary_expectations",
            label: "Salary expectations",
            category: "compensation" as FormAnswerCategory,
          },
          {
            key: "work_authorization",
            label: "Work authorization",
            category: "work_authorization" as FormAnswerCategory,
          },
          {
            key: "work_mode",
            label: "Remote / Hybrid preference",
            category: "logistics" as FormAnswerCategory,
          },
        ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900">{t.kb.title}</h1>
          <p className="text-sm text-slate-600">{t.kb.subtitle}</p>
        </div>
        {savedToast && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {t.saved}
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {/* Open Conflicts Resolver Banner */}
      {openConflicts.length > 0 && (
        <section className="rounded-2xl border-2 border-amber-300 bg-amber-50/80 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-bold text-amber-950">
                {t.kb.conflictsAlertTitle} ({openConflicts.length})
              </h2>
              <p className="text-xs text-amber-900 mt-0.5">
                {t.kb.conflictsAlertDesc}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {openConflicts.map((conflict) => (
              <div
                key={conflict.id}
                className="rounded-xl border border-amber-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900">
                    <Bdi>{conflict.entityLabel}</Bdi> —{" "}
                    <span className="font-mono text-xs bg-amber-100 text-amber-900 px-2 py-0.5 rounded">
                      {conflict.fieldName}
                    </span>
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <p className="font-semibold text-slate-500">
                      {t.kb.existingVal}
                    </p>
                    <p className="text-sm font-semibold text-slate-900">
                      <Bdi>{conflict.existingValue || "—"}</Bdi>
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(async () => {
                          await api.resolveConflict(conflict.id, {
                            resolution: "keep_existing",
                          });
                        })
                      }
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      {t.kb.keepExisting}
                    </button>
                  </div>

                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
                    <p className="font-semibold text-indigo-700">
                      {t.kb.incomingVal}
                    </p>
                    <p className="text-sm font-semibold text-slate-900">
                      <Bdi>{conflict.incomingValue || "—"}</Bdi>
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(async () => {
                          await api.resolveConflict(conflict.id, {
                            resolution: "use_incoming",
                          });
                        })
                      }
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                    >
                      {t.kb.useIncoming}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    placeholder={t.kb.customValue}
                    value={customValues[conflict.id] ?? ""}
                    onChange={(e) =>
                      setCustomValues((prev) => ({
                        ...prev,
                        [conflict.id]: e.target.value,
                      }))
                    }
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !(customValues[conflict.id] ?? "").trim()}
                    onClick={() =>
                      void runAction(async () => {
                        await api.resolveConflict(conflict.id, {
                          resolution: "custom",
                          customValue: (customValues[conflict.id] ?? "").trim(),
                        });
                      })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    {t.kb.applyCustom}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section tabs */}
      <div
        role="tablist"
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-3"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition cursor-pointer ${
                active
                  ? "bg-slate-900 text-white"
                  : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                    active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Profile & Contact */}
      {activeTab === "profile" && (
        <form
          onSubmit={handleSaveProfile}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 space-y-5 shadow-2xs"
        >
          <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
            <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t.kb.profileEncryptedNote}</span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
              <span>{t.kb.headline}</span>
              <input
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
              <span>{t.kb.summary}</span>
              <textarea
                rows={4}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.kb.fullName}</span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.kb.email}</span>
              <input
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.kb.phone}</span>
              <input
                type="text"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.kb.location}</span>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.kb.linkedin}</span>
              <input
                type="url"
                dir="ltr"
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.kb.github}</span>
              <input
                type="url"
                dir="ltr"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
              <span>{t.kb.portfolio}</span>
              <input
                type="url"
                dir="ltr"
                value={portfolioUrl}
                onChange={(e) => setPortfolioUrl(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </label>
          </div>

          {redactedPreview && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
              <p className="text-[11px] font-semibold text-slate-500">
                {t.kb.piiPreviewTitle}
              </p>
              <p className="text-xs font-mono text-slate-700">
                <Bdi>{redactedPreview}</Bdi>
              </p>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {busy ? t.saving : t.save}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: Roles */}
      {activeTab === "roles" && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddRole}
            className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs"
          >
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-600" />
              {t.kb.addRole}
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                placeholder={t.kb.roleTitle}
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                placeholder={t.kb.company}
                value={roleCompany}
                onChange={(e) => setRoleCompany(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder={t.kb.startDate}
                value={roleStart}
                onChange={(e) => setRoleStart(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                disabled={roleCurrent}
                placeholder={t.kb.endDate}
                value={roleCurrent ? "Present" : roleEnd}
                onChange={(e) => setRoleEnd(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={roleCurrent}
                onChange={(e) => setRoleCurrent(e.target.checked)}
              />
              <span>{t.kb.isCurrent}</span>
            </label>
            <textarea
              rows={2}
              placeholder={t.kb.bullets}
              value={roleBullets}
              onChange={(e) => setRoleBullets(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              {t.add}
            </button>
          </form>

          {kb.roles.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">
              {t.kb.emptySection}
            </p>
          ) : (
            <div className="grid gap-3">
              {kb.roles.map((role) => (
                <article
                  key={role.id}
                  className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-2.5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        <Bdi>{role.title}</Bdi> ·{" "}
                        <span className="text-indigo-700">
                          <Bdi>{role.company}</Bdi>
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        <Bdi>
                          {role.startDate || "?"} —{" "}
                          {role.isCurrent ? "Present" : role.endDate || "?"}
                        </Bdi>{" "}
                        · {t.confidence}: {Math.round(role.confidence * 100)}%
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            await api.updateRole(role.id, {
                              verified: !role.verified,
                            });
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                          role.verified
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{role.verified ? t.verified : t.verify}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            await api.deleteRole(role.id);
                          })
                        }
                        aria-label={t.delete}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {role.bullets.length > 0 && (
                    <ul className="list-disc ps-5 space-y-1 text-xs sm:text-sm text-slate-700">
                      {role.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: STAR Achievements */}
      {activeTab === "achievements" && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddAchievement}
            className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs"
          >
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              {t.kb.addAchievement}
            </h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder={t.kb.achTitle}
                value={achTitle}
                onChange={(e) => setAchTitle(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={achRoleId}
                onChange={(e) => setAchRoleId(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">{t.kb.linkedRole} —</option>
                {kb.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} @ {r.company}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder={t.kb.situation}
                value={achSituation}
                onChange={(e) => setAchSituation(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder={t.kb.task}
                value={achTask}
                onChange={(e) => setAchTask(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder={t.kb.action}
                value={achAction}
                onChange={(e) => setAchAction(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder={t.kb.result}
                value={achResult}
                onChange={(e) => setAchResult(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <input
              type="text"
              placeholder={t.kb.metrics}
              value={achMetrics}
              onChange={(e) => setAchMetrics(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              {t.add}
            </button>
          </form>

          {kb.achievements.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">
              {t.kb.emptySection}
            </p>
          ) : (
            <div className="grid gap-3">
              {kb.achievements.map((ach) => (
                <article
                  key={ach.id}
                  className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      {ach.title}
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            await api.updateAchievement(ach.id, {
                              verified: !ach.verified,
                            });
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                          ach.verified
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{ach.verified ? t.verified : t.verify}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            await api.deleteAchievement(ach.id);
                          })
                        }
                        aria-label={t.delete}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2 text-xs">
                    {ach.situation && (
                      <div className="rounded-lg bg-slate-50 p-2.5">
                        <span className="font-bold text-slate-500">S: </span>
                        {ach.situation}
                      </div>
                    )}
                    {ach.task && (
                      <div className="rounded-lg bg-slate-50 p-2.5">
                        <span className="font-bold text-slate-500">T: </span>
                        {ach.task}
                      </div>
                    )}
                    {ach.action && (
                      <div className="rounded-lg bg-slate-50 p-2.5">
                        <span className="font-bold text-slate-500">A: </span>
                        {ach.action}
                      </div>
                    )}
                    {ach.result && (
                      <div className="rounded-lg bg-emerald-50/70 p-2.5">
                        <span className="font-bold text-emerald-700">R: </span>
                        {ach.result}
                      </div>
                    )}
                  </div>

                  {ach.metrics.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {ach.metrics.map((m, i) => (
                        <span
                          key={i}
                          className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-xs font-semibold text-indigo-800"
                        >
                          <Bdi>{m}</Bdi>
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Skills */}
      {activeTab === "skills" && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddSkill}
            className="rounded-2xl border border-slate-200/80 bg-white p-5 flex flex-wrap items-end gap-3 shadow-2xs"
          >
            <input
              type="text"
              required
              placeholder={t.kb.skillName}
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              className="flex-1 min-w-[160px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={skillCategory}
              onChange={(e) => setSkillCategory(e.target.value as SkillCategory)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="programming">Programming</option>
              <option value="cloud_devops">Cloud / DevOps</option>
              <option value="data_ai">Data / AI</option>
              <option value="product_design">Product / Design</option>
              <option value="leadership">Leadership</option>
              <option value="tools">Tools</option>
              <option value="domain">Domain</option>
              <option value="other">Other</option>
            </select>
            <select
              value={skillProficiency}
              onChange={(e) =>
                setSkillProficiency(e.target.value as SkillProficiency)
              }
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
              <option value="expert">Expert</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              {t.kb.addSkill}
            </button>
          </form>

          {kb.skills.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">
              {t.kb.emptySection}
            </p>
          ) : (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 flex flex-wrap gap-2 shadow-2xs">
              {kb.skills.map((skill) => (
                <div
                  key={skill.id}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${
                    skill.verified
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                      : "border-slate-200 bg-slate-50 text-slate-800"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        await api.updateSkill(skill.id, {
                          verified: !skill.verified,
                        });
                      })
                    }
                    className="inline-flex items-center gap-1 cursor-pointer"
                    title={skill.verified ? t.verified : t.verify}
                  >
                    <CheckCircle2
                      className={`w-3.5 h-3.5 ${
                        skill.verified ? "text-emerald-600" : "text-slate-300"
                      }`}
                    />
                    <Bdi>{skill.name}</Bdi>
                  </button>
                  <span className="text-[10px] text-slate-500 uppercase">
                    {skill.proficiency}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        await api.deleteSkill(skill.id);
                      })
                    }
                    aria-label={t.delete}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Education & Languages */}
      {activeTab === "education" && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <form
              onSubmit={handleAddEducation}
              className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs"
            >
              <h2 className="text-sm font-bold text-slate-900">
                {t.kb.addEducation}
              </h2>
              <input
                type="text"
                required
                placeholder={t.kb.institution}
                value={eduInst}
                onChange={(e) => setEduInst(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder={t.kb.degree}
                  value={eduDegree}
                  onChange={(e) => setEduDegree(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder={t.kb.fieldOfStudy}
                  value={eduField}
                  onChange={(e) => setEduField(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder={t.kb.startDate}
                  value={eduStart}
                  onChange={(e) => setEduStart(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder={t.kb.endDate}
                  value={eduEnd}
                  onChange={(e) => setEduEnd(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {t.add}
              </button>
            </form>

            <div className="space-y-2.5">
              {kb.education.map((edu) => (
                <article
                  key={edu.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 flex items-start justify-between gap-3"
                >
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      <Bdi>{edu.institution}</Bdi>
                    </h3>
                    <p className="text-xs text-slate-600">
                      <Bdi>
                        {[edu.degree, edu.fieldOfStudy].filter(Boolean).join(" — ")}
                      </Bdi>
                    </p>
                    {(edu.startDate || edu.endDate) && (
                      <p className="text-xs text-slate-400 mt-0.5">
                        <Bdi>
                          {edu.startDate || ""} — {edu.endDate || ""}
                        </Bdi>
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        await api.deleteEducation(edu.id);
                      })
                    }
                    aria-label={t.delete}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </article>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <form
              onSubmit={handleAddLanguage}
              className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs"
            >
              <h2 className="text-sm font-bold text-slate-900">
                {t.kb.addLanguage}
              </h2>
              <div className="flex gap-2.5">
                <input
                  type="text"
                  required
                  placeholder={t.kb.languageName}
                  value={langName}
                  onChange={(e) => setLangName(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={langProf}
                  onChange={(e) =>
                    setLangProf(e.target.value as LanguageProficiency)
                  }
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="native">Native</option>
                  <option value="fluent">Fluent</option>
                  <option value="professional">Professional</option>
                  <option value="conversational">Conversational</option>
                  <option value="basic">Basic</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {t.add}
              </button>
            </form>

            <div className="space-y-2">
              {kb.languages.map((lang) => (
                <div
                  key={lang.id}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex items-center justify-between"
                >
                  <div>
                    <span className="text-sm font-semibold text-slate-900">
                      <Bdi>{lang.language}</Bdi>
                    </span>
                    <span className="ms-2 text-xs text-slate-500 capitalize">
                      {lang.proficiency}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        await api.deleteLanguage(lang.id);
                      })
                    }
                    aria-label={t.delete}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: Stored Form Answers */}
      {activeTab === "formAnswers" && (
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-slate-600 bg-indigo-50/70 border border-indigo-200 rounded-xl p-3.5">
            {t.kb.formAnswersIntro}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">
              {t.kb.quickTemplates}
            </span>
            {formTemplates.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={() => {
                  setAnsKey(tpl.key);
                  setAnsLabel(tpl.label);
                  setAnsCategory(tpl.category);
                }}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                + {tpl.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleAddFormAnswer}
            className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs"
          >
            <h2 className="text-sm font-bold text-slate-900">
              {t.kb.addFormAnswer}
            </h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                dir="ltr"
                placeholder={t.kb.answerKey}
                value={ansKey}
                onChange={(e) =>
                  setAnsKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))
                }
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
              />
              <input
                type="text"
                required
                placeholder={t.kb.answerLabel}
                value={ansLabel}
                onChange={(e) => setAnsLabel(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <textarea
              rows={2}
              required
              placeholder={t.kb.answerValue}
              value={ansValue}
              onChange={(e) => setAnsValue(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {t.save}
            </button>
          </form>

          <div className="grid gap-2.5">
            {kb.formAnswers.map((ans) => (
              <div
                key={ans.id}
                className="rounded-xl border border-slate-200 bg-white p-4 flex items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {ans.label}
                    </span>
                    <span className="font-mono text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                      <Bdi dir="ltr">{ans.answerKey}</Bdi>
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">{ans.value}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void runAction(async () => {
                      await api.deleteFormAnswer(ans.id);
                    })
                  }
                  aria-label={t.delete}
                  className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
