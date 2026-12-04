import { unzipSync } from "fflate";

const utf8Decoder = new TextDecoder("utf-8");

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function extractTextFromWordXml(xml: string): string {
  const normalized = xml
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:tc>/g, " | ");

  // Extract only text nodes inside <w:t>...</w:t> while preserving newlines inserted above
  const chunks: string[] = [];
  const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|(\n|\t| \| )/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(normalized)) !== null) {
    if (match[1] !== undefined) {
      chunks.push(decodeXmlEntities(match[1]));
    } else if (match[2] !== undefined) {
      chunks.push(match[2]);
    }
  }

  return chunks
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/ \| \n/g, "\n")
    .trim();
}

const MAX_DOCX_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_DOCX_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_DOCX_TOTAL_XML_BYTES = 5 * 1024 * 1024;

/**
 * Pure-JS DOCX text extractor (Cloudflare Workers & Node safe).
 * Enforces ZIP magic bytes and strict decompression caps to mitigate zip-bomb DoS.
 */
export function extractDocxText(bytes: Uint8Array): string {
  if (
    bytes.length < 4 ||
    bytes.length > MAX_DOCX_INPUT_BYTES ||
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    bytes[2] !== 0x03 ||
    bytes[3] !== 0x04
  ) {
    throw new Error("Invalid DOCX archive: bad ZIP signature or size.");
  }

  let totalXmlBytes = 0;
  let seenEntries = 0;
  const files = unzipSync(bytes, {
    filter: (file) => {
      seenEntries += 1;
      if (seenEntries > 250) return false;
      const isTarget =
        file.name === "word/document.xml" ||
        /^word\/(?:header|footer)\d*\.xml$/i.test(file.name);
      if (!isTarget) return false;
      if (file.originalSize > MAX_DOCX_ENTRY_BYTES) return false;
      totalXmlBytes += file.originalSize;
      return totalXmlBytes <= MAX_DOCX_TOTAL_XML_BYTES;
    },
  });
  const parts: string[] = [];

  const headerKeys = Object.keys(files)
    .filter((k) => /^word\/header\d*\.xml$/i.test(k))
    .sort();
  const footerKeys = Object.keys(files)
    .filter((k) => /^word\/footer\d*\.xml$/i.test(k))
    .sort();

  const orderedKeys = [...headerKeys, "word/document.xml", ...footerKeys];

  for (const key of orderedKeys) {
    const entry = files[key];
    if (!entry) continue;
    const xml = utf8Decoder.decode(entry);
    const text = extractTextFromWordXml(xml);
    if (text.length > 0) {
      parts.push(text);
    }
  }

  if (!files["word/document.xml"]) {
    throw new Error("Invalid DOCX archive: missing word/document.xml");
  }

  return parts.join("\n\n").trim();
}
