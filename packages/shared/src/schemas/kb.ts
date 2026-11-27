import { z } from "zod";
import {
  ConflictEntityTypeSchema,
  ConflictStatusSchema,
  FormAnswerCategorySchema,
  LanguageProficiencySchema,
  LanguageSchema,
  SkillCategorySchema,
  SkillProficiencySchema,
} from "./common.js";

export const KbContactInfoSchema = z.object({
  fullName: z.string().trim().max(120).optional(),
  email: z.string().trim().email().max(254).or(z.literal("")).optional(),
  phone: z.string().trim().max(40).optional(),
  location: z.string().trim().max(160).optional(),
  linkedinUrl: z.string().trim().max(300).optional(),
  githubUrl: z.string().trim().max(300).optional(),
  portfolioUrl: z.string().trim().max(300).optional(),
});
export type KbContactInfo = z.infer<typeof KbContactInfoSchema>;

export const KbProfileSchema = z.object({
  userId: z.string(),
  headline: z.string().max(200),
  summary: z.string().max(4000),
  preferredLanguages: z.array(LanguageSchema),
  contact: KbContactInfoSchema,
  updatedAt: z.string(),
});
export type KbProfile = z.infer<typeof KbProfileSchema>;

export const KbProfileUpdateSchema = z.object({
  headline: z.string().trim().max(200).optional(),
  summary: z.string().trim().max(4000).optional(),
  preferredLanguages: z.array(LanguageSchema).min(1).max(2).optional(),
  contact: KbContactInfoSchema.optional(),
});
export type KbProfileUpdate = z.infer<typeof KbProfileUpdateSchema>;

