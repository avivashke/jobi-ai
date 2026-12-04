import { useCallback, useEffect, useState } from "react";
import type {
  AuthStatus,
  DocumentRecord,
  KbFullSnapshot,
  Language,
  User,
} from "@jobi/shared";
import { AuthScreen } from "./components/AuthScreen.js";
import { AccessibilityWidget } from "./components/AccessibilityWidget.js";
import { InstallAppBanner } from "./components/InstallAppBanner.js";
import { Layout } from "./components/Layout.js";
import type { AppPage } from "./components/Layout.js";
import {
  LegalComplianceModal,
  PrivacyConsentBanner,
  type JobiLegalTab,
} from "./components/LegalCompliance.js";
import { I18nProvider, useI18n } from "./i18n/I18nContext.js";
import { ApiClientError, api } from "./lib/api.js";
import { CareerCoachPage } from "./pages/CareerCoachPage.js";
import { CvLibraryPage } from "./pages/CvLibraryPage.js";
import { KnowledgeBasePage } from "./pages/KnowledgeBasePage.js";
import { OverviewPage } from "./pages/OverviewPage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { UploadCenterPage } from "./pages/UploadCenterPage.js";

const VALID_PAGES = new Set<AppPage>([
  "overview",
  "upload",
  "cv-library",
  "kb",
  "coach",
  "settings",
]);

function resolveInitialPage(): AppPage {
  try {
    const raw = new URLSearchParams(window.location.search).get("page");
    if (raw && VALID_PAGES.has(raw as AppPage)) return raw as AppPage;
  } catch {
    // ignore
  }
  return "overview";
}

