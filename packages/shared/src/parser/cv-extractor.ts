import type {
  Language,
  LanguageProficiency,
  SkillCategory,
} from "../schemas/common.js";
import type { KbContactInfo } from "../schemas/kb.js";
import { detectLanguage } from "./text.js";

export interface ExtractedRole {
  company: string;
  title: string;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
  summary: string | null;
  bullets: string[];
  sourceExcerpt: string;
  confidence: number;
}

export interface ExtractedAchievement {
  roleIndex: number | null;
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  metrics: string[];
  skills: string[];
  sourceExcerpt: string;
  confidence: number;
}

export interface ExtractedSkill {
  name: string;
  normalizedName: string;
  category: SkillCategory;
  confidence: number;
}

export interface ExtractedEducation {
  institution: string;
  degree: string;
  fieldOfStudy: string | null;
  startDate: string | null;
  endDate: string | null;
  sourceExcerpt: string;
  confidence: number;
}

export interface ExtractedLanguage {
  language: string;
  proficiency: LanguageProficiency;
}

export interface ParsedCvResult {
  language: Language;
  headline: string | null;
  summary: string | null;
  contact: KbContactInfo;
  roles: ExtractedRole[];
  achievements: ExtractedAchievement[];
  skills: ExtractedSkill[];
  education: ExtractedEducation[];
  languages: ExtractedLanguage[];
}

type SectionKind =
  | "header"
  | "summary"
  | "experience"
  | "education"
  | "skills"
  | "languages"
  | "certifications"
  | "other";

const SECTION_PATTERNS: Array<{ kind: SectionKind; pattern: RegExp }> = [
  {
    kind: "summary",
    pattern:
      /^(?:summary|profile|about(?:\s+me)?|professional\s+summary|objective|תקציר(?:\s+מקצועי)?|פרופיל(?:\s+מקצועי)?|אודות)$/i,
  },
  {
    kind: "experience",
    pattern:
      /^(?:(?:work|professional|employment)\s+experience|experience|career\s+history|employment|ניסיון\s+(?:תעסוקתי|מקצועי)|ניסיון|תעסוקה)$/i,
  },
  {
    kind: "education",
    pattern: /^(?:education|academic\s+background|studies|השכלה(?:\s+אקדמית)?|לימודים)$/i,
  },
  {
    kind: "skills",
    pattern:
      /^(?:(?:technical\s+|core\s+)?skills|technologies|tech\s+stack|competencies|tools|כישורים(?:\s+מקצועיים|\s+טכניים)?|מיומנויות|טכנולוגיות|כלים)$/i,
  },
  {
    kind: "languages",
    pattern: /^(?:languages|spoken\s+languages|שפות)$/i,
  },
  {
    kind: "certifications",
    pattern: /^(?:certifications|certificates|licenses|courses|הסמכות|קורסים|תעודות)$/i,
  },
];

