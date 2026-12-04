import { inflateSync, unzlibSync } from "fflate";

const latin1Decoder = new TextDecoder("latin1");

export interface PdfExtractionResult {
  text: string;
  needsClientExtraction: boolean;
  warnings: string[];
}

function unescapePdfString(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = raw[++i];
    if (next === undefined) break;
    switch (next) {
      case "n":
        out += "\n";
        break;
      case "r":
        out += "\r";
        break;
      case "t":
        out += "\t";
        break;
      case "b":
        out += "\b";
        break;
      case "f":
        out += "\f";
        break;
      case "(":
      case ")":
      case "\\":
        out += next;
        break;
      case "\r":
        if (raw[i + 1] === "\n") i++;
        break;
      case "\n":
        break;
      default: {
        if (next >= "0" && next <= "7") {
          let oct = next;
          for (let k = 0; k < 2; k++) {
            const c = raw[i + 1];
            if (c && c >= "0" && c <= "7") {
              oct += c;
              i++;
            } else {
              break;
            }
          }
          out += String.fromCharCode(Number.parseInt(oct, 8));
        } else {
          out += next;
        }
      }
    }
  }
  return out;
}

function decodePdfHexString(hexRaw: string): string {
  const hex = hexRaw.replace(/\s+/g, "");
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  // UTF-16BE BOM (FE FF)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode(((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0));
    }
    return out;
  }
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    if (b >= 32 && b <= 126) {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

function extractTextOperators(content: string): string[] {
  const lines: string[] = [];
  const btEtRe = /BT([\s\S]*?)ET/g;
  let blockMatch: RegExpExecArray | null;

  while ((blockMatch = btEtRe.exec(content)) !== null) {
    const block = blockMatch[1] ?? "";
    const parts: string[] = [];

    // Match (...) Tj, <...> Tj, [...] TJ, (...) ' and (...) "
    const opRe =
      /\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|<[0-9A-Fa-f\s]+>\s*Tj|\[([\s\S]*?)\]\s*TJ|(T\*|-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+T[dD])/g;
    let opMatch: RegExpExecArray | null;
    while ((opMatch = opRe.exec(block)) !== null) {
      const full = opMatch[0];
      if (opMatch[3]) {
        parts.push("\n");
      } else if (opMatch[1] !== undefined) {
        const arr = opMatch[1];
        const innerRe = /\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>|(-?\d+(?:\.\d+)?)/g;
        let inner: RegExpExecArray | null;
        while ((inner = innerRe.exec(arr)) !== null) {
          if (inner[1] !== undefined) {
            parts.push(unescapePdfString(inner[1]));
          } else if (inner[2] !== undefined) {
            parts.push(decodePdfHexString(inner[2]));
          } else if (inner[3] !== undefined) {
            const kerning = Number(inner[3]);
            if (kerning <= -140) parts.push(" ");
          }
        }
      } else if (full.startsWith("(")) {
        const end = full.lastIndexOf(")");
        if (end > 0) {
          parts.push(unescapePdfString(full.slice(1, end)));
        }
      } else if (full.startsWith("<")) {
        const end = full.lastIndexOf(">");
        if (end > 0) {
          parts.push(decodePdfHexString(full.slice(1, end)));
        }
      }
    }

    const joined = parts.join("").trim();
    if (joined.length > 0) {
      lines.push(joined);
    }
  }

  return lines;
}

function tryDecompressStream(rawBytes: Uint8Array): string | null {
  // Trim leading CR/LF that PDF puts after 'stream'
  let start = 0;
  if (rawBytes[0] === 0x0d && rawBytes[1] === 0x0a) start = 2;
  else if (rawBytes[0] === 0x0a || rawBytes[0] === 0x0d) start = 1;

  let end = rawBytes.length;
  while (end > start && (rawBytes[end - 1] === 0x0a || rawBytes[end - 1] === 0x0d)) {
    end--;
  }
  const sliced = rawBytes.subarray(start, end);
  if (sliced.length === 0) return null;

  try {
    const out = unzlibSync(sliced);
    if (out.length > 2 * 1024 * 1024) return null;
    return latin1Decoder.decode(out);
  } catch {
    try {
      const out = inflateSync(sliced);
      if (out.length > 2 * 1024 * 1024) return null;
      return latin1Decoder.decode(out);
    } catch {
      return null;
    }
  }
}

function computePrintableRatio(text: string): number {
  if (text.length === 0) return 0;
  let readable = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const isAsciiPrintable = c >= 32 && c <= 126;
    const isWhitespace = c === 9 || c === 10 || c === 13;
    const isHebrew = c >= 0x0590 && c <= 0x05ff;
    const isLatinExt = c >= 0x00c0 && c <= 0x024f;
    if (isAsciiPrintable || isWhitespace || isHebrew || isLatinExt) {
      readable++;
    }
  }
  return readable / text.length;
}

