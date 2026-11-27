import { Hono } from "hono";
import {
  KbAchievementCreateSchema,
  KbAchievementUpdateSchema,
  KbConflictResolveSchema,
  KbEducationCreateSchema,
  KbEducationUpdateSchema,
  KbFormAnswerCreateSchema,
  KbFormAnswerUpdateSchema,
  KbLanguageCreateSchema,
  KbLanguageUpdateSchema,
  KbProfileUpdateSchema,
  KbRoleCreateSchema,
  KbRoleUpdateSchema,
  KbSkillCreateSchema,
  KbSkillUpdateSchema,
  decryptJson,
  encryptJson,
  normalizeSkillName,
} from "@jobi/shared";
import type {
  ConflictEntityType,
  ConflictStatus,
  FormAnswerCategory,
  KbAchievement,
  KbConflict,
  KbContactInfo,
  KbEducation,
  KbFormAnswer,
  KbLanguage,
  KbProfile,
  KbRole,
  KbSkill,
  Language,
  LanguageProficiency,
  SkillCategory,
  SkillProficiency,
} from "@jobi/shared";
import type { AppBindings, AppEnv } from "../env.js";
import { getEncryptionKey } from "../env.js";
import { recordAudit } from "../lib/audit.js";
import { requireAuth } from "../middleware/auth.js";

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const val = JSON.parse(raw) as unknown;
    return Array.isArray(val) ? val.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function loadFullKbSnapshot(env: AppBindings, userId: string) {
  const db = env.DB;
  const encKey = getEncryptionKey(env);

  const [
    profileRow,
    roleRows,
    achRows,
    skillRows,
    eduRows,
    langRows,
    answerRows,
    conflictRows,
    docsCountRow,
  ] = await Promise.all([
    db.prepare("SELECT * FROM kb_profiles WHERE user_id = ?").bind(userId).first<{
      user_id: string;
      headline: string;
      summary: string;
      preferred_languages_json: string;
      encrypted_contact: string;
      updated_at: string;
    }>(),
    db
      .prepare("SELECT * FROM kb_roles WHERE user_id = ? ORDER BY is_current DESC, start_date DESC, created_at DESC")
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        company: string;
        title: string;
        location: string | null;
        start_date: string | null;
        end_date: string | null;
        is_current: number;
        summary: string | null;
        bullets_json: string;
        source_document_id: string | null;
        source_excerpt: string | null;
        confidence: number;
        verified: number;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare("SELECT * FROM kb_achievements WHERE user_id = ? ORDER BY verified DESC, created_at DESC")
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        role_id: string | null;
        title: string;
        situation: string;
        task: string;
        action: string;
        result: string;
        metrics_json: string;
        skills_json: string;
        source_document_id: string | null;
        source_excerpt: string | null;
        confidence: number;
        verified: number;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare("SELECT * FROM kb_skills WHERE user_id = ? ORDER BY category ASC, name ASC")
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        name: string;
        normalized_name: string;
        category: string;
        proficiency: string;
        years_experience: number | null;
        source_document_id: string | null;
        confidence: number;
        verified: number;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare("SELECT * FROM kb_education WHERE user_id = ? ORDER BY end_date DESC, created_at DESC")
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        institution: string;
        degree: string;
        field_of_study: string | null;
        start_date: string | null;
        end_date: string | null;
        gpa: string | null;
        notes: string | null;
        source_document_id: string | null;
        source_excerpt: string | null;
        confidence: number;
        verified: number;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare("SELECT * FROM kb_languages WHERE user_id = ? ORDER BY language ASC")
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        language: string;
        proficiency: string;
        source_document_id: string | null;
        verified: number;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare("SELECT * FROM kb_form_answers WHERE user_id = ? ORDER BY category ASC, label ASC")
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        answer_key: string;
        label: string;
        value: string;
        category: string;
        verified: number;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare("SELECT * FROM kb_conflicts WHERE user_id = ? ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC")
      .bind(userId)
      .all<{
        id: string;
        user_id: string;
        entity_type: string;
        entity_id: string;
        entity_label: string;
        field_name: string;
        existing_value: string | null;
        incoming_value: string | null;
        existing_source_doc_id: string | null;
        incoming_source_doc_id: string | null;
        status: string;
        resolved_value: string | null;
        created_at: string;
        resolved_at: string | null;
      }>(),
    db
      .prepare("SELECT COUNT(*) AS cnt FROM documents WHERE user_id = ?")
      .bind(userId)
      .first<{ cnt: number }>(),
  ]);

  let contact: KbContactInfo = {};
  if (profileRow?.encrypted_contact) {
    try {
      contact = await decryptJson<KbContactInfo>(encKey, profileRow.encrypted_contact);
    } catch {
      contact = {};
    }
  }

  const profile: KbProfile = {
    userId,
    headline: profileRow?.headline ?? "",
    summary: profileRow?.summary ?? "",
    preferredLanguages: (parseStringArray(profileRow?.preferred_languages_json) as Language[]).length
      ? (parseStringArray(profileRow?.preferred_languages_json) as Language[])
      : ["he", "en"],
    contact,
    updatedAt: profileRow?.updated_at ?? new Date().toISOString(),
  };

  const roles: KbRole[] = (roleRows.results ?? []).map((r) => ({
    id: r.id,
    userId: r.user_id,
    company: r.company,
    title: r.title,
    location: r.location,
    startDate: r.start_date,
    endDate: r.end_date,
    isCurrent: r.is_current === 1,
    summary: r.summary,
    bullets: parseStringArray(r.bullets_json),
    sourceDocumentId: r.source_document_id,
    sourceExcerpt: r.source_excerpt,
    confidence: r.confidence,
    verified: r.verified === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const achievements: KbAchievement[] = (achRows.results ?? []).map((a) => ({
    id: a.id,
    userId: a.user_id,
    roleId: a.role_id,
    title: a.title,
    situation: a.situation,
    task: a.task,
    action: a.action,
    result: a.result,
    metrics: parseStringArray(a.metrics_json),
    skills: parseStringArray(a.skills_json),
    sourceDocumentId: a.source_document_id,
    sourceExcerpt: a.source_excerpt,
    confidence: a.confidence,
    verified: a.verified === 1,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
  }));

  const skills: KbSkill[] = (skillRows.results ?? []).map((s) => ({
    id: s.id,
    userId: s.user_id,
    name: s.name,
    normalizedName: s.normalized_name,
    category: s.category as SkillCategory,
    proficiency: s.proficiency as SkillProficiency,
    yearsExperience: s.years_experience,
    sourceDocumentId: s.source_document_id,
    confidence: s.confidence,
    verified: s.verified === 1,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
  }));

  const education: KbEducation[] = (eduRows.results ?? []).map((e) => ({
    id: e.id,
    userId: e.user_id,
    institution: e.institution,
    degree: e.degree,
    fieldOfStudy: e.field_of_study,
    startDate: e.start_date,
    endDate: e.end_date,
    gpa: e.gpa,
    notes: e.notes,
    sourceDocumentId: e.source_document_id,
    sourceExcerpt: e.source_excerpt,
    confidence: e.confidence,
    verified: e.verified === 1,
    createdAt: e.created_at,
    updatedAt: e.updated_at,
  }));

  const languages: KbLanguage[] = (langRows.results ?? []).map((l) => ({
    id: l.id,
    userId: l.user_id,
    language: l.language,
    proficiency: l.proficiency as LanguageProficiency,
    sourceDocumentId: l.source_document_id,
    verified: l.verified === 1,
    createdAt: l.created_at,
    updatedAt: l.updated_at,
  }));

  const formAnswers: KbFormAnswer[] = (answerRows.results ?? []).map((f) => ({
    id: f.id,
    userId: f.user_id,
    answerKey: f.answer_key,
    label: f.label,
    value: f.value,
    category: f.category as FormAnswerCategory,
    verified: f.verified === 1,
    createdAt: f.created_at,
    updatedAt: f.updated_at,
  }));

  const conflicts: KbConflict[] = (conflictRows.results ?? []).map((c) => ({
    id: c.id,
    userId: c.user_id,
    entityType: c.entity_type as ConflictEntityType,
    entityId: c.entity_id,
    entityLabel: c.entity_label,
    fieldName: c.field_name,
    existingValue: c.existing_value,
    incomingValue: c.incoming_value,
    existingSourceDocId: c.existing_source_doc_id,
    incomingSourceDocId: c.incoming_source_doc_id,
    status: c.status as ConflictStatus,
    resolvedValue: c.resolved_value,
    createdAt: c.created_at,
    resolvedAt: c.resolved_at,
  }));

  const totalFacts =
    roles.length +
    achievements.length +
    skills.length +
    education.length +
    languages.length;
  const verifiedFacts =
    roles.filter((x) => x.verified).length +
    achievements.filter((x) => x.verified).length +
    skills.filter((x) => x.verified).length +
    education.filter((x) => x.verified).length +
    languages.filter((x) => x.verified).length;
  const openConflicts = conflicts.filter((x) => x.status === "open").length;

  return {
    profile,
    roles,
    achievements,
    skills,
    education,
    languages,
    formAnswers,
    conflicts,
    stats: {
      totalFacts,
      verifiedFacts,
      openConflicts,
      documentsCount: Number(docsCountRow?.cnt ?? 0),
    },
  };
}

export const kbRoutes = new Hono<AppEnv>();
kbRoutes.use("*", requireAuth);

kbRoutes.get("/", async (c) => {
  const user = c.get("user")!;
  const snapshot = await loadFullKbSnapshot(c.env, user.id);
  return c.json(snapshot);
});

kbRoutes.put("/profile", async (c) => {
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => null);
  const parsed = KbProfileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid profile payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
      400,
    );
  }

  const existing = await c.env.DB.prepare("SELECT * FROM kb_profiles WHERE user_id = ?")
    .bind(user.id)
    .first<{
      headline: string;
      summary: string;
      preferred_languages_json: string;
      encrypted_contact: string;
    }>();

  const encKey = getEncryptionKey(c.env);
  let prevContact: KbContactInfo = {};
  if (existing?.encrypted_contact) {
    try {
      prevContact = await decryptJson<KbContactInfo>(encKey, existing.encrypted_contact);
    } catch {
      prevContact = {};
    }
  }

  const nextContact: KbContactInfo = parsed.data.contact
    ? { ...prevContact, ...parsed.data.contact }
    : prevContact;
  const encryptedContact = await encryptJson(encKey, nextContact);
  const now = new Date().toISOString();

  const nextHeadline = parsed.data.headline ?? existing?.headline ?? "";
  const nextSummary = parsed.data.summary ?? existing?.summary ?? "";
  const nextLangs = parsed.data.preferredLanguages
    ? JSON.stringify(parsed.data.preferredLanguages)
    : (existing?.preferred_languages_json ?? '["he","en"]');

  await c.env.DB.prepare(
    `INSERT INTO kb_profiles (user_id, headline, summary, preferred_languages_json, encrypted_contact, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       headline = excluded.headline,
       summary = excluded.summary,
       preferred_languages_json = excluded.preferred_languages_json,
       encrypted_contact = excluded.encrypted_contact,
       updated_at = excluded.updated_at`,
  )
    .bind(user.id, nextHeadline, nextSummary, nextLangs, encryptedContact, now)
    .run();

  await recordAudit(c.env.DB, {
    userId: user.id,
    action: "kb.profile_updated",
    entityType: "profile",
    entityId: user.id,
    summary: "Updated career profile and encrypted contact settings.",
  });

  return c.json({
    profile: {
      userId: user.id,
      headline: nextHeadline,
      summary: nextSummary,
      preferredLanguages: parseStringArray(nextLangs) as Language[],
      contact: nextContact,
      updatedAt: now,
    },
  });
});

