import { z } from "zod";

export const LanguageSchema = z.enum(["he", "en"]);
export type Language = z.infer<typeof LanguageSchema>;

export const DocTypeSchema = z.enum([
  "cv",
  "cover_letter",
  "recommendation_letter",
  "certificate",
  "link",
]);
export type DocType = z.infer<typeof DocTypeSchema>;

export const ParseStatusSchema = z.enum([
  "pending",
  "parsed",
  "needs_review",
  "failed",
  "skipped",
]);
export type ParseStatus = z.infer<typeof ParseStatusSchema>;

export const StorageModeSchema = z.enum(["r2", "d1_inline", "external_link"]);
export type StorageMode = z.infer<typeof StorageModeSchema>;

export const SkillCategorySchema = z.enum([
  "programming",
  "cloud_devops",
  "data_ai",
  "product_design",
  "leadership",
  "tools",
  "domain",
  "other",
]);
export type SkillCategory = z.infer<typeof SkillCategorySchema>;

export const SkillProficiencySchema = z.enum([
  "beginner",
  "intermediate",
  "advanced",
  "expert",
]);
export type SkillProficiency = z.infer<typeof SkillProficiencySchema>;

export const LanguageProficiencySchema = z.enum([
  "native",
  "fluent",
  "professional",
  "conversational",
  "basic",
]);
export type LanguageProficiency = z.infer<typeof LanguageProficiencySchema>;

export const FormAnswerCategorySchema = z.enum([
  "compensation",
  "availability",
  "work_authorization",
  "logistics",
  "links",
  "other",
]);
export type FormAnswerCategory = z.infer<typeof FormAnswerCategorySchema>;

export const ConflictStatusSchema = z.enum([
  "open",
  "resolved_existing",
  "resolved_incoming",
  "resolved_custom",
]);
export type ConflictStatus = z.infer<typeof ConflictStatusSchema>;

export const ConflictEntityTypeSchema = z.enum(["role", "education", "profile"]);
export type ConflictEntityType = z.infer<typeof ConflictEntityTypeSchema>;

export const ApiErrorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
