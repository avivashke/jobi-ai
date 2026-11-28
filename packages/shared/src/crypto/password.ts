/**
 * Password hashing for Jobi AI accounts.
 *
 * PBKDF2-HMAC-SHA256 through Web Crypto: available in Cloudflare Workers, Node >= 22 and
 * browsers, with no native dependencies and no extra CPU-heavy JS loops in the Worker.
 * Every hash stores its own salt + iteration count so the cost can be raised later
 * without invalidating existing accounts.
 */
import { base64UrlToBytes, bytesToBase64Url, constantTimeEqual } from "./index.js";

const textEncoder = new TextEncoder();

export const PASSWORD_ALGORITHM = "PBKDF2-HMAC-SHA256";
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;

/**
 * Cloudflare Workers rejects PBKDF2 above 100,000 iterations
 * ("Pbkdf2 failed: iteration counts above 100000 are not supported"), so 100k is both the
 * default and the hard ceiling. Per-account lockout and IP rate limiting compensate for it.
 */
export const DEFAULT_PASSWORD_ITERATIONS = 100_000;
export const MIN_PASSWORD_ITERATIONS = 100_000;
export const MAX_PASSWORD_ITERATIONS = 100_000;

export interface PasswordHash {
  hash: string;
  salt: string;
  iterations: number;
  algorithm: string;
}

export interface StoredPassword {
  hash: string;
  salt: string;
  iterations: number;
}

/** Copies bytes into a plain `ArrayBuffer` view, as required by Web Crypto's `BufferSource`. */
function toPlainBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function normalize(password: string): Uint8Array<ArrayBuffer> {
  return toPlainBytes(textEncoder.encode(password.normalize("NFKC")));
}

async function deriveBits(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", normalize(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: toPlainBytes(salt), iterations, hash: "SHA-256" },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export function createPasswordSalt(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function clampPasswordIterations(iterations: number | undefined): number {
  if (!iterations || !Number.isFinite(iterations)) return DEFAULT_PASSWORD_ITERATIONS;
  return Math.min(
    MAX_PASSWORD_ITERATIONS,
    Math.max(MIN_PASSWORD_ITERATIONS, Math.floor(iterations)),
  );
}

export async function hashPassword(
  password: string,
  options?: { salt?: string; iterations?: number },
): Promise<PasswordHash> {
  const salt = options?.salt ?? createPasswordSalt();
  const iterations = clampPasswordIterations(options?.iterations);
  const derived = await deriveBits(password, base64UrlToBytes(salt), iterations);
  return {
    hash: bytesToBase64Url(derived),
    salt,
    iterations,
    algorithm: PASSWORD_ALGORITHM,
  };
}

export async function verifyPassword(
  password: string,
  stored: StoredPassword,
): Promise<boolean> {
  if (!stored.hash || !stored.salt) return false;
  try {
    const derived = await deriveBits(
      password,
      base64UrlToBytes(stored.salt),
      clampPasswordIterations(stored.iterations),
    );
    return constantTimeEqual(derived, base64UrlToBytes(stored.hash));
  } catch {
    return false;
  }
}

export type PasswordPolicyIssue =
  | "PASSWORD_TOO_SHORT"
  | "PASSWORD_TOO_LONG"
  | "PASSWORD_TOO_WEAK";

/**
 * Server-side password policy: length plus at least one letter and one digit.
 * Hebrew letters count as letters.
 */
export function passwordPolicyIssue(password: string): PasswordPolicyIssue | null {
  const value = password.normalize("NFKC");
  if (value.length < PASSWORD_MIN_LENGTH) return "PASSWORD_TOO_SHORT";
  if (value.length > PASSWORD_MAX_LENGTH) return "PASSWORD_TOO_LONG";
  const hasLetter = /[A-Za-z\u0590-\u05FF]/.test(value);
  const hasDigit = /\d/.test(value);
  if (!hasLetter || !hasDigit) return "PASSWORD_TOO_WEAK";
  return null;
}