// ---- Roles ----
kbRoutes.post("/roles", async (c) => {
  const user = c.get("user")!;
  const parsed = KbRoleCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid role payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() }, 400);
  }
  const d = parsed.data;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO kb_roles (
       id, user_id, company, title, location, start_date, end_date, is_current,
       summary, bullets_json, source_document_id, source_excerpt, confidence, verified,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      user.id,
      d.company,
      d.title,
      d.location ?? null,
      d.startDate ?? null,
      d.endDate ?? null,
      d.isCurrent ? 1 : 0,
      d.summary ?? null,
      JSON.stringify(d.bullets),
      d.sourceDocumentId ?? null,
      d.sourceExcerpt ?? null,
      d.confidence,
      d.verified ? 1 : 0,
      now,
      now,
    )
    .run();

  return c.json(
    {
      role: {
        id,
        userId: user.id,
        company: d.company,
        title: d.title,
        location: d.location ?? null,
        startDate: d.startDate ?? null,
        endDate: d.endDate ?? null,
        isCurrent: d.isCurrent,
        summary: d.summary ?? null,
        bullets: d.bullets,
        sourceDocumentId: d.sourceDocumentId ?? null,
        sourceExcerpt: d.sourceExcerpt ?? null,
        confidence: d.confidence,
        verified: d.verified,
        createdAt: now,
        updatedAt: now,
      },
    },
    201,
  );
});

