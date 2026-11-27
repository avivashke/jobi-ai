import { z } from "zod";
import { LanguageSchema } from "./common.js";

export const UserSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  displayName: z.string().min(1).max(120),
  preferredLocale: LanguageSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type User = z.infer<typeof UserSchema>;

export const AuthModeSchema = z.enum([
  "cloudflare_access",
  "magic_link",
  "dev_mode",
]);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const AuthStatusSchema = z.object({
  authenticated: z.boolean(),
  authMode: AuthModeSchema,
  cloudflareAccessEnabled: z.boolean(),
  devModeEnabled: z.boolean(),
  user: UserSchema.nullable(),
});
export type AuthStatus = z.infer<typeof AuthStatusSchema>;

export const MagicLinkRequestSchema = z.object({
  email: z.string().trim().email().max(254),
});
export type MagicLinkRequest = z.infer<typeof MagicLinkRequestSchema>;

export const MagicLinkVerifySchema = z.object({
  token: z.string().trim().min(16).max(256),
});
export type MagicLinkVerify = z.infer<typeof MagicLinkVerifySchema>;

export const DevLoginSchema = z.object({
  email: z.string().trim().email().max(254).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
});
export type DevLogin = z.infer<typeof DevLoginSchema>;

export const UserPreferencesUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  preferredLocale: LanguageSchema.optional(),
});
export type UserPreferencesUpdate = z.infer<typeof UserPreferencesUpdateSchema>;
