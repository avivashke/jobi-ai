import { describe, expect, it } from "vitest";
import { zipSync, zlibSync } from "fflate";
import {
  computeLineDiff,
  decryptJson,
  detectLanguage,
  encryptJson,
  extractDocxText,
  extractPdfText,
  hmacSign,
  hmacVerify,
  isValidIsraeliId,
  parseCvText,
  planEducationMerge,
  planRoleMerge,
  redactForLogs,
  redactPii,
  restorePii,
  sha256Hex,
  signTimedToken,
  verifyTimedToken,
} from "../src/index.js";
import type { KbEducation, KbRole } from "../src/index.js";

const enc = new TextEncoder();

describe("PII Redaction & Restoration", () => {
  it("validates Israeli ID checksum accurately", () => {
    expect(isValidIsraeliId("000000018")).toBe(true);
    expect(isValidIsraeliId("123456782")).toBe(true);
    expect(isValidIsraeliId("123456789")).toBe(false);
    expect(isValidIsraeliId("000000000")).toBe(false);
  });

  it("redacts and reversibly restores emails, Israeli phones, Israeli IDs, and Hebrew/English addresses", () => {
    const sample =
      "Contact: dana.levi@example.com | Phone: 054-123-4567 | ת.ז. 123456782 | רחוב דיזנגוף 100 | 42 Rothschild Blvd";
    const { redacted, placeholders, stats } = redactPii(sample);

    expect(redacted).not.toContain("dana.levi@example.com");
    expect(redacted).not.toContain("054-123-4567");
    expect(redacted).not.toContain("123456782");
    expect(redacted).not.toContain("דיזנגוף 100");
    expect(redacted).not.toContain("42 Rothschild Blvd");
    expect(stats.emails).toBe(1);
    expect(stats.phones).toBe(1);
    expect(stats.idNumbers).toBe(1);
    expect(stats.addresses).toBe(2);

    const restored = restorePii(redacted, placeholders);
    expect(restored).toBe(sample);
  });

  it("strips secret tokens and truncates logs cleanly", () => {
    const msg =
      "Error with Bearer abcdef1234567890xyz for user test@example.com and token=supersecretvalue999";
    const safe = redactForLogs(msg, 120);
    expect(safe).not.toContain("abcdef1234567890xyz");
    expect(safe).not.toContain("test@example.com");
    expect(safe).not.toContain("supersecretvalue999");
  });
});

describe("Web Crypto Utilities", () => {
  it("encrypts and decrypts JSON payloads with AES-GCM", async () => {
    const secret = "test-master-encryption-key-32-chars!";
    const payload = { phone: "+972-50-000-1111", city: "תל אביב" };
    const encrypted = await encryptJson(secret, payload);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted).not.toContain("+972");

    const decrypted = await decryptJson<typeof payload>(secret, encrypted);
    expect(decrypted).toEqual(payload);
  });

  it("signs and verifies HMAC and timed tokens with expiration", async () => {
    const secret = "hmac-secret-test";
    const sig = await hmacSign(secret, "doc-123");
    expect(await hmacVerify(secret, "doc-123", sig)).toBe(true);
    expect(await hmacVerify(secret, "doc-999", sig)).toBe(false);

    const now = 1_700_000_000_000;
    const { token, expiresAt } = await signTimedToken(secret, "doc-123", 60, now);
    expect(await verifyTimedToken(secret, "doc-123", token, expiresAt, now + 30_000)).toBe(true);
    expect(await verifyTimedToken(secret, "doc-123", token, expiresAt, now + 61_000)).toBe(false);
    expect((await sha256Hex("hello")).length).toBe(64);
  });
});

describe("DOCX & PDF Extractors", () => {
  it("extracts Hebrew and English paragraphs from a DOCX archive", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>נועה כהן — מהנדסת תוכנה בכירה</w:t></w:r></w:p>
          <w:p><w:r><w:t>TypeScript &amp; React</w:t></w:r></w:p>
        </w:body>
      </w:document>`;
    const docxBytes = zipSync({ "word/document.xml": enc.encode(xml) });
    const extracted = extractDocxText(docxBytes);
    expect(extracted).toContain("נועה כהן — מהנדסת תוכנה בכירה");
    expect(extracted).toContain("TypeScript & React");
    expect(detectLanguage(extracted)).toBe("he");
  });

  it("extracts text from a compressed FlateDecode PDF stream", () => {
    const contentStream = "BT /F1 12 Tf (Senior Full-Stack Engineer at Acme Corp 2021 - Present) Tj ET";
    const compressed = zlibSync(enc.encode(contentStream));
    const prefix = enc.encode(
      `%PDF-1.4\n1 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
    );
    const suffix = enc.encode("\nendstream\nendobj\n%%EOF");
    const pdfBytes = new Uint8Array(prefix.length + compressed.length + suffix.length);
    pdfBytes.set(prefix, 0);
    pdfBytes.set(compressed, prefix.length);
    pdfBytes.set(suffix, prefix.length + compressed.length);

    const res = extractPdfText(pdfBytes);
    expect(res.needsClientExtraction).toBe(false);
    expect(res.text).toContain("Senior Full-Stack Engineer at Acme Corp 2021 - Present");
  });
});