kbRoutes.patch("/roles/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const parsed = KbRoleUpdateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid role update", code: "VALIDATION_ERROR", details: parsed.error.flatten() }, 400);
  }

  const existing = await c.env.DB.prepare("SELECT * FROM kb_roles WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<{
      company: string;
      title: string;
      location: string | null;
      start_date: string | null;
      end_date: string | null;
      is_current: number;
      summary: string | null;
      bullets_json: string;
      confidence: number;
      verified: number;
    }>();
  if (!existing) return c.json({ error: "Role not found", code: "NOT_FOUND" }, 404);

  const d = parsed.data;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE kb_roles
     SET company = ?, title = ?, location = ?, start_date = ?, end_date = ?,
         is_current = ?, summary = ?, bullets_json = ?, confidence = ?, verified = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      d.company ?? existing.company,
      d.title ?? existing.title,
      d.location !== undefined ? d.location : existing.location,
      d.startDate !== undefined ? d.startDate : existing.start_date,
      d.endDate !== undefined ? d.endDate : existing.end_date,
      d.isCurrent !== undefined ? (d.isCurrent ? 1 : 0) : existing.is_current,
      d.summary !== undefined ? d.summary : existing.summary,
      d.bullets !== undefined ? JSON.stringify(d.bullets) : existing.bullets_json,
      d.confidence ?? existing.confidence,
      d.verified !== undefined ? (d.verified ? 1 : 0) : existing.verified,
      now,
      id,
      user.id,
    )
    .run();

  return c.json({ ok: true });
});

