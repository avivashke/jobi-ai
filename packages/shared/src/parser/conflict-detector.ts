import type { ConflictEntityType } from "../schemas/common.js";
import type { KbEducation, KbRole } from "../schemas/kb.js";
import type { ExtractedEducation, ExtractedRole } from "./cv-extractor.js";

export interface ConflictCandidate {
  entityType: ConflictEntityType;
  entityId: string;
  entityLabel: string;
  fieldName: string;
  existingValue: string | null;
  incomingValue: string | null;
  existingSourceDocId: string | null;
  incomingSourceDocId: string;
}

export interface RoleMergePlan {
  newRoles: ExtractedRole[];
  matchedRoleIds: Map<number, string>;
  conflicts: ConflictCandidate[];
}

export interface EducationMergePlan {
  newEducation: ExtractedEducation[];
  conflicts: ConflictCandidate[];
}

function normalizeOrg(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\b(?:inc|ltd|llc|corp|co|gmbh|בע"מ|בעמ)\b\.?/gi, "")
    .replace(/[^a-z0-9\u0590-\u05ff]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeField(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function valuesConflict(
  existing: string | null | undefined,
  incoming: string | null | undefined,
): boolean {
  const a = normalizeField(existing);
  const b = normalizeField(incoming);
  if (!a || !b) return false;
  return a !== b;
}

/**
 * Compares incoming roles parsed from a new CV against existing KB roles.
 * - Identical roles are deduplicated (no duplicate insert).
 * - Roles at the same organization with differing dates or titles emit explicit
 *   `ConflictCandidate` items instead of silently overwriting the existing KB entry.
 */
export function planRoleMerge(
  existingRoles: KbRole[],
  incomingRoles: ExtractedRole[],
  incomingDocId: string,
): RoleMergePlan {
  const newRoles: ExtractedRole[] = [];
  const matchedRoleIds = new Map<number, string>();
  const conflicts: ConflictCandidate[] = [];

  for (let i = 0; i < incomingRoles.length; i++) {
    const incoming = incomingRoles[i];
    if (!incoming) continue;
    const incomingCompanyNorm = normalizeOrg(incoming.company);
    const incomingTitleNorm = normalizeField(incoming.title);

    // 1. Exact company + title match
    let matched = existingRoles.find(
      (r) =>
        normalizeOrg(r.company) === incomingCompanyNorm &&
        normalizeField(r.title) === incomingTitleNorm,
    );

    // 2. Same company + overlapping/same start or end date (possible title wording conflict)
    if (!matched && incomingCompanyNorm.length > 0) {
      const sameCompany = existingRoles.filter(
        (r) => normalizeOrg(r.company) === incomingCompanyNorm,
      );
      matched = sameCompany.find(
        (r) =>
          (r.startDate &&
            incoming.startDate &&
            normalizeField(r.startDate) === normalizeField(incoming.startDate)) ||
          (r.endDate &&
            incoming.endDate &&
            normalizeField(r.endDate) === normalizeField(incoming.endDate)),
      );
      // If only a single role exists at that company and dates aren't completely disjoint
      if (!matched && sameCompany.length === 1) {
        matched = sameCompany[0];
      }
    }

    if (!matched) {
      newRoles.push(incoming);
      continue;
    }

    matchedRoleIds.set(i, matched.id);
    const entityLabel = `${matched.title} @ ${matched.company}`;

    if (valuesConflict(matched.title, incoming.title)) {
      conflicts.push({
        entityType: "role",
        entityId: matched.id,
        entityLabel,
        fieldName: "title",
        existingValue: matched.title,
        incomingValue: incoming.title,
        existingSourceDocId: matched.sourceDocumentId,
        incomingSourceDocId: incomingDocId,
      });
    }

    if (valuesConflict(matched.startDate, incoming.startDate)) {
      conflicts.push({
        entityType: "role",
        entityId: matched.id,
        entityLabel,
        fieldName: "startDate",
        existingValue: matched.startDate,
        incomingValue: incoming.startDate,
        existingSourceDocId: matched.sourceDocumentId,
        incomingSourceDocId: incomingDocId,
      });
    }

    if (valuesConflict(matched.endDate, incoming.endDate)) {
      conflicts.push({
        entityType: "role",
        entityId: matched.id,
        entityLabel,
        fieldName: "endDate",
        existingValue: matched.endDate,
        incomingValue: incoming.endDate,
        existingSourceDocId: matched.sourceDocumentId,
        incomingSourceDocId: incomingDocId,
      });
    }
  }

  return { newRoles, matchedRoleIds, conflicts };
}

export function planEducationMerge(
  existingEducation: KbEducation[],
  incomingEducation: ExtractedEducation[],
  incomingDocId: string,
): EducationMergePlan {
  const newEducation: ExtractedEducation[] = [];
  const conflicts: ConflictCandidate[] = [];

  for (const incoming of incomingEducation) {
    const normInst = normalizeOrg(incoming.institution);
    const matched = existingEducation.find(
      (e) => normalizeOrg(e.institution) === normInst,
    );

    if (!matched) {
      newEducation.push(incoming);
      continue;
    }

    const entityLabel = matched.institution;
    if (valuesConflict(matched.degree, incoming.degree)) {
      conflicts.push({
        entityType: "education",
        entityId: matched.id,
        entityLabel,
        fieldName: "degree",
        existingValue: matched.degree,
        incomingValue: incoming.degree,
        existingSourceDocId: matched.sourceDocumentId,
        incomingSourceDocId: incomingDocId,
      });
    }
    if (valuesConflict(matched.endDate, incoming.endDate)) {
      conflicts.push({
        entityType: "education",
        entityId: matched.id,
        entityLabel,
        fieldName: "endDate",
        existingValue: matched.endDate,
        incomingValue: incoming.endDate,
        existingSourceDocId: matched.sourceDocumentId,
        incomingSourceDocId: incomingDocId,
      });
    }
  }

  return { newEducation, conflicts };
}
