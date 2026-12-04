import { z } from "zod";
import {
  DocTypeSchema,
  LanguageSchema,
  ParseStatusSchema,
  StorageModeSchema,
} from "./common.js";

export const DocumentSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  docType: DocTypeSchema,
  title: z.string().min(1).max(200),
  originalFilename: z.string().max(255).nullable(),
  mimeType: z.string().max(120).nullable(),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().nullable(),
  storageMode: StorageModeSchema,
  externalUrl: z.string().url().max(2048).nullable(),
  versionLabel: z.string().max(80).nullable(),
  targetRole: z.string().max(120).nullable(),
  language: LanguageSchema,
  isMaster: z.boolean(),
  localOnlyProcessing: z.boolean(),
  attachEnabled: z.boolean(),
  relevanceTags: z.array(z.string().max(50)),
  parseStatus: ParseStatusSchema,
  parseError: z.string().max(500).nullable(),
  extractedTextPreview: z.string().nullable(),
  extractedTextLength: z.number().int().nonnegative(),
  factsCount: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentRecord = z.infer<typeof DocumentSchema>;

export const DocumentDetailSchema = DocumentSchema.extend({
  extractedText: z.string().nullable(),
});
export type DocumentDetail = z.infer<typeof DocumentDetailSchema>;

export const DocumentCreateLinkSchema = z.object({
  title: z.string().trim().min(1).max(200),
  externalUrl: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine((u) => {
      try {
        const parsed = new URL(u);
        if (parsed.protocol !== "https:") return false;
        const h = parsed.hostname.toLowerCase();
        if (
          h === "localhost" ||
          h.endsWith(".local") ||
          h.endsWith(".internal") ||
          h === "::1" ||
          h === "[::1]" ||
          /^127\./.test(h) ||
          /^10\./.test(h) ||
          /^169\.254\./.test(h) ||
          /^192\.168\./.test(h) ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(h)
        ) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    }, "Only public https:// URLs are allowed"),
  language: LanguageSchema.default("en"),
  localOnlyProcessing: z.boolean().default(false),
  relevanceTags: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
  notes: z.string().trim().max(4000).optional(),
});
export type DocumentCreateLink = z.infer<typeof DocumentCreateLinkSchema>;

export const DocumentUploadMetaSchema = z.object({
  docType: DocTypeSchema.exclude(["link"]).default("cv"),
  title: z.string().trim().min(1).max(200).optional(),
  versionLabel: z.string().trim().max(80).optional(),
  targetRole: z.string().trim().max(120).optional(),
  language: LanguageSchema.optional(),
  isMaster: z.boolean().default(false),
  localOnlyProcessing: z.boolean().default(false),
  attachEnabled: z.boolean().default(false),
  relevanceTags: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
  clientExtractedText: z.string().max(250_000).optional(),
});
export type DocumentUploadMeta = z.infer<typeof DocumentUploadMetaSchema>;

export const DocumentUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  docType: DocTypeSchema.optional(),
  versionLabel: z.string().trim().max(80).nullable().optional(),
  targetRole: z.string().trim().max(120).nullable().optional(),
  language: LanguageSchema.optional(),
  isMaster: z.boolean().optional(),
  localOnlyProcessing: z.boolean().optional(),
  attachEnabled: z.boolean().optional(),
  relevanceTags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
});
export type DocumentUpdate = z.infer<typeof DocumentUpdateSchema>;

export const SignedUrlResponseSchema = z.object({
  url: z.string(),
  expiresAt: z.string(),
});
export type SignedUrlResponse = z.infer<typeof SignedUrlResponseSchema>;

export const DiffLineSchema = z.object({
  type: z.enum(["equal", "add", "remove"]),
  text: z.string(),
  lineA: z.number().int().positive().nullable(),
  lineB: z.number().int().positive().nullable(),
});
export type DiffLine = z.infer<typeof DiffLineSchema>;

export const DocumentDiffResponseSchema = z.object({
  docA: z.object({
    id: z.string(),
    title: z.string(),
    versionLabel: z.string().nullable(),
    language: LanguageSchema,
  }),
  docB: z.object({
    id: z.string(),
    title: z.string(),
    versionLabel: z.string().nullable(),
    language: LanguageSchema,
  }),
  summary: z.object({
    added: z.number().int().nonnegative(),
    removed: z.number().int().nonnegative(),
    unchanged: z.number().int().nonnegative(),
  }),
  lines: z.array(DiffLineSchema),
});
export type DocumentDiffResponse = z.infer<typeof DocumentDiffResponseSchema>;