kbRoutes.delete("/roles/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  await c.env.DB.prepare("DELETE FROM kb_roles WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .run();
  return c.json({ ok: true });
});

// ---- Achievements (STAR) ----
kbRoutes.post("/achievements", async (c) => {
  const user = c.get("user")!;
  const parsed = KbAchievementCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid achievement payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() }, 400);
  }
  const d = parsed.data;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO kb_achievements (
       id, user_id, role_id, title, situation, task, action, result,
       metrics_json, skills_json, source_document_id, source_excerpt,
       confidence, verified, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      user.id,
      d.roleId ?? null,
      d.title,
      d.situation,
      d.task,
      d.action,
      d.result,
      JSON.stringify(d.metrics),
      JSON.stringify(d.skills),
      d.sourceDocumentId ?? null,
      d.sourceExcerpt ?? null,
      d.confidence,
      d.verified ? 1 : 0,
      now,
      now,
    )
    .run();

  return c.json({ id }, 201);
});

kbRoutes.patch("/achievements/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const parsed = KbAchievementUpdateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid achievement update", code: "VALIDATION_ERROR", details: parsed.error.flatten() }, 400);
  }

  const existing = await c.env.DB.prepare(
    "SELECT * FROM kb_achievements WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<{
      role_id: string | null;
      title: string;
      situation: string;
      task: string;
      action: string;
      result: string;
      metrics_json: string;
      skills_json: string;
      verified: number;
    }>();
  if (!existing) return c.json({ error: "Achievement not found", code: "NOT_FOUND" }, 404);

  const d = parsed.data;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE kb_achievements
     SET role_id = ?, title = ?, situation = ?, task = ?, action = ?, result = ?,
         metrics_json = ?, skills_json = ?, verified = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      d.roleId !== undefined ? d.roleId : existing.role_id,
      d.title ?? existing.title,
      d.situation ?? existing.situation,
      d.task ?? existing.task,
      d.action ?? existing.action,
      d.result ?? existing.result,
      d.metrics !== undefined ? JSON.stringify(d.metrics) : existing.metrics_json,
      d.skills !== undefined ? JSON.stringify(d.skills) : existing.skills_json,
      d.verified !== undefined ? (d.verified ? 1 : 0) : existing.verified,
      now,
      id,
      user.id,
    )
    .run();

  return c.json({ ok: true });
});

