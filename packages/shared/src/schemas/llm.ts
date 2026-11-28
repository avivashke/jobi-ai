import { z } from "zod";
import {
  LanguageSchema,
  SkillCategorySchema,
  SkillProficiencySchema,
} from "./common.js";

export const LlmTaskSchema = z.enum([
  "classify",
  "extract",
  "match",
  "write",
  "chat",
  "embed",
]);
export type LlmTask = z.infer<typeof LlmTaskSchema>;

export const LlmProviderIdSchema = z.enum([
  "workers_ai",
  "gemini",
  "groq",
  "openrouter",
  "ollama",
  "custom",
]);
export type LlmProviderId = z.infer<typeof LlmProviderIdSchema>;

export const LlmProviderStatusSchema = z.object({
  id: LlmProviderIdSchema,
  label: z.string(),
  configured: z.boolean(),
  localSafe: z.boolean(),
  model: z.string(),
  quotaExhausted: z.boolean(),
  resumesAt: z.string().nullable(),
  resumesAtTime: z.string().nullable(),
  lastError: z.string().nullable(),
});
export type LlmProviderStatus = z.infer<typeof LlmProviderStatusSchema>;

export const LlmRouterStatusResponseSchema = z.object({
  providers: z.array(LlmProviderStatusSchema),
  chains: z.record(LlmTaskSchema, z.array(LlmProviderIdSchema)),
  allExternalExhausted: z.boolean(),
  allExhausted: z.boolean(),
  nextResumeAt: z.string().nullable(),
  nextResumeTime: z.string().nullable(),
  usageToday: z.object({
    totalCalls: z.number().int().nonnegative(),
    cacheHits: z.number().int().nonnegative(),
    piiRedactions: z.number().int().nonnegative(),
  }),
});
export type LlmRouterStatusResponse = z.infer<
  typeof LlmRouterStatusResponseSchema
>;

export const CoachModeSchema = z.enum([
  "deep_dive_role",
  "find_hidden_skills",
  "interview_prep",
  "improve_master_cv",
]);
export type CoachMode = z.infer<typeof CoachModeSchema>;

// Structured function-call tool payloads proposed by Career Coach (never silently applied!)
export const AddAchievementToolPayloadSchema = z.object({
  roleId: z.string().nullable().optional(),
  title: z.string().trim().min(2).max(200),
  situation: z.string().trim().max(1500).default(""),
  task: z.string().trim().max(1500).default(""),
  action: z.string().trim().max(2000).default(""),
  result: z.string().trim().max(1500).default(""),
  metrics: z.array(z.string().trim().min(1).max(120)).max(15).default([]),
  skills: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
});

export const UpdateSkillToolPayloadSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: SkillCategorySchema.default("other"),
  proficiency: SkillProficiencySchema.default("intermediate"),
  yearsExperience: z.number().min(0).max(60).nullable().optional(),
});

export const FlagConflictToolPayloadSchema = z.object({
  entityType: z.enum(["role", "education", "profile"]).default("role"),
  entityId: z.string().trim().min(1),
  entityLabel: z.string().trim().min(1).max(200),
  fieldName: z.string().trim().min(1).max(60),
  existingValue: z.string().trim().max(500).nullable().optional(),
  incomingValue: z.string().trim().min(1).max(500),
});

export const AddPreferenceToolPayloadSchema = z.object({
  prefKey: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9_]+$/),
  label: z.string().trim().min(1).max(160),
  value: z.string().trim().min(1).max(1000),
  category: z
    .enum([
      "role",
      "location",
      "compensation",
      "culture",
      "dealbreaker",
      "availability",
      "other",
    ])
    .default("other"),
});

export const CoachToolCallSchema = z.discriminatedUnion("toolName", [
  z.object({
    toolName: z.literal("add_achievement"),
    rationale: z.string().trim().min(1).max(400),
    payload: AddAchievementToolPayloadSchema,
  }),
  z.object({
    toolName: z.literal("update_skill"),
    rationale: z.string().trim().min(1).max(400),
    payload: UpdateSkillToolPayloadSchema,
  }),
  z.object({
    toolName: z.literal("flag_conflict"),
    rationale: z.string().trim().min(1).max(400),
    payload: FlagConflictToolPayloadSchema,
  }),
  z.object({
    toolName: z.literal("add_preference"),
    rationale: z.string().trim().min(1).max(400),
    payload: AddPreferenceToolPayloadSchema,
  }),
]);
export type CoachToolCall = z.infer<typeof CoachToolCallSchema>;