describe("Structured CV Parser (English & Hebrew)", () => {
  it("parses an English CV into roles, STAR achievements with metrics, skills, education, and languages", () => {
    const cv = `
Dana Levi
Senior Full-Stack Engineer
dana@example.com | +972-54-555-1234 | Tel Aviv, Israel | https://github.com/danalevi

Summary
Builder of resilient TypeScript & Cloudflare applications.

Experience
Senior Software Engineer | Acme Cloud | Jan 2022 - Present
- Led migration to Cloudflare Workers and PostgreSQL, reducing API p95 latency by 45% across 120,000+ monthly users.
- Designed automated Playwright test suite cutting release regressions by 60%.

Software Engineer at Beta Labs | 2019 - 2021
- Built React and Node.js customer portal serving $1.5M ARR.

Education
Tel Aviv University | B.Sc. Computer Science | 2016 - 2019

Skills
TypeScript, React, Node.js, PostgreSQL, Docker, Cloudflare Workers, Playwright

Languages
Hebrew (Native), English (Fluent)
`;

    const parsed = parseCvText(cv);
    expect(parsed.language).toBe("en");
    expect(parsed.contact.fullName).toBe("Dana Levi");
    expect(parsed.contact.email).toBe("dana@example.com");
    expect(parsed.roles).toHaveLength(2);
    expect(parsed.roles[0]?.company).toBe("Acme Cloud");
    expect(parsed.roles[0]?.isCurrent).toBe(true);
    expect(parsed.achievements.length).toBeGreaterThanOrEqual(2);
    expect(parsed.achievements[0]?.metrics).toContain("45%");
    expect(parsed.skills.some((s) => s.name === "TypeScript")).toBe(true);
    expect(parsed.education).toHaveLength(1);
    expect(parsed.education[0]?.institution).toContain("Tel Aviv University");
    expect(parsed.languages).toHaveLength(2);
  });

  it("parses a Hebrew CV accurately", () => {
    const heCv = `
אביב ישראלי
מפתח פול-סטאק בכיר
aviv@example.co.il | 052-888-9999 | תל אביב

תקציר
מהנדס תוכנה עם 6 שנות ניסיון בבניית מערכות ווב בקנה מידה גדול.

ניסיון תעסוקתי
מהנדס תוכנה בכיר ב-קלאודטק | 2021 - היום
- הובלת מעבר למיקרו-שירותים ב-TypeScript ו-Node.js מה שהוביל לשיפור של 35% בזמני תגובה.

השכלה
אוניברסיטת תל אביב | תואר ראשון במדעי המחשב | 2016 - 2019

כישורים
TypeScript, React, Python, SQL, Docker

שפות
עברית - שפת אם, אנגלית - שוטפת
`;

    const parsed = parseCvText(heCv);
    expect(parsed.language).toBe("he");
    expect(parsed.contact.fullName).toBe("אביב ישראלי");
    expect(parsed.roles).toHaveLength(1);
    expect(parsed.roles[0]?.isCurrent).toBe(true);
    expect(parsed.roles[0]?.company).toContain("קלאודטק");
    expect(parsed.achievements[0]?.metrics).toContain("35%");
    expect(parsed.languages.some((l) => l.language === "Hebrew" && l.proficiency === "native")).toBe(
      true,
    );
  });
});

describe("Cross-CV Conflict Detection & Line Diff", () => {
  it("flags conflicting dates and titles across CV versions instead of silently overwriting", () => {
    const existingRoles: KbRole[] = [
      {
        id: "role-1",
        userId: "user-1",
        company: "Acme Cloud Ltd.",
        title: "Senior Engineer",
        location: null,
        startDate: "2021",
        endDate: "Present",
        isCurrent: true,
        summary: null,
        bullets: [],
        sourceDocumentId: "doc-v1",
        sourceExcerpt: null,
        confidence: 0.9,
        verified: true,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ];

    const incoming = [
      {
        company: "Acme Cloud",
        title: "Staff Software Engineer",
        location: null,
        startDate: "2022",
        endDate: "Present",
        isCurrent: true,
        summary: null,
        bullets: [],
        sourceExcerpt: "Staff Software Engineer | Acme Cloud | 2022 - Present",
        confidence: 0.85,
      },
    ];

    const plan = planRoleMerge(existingRoles, incoming, "doc-v2");
    expect(plan.newRoles).toHaveLength(0);
    expect(plan.conflicts.map((c) => c.fieldName).sort()).toEqual(["startDate", "title"]);
    expect(plan.conflicts[0]?.incomingSourceDocId).toBe("doc-v2");

    const existingEdu: KbEducation[] = [
      {
        id: "edu-1",
        userId: "user-1",
        institution: "Tel Aviv University",
        degree: "B.Sc.",
        fieldOfStudy: "CS",
        startDate: "2016",
        endDate: "2019",
        gpa: null,
        notes: null,
        sourceDocumentId: "doc-v1",
        sourceExcerpt: null,
        confidence: 0.9,
        verified: true,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ];
    const eduPlan = planEducationMerge(
      existingEdu,
      [
        {
          institution: "Tel Aviv University",
          degree: "B.Sc. Honors",
          fieldOfStudy: "CS",
          startDate: "2016",
          endDate: "2020",
          sourceExcerpt: "Tel Aviv University | B.Sc. Honors | 2016 - 2020",
          confidence: 0.85,
        },
      ],
      "doc-v2",
    );
    expect(eduPlan.conflicts.map((c) => c.fieldName).sort()).toEqual(["degree", "endDate"]);
  });

  it("computes accurate line diffs between CV versions", () => {
    const diff = computeLineDiff("Line 1\nOld role\nShared", "Line 1\nNew role\nShared\nExtra");
    expect(diff.summary).toEqual({ added: 2, removed: 1, unchanged: 2 });
    expect(diff.lines.some((l) => l.type === "remove" && l.text === "Old role")).toBe(true);
    expect(diff.lines.some((l) => l.type === "add" && l.text === "New role")).toBe(true);
  });
});
