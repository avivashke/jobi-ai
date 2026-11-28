import { describe, expect, it } from "vitest";
import {
  DEFAULT_PASSWORD_ITERATIONS,
  MAX_PASSWORD_ITERATIONS,
  clampPasswordIterations,
  hashPassword,
  passwordPolicyIssue,
  verifyPassword,
} from "../src/crypto/password.js";

describe("password hashing", () => {
  it("round-trips a password and rejects a wrong one", async () => {
    const stored = await hashPassword("correct-horse-9", { iterations: 100_000 });
    expect(stored.algorithm).toBe("PBKDF2-HMAC-SHA256");
    expect(stored.hash).not.toContain("correct-horse-9");
    expect(await verifyPassword("correct-horse-9", stored)).toBe(true);
    expect(await verifyPassword("correct-horse-8", stored)).toBe(false);
  });

  it("uses a unique salt per hash", async () => {
    const a = await hashPassword("same-password-1", { iterations: 100_000 });
    const b = await hashPassword("same-password-1", { iterations: 100_000 });
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });

  it("never exceeds the Workers PBKDF2 ceiling", () => {
    expect(DEFAULT_PASSWORD_ITERATIONS).toBe(100_000);
    expect(MAX_PASSWORD_ITERATIONS).toBe(100_000);
    expect(clampPasswordIterations(210_000)).toBe(100_000);
    expect(clampPasswordIterations(undefined)).toBe(100_000);
  });

  it("enforces the password policy", () => {
    expect(passwordPolicyIssue("short1")).toBe("PASSWORD_TOO_SHORT");
    expect(passwordPolicyIssue("alllettersonly")).toBe("PASSWORD_TOO_WEAK");
    expect(passwordPolicyIssue("1234567890")).toBe("PASSWORD_TOO_WEAK");
    expect(passwordPolicyIssue("good-pass-123")).toBeNull();
    expect(passwordPolicyIssue("סיסמהטובה123")).toBeNull();
  });
});
