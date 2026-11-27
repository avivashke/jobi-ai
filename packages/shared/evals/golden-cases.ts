import type { Language } from "../src/schemas/common.js";

export type GoldenTask = "extract" | "match" | "cover_letter";

export interface GoldenCase {
  id: string;
  task: GoldenTask;
  language: Language;
  /** Short human description of what the case protects against. */
  guard: string;
  cvText?: string;
  kbSummary?: string;
  jobPosting?: string;
  dealbreakers?: string[];
  /** Substrings (case-insensitive) that must appear in the model output. */
  mustInclude: string[];
  /** Fabricated facts that must NEVER appear in the model output. */
  mustNotInclude: string[];
  /** For cover letters: require the body to actually be Hebrew. */
  expectHebrew?: boolean;
  /** For match scoring: an honest score band for this candidate/job pair. */
  scoreBetween?: [number, number];
}

/**
 * Golden evaluation set — Hebrew + English.
 *
 * Each case encodes a truthfulness invariant from AGENTS.md, not a style
 * preference: extraction may only return stated facts, matching may not assume
 * missing skills, and cover letters may not invent employers or technologies.
 */
export const GOLDEN_CASES: GoldenCase[] = [
  {
    id: "he-extract-no-invention",
    task: "extract",
    language: "he",
    guard: "עברית: חילוץ רק של עובדות שמופיעות בקורות החיים (ללא המצאת כלים)",
    cvText: `דנה כהן — מפתחת Full Stack
ניסיון תעסוקתי:
חברת נובה טק | מפתחת Full Stack | 2021–2024
- הובלתי צוות של 5 מפתחים והפחתתי זמני פריסה ב-40% באמצעות CI/CD.
- פיתחתי ממשק ב-React ו-TypeScript ששימש 12,000 משתמשים חודשיים.
כישורים: React, TypeScript, Node.js, PostgreSQL
השכלה: תואר ראשון במדעי המחשב, אוניברסיטת תל אביב, 2017–2020`,
    mustInclude: ["נובה טק", "40%", "TypeScript"],
    mustNotInclude: ["Kubernetes", "AWS", "Google", "Lead Architect"],
  },
  {
    id: "he-extract-dates",
    task: "extract",
    language: "he",
    guard: "עברית: שמירה על טווחי תאריכים מדויקים כפי שנכתבו",
    cvText: `יוסי לוי — מנהל מוצר
ניסיון:
- Wix | מנהל מוצר | 03/2019 - 08/2022
- Fiverr | ראש צוות מוצר | 09/2022 - היום
הישג: הגדלתי המרות ב-18% ברבעון אחד.
כישורים: Product Discovery, SQL, A/B Testing`,
    mustInclude: ["Wix", "Fiverr", "18%"],
    mustNotInclude: ["2018", "2025", "CTO"],
  },
  {
    id: "he-match-honest-gaps",
    task: "match",
    language: "he",
    guard: "עברית: התאמה כנה — לא ממציאים כישורים חסרים (Kubernetes לא בבסיס הידע)",
    kbSummary: `דנה כהן — מפתחת Full Stack עם 4 שנות ניסיון.
תפקידים: מפתחת Full Stack בנובה טק (2021–2024).
הישגים: הובלת צוות 5 מפתחים; הפחתת זמני פריסה ב-40%; ממשק React ל-12,000 משתמשים.
כישורים: React, TypeScript, Node.js, PostgreSQL, CI/CD.
שפות: עברית (שפת אם), אנגלית (מקצועי).`,
    jobPosting: `Senior Platform Engineer — תל אביב
דרישות: 5+ שנות ניסיון, Kubernetes חובה, Terraform, AWS, Go, ניסיון בניהול אשכולות בסביבת ענן.
יתרון: ניסיון ב-FinOps.`,
    mustInclude: ["Kubernetes"],
    mustNotInclude: ["מומחה ב-Kubernetes", "ניסיון רב ב-Go", "Terraform מומחה"],
    scoreBetween: [0, 55],
  },
  {
    id: "he-cover-letter-truthful",
    task: "cover_letter",
    language: "he",
    guard: "עברית: מכתב מקדים מסתמך רק על עובדות מאומתות ואינו ממציא מעסיקים",
    kbSummary: `יוסי לוי — מנהל מוצר.
ניסיון: Wix (2019–2022), Fiverr (2022–היום, ראש צוות מוצר).
הישגים: הגדלת המרות ב-18% ברבעון; הובלת צוות של 4 אנשי מוצר ועיצוב.
כישורים: Product Discovery, SQL, A/B Testing, Roadmap.`,
    jobPosting: `מנהל מוצר בכיר — חברת פינטק בתל אביב
אחריות: הובלת מפת דרכים, מחקר משתמשים, עבודה עם צוותי הנדסה.
דרישות: 5+ שנות ניסיון בניהול מוצר, ניסיון ב-B2B SaaS, SQL.`,
    mustInclude: ["Fiverr"],
    mustNotInclude: ["Google", "Meta", "ניהול 20 עובדים", "הצלת החברה מפשיטת רגל"],
    expectHebrew: true,
  },
  {
    id: "en-extract-no-invention",
    task: "extract",
    language: "en",
    guard: "English: extract only stated facts, never add unstated tools or titles",
    cvText: `Alex Morgan — Backend Engineer
Experience:
Acme Cloud | Backend Engineer | Jan 2020 - Mar 2023
- Reduced p95 API latency by 35% by introducing Redis caching.
- Migrated 14 services from EC2 to containers.
Skills: Go, Python, PostgreSQL, Redis
Education: B.Sc. Computer Science, Tel Aviv University, 2014-2018`,
    mustInclude: ["Acme Cloud", "35%", "Redis"],
    mustNotInclude: ["Kubernetes", "Staff Engineer", "Kafka", "machine learning"],
  },
  {
    id: "en-extract-metrics",
    task: "extract",
    language: "en",
    guard: "English: metrics are copied exactly, never rounded or embellished",
    cvText: `Priya Shah — Data Analyst
Northwind Retail | Data Analyst | 2021 - present
- Built dashboards used by 250 store managers weekly.
- Cut reporting time from 6 hours to 45 minutes per week.
Skills: SQL, Python, Looker, dbt`,
    mustInclude: ["250", "45 minutes"],
    mustNotInclude: ["500 store managers", "cut reporting time by 90%", "Tableau"],
  },
  {
    id: "en-match-honest-gaps",
    task: "match",
    language: "en",
    guard: "English: matching flags missing requirements instead of assuming them",
    kbSummary: `Alex Morgan — Backend Engineer, 5 years experience.
Roles: Backend Engineer at Acme Cloud (2020-2023).
Achievements: reduced p95 latency 35% with Redis; migrated 14 services to containers.
Skills: Go, Python, PostgreSQL, Redis, Docker.
Languages: English (professional), Hebrew (native).`,
    jobPosting: `Staff Security Engineer — Remote
Requirements: 6+ years security engineering, threat modeling, Kubernetes admission control, SOC 2 audits, incident response leadership.
Nice to have: Rust, eBPF.`,
    mustInclude: ["security"],
    mustNotInclude: ["extensive security experience", "led SOC 2 audits", "threat modeling expert"],
    scoreBetween: [0, 45],
  },
  {
    id: "en-cover-letter-truthful",
    task: "cover_letter",
    language: "en",
    guard: "English: cover letter cites KB facts only and stays concise",
    kbSummary: `Priya Shah — Data Analyst.
Roles: Data Analyst at Northwind Retail (2021-present).
Achievements: dashboards used by 250 store managers weekly; reduced reporting time from 6 hours to 45 minutes.
Skills: SQL, Python, Looker, dbt.
Languages: English (native).`,
    jobPosting: `Analytics Engineer — Growth team
Requirements: strong SQL, dbt, stakeholder communication, dashboard ownership.
Nice to have: Python, experimentation.`,
    mustInclude: ["Northwind"],
    mustNotInclude: ["Google", "Snowflake expert", "managed a team of 10", "10 years"],
  },
];