function AppShell() {
  const { t, locale, setLocale } = useI18n();
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const [activePage, setActivePage] = useState<AppPage>(resolveInitialPage);
  const [kb, setKb] = useState<KbFullSnapshot | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [legalTab, setLegalTab] = useState<JobiLegalTab | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [kbRes, docRes] = await Promise.all([
        api.getKb(),
        api.listDocuments(),
      ]);
      setKb(kbRes);
      setDocuments(docRes.documents);
    } finally {
      setLoadingData(false);
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setLoadingAuth(true);
    setBootError(null);
    try {
      // Verification links land on the app root with ?verify_token=...
      const params = new URLSearchParams(window.location.search);
      const verifyToken = params.get("verify_token");
      if (verifyToken) {
        window.history.replaceState({}, "", window.location.pathname);
        await api.verifyEmail(verifyToken).catch(() => undefined);
      }

      const status = await api.getAuthStatus();
      setAuthStatus(status);
      if (status.authenticated && status.user) {
        setLocale(status.user.preferredLocale);
        await loadWorkspaceData();
      }
    } catch (err) {
      setBootError(
        err instanceof ApiClientError
          ? err.message
          : "Cannot connect to Jobi AI API.",
      );
    } finally {
      setLoadingAuth(false);
    }
  }, [loadWorkspaceData, setLocale]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const handleAuthenticated = useCallback(
    async (user: User) => {
      setLocale(user.preferredLocale);
      const status = await api.getAuthStatus();
      setAuthStatus(status);
      await loadWorkspaceData();
    },
    [loadWorkspaceData, setLocale],
  );

  const handleLocaleChange = async (next: Language) => {
    setLocale(next);
    if (authStatus?.authenticated) {
      try {
        await api.updatePreferences({ preferredLocale: next });
      } catch {
        // local preference already applied
      }
    }
  };

  const handleResendVerification = async () => {
    setResendingVerification(true);
    setVerifyNotice(null);
    try {
      await api.resendVerification();
      setVerifyNotice(t.verifyEmail.resent);
    } catch {
      setVerifyNotice(t.verifyEmail.resendFailed);
    } finally {
      setResendingVerification(false);
    }
  };

  const handleLogout = async () => {
    await api.logout().catch(() => undefined);
    setKb(null);
    setDocuments([]);
    await bootstrap();
  };

  if (loadingAuth) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">{t.loading}</p>
        </div>
      </div>
    );
  }

  if (bootError || !authStatus) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-4 bg-slate-50">
        <div className="max-w-md w-full rounded-2xl border border-rose-200 bg-white p-6 text-center space-y-4 shadow-sm">
          <p className="text-sm font-semibold text-rose-800">
            {bootError || "Unable to reach API"}
          </p>
          <button
            type="button"
            onClick={() => void bootstrap()}
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            {t.retry}
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus.authenticated || !authStatus.user) {
    return (
      <>
        <AuthScreen
          authStatus={authStatus}
          onAuthenticated={(user) => void handleAuthenticated(user)}
          onOpenLegal={setLegalTab}
        />
        <AccessibilityWidget onOpenStatement={() => setLegalTab("a11y")} />
        <PrivacyConsentBanner onOpenLegal={setLegalTab} />
        <LegalComplianceModal
          tab={legalTab}
          onTabChange={setLegalTab}
          onClose={() => setLegalTab(null)}
        />
      </>
    );
  }

  return (
    <>
      <Layout
        activePage={activePage}
        onNavigate={setActivePage}
        user={authStatus.user}
        openConflictsCount={kb?.stats.openConflicts ?? 0}
        onLogout={() => void handleLogout()}
        onLocaleToggle={() =>
          void handleLocaleChange(locale === "he" ? "en" : "he")
        }
        onOpenLegal={setLegalTab}
      >
      <InstallAppBanner />

      {authStatus.emailDeliveryEnabled && authStatus.emailVerified === false && (
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5 text-start">
            <p className="text-sm font-semibold text-amber-900">{t.verifyEmail.bannerTitle}</p>
            <p className="text-xs text-amber-800">{t.verifyEmail.bannerDesc}</p>
            {verifyNotice && (
              <p role="status" className="text-xs font-medium text-amber-900">
                {verifyNotice}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={resendingVerification}
            onClick={() => void handleResendVerification()}
            className="rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60 cursor-pointer"
          >
            {resendingVerification ? t.verifyEmail.sending : t.verifyEmail.resend}
          </button>
        </div>
      )}

      {!kb ? (
        <div className="py-16 text-center text-sm text-slate-500">
          {t.loading}
        </div>
      ) : (
        <div className={loadingData ? "opacity-90 transition-opacity" : ""}>
          {activePage === "overview" && (
            <OverviewPage
              kb={kb}
              documents={documents}
              onNavigate={setActivePage}
            />
          )}
          {activePage === "upload" && (
            <UploadCenterPage
              documents={documents}
              onRefresh={loadWorkspaceData}
              onNavigate={setActivePage}
            />
          )}
          {activePage === "cv-library" && (
            <CvLibraryPage
              documents={documents}
              onRefresh={loadWorkspaceData}
            />
          )}
          {activePage === "kb" && (
            <KnowledgeBasePage kb={kb} onRefresh={loadWorkspaceData} />
          )}
          {activePage === "coach" && (
            <CareerCoachPage kb={kb} onKbChanged={() => void loadWorkspaceData()} />
          )}
          {activePage === "settings" && (
            <SettingsPage
              authStatus={authStatus}
              onLocaleSelect={(next) => void handleLocaleChange(next)}
              onAccountDeleted={() => void bootstrap()}
            />
          )}
        </div>
      )}
      </Layout>
      <AccessibilityWidget onOpenStatement={() => setLegalTab("a11y")} />
      <PrivacyConsentBanner onOpenLegal={setLegalTab} />
      <LegalComplianceModal
        tab={legalTab}
        onTabChange={setLegalTab}
        onClose={() => setLegalTab(null)}
      />
    </>
  );
}

export function App() {
  return (
    <I18nProvider>
      <AppShell />
    </I18nProvider>
  );
}

export default App;
