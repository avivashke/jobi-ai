import type { DiffLine } from "../schemas/documents.js";

export interface TextDiffResult {
  summary: {
    added: number;
    removed: number;
    unchanged: number;
  };
  lines: DiffLine[];
}

/**
 * Clean line-level LCS diff suitable for comparing CV versions in Worker & browser.
 * Caps LCS matrix size safely to prevent CPU spikes on huge texts.
 */
export function computeLineDiff(textA: string, textB: string): TextDiffResult {
  const a = textA.replace(/\r\n/g, "\n").split("\n");
  const b = textB.replace(/\r\n/g, "\n").split("\n");

  const m = a.length;
  const n = b.length;

  // Fallback greedy diff if extremely large to stay well inside 10ms Worker CPU budget
  if (m * n > 250_000) {
    const lines: DiffLine[] = [];
    const maxLen = Math.max(m, n);
    let added = 0;
    let removed = 0;
    let unchanged = 0;
    for (let i = 0; i < maxLen; i++) {
      const la = a[i];
      const lb = b[i];
      if (la === lb && la !== undefined) {
        lines.push({ type: "equal", text: la, lineA: i + 1, lineB: i + 1 });
        unchanged++;
      } else {
        if (la !== undefined) {
          lines.push({ type: "remove", text: la, lineA: i + 1, lineB: null });
          removed++;
        }
        if (lb !== undefined) {
          lines.push({ type: "add", text: lb, lineA: null, lineB: i + 1 });
          added++;
        }
      }
    }
    return { summary: { added, removed, unchanged }, lines };
  }

  // Standard LCS dynamic programming table
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({
        type: "equal",
        text: a[i] ?? "",
        lineA: i + 1,
        lineB: j + 1,
      });
      unchanged++;
      i++;
      j++;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      lines.push({
        type: "remove",
        text: a[i] ?? "",
        lineA: i + 1,
        lineB: null,
      });
      removed++;
      i++;
    } else {
      lines.push({
        type: "add",
        text: b[j] ?? "",
        lineA: null,
        lineB: j + 1,
      });
      added++;
      j++;
    }
  }

  while (i < m) {
    lines.push({
      type: "remove",
      text: a[i] ?? "",
      lineA: i + 1,
      lineB: null,
    });
    removed++;
    i++;
  }

  while (j < n) {
    lines.push({
      type: "add",
      text: b[j] ?? "",
      lineA: null,
      lineB: j + 1,
    });
    added++;
    j++;
  }

  return {
    summary: { added, removed, unchanged },
    lines,
  };
}
