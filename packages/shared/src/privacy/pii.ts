/**
 * Reversible PII redaction for external LLM calls and safe error logging.
 * Supports Israeli ID numbers (Teudat Zehut with checksum validation),
 * Israeli & international phone numbers, email addresses, and street addresses.
 */

export interface PiiRedactionResult {
  redacted: string;
  placeholders: Record<string, string>;
  stats: {
    emails: number;
    phones: number;
    idNumbers: number;
    addresses: number;
    protectedAttributes: number;
  };
}

/** Validates a 9-digit Israeli ID (Teudat Zehut) using weighted Luhn-like mod 10 check. */
export function isValidIsraeliId(digits: string): boolean {
  const clean = digits.replace(/\D/g, "");
  if (clean.length !== 9 || /^0+$/.test(clean)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const d = Number(clean[i]);
    const weighted = d * ((i % 2) + 1);
    sum += weighted > 9 ? weighted - 9 : weighted;
  }
  return sum % 10 === 0;
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// Israeli (+972 / 05x / 02-09) and international E.164 / dashed phone numbers
const PHONE_RE =
  /(?:\+972[\s.-]?(?:0?5\d|[2-9])[\s.-]?\d{3}[\s.-]?\d{4}|\b0(?:5\d|[23489])[\s.-]?\d{3}[\s.-]?\d{4}\b|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4})/g;

// Labeled ID numbers (Hebrew/English) or standalone valid 9-digit Israeli IDs
const LABELED_ID_RE =
  /(?:ת\.?ז\.?|תעודת\s*זהות|ID\s*(?:No\.?|Number|#)?)\s*[:-]?\s*(\d{8,9})\b/gi;
const NINE_DIGIT_RE = /\b(\d{9})\b/g;

// Street addresses (English & Hebrew patterns)
const EN_ADDRESS_RE =
  /\b\d{1,5}\s+[A-Z][A-Za-z0-9'.-]*(?:\s+[A-Z][A-Za-z0-9'.-]*){0,3}\s+(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Boulevard|Blvd\.?|Drive|Dr\.?|Lane|Ln\.?|Way|Court|Ct\.?|Apt\.?\s*\d+)\b/g;

const HE_ADDRESS_RE =
  /(?:רחוב|רח['׳]|שדרות|שד['׳]|דרך)\s+[\u0590-\u05FF"'׳״-]{2,25}(?:\s+[\u0590-\u05FF"'׳״-]{2,20})?\s+\d{1,4}(?:\s*[,/]\s*(?:דירה|כניסה)?\s*\d{1,4})?/g;

// Protected attributes under Israeli Equal Employment Opportunities Law (1988): DOB/age, marital status, IDF profile/reserves
const LABELED_DOB_AGE_RE =
  /(?:תאריך\s*לידה|ת\.?\s*לידה|Date\s*of\s*Birth|DOB|Age|גיל)\s*[:-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{2})\b/gi;
const MARITAL_STATUS_RE =
  /(?:מצב\s*משפחתי|Marital\s*Status)\s*[:-]?\s*(נשוי(?:\s*\+\s*\d+)?|נשואה(?:\s*\+\s*\d+)?|רווק|רווקה|גרוש|גרושה|אלמן|אלמנה|married|single|divorced|widowed)/gi;
const IDF_PROFILE_RE =
  /(?:פרופיל\s*(?:צבאי|רפואי)|IDF\s*(?:Medical\s*)?Profile|שירות\s*מילואים|מילואים)\s*[:-]?\s*([^\n.,;]{1,30})/gi;

export function redactPii(input: string): PiiRedactionResult {
  const placeholders: Record<string, string> = {};
  const reverse = new Map<string, string>();
  const stats = {
    emails: 0,
    phones: 0,
    idNumbers: 0,
    addresses: 0,
    protectedAttributes: 0,
  };

  const makeToken = (
    kind: "EMAIL" | "PHONE" | "ID" | "ADDRESS" | "PROTECTED",
    original: string,
    counterKey: keyof typeof stats,
  ): string => {
    const existing = reverse.get(original);
    if (existing) return existing;
    stats[counterKey] += 1;
    const token = `[PII_${kind}_${stats[counterKey]}]`;
    placeholders[token] = original;
    reverse.set(original, token);
    return token;
  };

  let out = input;

  out = out.replace(EMAIL_RE, (match) => makeToken("EMAIL", match, "emails"));
  out = out.replace(PHONE_RE, (match) => makeToken("PHONE", match, "phones"));
  out = out.replace(LABELED_ID_RE, (fullMatch, digits: string) => {
    const token = makeToken("ID", digits, "idNumbers");
    return fullMatch.replace(digits, token);
  });
  out = out.replace(NINE_DIGIT_RE, (match) => {
    if (!isValidIsraeliId(match)) return match;
    return makeToken("ID", match, "idNumbers");
  });
  out = out.replace(HE_ADDRESS_RE, (match) =>
    makeToken("ADDRESS", match, "addresses"),
  );
  out = out.replace(EN_ADDRESS_RE, (match) =>
    makeToken("ADDRESS", match, "addresses"),
  );
  out = out.replace(LABELED_DOB_AGE_RE, (fullMatch, val: string) => {
    const token = makeToken("PROTECTED", val, "protectedAttributes");
    return fullMatch.replace(val, token);
  });
  out = out.replace(MARITAL_STATUS_RE, (fullMatch, val: string) => {
    const token = makeToken("PROTECTED", val, "protectedAttributes");
    return fullMatch.replace(val, token);
  });
  out = out.replace(IDF_PROFILE_RE, (fullMatch, val: string) => {
    const token = makeToken("PROTECTED", val, "protectedAttributes");
    return fullMatch.replace(val, token);
  });

  return { redacted: out, placeholders, stats };
}

export function restorePii(
  input: string,
  placeholders: Record<string, string>,
): string {
  let out = input;
  for (const [token, original] of Object.entries(placeholders)) {
    out = out.split(token).join(original);
  }
  return out;
}

const SECRET_LIKE_RE =
  /(?:Bearer\s+[A-Za-z0-9._~+/=-]{12,}|(?:token|secret|password|apikey|api_key|cookie)\s*[=:]\s*[^\s,;]{8,})/gi;

export function redactForLogs(input: string, maxLen = 400): string {
  const strippedSecrets = input.replace(SECRET_LIKE_RE, "[REDACTED_SECRET]");
  const { redacted } = redactPii(strippedSecrets);
  if (redacted.length <= maxLen) return redacted;
  return `${redacted.slice(0, maxLen)}...[truncated]`;
}
