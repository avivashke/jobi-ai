import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { Language } from "@jobi/shared";
import { translations } from "./translations.js";

const STORAGE_KEY = "jobi_locale";

interface I18nContextValue {
  locale: Language;
  dir: "rtl" | "ltr";
  t: (typeof translations)[Language];
  setLocale: (next: Language) => void;
  toggleLocale: () => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  initialLocale,
  children,
}: {
  initialLocale?: Language;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Language>(() => {
    if (initialLocale) return initialLocale;
    try {
      const urlLang = new URLSearchParams(globalThis.location?.search ?? "").get("lang");
      if (urlLang === "he" || urlLang === "en") return urlLang;
    } catch {
      // ignore URL errors in SSR/test
    }
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (saved === "he" || saved === "en") return saved;
    return "he";
  });

  const dir: "rtl" | "ltr" = locale === "he" ? "rtl" : "ltr";

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    const activeT = translations[locale];
    document.title = activeT.seo.title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute("content", activeT.seo.description);
    }
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
  }, [locale, dir]);

  const setLocale = useCallback((next: Language) => {
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => (prev === "he" ? "en" : "he"));
  }, []);

  return (
    <I18nContext.Provider
      value={{
        locale,
        dir,
        t: translations[locale],
        setLocale,
        toggleLocale,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return ctx;
}