export const KbRoleSchema = z.object({
  id: z.string(),
  userId: z.string(),
  company: z.string().min(1).max(160),
  title: z.string().min(1).max(160),
  location: z.string().max(160).nullable(),
  startDate: z.string().max(40).nullable(),
  endDate: z.string().max(40).nullable(),
  isCurrent: z.boolean(),
  summary: z.string().max(2000).nullable(),
  bullets: z.array(z.string().max(600)),
  sourceDocumentId: z.string().nullable(),
  sourceExcerpt: z.string().max(1000).nullable(),
  confidence: z.number().min(0).max(1),
  verified: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KbRole = z.infer<typeof KbRoleSchema>;

export const KbRoleCreateSchema = z.object({
  company: z.string().trim().min(1).max(160),
  title: z.string().trim().min(1).max(160),
  location: z.string().trim().max(160).nullable().optional(),
  startDate: z.string().trim().max(40).nullable().optional(),
  endDate: z.string().trim().max(40).nullable().optional(),
  isCurrent: z.boolean().default(false),
  summary: z.string().trim().max(2000).nullable().optional(),
  bullets: z.array(z.string().trim().min(1).max(600)).max(30).default([]),
  sourceDocumentId: z.string().nullable().optional(),
  sourceExcerpt: z.string().trim().max(1000).nullable().optional(),
  confidence: z.number().min(0).max(1).default(1),
  verified: z.boolean().default(true),
});
export type KbRoleCreate = z.infer<typeof KbRoleCreateSchema>;

export const KbRoleUpdateSchema = KbRoleCreateSchema.partial();
export type KbRoleUpdate = z.infer<typeof KbRoleUpdateSchema>;

export const KbAchievementSchema = z.object({
  id: z.string(),
  userId: z.string(),
  roleId: z.string().nullable(),
  title: z.string().min(1).max(200),
  situation: z.string().max(1500),
  task: z.string().max(1500),
  action: z.string().max(2000),
  result: z.string().max(1500),
  metrics: z.array(z.string().max(120)),
  skills: z.array(z.string().max(80)),
  sourceDocumentId: z.string().nullable(),
  sourceExcerpt: z.string().max(1000).nullable(),
  confidence: z.number().min(0).max(1),
  verified: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KbAchievement = z.infer<typeof KbAchievementSchema>;

export const KbAchievementCreateSchema = z.object({
  roleId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(200),
  situation: z.string().trim().max(1500).default(""),
  task: z.string().trim().max(1500).default(""),
  action: z.string().trim().max(2000).default(""),
  result: z.string().trim().max(1500).default(""),
  metrics: z.array(z.string().trim().min(1).max(120)).max(15).default([]),
  skills: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  sourceDocumentId: z.string().nullable().optional(),
  sourceExcerpt: z.string().trim().max(1000).nullable().optional(),
  confidence: z.number().min(0).max(1).default(1),
  verified: z.boolean().default(true),
});
export type KbAchievementCreate = z.infer<typeof KbAchievementCreateSchema>;

export const KbAchievementUpdateSchema = KbAchievementCreateSchema.partial();
export type KbAchievementUpdate = z.infer<typeof KbAchievementUpdateSchema>;

export const KbSkillSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string().min(1).max(80),
  normalizedName: z.string().min(1).max(80),
  category: SkillCategorySchema,
  proficiency: SkillProficiencySchema,
  yearsExperience: z.number().min(0).max(60).nullable(),
  sourceDocumentId: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  verified: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KbSkill = z.infer<typeof KbSkillSchema>;

export const KbSkillCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: SkillCategorySchema.default("other"),
  proficiency: SkillProficiencySchema.default("intermediate"),
  yearsExperience: z.number().min(0).max(60).nullable().optional(),
  sourceDocumentId: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(1),
  verified: z.boolean().default(true),
});
export type KbSkillCreate = z.infer<typeof KbSkillCreateSchema>;

export const KbSkillUpdateSchema = KbSkillCreateSchema.partial();
export type KbSkillUpdate = z.infer<typeof KbSkillUpdateSchema>;

export const KbEducationSchema = z.object({
  id: z.string(),
  userId: z.string(),
  institution: z.string().min(1).max(200),
  degree: z.string().max(160),
  fieldOfStudy: z.string().max(160).nullable(),
  startDate: z.string().max(40).nullable(),
  endDate: z.string().max(40).nullable(),
  gpa: z.string().max(40).nullable(),
  notes: z.string().max(1000).nullable(),
  sourceDocumentId: z.string().nullable(),
  sourceExcerpt: z.string().max(1000).nullable(),
  confidence: z.number().min(0).max(1),
  verified: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KbEducation = z.infer<typeof KbEducationSchema>;

export const KbEducationCreateSchema = z.object({
  institution: z.string().trim().min(1).max(200),
  degree: z.string().trim().max(160).default(""),
  fieldOfStudy: z.string().trim().max(160).nullable().optional(),
  startDate: z.string().trim().max(40).nullable().optional(),
  endDate: z.string().trim().max(40).nullable().optional(),
  gpa: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  sourceDocumentId: z.string().nullable().optional(),
  sourceExcerpt: z.string().trim().max(1000).nullable().optional(),
  confidence: z.number().min(0).max(1).default(1),
  verified: z.boolean().default(true),
});
export type KbEducationCreate = z.infer<typeof KbEducationCreateSchema>;

export const KbEducationUpdateSchema = KbEducationCreateSchema.partial();
export type KbEducationUpdate = z.infer<typeof KbEducationUpdateSchema>;

export const KbLanguageSchema = z.object({
  id: z.string(),
  userId: z.string(),
  language: z.string().min(1).max(80),
  proficiency: LanguageProficiencySchema,
  sourceDocumentId: z.string().nullable(),
  verified: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KbLanguage = z.infer<typeof KbLanguageSchema>;

export const KbLanguageCreateSchema = z.object({
  language: z.string().trim().min(1).max(80),
  proficiency: LanguageProficiencySchema.default("professional"),
  sourceDocumentId: z.string().nullable().optional(),
  verified: z.boolean().default(true),
});
export type KbLanguageCreate = z.infer<typeof KbLanguageCreateSchema>;

export const KbLanguageUpdateSchema = KbLanguageCreateSchema.partial();
export type KbLanguageUpdate = z.infer<typeof KbLanguageUpdateSchema>;

export const KbFormAnswerSchema = z.object({
  id: z.string(),
  userId: z.string(),
  answerKey: z.string().min(1).max(80),
  label: z.string().min(1).max(160),
  value: z.string().max(2000),
  category: FormAnswerCategorySchema,
  verified: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KbFormAnswer = z.infer<typeof KbFormAnswerSchema>;

export const KbFormAnswerCreateSchema = z.object({
  answerKey: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers, and underscores"),
  label: z.string().trim().min(1).max(160),
  value: z.string().trim().max(2000),
  category: FormAnswerCategorySchema.default("other"),
  verified: z.boolean().default(true),
});
export type KbFormAnswerCreate = z.infer<typeof KbFormAnswerCreateSchema>;

export const KbFormAnswerUpdateSchema = KbFormAnswerCreateSchema.partial();
export type KbFormAnswerUpdate = z.infer<typeof KbFormAnswerUpdateSchema>;

export const KbConflictSchema = z.object({
  id: z.string(),
  userId: z.string(),
  entityType: ConflictEntityTypeSchema,
  entityId: z.string(),
  entityLabel: z.string(),
  fieldName: z.string(),
  existingValue: z.string().nullable(),
  incomingValue: z.string().nullable(),
  existingSourceDocId: z.string().nullable(),
  incomingSourceDocId: z.string().nullable(),
  status: ConflictStatusSchema,
  resolvedValue: z.string().nullable(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
});
export type KbConflict = z.infer<typeof KbConflictSchema>;

export const KbConflictResolveSchema = z.object({
  resolution: z.enum(["keep_existing", "use_incoming", "custom"]),
  customValue: z.string().trim().max(500).optional(),
});
export type KbConflictResolve = z.infer<typeof KbConflictResolveSchema>;

export const KbFullSnapshotSchema = z.object({
  profile: KbProfileSchema,
  roles: z.array(KbRoleSchema),
  achievements: z.array(KbAchievementSchema),
  skills: z.array(KbSkillSchema),
  education: z.array(KbEducationSchema),
  languages: z.array(KbLanguageSchema),
  formAnswers: z.array(KbFormAnswerSchema),
  conflicts: z.array(KbConflictSchema),
  stats: z.object({
    totalFacts: z.number().int().nonnegative(),
    verifiedFacts: z.number().int().nonnegative(),
    openConflicts: z.number().int().nonnegative(),
    documentsCount: z.number().int().nonnegative(),
  }),
});
export type KbFullSnapshot = z.infer<typeof KbFullSnapshotSchema>;

export const AuditLogEntrySchema = z.object({
  id: z.string(),
  userId: z.string(),
  action: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  summary: z.string(),
  createdAt: z.string(),
});
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;
