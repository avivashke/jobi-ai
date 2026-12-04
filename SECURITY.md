# Security Policy

## Reporting a Vulnerability
Please report security or privacy vulnerabilities in **Jobi AI** responsibly to **Aviv Ashkenazi** at **avivashke95@gmail.com**.

- **Contact:** `avivashke95@gmail.com`
- **Preferred Languages:** Hebrew (`he`), English (`en`)
- **Initial Response:** Within 72 hours.

## Implemented Controls
- Reversible PII + Equal Employment protected-attribute redaction before external LLM calls (`packages/shared/src/privacy/pii.ts`).
- Anti-bias system guardrails & untrusted job-posting delimiters (`packages/shared/src/prompts/registry.ts`).
- File magic-byte validation (`PDF`, `DOCX`, images) & decompression zip/deflate-bomb limits (`packages/shared/src/parser/*`).
- Same-origin CSRF checks, HSTS, strict CSP (no wildcard `workers.dev`), constant-time token checks, and rate limiting.
- Complete Amendment 13 JSON export & multi-table cascade deletion (`GET /api/account/export`, `DELETE /api/account/data`).