/**
 * Lightweight Worker-safe PDF text extractor (keeps CPU under Cloudflare Free 10 ms budget).
 * For scanned PDFs or complex CID-encoded Hebrew PDFs, flags `needsClientExtraction = true`
 * so the web app can supply PDF.js-extracted text or request review.
 */
export function extractPdfText(bytes: Uint8Array): PdfExtractionResult {
  const warnings: string[] = [];
  if (bytes.length < 8) {
    return {
      text: "",
      needsClientExtraction: true,
      warnings: ["PDF file is too small or corrupted."],
    };
  }

  const header = latin1Decoder.decode(bytes.subarray(0, 8));
  if (!header.startsWith("%PDF-")) {
    return {
      text: "",
      needsClientExtraction: true,
      warnings: ["File does not start with a valid %PDF- header."],
    };
  }

  const raw = latin1Decoder.decode(bytes);
  const extractedBlocks: string[] = [];

  // 1. Check uncompressed content blocks directly
  extractedBlocks.push(...extractTextOperators(raw));

  // 2. Scan FlateDecode streams (capped at 60 streams to stay comfortably within 10 ms CPU)
  const streamToken = "stream";
  const endstreamToken = "endstream";
  let searchPos = 0;
  let streamsProcessed = 0;
  let totalDecompressedBytes = 0;

  while (streamsProcessed < 60 && totalDecompressedBytes < 8 * 1024 * 1024) {
    const sIdx = raw.indexOf(streamToken, searchPos);
    if (sIdx === -1) break;
    const eIdx = raw.indexOf(endstreamToken, sIdx + streamToken.length);
    if (eIdx === -1) break;

    const dictWindow = raw.slice(Math.max(0, sIdx - 320), sIdx);
    const isFlate = /\/FlateDecode\b/.test(dictWindow);
    const isImage = /\/Subtype\s*\/Image\b/.test(dictWindow);

    if (isFlate && !isImage && eIdx - sIdx < 600_000) {
      const streamSlice = bytes.subarray(sIdx + streamToken.length, eIdx);
      const inflated = tryDecompressStream(streamSlice);
      if (inflated) {
        totalDecompressedBytes += inflated.length;
        if (inflated.includes("BT")) {
          extractedBlocks.push(...extractTextOperators(inflated));
        }
      }
      streamsProcessed++;
    }

    searchPos = eIdx + endstreamToken.length;
  }

  const combined = extractedBlocks
    .join("\n")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const ratio = computePrintableRatio(combined);
  const needsClientExtraction = combined.length < 30 || ratio < 0.75;

  if (needsClientExtraction) {
    warnings.push(
      "Lightweight server PDF extractor could not recover full readable text (common for scanned PDFs or custom CID-encoded Hebrew fonts). Original file is stored untouched; upload client-extracted text or review manually.",
    );
  }

  return {
    text: ratio >= 0.6 ? combined : "",
    needsClientExtraction,
    warnings,
  };
}
