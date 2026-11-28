import { useEffect, useState } from "react";
import { Download, Smartphone, X } from "lucide-react";
import { useI18n } from "../i18n/I18nContext.js";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "jobi_pwa_install_dismissed";

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return globalThis.localStorage?.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;
    if (standalone) {
      setIsInstalled(true);
      return;
    }

    const ua = window.navigator.userAgent;
    const ios =
      /iPad|iPhone|iPod/.test(ua) &&
      !/CriOS|FxiOS|OPiOS|EdgiOS/.test(ua) &&
      /Safari/.test(ua);
    setIsIosSafari(ios);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const promptInstall = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
      setIsInstalled(true);
      return true;
    }
    return false;
  };

  const dismiss = () => {
    setDismissed(true);
    try {
      globalThis.localStorage?.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore
    }
  };

  return {
    canPrompt: Boolean(deferredPrompt) && !isInstalled,
    showIosHint: isIosSafari && !isInstalled,
    isInstalled,
    dismissed,
    promptInstall,
    dismiss,
  };
}

export function InstallAppBanner() {
  const { t } = useI18n();
  const { canPrompt, showIosHint, dismissed, promptInstall, dismiss } =
    usePwaInstall();

  if (dismissed || (!canPrompt && !showIosHint)) return null;

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3 text-start">
        <div className="rounded-xl bg-emerald-600/10 p-2 text-emerald-700 shrink-0">
          <Smartphone className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-slate-900">
            {t.install.bannerTitle}
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            {canPrompt ? t.install.bannerDesc : t.install.iosHint}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {canPrompt && (
          <button
            type="button"
            onClick={() => void promptInstall()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.install.cta}</span>
          </button>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label={t.install.dismiss}
          className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:text-slate-900 transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