kbRoutes.delete("/achievements/:id", async (c) => {
  const user = c.get("user")!;
  await c.env.DB.prepare("DELETE FROM kb_achievements WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), user.id)
    .run();
  return c.json({ ok: true });
});

// ---- Skills ----
kbRoutes.post("/skills", async (c) => {
  const user = c.get("user")!;
  const parsed = KbSkillCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid skill payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() }, 400);
  }
  const d = parsed.data;
  const norm = normalizeSkillName(d.name);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO kb_skills (
       id, user_id, name, normalized_name, category, proficiency, years_experience,
       source_document_id, confidence, verified, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, normalized_name) DO UPDATE SET
       name = excluded.name,
       category = excluded.category,
       proficiency = excluded.proficiency,
       years_experience = excluded.years_experience,
       verified = excluded.verified,
       updated_at = excluded.updated_at`,
  )
    .bind(
      id,
      user.id,
      d.name,
      norm,
      d.category,
      d.proficiency,
      d.yearsExperience ?? null,
      d.sourceDocumentId ?? null,
      d.confidence,
      d.verified ? 1 : 0,
      now,
      now,
    )
    .run();

  return c.json({ ok: true }, 201);
});

kbRoutes.patch("/skills/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const parsed = KbSkillUpdateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid skill update", code: "VALIDATION_ERROR" }, 400);
  }
  const existing = await c.env.DB.prepare("SELECT * FROM kb_skills WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<{
      name: string;
      normalized_name: string;
      category: string;
      proficiency: string;
      years_experience: number | null;
      verified: number;
    }>();
  if (!existing) return c.json({ error: "Skill not found", code: "NOT_FOUND" }, 404);

  const d = parsed.data;
  const nextName = d.name ?? existing.name;
  await c.env.DB.prepare(
    `UPDATE kb_skills
     SET name = ?, normalized_name = ?, category = ?, proficiency = ?,
         years_experience = ?, verified = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      nextName,
      normalizeSkillName(nextName),
      d.category ?? existing.category,
      d.proficiency ?? existing.proficiency,
      d.yearsExperience !== undefined ? d.yearsExperience : existing.years_experience,
      d.verified !== undefined ? (d.verified ? 1 : 0) : existing.verified,
      new Date().toISOString(),
      id,
      user.id,
    )
    .run();

  return c.json({ ok: true });
});

kbRoutes.delete("/skills/:id", async (c) => {
  const user = c.get("user")!;
  await c.env.DB.prepare("DELETE FROM kb_skills WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), user.id)
    .run();
  return c.json({ ok: true });
});

// ---- Education ----
kbRoutes.post("/education", async (c) => {
  const user = c.get("user")!;
  const parsed = KbEducationCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid education payload", code: "VALIDATION_ERROR" }, 400);
  }
  const d = parsed.data;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO kb_education (
       id, user_id, institution, degree, field_of_study, start_date, end_date,
       gpa, notes, source_document_id, source_excerpt, confidence, verified, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      user.id,
      d.institution,
      d.degree,
      d.fieldOfStudy ?? null,
      d.startDate ?? null,
      d.endDate ?? null,
      d.gpa ?? null,
      d.notes ?? null,
      d.sourceDocumentId ?? null,
      d.sourceExcerpt ?? null,
      d.confidence,
      d.verified ? 1 : 0,
      now,
      now,
    )
    .run();

  return c.json({ id }, 201);
});