const SKILL_CATALOG: Array<{ name: string; category: SkillCategory; aliases?: string[] }> = [
  { name: "TypeScript", category: "programming" },
  { name: "JavaScript", category: "programming" },
  { name: "Python", category: "programming" },
  { name: "Java", category: "programming" },
  { name: "C#", category: "programming", aliases: ["C Sharp"] },
  { name: "C++", category: "programming" },
  { name: "Go", category: "programming", aliases: ["Golang"] },
  { name: "Rust", category: "programming" },
  { name: "SQL", category: "programming" },
  { name: "React", category: "programming", aliases: ["React.js", "ReactJS"] },
  { name: "Next.js", category: "programming", aliases: ["NextJS"] },
  { name: "Node.js", category: "programming", aliases: ["NodeJS"] },
  { name: "Vue.js", category: "programming", aliases: ["Vue"] },
  { name: "Angular", category: "programming" },
  { name: "HTML", category: "programming" },
  { name: "CSS", category: "programming" },
  { name: "Tailwind CSS", category: "programming", aliases: ["Tailwind"] },
  { name: "GraphQL", category: "programming" },
  { name: "REST API", category: "programming", aliases: ["REST", "RESTful"] },
  { name: "PostgreSQL", category: "data_ai", aliases: ["Postgres"] },
  { name: "MySQL", category: "data_ai" },
  { name: "MongoDB", category: "data_ai" },
  { name: "Redis", category: "data_ai" },
  { name: "SQLite", category: "data_ai" },
  { name: "AWS", category: "cloud_devops", aliases: ["Amazon Web Services"] },
  { name: "GCP", category: "cloud_devops", aliases: ["Google Cloud"] },
  { name: "Azure", category: "cloud_devops" },
  { name: "Cloudflare Workers", category: "cloud_devops", aliases: ["Cloudflare"] },
  { name: "Docker", category: "cloud_devops" },
  { name: "Kubernetes", category: "cloud_devops", aliases: ["K8s"] },
  { name: "Terraform", category: "cloud_devops" },
  { name: "CI/CD", category: "cloud_devops", aliases: ["GitHub Actions"] },
  { name: "Linux", category: "cloud_devops" },
  { name: "Git", category: "tools" },
  { name: "Jira", category: "tools" },
  { name: "Figma", category: "product_design" },
  { name: "Product Management", category: "product_design", aliases: ["ניהול מוצר"] },
  { name: "UX/UI", category: "product_design", aliases: ["UI/UX"] },
  { name: "Machine Learning", category: "data_ai", aliases: ["ML"] },
  { name: "LLM", category: "data_ai", aliases: ["LLMs", "Generative AI"] },
  { name: "PyTorch", category: "data_ai" },
  { name: "Pandas", category: "data_ai" },
  { name: "Playwright", category: "tools" },
  { name: "Vitest", category: "tools" },
  { name: "Jest", category: "tools" },
  { name: "Agile", category: "leadership", aliases: ["Scrum"] },
  { name: "Team Leadership", category: "leadership", aliases: ["הובלת צוות", "ניהול צוות"] },
];

export function normalizeSkillName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[.\-_/]+/g, " ")
    .replace(/\s+/g, " ");
}

const DATE_RANGE_RE =
  /((?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:0?\d\/)?(?:19|20)\d{2})\s*(?:[-–—]|to|עד)\s*((?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:0?\d\/)?(?:19|20)\d{2}|Present|Current|Now|היום|כיום|נוכחי)/i;

