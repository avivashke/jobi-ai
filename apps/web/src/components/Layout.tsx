import type { ReactNode } from "react";
import type { User } from "@jobi/shared";
import {
  AlertTriangle,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Compass,
  FileDiff,
  Globe,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Settings,
  UploadCloud,
} from "lucide-react";
import { useI18n } from "../i18n/I18nContext.js";
import { Bdi } from "./Bdi.js";
import type { JobiLegalTab } from "./LegalCompliance.js";

export type AppPage =
  | "overview"
  | "upload"
  | "cv-library"
  | "kb"
  | "coach"
  | "settings";

interface LayoutProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  user: User;
  openConflictsCount: number;
  onLogout: () => void;
  onLocaleToggle: () => void;
  onOpenLegal?: (tab: JobiLegalTab) => void;
  children: ReactNode;
}

export function Layout({
  activePage,
  onNavigate,
  user,
  openConflictsCount,
  onLogout,
  onLocaleToggle,
  onOpenLegal,
  children,
}: LayoutProps) {
  const { t, locale } = useI18n();

  const navItems: Array<{
    id: AppPage;
    label: string;
    icon: typeof Compass;
    badge?: number;
  }> = [
    { id: "overview", label: t.nav.overview, icon: Compass },
    { id: "upload", label: t.nav.upload, icon: UploadCloud },
    { id: "cv-library", label: t.nav.cvLibrary, icon: FileDiff },
    { id: "coach", label: t.nav.coach, icon: MessageSquare },
    {
      id: "kb",
      label: t.nav.kb,
      icon: BookOpen,
      badge: openConflictsCount > 0 ? openConflictsCount : undefined,
    },
    { id: "settings", label: t.nav.settings, icon: Settings },
  ];

  const upcomingItems = [
    { label: t.nav.mailbox, icon: Inbox },
    { label: t.nav.jobs, icon: Briefcase },
    { label: t.nav.approvals, icon: CheckCircle2 },
    { label: t.nav.dashboard, icon: LayoutDashboard },
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:rounded-lg focus:bg-slate-900 focus:px-4 focus:py-2 focus:text-white"
      >
        {t.skipToContent}
      </a>

      {/* Top header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur pt-safe">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate("overview")}
              className="flex items-center gap-2.5 text-start cursor-pointer group"
            >
              <img
                src="/icon.svg"
                alt=""
                width={36}
                height={36}
                className="w-9 h-9 rounded-xl shadow-xs shrink-0 transition-transform group-hover:scale-[1.03]"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-base tracking-tight text-slate-900">
                    <Bdi>{t.appName}</Bdi>
                  </span>
                  <span className="hidden sm:inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {t.phaseBadge}
                  </span>
                </div>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {openConflictsCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate("kb")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{openConflictsCount}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLocaleToggle}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              aria-label={locale === "he" ? t.switchToEnglish : t.switchToHebrew}
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {locale === "he" ? t.switchToEnglish : t.switchToHebrew}
              </span>
              <span className="sm:hidden">{locale === "he" ? "EN" : "עב"}</span>
            </button>

            <div className="hidden md:flex items-center gap-2 ps-2 border-s border-slate-200">
              <div className="text-end">
                <p className="text-xs font-semibold text-slate-800 leading-tight">
                  <Bdi>{user.displayName}</Bdi>
                </p>
                <p className="text-[11px] text-slate-500 leading-tight">
                  <Bdi dir="ltr">{user.email}</Bdi>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              title={t.signOut}
              aria-label={t.signOut}
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main layout */}
      <div className="flex-1 max-w-7xl w-full mx-auto flex">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Primary navigation"
          className="hidden lg:flex flex-col w-72 shrink-0 border-e border-slate-200/80 bg-white/60 p-4 gap-6"
        >
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition cursor-pointer ${
                    active
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        active
                          ? "bg-amber-400 text-slate-950"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="pt-4 border-t border-slate-200/80 space-y-2">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              {t.nav.roadmapTitle}
            </p>
            <ul className="space-y-1">
              {upcomingItems.map((item) => {
                const Icon = item.icon;
                return (
                  <li
                    key={item.label}
                    className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-slate-600 select-none"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>

        {/* Main content area */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10"
        >
          {children}
          <footer className="mt-12 pt-5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <span>Jobi AI · © אביב אשכנזי (avivashke95@gmail.com)</span>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => onOpenLegal?.("a11y")} className="underline hover:text-slate-900 cursor-pointer">
                {locale === "he" ? 'הצהרת נגישות (ת"י 5568)' : "Accessibility (IS 5568)"}
              </button>
              <button type="button" onClick={() => onOpenLegal?.("privacy")} className="underline hover:text-slate-900 cursor-pointer">
                {locale === "he" ? "מדיניות פרטיות (תיקון 13)" : "Privacy (Amendment 13)"}
              </button>
              <button type="button" onClick={() => onOpenLegal?.("ai")} className="underline hover:text-slate-900 cursor-pointer">
                {locale === "he" ? "שקיפות AI ושוויון הזדמנויות" : "AI & Equal Employment Law"}
              </button>
              <button type="button" onClick={() => onOpenLegal?.("terms")} className="underline hover:text-slate-900 cursor-pointer">
                {locale === "he" ? "תנאי שימוש" : "Terms"}
              </button>
            </div>
          </footer>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200/90 bg-white/95 backdrop-blur pb-safe shadow-[0_-4px_20px_-8px_rgba(15,23,42,0.08)]"
      >
        <div className="grid grid-cols-6 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? "page" : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition cursor-pointer ${
                  active ? "text-emerald-700 font-semibold" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-emerald-600"
                  />
                )}
                <div className="relative">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                  {item.badge !== undefined && (
                    <span className="absolute -top-1.5 -end-2.5 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span className="truncate max-w-[60px]">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
