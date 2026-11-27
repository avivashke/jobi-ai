import type { DocumentRecord, KbFullSnapshot } from "@jobi/shared";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  FileText,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { AppPage } from "../components/Layout.js";
import { useI18n } from "../i18n/I18nContext.js";

interface OverviewPageProps {
  kb: KbFullSnapshot;
  documents: DocumentRecord[];
  onNavigate: (page: AppPage) => void;
}

export function OverviewPage({ kb, documents, onNavigate }: OverviewPageProps) {
  const { t, dir } = useI18n();
  const ArrowIcon = dir === "rtl" ? ArrowLeft : ArrowRight;

  const hasDocs = documents.length > 0;
  const conflictsCleared = hasDocs && kb.stats.openConflicts === 0;
  const hasVerifiedAndAnswers =
    kb.stats.verifiedFacts > 0 || kb.formAnswers.length > 0;

  const wizardSteps = [
    {
      done: hasDocs,
      title: t.overview.step1Title,
      desc: t.overview.step1Desc,
      action: t.overview.step1Action,
      target: "upload" as AppPage,
    },
    {
      done: conflictsCleared,
      title: t.overview.step2Title,
      desc: t.overview.step2Desc,
      action: t.overview.step2Action,
      target: "kb" as AppPage,
      highlight: kb.stats.openConflicts > 0,
    },
    {
      done: hasVerifiedAndAnswers,
      title: t.overview.step3Title,
      desc: t.overview.step3Desc,
      action: t.overview.step3Action,
      target: "kb" as AppPage,
    },
    {
      done: false,
      title: t.overview.step4Title,
      desc: t.overview.step4Desc,
      action: t.overview.step4Action,
      target: "settings" as AppPage,
    },
  ];

  const statCards = [
    {
      label: t.overview.statsDocs,
      value: kb.stats.documentsCount,
      icon: FileText,
      tone: "text-indigo-700 bg-indigo-50",
    },
    {
      label: t.overview.statsFacts,
      value: kb.stats.totalFacts,
      icon: BookOpen,
      tone: "text-slate-700 bg-slate-100",
    },
    {
      label: t.overview.statsVerified,
      value: kb.stats.verifiedFacts,
      icon: CheckCircle2,
      tone: "text-emerald-700 bg-emerald-50",
    },
    {
      label: t.overview.statsConflicts,
      value: kb.stats.openConflicts,
      icon: AlertTriangle,
      tone:
        kb.stats.openConflicts > 0
          ? "text-amber-700 bg-amber-50"
          : "text-slate-500 bg-slate-100",
    },
  ];

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
          {t.overview.welcome}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 max-w-2xl">
          {t.overview.subtitle}
        </p>
      </section>

      {/* Metrics grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 flex items-start justify-between gap-3 shadow-2xs"
            >
              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p className="text-2xl sm:text-3xl font-bold text-slate-900">
                  {card.value}
                </p>
              </div>
              <div className={`p-2.5 rounded-xl ${card.tone}`}>
                <Icon className="w-5 h-5" aria-hidden="true" />
              </div>
            </div>
          );
        })}
      </section>

      {/* Onboarding wizard */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 space-y-5 shadow-2xs">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900">
            {t.overview.wizardTitle}
          </h2>
          <p className="text-sm text-slate-600">{t.overview.wizardDesc}</p>
        </div>

        <div className="grid gap-3">
          {wizardSteps.map((step, idx) => (
            <div
              key={idx}
              className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition ${
                step.highlight
                  ? "border-amber-300 bg-amber-50/60"
                  : step.done
                    ? "border-emerald-200/80 bg-emerald-50/30"
                    : "border-slate-200 bg-slate-50/40"
              }`}
            >
              <div className="flex items-start gap-3">
                {step.done ? (
                  <CheckCircle2
                    className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      step.highlight ? "text-amber-600" : "text-slate-400"
                    }`}
                    aria-hidden="true"
                  />
                )}
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900">
                    {step.title}
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(step.target)}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-900 hover:text-white hover:border-slate-900 transition cursor-pointer"
              >
                <span>{step.action}</span>
                <ArrowIcon className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Core guarantees */}
      <section className="rounded-2xl border border-slate-200/80 bg-slate-900 text-slate-100 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-bold">{t.overview.guaranteesTitle}</h2>
        </div>
        <div className="grid md:grid-cols-3 gap-4 text-xs sm:text-sm text-slate-300 leading-relaxed">
          <div className="rounded-xl bg-white/5 p-4 space-y-1.5">
            <Sparkles className="w-4 h-4 text-indigo-300" aria-hidden="true" />
            <p>{t.overview.guarantee1}</p>
          </div>
          <div className="rounded-xl bg-white/5 p-4 space-y-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-300" aria-hidden="true" />
            <p>{t.overview.guarantee2}</p>
          </div>
          <div className="rounded-xl bg-white/5 p-4 space-y-1.5">
            <Lock className="w-4 h-4 text-sky-300" aria-hidden="true" />
            <p>{t.overview.guarantee3}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
