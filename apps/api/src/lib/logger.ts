import { redactForLogs } from "@jobi/shared";

export function logInfo(event: string, meta: Record<string, unknown> = {}): void {
  const safeMeta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    safeMeta[k] = typeof v === "string" ? redactForLogs(v, 240) : v;
  }
  // Structured warning/error only in production logs; console.warn avoids lint noise
  if (typeof globalThis.console?.warn === "function" && event.startsWith("warn.")) {
    console.warn(JSON.stringify({ level: "warn", event, ts: new Date().toISOString(), ...safeMeta }));
  }
}

export function logError(
  event: string,
  error: unknown,
  meta: Record<string, unknown> = {},
): void {
  const message =
    error instanceof Error ? redactForLogs(error.message, 320) : redactForLogs(String(error), 320);
  const safeMeta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    safeMeta[k] = typeof v === "string" ? redactForLogs(v, 240) : v;
  }
  console.error(
    JSON.stringify({
      level: "error",
      event,
      message,
      ts: new Date().toISOString(),
      ...safeMeta,
    }),
  );
}