kbRoutes.patch("/education/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const parsed = KbEducationUpdateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid education update", code: "VALIDATION_ERROR" }, 400);
  }
  const existing = await c.env.DB.prepare("SELECT * FROM kb_education WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<{
      institution: string;
      degree: string;
      field_of_study: string | null;
      start_date: string | null;
      end_date: string | null;
      gpa: string | null;
      notes: string | null;
      verified: number;
    }>();
  if (!existing) return c.json({ error: "Education entry not found", code: "NOT_FOUND" }, 404);

  const d = parsed.data;
  await c.env.DB.prepare(
    `UPDATE kb_education
     SET institution = ?, degree = ?, field_of_study = ?, start_date = ?, end_date = ?,
         gpa = ?, notes = ?, verified = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      d.institution ?? existing.institution,
      d.degree ?? existing.degree,
      d.fieldOfStudy !== undefined ? d.fieldOfStudy : existing.field_of_study,
      d.startDate !== undefined ? d.startDate : existing.start_date,
      d.endDate !== undefined ? d.endDate : existing.end_date,
      d.gpa !== undefined ? d.gpa : existing.gpa,
      d.notes !== undefined ? d.notes : existing.notes,
      d.verified !== undefined ? (d.verified ? 1 : 0) : existing.verified,
      new Date().toISOString(),
      id,
      user.id,
    )
    .run();
  return c.json({ ok: true });
});

kbRoutes.delete("/education/:id", async (c) => {
  const user = c.get("user")!;
  await c.env.DB.prepare("DELETE FROM kb_education WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), user.id)
    .run();
  return c.json({ ok: true });
});

// ---- Languages ----
kbRoutes.post("/languages", async (c) => {
  const user = c.get("user")!;
  const parsed = KbLanguageCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid language payload", code: "VALIDATION_ERROR" }, 400);
  }
  const d = parsed.data;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO kb_languages (id, user_id, language, proficiency, source_document_id, verified, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, language) DO UPDATE SET
       proficiency = excluded.proficiency,
       verified = excluded.verified,
       updated_at = excluded.updated_at`,
  )
    .bind(
      crypto.randomUUID(),
      user.id,
      d.language,
      d.proficiency,
      d.sourceDocumentId ?? null,
      d.verified ? 1 : 0,
      now,
      now,
    )
    .run();
  return c.json({ ok: true }, 201);
});

kbRoutes.patch("/languages/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const parsed = KbLanguageUpdateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid language update", code: "VALIDATION_ERROR" }, 400);
  }
  const existing = await c.env.DB.prepare("SELECT * FROM kb_languages WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<{ language: string; proficiency: string; verified: number }>();
  if (!existing) return c.json({ error: "Language not found", code: "NOT_FOUND" }, 404);
  const d = parsed.data;
  await c.env.DB.prepare(
    `UPDATE kb_languages SET language = ?, proficiency = ?, verified = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
  )
    .bind(
      d.language ?? existing.language,
      d.proficiency ?? existing.proficiency,
      d.verified !== undefined ? (d.verified ? 1 : 0) : existing.verified,
      new Date().toISOString(),
      id,
      user.id,
    )
    .run();
  return c.json({ ok: true });
});

kbRoutes.delete("/languages/:id", async (c) => {
  const user = c.get("user")!;
  await c.env.DB.prepare("DELETE FROM kb_languages WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), user.id)
    .run();
  return c.json({ ok: true });
});

// ---- Stored Form Answers (used verbatim in Phase 4/6, never guessed) ----
kbRoutes.post("/form-answers", async (c) => {
  const user = c.get("user")!;
  const parsed = KbFormAnswerCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid form answer payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() }, 400);
  }
  const d = parsed.data;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO kb_form_answers (id, user_id, answer_key, label, value, category, verified, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, answer_key) DO UPDATE SET
       label = excluded.label,
       value = excluded.value,
       category = excluded.category,
       verified = excluded.verified,
       updated_at = excluded.updated_at`,
  )
    .bind(
      crypto.randomUUID(),
      user.id,
      d.answerKey,
      d.label,
      d.value,
      d.category,
      d.verified ? 1 : 0,
      now,
      now,
    )
    .run();
  return c.json({ ok: true }, 201);
});