export const CoachStructuredReplySchema = z.object({
  reply: z.string().trim().min(1).max(8000),
  followUpQuestions: z.array(z.string().trim().min(1).max(300)).max(4).default([]),
  suggestions: z.array(CoachToolCallSchema).max(5).default([]),
});
export type CoachStructuredReply = z.infer<typeof CoachStructuredReplySchema>;

export const CoachSuggestionStatusSchema = z.enum([
  "pending",
  "accepted",
  "dismissed",
]);
export type CoachSuggestionStatus = z.infer<typeof CoachSuggestionStatusSchema>;

export const CoachSuggestionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  sessionId: z.string(),
  messageId: z.string(),
  toolName: z.enum([
    "add_achievement",
    "update_skill",
    "flag_conflict",
    "add_preference",
  ]),
  payload: z.record(z.unknown()),
  rationale: z.string(),
  status: CoachSuggestionStatusSchema,
  appliedEntityId: z.string().nullable(),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
});
export type CoachSuggestion = z.infer<typeof CoachSuggestionSchema>;

export const CoachMessageSchema = z.object({
  id: z.string(),
  userId: z.string(),
  sessionId: z.string(),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  piiRedactedCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  suggestions: z.array(CoachSuggestionSchema).default([]),
});
export type CoachMessage = z.infer<typeof CoachMessageSchema>;

export const CoachSessionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  title: z.string(),
  mode: CoachModeSchema,
  targetRoleId: z.string().nullable(),
  targetJobText: z.string().nullable(),
  localOnly: z.boolean(),
  language: LanguageSchema,
  messageCount: z.number().int().nonnegative().default(0),
  pendingSuggestionsCount: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CoachSession = z.infer<typeof CoachSessionSchema>;

export const CoachSessionCreateSchema = z.object({
  mode: CoachModeSchema.default("deep_dive_role"),
  title: z.string().trim().min(1).max(160).optional(),
  targetRoleId: z.string().nullable().optional(),
  targetJobText: z.string().trim().max(8000).nullable().optional(),
  localOnly: z.boolean().default(false),
  language: LanguageSchema.default("he"),
});
export type CoachSessionCreate = z.infer<typeof CoachSessionCreateSchema>;

export const CoachMessageSendSchema = z.object({
  content: z.string().trim().min(1).max(6000),
  localOnly: z.boolean().optional(),
});
export type CoachMessageSend = z.infer<typeof CoachMessageSendSchema>;

export const KbPreferenceSchema = z.object({
  id: z.string(),
  userId: z.string(),
  prefKey: z.string(),
  label: z.string(),
  value: z.string(),
  category: z.string(),
  source: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KbPreference = z.infer<typeof KbPreferenceSchema>;

// Structured eval & task schemas used by LLMRouter & golden eval script
export const LlmExtractEvalSchema = z.object({
  roles: z.array(
    z.object({
      company: z.string(),
      title: z.string(),
      startDate: z.string().nullable().optional(),
      endDate: z.string().nullable().optional(),
    }),
  ),
  metrics: z.array(z.string()),
  skills: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});
export type LlmExtractEval = z.infer<typeof LlmExtractEvalSchema>;

export const LlmMatchEvalSchema = z.object({
  score: z.number().min(0).max(100),
  reasons: z.array(z.string()).min(1).max(6),
  gaps: z.array(z.string()).max(6),
  dealbreakerHits: z.array(z.string()).max(6),
  recommendation: z.enum(["strong_apply", "apply", "stretch", "skip"]),
  confidence: z.number().min(0).max(1),
});
export type LlmMatchEval = z.infer<typeof LlmMatchEvalSchema>;

export const LlmCoverLetterEvalSchema = z.object({
  language: LanguageSchema,
  subject: z.string().min(3).max(160),
  body: z.string().min(60).max(2500),
  citedFacts: z.array(z.string()).min(1),
  confidence: z.number().min(0).max(1),
});
export type LlmCoverLetterEval = z.infer<typeof LlmCoverLetterEvalSchema>;
