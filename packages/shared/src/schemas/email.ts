import { z } from "zod";

/** One queued outbound message, as handed to the mail bridge (Apps Script). */
export const MailOutboxMessageSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  toEmail: z.string().email(),
  toName: z.string().nullable(),
  subject: z.string().min(1),
  text: z.string().min(1),
  html: z.string().min(1),
  attempts: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type MailOutboxMessage = z.infer<typeof MailOutboxMessageSchema>;

export const MailOutboxBatchSchema = z.object({
  messages: z.array(MailOutboxMessageSchema),
  remaining: z.number().int().nonnegative(),
});
export type MailOutboxBatch = z.infer<typeof MailOutboxBatchSchema>;

/** Delivery receipt for a single message. */
export const MailDeliveryResultSchema = z.object({
  id: z.string().min(1).max(64),
  ok: z.boolean(),
  providerMessageId: z.string().max(200).optional(),
  error: z.string().max(500).optional(),
});
export type MailDeliveryResult = z.infer<typeof MailDeliveryResultSchema>;

export const MailAckSchema = z.object({
  results: z.array(MailDeliveryResultSchema).max(50),
});
export type MailAck = z.infer<typeof MailAckSchema>;

export const MAIL_BRIDGE_KEY_HEADER = "x-jobi-mail-key";
export const MAIL_BRIDGE_CLIENT_HEADER = "x-jobi-mail-client";
