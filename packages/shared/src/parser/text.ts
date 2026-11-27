import type { Language } from "../schemas/common.js";
import { extractDocxText } from "./docx.js";
import { extractPdfText } from "./pdf.js";

const utf8Decoder = new TextDecoder("utf-8");

export interface TextExtractionInput {
  bytes: Uint8Array;
  mimeType: string | null;
  fileName: string | null;
  clientExtractedText?: string;
}

export interface TextExtractionOutput {
  text: string;
  languageHint: Language;
  method: "plain_text" | "docx_xml" | "pdf_server" | "client_assisted" | "unsupported";
  needsReview: boolean;
  warnings: string[];
}

export function detectLanguage(text: string): Language {
  let hebrewChars = 0;
  let latinChars = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x0590 && c <= 0x05ff) {
      hebrewChars++;
    } else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
      latinChars++;
    }
  }
  const total = hebrewChars + latinChars;
  if (total === 0) return "en";
  return hebrewChars / total >= 0.15 ? "he" : "en";
}

function getExtension(fileName: string | null): string {
  if (!fileName) return "";
  const idx = fileName.lastIndexOf(".");
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : "";
}

export function extractDocumentText(
  input: TextExtractionInput,
): TextExtractionOutput {
  const ext = getExtension(input.fileName);
  const mime = (input.mimeType ?? "").toLowerCase();
  const clientText = input.clientExtractedText?.trim() ?? "";

  if (
    mime.includes("wordprocessingml") ||
    ext === "docx"
  ) {
    try {
      const text = extractDocxText(input.bytes);
      return {
        text,
        languageHint: detectLanguage(text),
        method: "docx_xml",
        needsReview: text.length < 20,
        warnings: text.length < 20 ? ["DOCX contained very little text."] : [],
      };
    } catch (err) {
      if (clientText.length > 0) {
        return {
          text: clientText,
          languageHint: detectLanguage(clientText),
          method: "client_assisted",
          needsReview: false,
          warnings: [
            `Server DOCX parse failed (${err instanceof Error ? err.message : "unknown"}); used client-extracted text.`,
          ],
        };
      }
      return {
        text: "",
        languageHint: "en",
        method: "docx_xml",
        needsReview: true,
        warnings: [
          `Failed to extract DOCX text: ${err instanceof Error ? err.message : "unknown error"}`,
        ],
      };
    }
  }

  if (mime === "application/pdf" || ext === "pdf") {
    const serverRes = extractPdfText(input.bytes);
    if (clientText.length >= Math.max(30, serverRes.text.length)) {
      return {
        text: clientText,
        languageHint: detectLanguage(clientText),
        method: "client_assisted",
        needsReview: false,
        warnings: [],
      };
    }
    return {
      text: serverRes.text,
      languageHint: detectLanguage(serverRes.text),
      method: "pdf_server",
      needsReview: serverRes.needsClientExtraction,
      warnings: serverRes.warnings,
    };
  }

  if (
    mime.startsWith("text/") ||
    ext === "txt" ||
    ext === "md" ||
    ext === "markdown" ||
    ext === "rtf"
  ) {
    const text = utf8Decoder
      .decode(input.bytes)
      .replace(/^\uFEFF/, "")
      .replace(/\r\n/g, "\n")
      .trim();
    return {
      text,
      languageHint: detectLanguage(text),
      method: "plain_text",
      needsReview: text.length < 10,
      warnings: [],
    };
  }

  if (clientText.length > 0) {
    return {
      text: clientText,
      languageHint: detectLanguage(clientText),
      method: "client_assisted",
      needsReview: false,
      warnings: [],
    };
  }

  return {
    text: "",
    languageHint: "en",
    method: "unsupported",
    needsReview: false,
    warnings: ["Binary file stored untouched (text extraction not applicable)."],
  };
}
