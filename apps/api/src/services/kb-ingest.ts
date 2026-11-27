import {
  decryptJson,
  encryptJson,
  normalizeSkillName,
  parseCvText,
  planEducationMerge,
  planRoleMerge,
} from "@jobi/shared";
import type { KbContactInfo, KbEducation, KbRole } from "@jobi/shared";
import type { AppBindings } from "../env.js";
import { getEncryptionKey } from "../env.js";
import { recordAudit } from "../lib/audit.js";

export interface KbIngestSummary {
  rolesAdded: number;
  achievementsAdded: number;
  skillsAdded: number;
  educationAdded: number;
  languagesAdded: number;
  conflictsRaised: number;
}

interface RoleRow {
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
}

interface EducationRow {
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
}

function safeJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function mapRoleRow(row: RoleRow): KbRole {
  return {
    id: row.id,
    userId: row.user_id,
    company: row.company,
    title: row.title,
    location: row.location,
    startDate: row.start_date,
    endDate: row.end_date,
    isCurrent: row.is_current === 1,
    summary: row.summary,
    bullets: safeJsonArray(row.bullets_json),
    sourceDocumentId: row.source_document_id,
    sourceExcerpt: row.source_excerpt,
    confidence: row.confidence,
    verified: row.verified === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEducationRow(row: EducationRow): KbEducation {
  return {
    id: row.id,
    userId: row.user_id,
    institution: row.institution,
    degree: row.degree,
    fieldOfStudy: row.field_of_study,
    startDate: row.start_date,
    endDate: row.end_date,
    gpa: row.gpa,
    notes: row.notes,
    sourceDocumentId: row.source_document_id,
    sourceExcerpt: row.source_excerpt,
    confidence: row.confidence,
    verified: row.verified === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Parses extracted CV text into structured KB entities with source attribution.
 * Deduplicates across CV versions and raises explicit conflicts instead of silently overwriting.
 */
export async function ingestCvIntoKb(
  env: AppBindings,
  params: {
    userId: string;
    documentId: string;
    extractedText: string;
  },
): Promise<KbIngestSummary> {
  const db = env.DB;
  const now = new Date().toISOString();
  const parsed = parseCvText(params.extractedText);

  const summary: KbIngestSummary = {
    rolesAdded: 0,
    achievementsAdded: 0,
    skillsAdded: 0,
    educationAdded: 0,
    languagesAdded: 0,
    conflictsRaised: 0,
  };

  // 1. Update profile only where fields are currently blank (never silently overwrite user edits)
  const existingProfile = await db
    .prepare(
      "SELECT headline, summary, preferred_languages_json, encrypted_contact FROM kb_profiles WHERE user_id = ?",
    )
    .bind(params.userId)
    .first<{
      headline: string;
      summary: string;
      preferred_languages_json: string;
      encrypted_contact: string;
    }>();

  const encKey = getEncryptionKey(env);
  let existingContact: KbContactInfo = {};
  if (existingProfile?.encrypted_contact) {
    try {
      existingContact = await decryptJson<KbContactInfo>(
        encKey,
        existingProfile.encrypted_contact,
      );
    } catch {
      existingContact = {};
    }
  }

  const mergedContact: KbContactInfo = {
    fullName: existingContact.fullName || parsed.contact.fullName,
    email: existingContact.email || parsed.contact.email,
    phone: existingContact.phone || parsed.contact.phone,
    location: existingContact.location || parsed.contact.location,
    linkedinUrl: existingContact.linkedinUrl || parsed.contact.linkedinUrl,
    githubUrl: existingContact.githubUrl || parsed.contact.githubUrl,
    portfolioUrl: existingContact.portfolioUrl || parsed.contact.portfolioUrl,
  };
  const encryptedContact = await encryptJson(encKey, mergedContact);

  const nextHeadline = existingProfile?.headline || parsed.headline || "";
  const nextSummary = existingProfile?.summary || parsed.summary || "";
  const prefLangs = existingProfile?.preferred_languages_json || '["he","en"]';

  await db
    .prepare(
      `INSERT INTO kb_profiles (user_id, headline, summary, preferred_languages_json, encrypted_contact, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         headline = excluded.headline,
         summary = excluded.summary,
         encrypted_contact = excluded.encrypted_contact,
         updated_at = excluded.updated_at`,
    )
    .bind(params.userId, nextHeadline, nextSummary, prefLangs, encryptedContact, now)
    .run();

  // 2. Roles: deduplicate & raise explicit conflicts on differing dates/titles
  const existingRoleRows = await db
    .prepare("SELECT * FROM kb_roles WHERE user_id = ?")
    .bind(params.userId)
    .all<RoleRow>();
  const existingRoles = (existingRoleRows.results ?? []).map(mapRoleRow);

  const rolePlan = planRoleMerge(existingRoles, parsed.roles, params.documentId);
  const roleIdByIncomingIndex = new Map<number, string>(rolePlan.matchedRoleIds);

  for (let i = 0; i < parsed.roles.length; i++) {
    const incoming = parsed.roles[i];
    if (!incoming || roleIdByIncomingIndex.has(i)) continue;
    const roleId = crypto.randomUUID();
    roleIdByIncomingIndex.set(i, roleId);

    await db
      .prepare(
        `INSERT INTO kb_roles (
           id, user_id, company, title, location, start_date, end_date, is_current,
           summary, bullets_json, source_document_id, source_excerpt, confidence, verified,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(
        roleId,
        params.userId,
        incoming.company,
        incoming.title,
        incoming.location,
        incoming.startDate,
        incoming.endDate,
        incoming.isCurrent ? 1 : 0,
        incoming.summary,
        JSON.stringify(incoming.bullets),
        params.documentId,
        incoming.sourceExcerpt,
        incoming.confidence,
        now,
        now,
      )
      .run();
    summary.rolesAdded += 1;
  }

  // 3. Achievements (STAR candidates): avoid duplicate sourceExcerpt per user
  const existingAchRows = await db
    .prepare("SELECT source_excerpt, title FROM kb_achievements WHERE user_id = ?")
    .bind(params.userId)
    .all<{ source_excerpt: string | null; title: string }>();
  const existingAchSet = new Set(
    (existingAchRows.results ?? []).map((a) =>
      (a.source_excerpt || a.title).trim().toLowerCase(),
    ),
  );

  for (const ach of parsed.achievements) {
    const key = (ach.sourceExcerpt || ach.title).trim().toLowerCase();
    if (!key || existingAchSet.has(key)) continue;
    existingAchSet.add(key);

    const linkedRoleId =
      ach.roleIndex !== null ? (roleIdByIncomingIndex.get(ach.roleIndex) ?? null) : null;

    await db
      .prepare(
        `INSERT INTO kb_achievements (
           id, user_id, role_id, title, situation, task, action, result,
           metrics_json, skills_json, source_document_id, source_excerpt,
           confidence, verified, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        params.userId,
        linkedRoleId,
        ach.title,
        ach.situation,
        ach.task,
        ach.action,
        ach.result,
        JSON.stringify(ach.metrics),
        JSON.stringify(ach.skills),
        params.documentId,
        ach.sourceExcerpt,
        ach.confidence,
        now,
        now,
      )
      .run();
    summary.achievementsAdded += 1;
  }

  // 4. Skills (deduplicated by UNIQUE(user_id, normalized_name))
  for (const skill of parsed.skills) {
    const norm = normalizeSkillName(skill.name);
    if (!norm) continue;
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO kb_skills (
           id, user_id, name, normalized_name, category, proficiency, years_experience,
           source_document_id, confidence, verified, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'intermediate', NULL, ?, ?, 0, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        params.userId,
        skill.name,
        norm,
        skill.category,
        params.documentId,
        skill.confidence,
        now,
        now,
      )
      .run();
    if ((res.meta?.changes ?? 0) > 0) {
      summary.skillsAdded += 1;
    }
  }

  // 5. Education: deduplicate & raise explicit conflicts
  const existingEduRows = await db
    .prepare("SELECT * FROM kb_education WHERE user_id = ?")
    .bind(params.userId)
    .all<EducationRow>();
  const existingEducation = (existingEduRows.results ?? []).map(mapEducationRow);
  const eduPlan = planEducationMerge(
    existingEducation,
    parsed.education,
    params.documentId,
  );

  for (const edu of eduPlan.newEducation) {
    await db
      .prepare(
        `INSERT INTO kb_education (
           id, user_id, institution, degree, field_of_study, start_date, end_date,
           gpa, notes, source_document_id, source_excerpt, confidence, verified,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        params.userId,
        edu.institution,
        edu.degree,
        edu.fieldOfStudy,
        edu.startDate,
        edu.endDate,
        params.documentId,
        edu.sourceExcerpt,
        edu.confidence,
        now,
        now,
      )
      .run();
    summary.educationAdded += 1;
  }

  // 6. Languages
  for (const lang of parsed.languages) {
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO kb_languages (
           id, user_id, language, proficiency, source_document_id, verified, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        params.userId,
        lang.language,
        lang.proficiency,
        params.documentId,
        now,
        now,
      )
      .run();
    if ((res.meta?.changes ?? 0) > 0) {
      summary.languagesAdded += 1;
    }
  }

  // 7. Persist open conflicts (deduplicated against existing open conflicts)
  const allConflicts = [...rolePlan.conflicts, ...eduPlan.conflicts];
  for (const conflict of allConflicts) {
    const alreadyOpen = await db
      .prepare(
        `SELECT id FROM kb_conflicts
         WHERE user_id = ? AND entity_id = ? AND field_name = ? AND incoming_value = ? AND status = 'open'`,
      )
      .bind(
        params.userId,
        conflict.entityId,
        conflict.fieldName,
        conflict.incomingValue,
      )
      .first<{ id: string }>();

    if (alreadyOpen) continue;

    await db
      .prepare(
        `INSERT INTO kb_conflicts (
           id, user_id, entity_type, entity_id, entity_label, field_name,
           existing_value, incoming_value, existing_source_doc_id, incoming_source_doc_id,
           status, resolved_value, created_at, resolved_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, NULL)`,
      )
      .bind(
        crypto.randomUUID(),
        params.userId,
        conflict.entityType,
        conflict.entityId,
        conflict.entityLabel,
        conflict.fieldName,
        conflict.existingValue,
        conflict.incomingValue,
        conflict.existingSourceDocId,
        conflict.incomingSourceDocId,
        now,
      )
      .run();
    summary.conflictsRaised += 1;
  }

  await recordAudit(db, {
    userId: params.userId,
    action: "kb.ingested_cv",
    entityType: "document",
    entityId: params.documentId,
    summary: `Parsed CV into KB: +${summary.rolesAdded} roles, +${summary.achievementsAdded} STAR achievements, +${summary.skillsAdded} skills, +${summary.educationAdded} education, ${summary.conflictsRaised} conflicts raised.`,
  });

  return summary;
}