kbRoutes.patch("/form-answers/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const parsed = KbFormAnswerUpdateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid form answer update", code: "VALIDATION_ERROR" }, 400);
  }
  const existing = await c.env.DB.prepare(
    "SELECT * FROM kb_form_answers WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<{ label: string; value: string; category: string; verified: number }>();
  if (!existing) return c.json({ error: "Form answer not found", code: "NOT_FOUND" }, 404);
  const d = parsed.data;
  await c.env.DB.prepare(
    `UPDATE kb_form_answers SET label = ?, value = ?, category = ?, verified = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      d.label ?? existing.label,
      d.value ?? existing.value,
      d.category ?? existing.category,
      d.verified !== undefined ? (d.verified ? 1 : 0) : existing.verified,
      new Date().toISOString(),
      id,
      user.id,
    )
    .run();
  return c.json({ ok: true });
});

kbRoutes.delete("/form-answers/:id", async (c) => {
  const user = c.get("user")!;
  await c.env.DB.prepare("DELETE FROM kb_form_answers WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), user.id)
    .run();
  return c.json({ ok: true });
});

// ---- Conflict Resolution ----
kbRoutes.post("/conflicts/:id/resolve", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const parsed = KbConflictResolveSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid conflict resolution payload", code: "VALIDATION_ERROR" }, 400);
  }

  const conflict = await c.env.DB.prepare(
    "SELECT * FROM kb_conflicts WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<{
      id: string;
      entity_type: string;
      entity_id: string;
      entity_label: string;
      field_name: string;
      existing_value: string | null;
      incoming_value: string | null;
      status: string;
    }>();

  if (!conflict) {
    return c.json({ error: "Conflict not found", code: "NOT_FOUND" }, 404);
  }

  const { resolution, customValue } = parsed.data;
  if (resolution === "custom" && (!customValue || customValue.trim().length === 0)) {
    return c.json({ error: "customValue is required when resolution is 'custom'", code: "VALIDATION_ERROR" }, 400);
  }

  const chosenValue =
    resolution === "keep_existing"
      ? conflict.existing_value
      : resolution === "use_incoming"
        ? conflict.incoming_value
        : customValue!.trim();

  const nextStatus: ConflictStatus =
    resolution === "keep_existing"
      ? "resolved_existing"
      : resolution === "use_incoming"
        ? "resolved_incoming"
        : "resolved_custom";

  const now = new Date().toISOString();

  // Apply chosen value safely using an explicit allowlist of columns (no dynamic SQL injection)
  if (resolution !== "keep_existing") {
    if (conflict.entity_type === "role") {
      if (conflict.field_name === "title") {
        await c.env.DB.prepare(
          "UPDATE kb_roles SET title = ?, verified = 1, updated_at = ? WHERE id = ? AND user_id = ?",
        )
          .bind(chosenValue, now, conflict.entity_id, user.id)
          .run();
      } else if (conflict.field_name === "startDate") {
        await c.env.DB.prepare(
          "UPDATE kb_roles SET start_date = ?, verified = 1, updated_at = ? WHERE id = ? AND user_id = ?",
        )
          .bind(chosenValue, now, conflict.entity_id, user.id)
          .run();
      } else if (conflict.field_name === "endDate") {
        await c.env.DB.prepare(
          "UPDATE kb_roles SET end_date = ?, is_current = ?, verified = 1, updated_at = ? WHERE id = ? AND user_id = ?",
        )
          .bind(
            chosenValue,
            chosenValue && /^present$/i.test(chosenValue) ? 1 : 0,
            now,
            conflict.entity_id,
            user.id,
          )
          .run();
      }
    } else if (conflict.entity_type === "education") {
      if (conflict.field_name === "degree") {
        await c.env.DB.prepare(
          "UPDATE kb_education SET degree = ?, verified = 1, updated_at = ? WHERE id = ? AND user_id = ?",
        )
          .bind(chosenValue, now, conflict.entity_id, user.id)
          .run();
      } else if (conflict.field_name === "endDate") {
        await c.env.DB.prepare(
          "UPDATE kb_education SET end_date = ?, verified = 1, updated_at = ? WHERE id = ? AND user_id = ?",
        )
          .bind(chosenValue, now, conflict.entity_id, user.id)
          .run();
      }
    }
  } else if (conflict.entity_type === "role") {
    await c.env.DB.prepare(
      "UPDATE kb_roles SET verified = 1, updated_at = ? WHERE id = ? AND user_id = ?",
    )
      .bind(now, conflict.entity_id, user.id)
      .run();
  } else if (conflict.entity_type === "education") {
    await c.env.DB.prepare(
      "UPDATE kb_education SET verified = 1, updated_at = ? WHERE id = ? AND user_id = ?",
    )
      .bind(now, conflict.entity_id, user.id)
      .run();
  }

  await c.env.DB.prepare(
    `UPDATE kb_conflicts SET status = ?, resolved_value = ?, resolved_at = ? WHERE id = ? AND user_id = ?`,
  )
    .bind(nextStatus, chosenValue, now, id, user.id)
    .run();

  await recordAudit(c.env.DB, {
    userId: user.id,
    action: "kb.conflict_resolved",
    entityType: conflict.entity_type,
    entityId: conflict.entity_id,
    summary: `Resolved ${conflict.field_name} conflict on "${conflict.entity_label}" (${nextStatus}).`,
  });

  return c.json({ ok: true, status: nextStatus, resolvedValue: chosenValue });
});