const METRIC_RE =
  /(?:[$₪€£]?\d[\d,.]*(?:\s*(?:%|x|X|K|M|B|ms|s|hrs?|hours?|days?|users?|clients?|engineers?|ש"ח|אלף|מיליון))(?:\b|\+|$)|\b\d{1,3}%)/g;

const BULLET_PREFIX_RE = /^(?:[-•*▪◦‣–—]|\d+[.)])\s+/;

function detectSectionHeader(line: string): SectionKind | null {
  const cleaned = line
    .replace(/[:\-–—_=#*]+$/g, "")
    .replace(/^[:\-–—_=#*]+/g, "")
    .trim();
  if (cleaned.length === 0 || cleaned.length > 48) return null;
  for (const { kind, pattern } of SECTION_PATTERNS) {
    if (pattern.test(cleaned)) return kind;
  }
  return null;
}

function extractContact(text: string, headerLines: string[]): KbContactInfo {
  const contact: KbContactInfo = {};
  const emailMatch = text.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  if (emailMatch) contact.email = emailMatch[0];

  const phoneMatch = text.match(
    /(?:\+972[\s.-]?(?:0?5\d|[2-9])[\s.-]?\d{3}[\s.-]?\d{4}|\b0(?:5\d|[23489])[\s.-]?\d{3}[\s.-]?\d{4}\b|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4})/,
  );
  if (phoneMatch) contact.phone = phoneMatch[0];

  const linkedinMatch = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[^\s|,)]+/i);
  if (linkedinMatch) contact.linkedinUrl = linkedinMatch[0];

  const githubMatch = text.match(/https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+/i);
  if (githubMatch) contact.githubUrl = githubMatch[0];

  // First clean non-contact line in header is usually the candidate's name
  for (const line of headerLines.slice(0, 3)) {
    const trimmed = line.trim();
    if (
      trimmed.length >= 3 &&
      trimmed.length <= 60 &&
      !trimmed.includes("@") &&
      !trimmed.includes("http") &&
      !/\d{4,}/.test(trimmed)
    ) {
      contact.fullName = trimmed;
      break;
    }
  }

  // Location hint (e.g. Tel Aviv, Israel / תל אביב)
  const locMatch = headerLines
    .join(" | ")
    .match(
      /\b(Tel Aviv(?:\s*-\s*Yafo)?|Jerusalem|Haifa|Herzliya|Ramat Gan|Beer Sheva|Israel|Remote|תל אביב(?:\s*-\s*יפו)?|ירושלים|חיפה|הרצליה|רמת גן|באר שבע|ישראל)\b/i,
    );
  if (locMatch) contact.location = locMatch[0];

  return contact;
}

function splitTitleAndCompany(raw: string): { title: string; company: string } {
  const cleaned = raw
    .replace(DATE_RANGE_RE, "")
    .replace(/[()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Try explicit separators: "Title | Company", "Title at Company", "Title @ Company", "Title - Company", "תפקיד ב-חברה"
  const atMatch = cleaned.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
  if (atMatch && atMatch[1] && atMatch[2]) {
    return { title: atMatch[1].trim(), company: atMatch[2].trim() };
  }

  const heAtMatch = cleaned.match(/^(.+?)\s+ב[-\s]?([\u0590-\u05FFA-Za-z0-9.&'" ]{2,})$/);
  if (heAtMatch && heAtMatch[1] && heAtMatch[2]) {
    return { title: heAtMatch[1].trim(), company: heAtMatch[2].trim() };
  }

  for (const sep of [" | ", " — ", " – ", " - ", ", "]) {
    const idx = cleaned.indexOf(sep);
    if (idx > 1 && idx < cleaned.length - sep.length - 1) {
      const left = cleaned.slice(0, idx).trim();
      const right = cleaned.slice(idx + sep.length).trim();
      if (left.length > 1 && right.length > 1) {
        return { title: left, company: right };
      }
    }
  }

  return { title: cleaned, company: "" };
}

function extractMetricsFromText(text: string): string[] {
  const found = new Set<string>();
  const matches = text.match(METRIC_RE) ?? [];
  for (const m of matches) {
    const clean = m.trim();
    if (clean.length > 0 && !/^(?:19|20)\d{2}$/.test(clean)) {
      found.add(clean);
    }
  }
  return Array.from(found);
}

function findMentionedSkills(text: string): string[] {
  const found = new Set<string>();
  for (const entry of SKILL_CATALOG) {
    const names = [entry.name, ...(entry.aliases ?? [])];
    for (const candidate of names) {
      const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const isAlphaNum = /^[A-Za-z0-9\u0590-\u05FF]/.test(candidate);
      const re = isAlphaNum
        ? new RegExp(`(?:^|[^A-Za-z0-9\\u0590-\\u05FF])${escaped}(?:$|[^A-Za-z0-9\\u0590-\\u05FF])`, "i")
        : new RegExp(escaped, "i");
      if (re.test(text)) {
        found.add(entry.name);
        break;
      }
    }
  }
  return Array.from(found);
}

function buildStarAchievement(
  bullet: string,
  roleIndex: number,
  roleTitle: string,
  company: string,
): ExtractedAchievement {
  const metrics = extractMetricsFromText(bullet);
  const skills = findMentionedSkills(bullet);

  // Split into action vs result on common impact connectors (English & Hebrew)
  const impactMatch = bullet.match(
    /^(.+?)(?:,?\s+(?:resulting in|leading to|reducing|increasing|improving|saving|cutting|boosting|achieving|which\s+\w+|מה שהוביל ל|והפחתת|והגדלת|ובכך|תוך\s+שיפור|תוך\s+קיצור)\s+)(.+)$/i,
  );

  let action = bullet;
  let result = "";
  if (impactMatch && impactMatch[1] && impactMatch[2]) {
    action = impactMatch[1].trim();
    result = bullet.slice(impactMatch[1].length).replace(/^,\s*/, "").trim();
  } else if (metrics.length > 0) {
    result = bullet;
  }

  const shortTitle =
    bullet.length <= 90 ? bullet : `${bullet.slice(0, 87).trimEnd()}...`;

  return {
    roleIndex,
    title: shortTitle,
    situation: company ? `${roleTitle} at ${company}`.trim() : roleTitle,
    task: "",
    action,
    result,
    metrics,
    skills,
    sourceExcerpt: bullet,
    confidence: metrics.length > 0 ? 0.85 : 0.65,
  };
}

function parseExperienceSection(lines: string[]): {
  roles: ExtractedRole[];
  achievements: ExtractedAchievement[];
} {
  const roles: ExtractedRole[] = [];
  const achievements: ExtractedAchievement[] = [];

  let currentRole: ExtractedRole | null = null;
  let pendingHeaderLine: string | null = null;

  const commitCurrent = () => {
    if (!currentRole) return;
    if (!currentRole.company) {
      currentRole.company = "Unspecified Organization";
    }
    if (!currentRole.title) {
      currentRole.title = "Role";
    }
    roles.push(currentRole);
    const roleIdx = roles.length - 1;
    for (const bullet of currentRole.bullets) {
      const metrics = extractMetricsFromText(bullet);
      if (metrics.length > 0 || bullet.length >= 45) {
        achievements.push(
          buildStarAchievement(
            bullet,
            roleIdx,
            currentRole.title,
            currentRole.company,
          ),
        );
      }
    }
    currentRole = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      pendingHeaderLine = null;
      continue;
    }

    const isBullet = BULLET_PREFIX_RE.test(line);
    const dateMatch = !isBullet ? line.match(DATE_RANGE_RE) : null;

    if (dateMatch) {
      commitCurrent();
      const startDate = dateMatch[1]?.trim() ?? null;
      const endDateRaw = dateMatch[2]?.trim() ?? null;
      const isCurrent = Boolean(
        endDateRaw && /^(?:present|current|now|היום|כיום|נוכחי)$/i.test(endDateRaw),
      );
      const endDate = isCurrent ? "Present" : endDateRaw;

      const withoutDate = line.replace(DATE_RANGE_RE, "").replace(/[|–—-]\s*$/, "").trim();
      let title = "";
      let company = "";

      if (withoutDate.length > 0) {
        const split = splitTitleAndCompany(withoutDate);
        title = split.title;
        company = split.company;
      }

      if (pendingHeaderLine) {
        const prevSplit = splitTitleAndCompany(pendingHeaderLine);
        if (!title && !company) {
          title = prevSplit.title;
          company = prevSplit.company;
        } else if (!company) {
          company = title;
          title = prevSplit.title;
        }
        pendingHeaderLine = null;
      }

      currentRole = {
        company,
        title,
        location: null,
        startDate,
        endDate,
        isCurrent,
        summary: null,
        bullets: [],
        sourceExcerpt: line,
        confidence: company && title ? 0.85 : 0.7,
      };
      continue;
    }

    if (isBullet) {
      const bulletText = line.replace(BULLET_PREFIX_RE, "").trim();
      if (currentRole && bulletText.length > 0) {
        currentRole.bullets.push(bulletText);
      }
      continue;
    }

    // Non-bullet line without dates:
    // If currentRole exists and has no company yet, this line is probably company/title second line.
    if (currentRole && !currentRole.company && currentRole.bullets.length === 0 && line.length <= 100) {
      const split = splitTitleAndCompany(line);
      if (split.company) {
        currentRole.company = split.company;
        if (!currentRole.title) currentRole.title = split.title;
      } else {
        currentRole.company = line;
      }
      currentRole.sourceExcerpt = `${currentRole.sourceExcerpt}\n${line}`;
      currentRole.confidence = 0.85;
      continue;
    }

    // If currentRole already has bullets and this looks like a new heading line before a date line
    if (line.length <= 100 && !line.endsWith(".")) {
      pendingHeaderLine = line;
    } else if (currentRole) {
      currentRole.summary = currentRole.summary
        ? `${currentRole.summary} ${line}`
        : line;
    }
  }

  commitCurrent();
  return { roles, achievements };
}

function parseEducationSection(lines: string[]): ExtractedEducation[] {
  const entries: ExtractedEducation[] = [];
  for (const rawLine of lines) {
    const line = rawLine.replace(BULLET_PREFIX_RE, "").trim();
    if (line.length < 4) continue;

    const dateMatch = line.match(DATE_RANGE_RE);
    const yearOnlyMatch = !dateMatch ? line.match(/\b((?:19|20)\d{2})\b/) : null;
    const startDate = dateMatch?.[1]?.trim() ?? null;
    const endDate =
      dateMatch?.[2]?.trim() ?? yearOnlyMatch?.[1]?.trim() ?? null;

    const clean = line
      .replace(DATE_RANGE_RE, "")
      .replace(/\b(?:19|20)\d{2}\b/g, "")
      .replace(/[()]/g, "")
      .trim();

    const parts = clean
      .split(/\s*(?:\||—|–|-|,)\s*/)
      .map((p) => p.trim())
      .filter((p) => p.length > 1);

    if (parts.length === 0) continue;

    const degreeLike =
      /(?:B\.?Sc|B\.?A|M\.?Sc|M\.?A|MBA|Ph\.?D|Bachelor|Master|Diploma|תואר\s+(?:ראשון|שני|שלישי)|הנדסאי)/i;

    let degree = "";
    let institution = "";
    let fieldOfStudy: string | null = null;

    if (parts.length === 1) {
      institution = parts[0] ?? clean;
    } else if (degreeLike.test(parts[0] ?? "")) {
      degree = parts[0] ?? "";
      institution = parts[1] ?? "";
      fieldOfStudy = parts[2] ?? null;
    } else {
      institution = parts[0] ?? "";
      degree = parts[1] ?? "";
      fieldOfStudy = parts[2] ?? null;
    }

    if (!institution && !degree) continue;

    entries.push({
      institution: institution || degree,
      degree,
      fieldOfStudy,
      startDate,
      endDate,
      sourceExcerpt: line,
      confidence: institution && degree ? 0.85 : 0.7,
    });
  }
  return entries;
}

function parseSkillsSection(lines: string[], fullText: string): ExtractedSkill[] {
  const map = new Map<string, ExtractedSkill>();

  const addSkill = (
    name: string,
    category: SkillCategory,
    confidence: number,
  ) => {
    const trimmed = name.trim().replace(/^[•\-*]\s*/, "");
    if (trimmed.length < 2 || trimmed.length > 60) return;
    const norm = normalizeSkillName(trimmed);
    if (!norm) return;
    const existing = map.get(norm);
    if (!existing || confidence > existing.confidence) {
      map.set(norm, {
        name: trimmed,
        normalizedName: norm,
        category,
        confidence,
      });
    }
  };

  // 1. Parse explicit skills section tokens
  for (const rawLine of lines) {
    const withoutLabel = rawLine.includes(":")
      ? rawLine.slice(rawLine.indexOf(":") + 1)
      : rawLine;
    const tokens = withoutLabel
      .split(/[,|•·;/\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && t.length <= 50);

    for (const token of tokens) {
      const matched = SKILL_CATALOG.find(
        (c) =>
          normalizeSkillName(c.name) === normalizeSkillName(token) ||
          (c.aliases ?? []).some(
            (a) => normalizeSkillName(a) === normalizeSkillName(token),
          ),
      );
      if (matched) {
        addSkill(matched.name, matched.category, 0.9);
      } else {
        addSkill(token, "other", 0.75);
      }
    }
  }

  // 2. Supplement with known taxonomy matches from full text
  for (const skillName of findMentionedSkills(fullText)) {
    const entry = SKILL_CATALOG.find((c) => c.name === skillName);
    if (entry) {
      addSkill(entry.name, entry.category, 0.8);
    }
  }

  return Array.from(map.values());
}

function parseLanguagesSection(
  lines: string[],
  detectedLang: Language,
): ExtractedLanguage[] {
  const knownLanguages: Array<{ canonical: string; pattern: RegExp }> = [
    { canonical: "Hebrew", pattern: /(?:^|[^A-Za-z\u0590-\u05FF])(?:hebrew|עברית)(?:$|[^A-Za-z\u0590-\u05FF])/i },
    { canonical: "English", pattern: /(?:^|[^A-Za-z\u0590-\u05FF])(?:english|אנגלית)(?:$|[^A-Za-z\u0590-\u05FF])/i },
    { canonical: "Arabic", pattern: /(?:^|[^A-Za-z\u0590-\u05FF])(?:arabic|ערבית)(?:$|[^A-Za-z\u0590-\u05FF])/i },
    { canonical: "Russian", pattern: /(?:^|[^A-Za-z\u0590-\u05FF])(?:russian|רוסית)(?:$|[^A-Za-z\u0590-\u05FF])/i },
    { canonical: "French", pattern: /(?:^|[^A-Za-z\u0590-\u05FF])(?:french|צרפתית)(?:$|[^A-Za-z\u0590-\u05FF])/i },
    { canonical: "Spanish", pattern: /(?:^|[^A-Za-z\u0590-\u05FF])(?:spanish|ספרדית)(?:$|[^A-Za-z\u0590-\u05FF])/i },
    { canonical: "German", pattern: /(?:^|[^A-Za-z\u0590-\u05FF])(?:german|גרמנית)(?:$|[^A-Za-z\u0590-\u05FF])/i },
  ];

  const detectProficiency = (line: string): LanguageProficiency => {
    if (/(?:native|mother\s*tongue|שפת\s*אם|bilingual)/i.test(line)) {
      return "native";
    }
    if (/(?:fluent|full\s+professional|שוטפת|רמה\s+גבוהה\s+מאוד|גבוהה)/i.test(line)) {
      return "fluent";
    }
    if (/(?:professional|working|טובה\s+מאוד|מקצועית)/i.test(line)) {
      return "professional";
    }
    if (/(?:conversational|intermediate|בינונית)/i.test(line)) {
      return "conversational";
    }
    if (/(?:basic|beginner|בסיסית)/i.test(line)) {
      return "basic";
    }
    return "professional";
  };

  const results = new Map<string, ExtractedLanguage>();
  for (const rawLine of lines) {
    const segments = rawLine.split(/[,|•·;]+/);
    for (const seg of segments) {
      for (const lang of knownLanguages) {
        if (lang.pattern.test(seg)) {
          results.set(lang.canonical, {
            language: lang.canonical,
            proficiency: detectProficiency(seg),
          });
        }
      }
    }
  }

  // Always infer the CV's primary written language if none parsed
  if (results.size === 0) {
    results.set(detectedLang === "he" ? "Hebrew" : "English", {
      language: detectedLang === "he" ? "Hebrew" : "English",
      proficiency: "professional",
    });
  }

  return Array.from(results.values());
}

/**
 * Deterministic Hebrew + English structured CV parser.
 * Produces sourced facts with explicit confidence scores (never invents missing facts).
 */
export function parseCvText(rawText: string): ParsedCvResult {
  const text = rawText.replace(/\r\n/g, "\n").trim();
  const language = detectLanguage(text);
  const lines = text.split("\n");

  const sections: Record<SectionKind, string[]> = {
    header: [],
    summary: [],
    experience: [],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
    other: [],
  };

  let currentSection: SectionKind = "header";
  for (const line of lines) {
    const maybeHeader = detectSectionHeader(line);
    if (maybeHeader) {
      currentSection = maybeHeader;
      continue;
    }
    sections[currentSection].push(line);
  }

  const contact = extractContact(text, sections.header);

  // Headline: second non-contact line in header if present
  const headlineLine = sections.header
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length >= 4 &&
        l.length <= 120 &&
        l !== contact.fullName &&
        !l.includes("@") &&
        !l.includes("http") &&
        !/^\+?\d[\d\s\-().]{6,}$/.test(l),
    )[0];

  const summary =
    sections.summary
      .map((l) => l.trim())
      .filter(Boolean)
      .join(" ")
      .trim() || null;

  const { roles, achievements } = parseExperienceSection(sections.experience);
  const education = parseEducationSection(sections.education);
  const skills = parseSkillsSection(sections.skills, text);
  const languages = parseLanguagesSection(sections.languages, language);

  return {
    language,
    headline: headlineLine ?? null,
    summary,
    contact,
    roles,
    achievements,
    skills,
    education,
    languages,
  };
}
