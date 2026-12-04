import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18nContext.js";

export type JobiLegalTab = "a11y" | "privacy" | "ai" | "terms";

const CONSENT_KEY = "jobi_privacy_consent_v1";

export function PrivacyConsentBanner({ onOpenLegal }: { onOpenLegal: (t: JobiLegalTab) => void }) {
  const { locale } = useI18n();
  const isHe = locale === "he";
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(CONSENT_KEY)) setVisible(true);
    } catch {}
  }, []);

  if (!visible) return null;

  const accept = () => {
    try {
      localStorage.setItem(CONSENT_KEY, "accepted");
    } catch {}
    setVisible(false);
  };

  return (
    <aside
      role="region"
      aria-label={isHe ? "הודעת פרטיות ואבטחה" : "Privacy & security notice"}
      className="fixed bottom-20 lg:bottom-4 start-4 end-36 z-40 max-w-xl rounded-2xl border border-emerald-700 bg-white p-4 text-xs text-slate-900 shadow-2xl"
    >
      <p className="leading-relaxed">
        {isHe ? (
          <>
            <strong>פרטיות ואבטחה (תיקון 13):</strong> Jobi AI מפעיל סינון אוטומטי של מזהים אישיים ומאפיינים מוגנים לפני
            קריאות AI, ושומר עוגיית הפעלה חיונית בלבד (<code>HttpOnly</code>).
          </>
        ) : (
          <>
            <strong>Privacy &amp; AI Safety (Israel Amendment 13):</strong> Jobi AI redacts personal identifiers and
            Equal Employment protected attributes before external AI calls and uses essential <code>HttpOnly</code> session cookies only.
          </>
        )}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={accept}
          className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 cursor-pointer"
        >
          {isHe ? "אישור" : "Got it"}
        </button>
        <button
          type="button"
          onClick={() => onOpenLegal("privacy")}
          className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
        >
          {isHe ? "מדיניות פרטיות ו-AI" : "Privacy & AI Policy"}
        </button>
      </div>
    </aside>
  );
}

export function LegalComplianceModal({
  tab,
  onTabChange,
  onClose,
}: {
  tab: JobiLegalTab | null;
  onTabChange: (t: JobiLegalTab) => void;
  onClose: () => void;
}) {
  const { locale } = useI18n();
  const isHe = locale === "he";
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!tab) return;
    const prev = document.activeElement as HTMLElement | null;
    const focusables = modalRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    );
    focusables?.[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Tab" && focusables && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, [tab, onClose]);

  if (!tab) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="jobi-legal-title"
        className="w-full max-w-2xl max-h-[85vh] overflow-auto rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-800 shadow-2xl"
        dir={isHe ? "rtl" : "ltr"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id="jobi-legal-title" className="text-lg font-bold text-slate-900">
            {isHe ? "נגישות, פרטיות וציות לחוק הישראלי" : "Accessibility, Privacy & Israeli Legal Compliance"}
          </h2>
          <button
            type="button"
            aria-label={isHe ? "סגור חלון משפטי" : "Close modal"}
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="mb-4 flex flex-wrap gap-2" role="tablist">
          {([
            ["a11y", isHe ? 'הצהרת נגישות (ת"י 5568)' : "Accessibility (IS 5568)"],
            ["privacy", isHe ? "פרטיות (תיקון 13)" : "Privacy (Amendment 13)"],
            ["ai", isHe ? "שוויון הזדמנויות ו-AI" : "AI & Equal Employment Law"],
            ["terms", isHe ? "תנאי שימוש" : "Terms of Use"],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                tab === id ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-3 leading-relaxed">
          {tab === "a11y" && (
            <>
              <h3 className="font-bold text-slate-900">ת&quot;י 5568 · WCAG 2.1 Level AA</h3>
              <p>
                מערכת <strong>Jobi AI</strong> עומדת בדרישות תקנות שוויון זכויות לאנשים עם מוגבלות ותקן ישראלי ת&quot;י 5568 (רמה AA),
                כולל קישורי דילוג לתוכן, תפעול מקלדת מלא, ניגודיות תקנית וסרגל נגישות (<code>Alt+A</code>).
              </p>
              <p>
                <strong>רכז הנגישות:</strong> אביב אשכנזי (Aviv Ashkenazi) ·{" "}
                <a href="mailto:avivashke95@gmail.com" className="text-emerald-800 underline">avivashke95@gmail.com</a>
                <br />
                <span className="text-xs text-slate-600">תאריך עדכון ההצהרה: 04.12.2026</span>
              </p>
            </>
          )}

          {tab === "privacy" && (
            <>
              <h3 className="font-bold text-slate-900">חוק הגנת הפרטיות — תיקון 13 (2025)</h3>
              <p>
                <strong>בעל השליטה במאגר:</strong> אביב אשכנזי (<code>avivashke95@gmail.com</code>).
              </p>
              <ul className="list-disc ps-5 space-y-1">
                <li><strong>סעיף 11 (מסירה מרצון):</strong> הפרטים והמסמכים נמסרים מרצונך כדי לבנות מאגר קריירה אישי ולייצר טיוטות קו&quot;ח וראיונות.</li>
                <li><strong>ייצוא ומחיקה מלאה (סעיפים 13–14):</strong> מתפריט ההגדרות (Settings) ניתן לייצא קובץ JSON מלא או למחוק לצמיתות את כל הטבלאות והקבצים ב-D1 וב-R2.</li>
                <li><strong>מצב Local-Only:</strong> ניתן להגדיר מסמכים ושיחות אימון כ-&quot;Local Only&quot; כך שלא יועברו לספקי LLM חיצוניים.</li>
              </ul>
              <p className="text-xs text-slate-600">עודכן לאחרונה: 04.12.2026</p>
            </>
          )}

          {tab === "ai" && (
            <>
              <h3 className="font-bold text-slate-900">שקיפות בינה מלאכותית וחוק שוויון ההזדמנויות בעבודה (התשמ&quot;ח–1988)</h3>
              <ul className="list-disc ps-5 space-y-1">
                <li><strong>סינון אוטומטי מראש:</strong> לפני כל פנייה ל-LLM, המערכת מסירה מזהים אישיים (ת&quot;ז, דוא&quot;ל, טלפון, כתובת) וכן תאריכי לידה/גיל, מצב משפחתי ופרופיל רפואי/שירות מילואים.</li>
                <li><strong>בקרת משתמש:</strong> הצעות לשינוי קו&quot;ח מחייבות אישור מפורש של המשתמש; המערכת אינה ממציאה נתונים או ניסיון.</li>
              </ul>
            </>
          )}

          {tab === "terms" && (
            <>
              <h3 className="font-bold text-slate-900">תנאי שימוש — Jobi AI</h3>
              <p>
                המערכת משמשת כעוזר אישי להכנת מסמכי קריירה; המשתמש אחראי לבדוק ולאמת כל תוצר AI לפני שליחה למעסיקים. הדין החל הינו הדין הישראלי.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
