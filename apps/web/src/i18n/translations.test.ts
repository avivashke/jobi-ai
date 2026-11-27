import { describe, expect, it } from "vitest";
import { translations } from "./translations.js";

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("Hebrew (RTL) & English (LTR) i18n parity", () => {
  it("contains identical translation key sets across he and en", () => {
    const heKeys = collectLeafKeys(translations.he as unknown as Record<string, unknown>);
    const enKeys = collectLeafKeys(translations.en as unknown as Record<string, unknown>);
    expect(heKeys).toEqual(enKeys);
    expect(heKeys.length).toBeGreaterThan(80);
  });
});
