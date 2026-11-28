import { z } from "zod";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordPolicyIssue,
} from "../crypto/password.js";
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
  "password",
]);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const AuthStatusSchema = z.object({
  authenticated: z.boolean(),
  authMode: AuthModeSchema,
  cloudflareAccessEnabled: z.boolean(),
  devModeEnabled: z.boolean(),
  passwordAuthEnabled: z.boolean(),
  registrationEnabled: z.boolean(),
  /** True when the API can actually deliver mail (mail bridge or Resend). */
  emailDeliveryEnabled: z.boolean(),
  /** `null` when signed out, otherwise whether the address was confirmed. */
  emailVerified: z.boolean().nullable(),
  user: UserSchema.nullable(),
});
export type AuthStatus = z.infer<typeof AuthStatusSchema>;

/** Shared password rule used by the API (authoritative) and the client (instant feedback). */
export const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, "PASSWORD_TOO_SHORT")
  .max(PASSWORD_MAX_LENGTH, "PASSWORD_TOO_LONG")
  .superRefine((value, ctx) => {
    const issue = passwordPolicyIssue(value);
    if (issue) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: issue });
    }
  });

export const PasswordRegisterSchema = z.object({
  email: z.string().trim().email().max(254),
  password: PasswordSchema,
  displayName: z.string().trim().min(1).max(120).optional(),
  preferredLocale: LanguageSchema.optional(),
});
export type PasswordRegister = z.infer<typeof PasswordRegisterSchema>;

export const PasswordLoginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type PasswordLogin = z.infer<typeof PasswordLoginSchema>;

export const PasswordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  newPassword: PasswordSchema,
});
export type PasswordChange = z.infer<typeof PasswordChangeSchema>;

export const PasswordBootstrapSchema = z.object({
  email: z.string().trim().email().max(254),
  password: PasswordSchema,
});
export type PasswordBootstrap = z.infer<typeof PasswordBootstrapSchema>;

export const MagicLinkRequestSchema = z.object({
  email: z.string().trim().email().max(254),
});
export type MagicLinkRequest = z.infer<typeof MagicLinkRequestSchema>;

export const MagicLinkVerifySchema = z.object({
  token: z.string().trim().min(16).max(256),
});
export type MagicLinkVerify = z.infer<typeof MagicLinkVerifySchema>;

export const EmailVerifySchema = z.object({
  token: z.string().trim().min(16).max(256),
});
export type EmailVerify = z.infer<typeof EmailVerifySchema>;

export const PasswordResetRequestSchema = z.object({
  email: z.string().trim().email().max(254),
});
export type PasswordResetRequest = z.infer<typeof PasswordResetRequestSchema>;

export const PasswordResetSchema = z.object({
  token: z.string().trim().min(16).max(256),
  password: PasswordSchema,
});
export type PasswordReset = z.infer<typeof PasswordResetSchema>;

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
