import { Hono } from "hono";
import {
  DocumentCreateLinkSchema,
  DocumentUpdateSchema,
  DocumentUploadMetaSchema,
  computeLineDiff,
  extractDocumentText,
  sha256Hex,
  signTimedToken,
  verifyTimedToken,
} from "@jobi/shared";
import type { DocType, DocumentDetail, DocumentRecord, Language, ParseStatus, StorageMode } from "@jobi/shared";
import type { AppEnv } from "../env.js";
import { getSessionSecret } from "../env.js";
import { recordAudit } from "../lib/audit.js";
import { logError } from "../lib/logger.js";
import {
  MAX_UPLOAD_BYTES,
  deleteOriginalFile,
  readOriginalFile,
  storeOriginalFile,
} from "../lib/storage.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/security.js";
import { ingestCvIntoKb } from "../services/kb-ingest.js";

function hasValidMagicBytes(ext: string, bytes: Uint8Array): boolean {
  if (bytes.length < 4) return ext === "txt" || ext === "md" || ext === "markdown" || ext === "rtf";
  if (ext === "pdf") {
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  }
  if (ext === "docx") {
    return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04; // PK\x03\x04
  }
  if (ext === "png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (ext === "jpg" || ext === "jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (ext === "webp") {
    return bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46; // RIFF
  }
  return true;
}

interface DocumentRow {
  id: string;
  user_id: string;
  doc_type: string;
  title: string;
  original_filename: string | null;
  mime_type: string | null;
  size_bytes: number;
  sha256: string | null;
  storage_mode: string;
  r2_key: string | null;
  inline_blob: Uint8Array | ArrayBuffer | number[] | null;
  external_url: string | null;
  version_label: string | null;
  target_role: string | null;
  language: string;
  is_master: number;
  local_only_processing: number;
  attach_enabled: number;
  relevance_tags_json: string;
  parse_status: string;
  parse_error: string | null;
  extracted_text: string | null;
  created_at: string;
  updated_at: string;
  facts_count?: number;
}

const ALLOWED_EXTENSIONS = new Set([
  "pdf",
  "docx",
  "txt",
  "md",
  "markdown",
  "rtf",
  "png",
  "jpg",
  "jpeg",
  "webp",
]);

function parseTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function mapDocRow(row: DocumentRow): DocumentRecord {
  const fullText = row.extracted_text ?? "";
  return {
    id: row.id,
    userId: row.user_id,
    docType: row.doc_type as DocType,
    title: row.title,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    storageMode: row.storage_mode as StorageMode,
    externalUrl: row.external_url,
    versionLabel: row.version_label,
    targetRole: row.target_role,
    language: (row.language === "en" ? "en" : "he") as Language,
    isMaster: row.is_master === 1,
    localOnlyProcessing: row.local_only_processing === 1,
    attachEnabled: row.attach_enabled === 1,
    relevanceTags: parseTags(row.relevance_tags_json),
    parseStatus: row.parse_status as ParseStatus,
    parseError: row.parse_error,
    extractedTextPreview: fullText ? fullText.slice(0, 260) : null,
    extractedTextLength: fullText.length,
    factsCount: Number(row.facts_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDocDetail(row: DocumentRow): DocumentDetail {
  return {
    ...mapDocRow(row),
    extractedText: row.extracted_text,
  };
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/["\\\r\n;]/g, "_").slice(0, 140) || "document";
}

export const documentRoutes = new Hono<AppEnv>();

// Signed download endpoint validates short-lived HMAC token (no auth cookie required for download tab)
documentRoutes.get("/:id/download", async (c) => {
  const id = c.req.param("id");
  const token = c.req.query("token") ?? "";
  const exp = Number(c.req.query("exp") ?? "0");
  const uid = c.req.query("uid") ?? "";

  if (!token || !uid || !Number.isFinite(exp)) {
    return c.json({ error: "Invalid download link", code: "INVALID_SIGNED_URL" }, 401);
  }

  const secret = getSessionSecret(c.env);
  const valid = await verifyTimedToken(secret, `download:${uid}:${id}`, token, exp);
  if (!valid) {
    return c.json({ error: "Download link expired or invalid", code: "EXPIRED_SIGNED_URL" }, 401);
  }

  const row = await c.env.DB.prepare(
    `SELECT original_filename, mime_type, storage_mode, r2_key, inline_blob
     FROM documents WHERE id = ? AND user_id = ?`,
  )
    .bind(id, uid)
    .first<{
      original_filename: string | null;
      mime_type: string | null;
      storage_mode: string;
      r2_key: string | null;
      inline_blob: Uint8Array | ArrayBuffer | number[] | null;
    }>();

  if (!row) {
    return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  }

  const bytes = await readOriginalFile(c.env, {
    storageMode: row.storage_mode,
    r2Key: row.r2_key,
    inlineBlob: row.inline_blob,
  });

  if (!bytes) {
    return c.json({ error: "Original file unavailable", code: "STORAGE_MISSING" }, 404);
  }

  const filename = sanitizeDownloadFilename(row.original_filename ?? "document");
  return new Response(bytes as Uint8Array<ArrayBuffer>, {
    status: 200,
    headers: {
      "Content-Type": row.mime_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// All remaining document endpoints require authentication
documentRoutes.use("*", requireAuth);

documentRoutes.get("/", async (c) => {
  const user = c.get("user")!;
  const docTypeFilter = c.req.query("docType");

  const sql = docTypeFilter
    ? `SELECT d.*,
         (SELECT COUNT(*) FROM kb_roles r WHERE r.source_document_id = d.id AND r.user_id = d.user_id)
       + (SELECT COUNT(*) FROM kb_achievements a WHERE a.source_document_id = d.id AND a.user_id = d.user_id)
       + (SELECT COUNT(*) FROM kb_skills s WHERE s.source_document_id = d.id AND s.user_id = d.user_id)
       + (SELECT COUNT(*) FROM kb_education e WHERE e.source_document_id = d.id AND e.user_id = d.user_id)
         AS facts_count
       FROM documents d
       WHERE d.user_id = ? AND d.doc_type = ?
       ORDER BY d.is_master DESC, d.created_at DESC`
    : `SELECT d.*,
         (SELECT COUNT(*) FROM kb_roles r WHERE r.source_document_id = d.id AND r.user_id = d.user_id)
       + (SELECT COUNT(*) FROM kb_achievements a WHERE a.source_document_id = d.id AND a.user_id = d.user_id)
       + (SELECT COUNT(*) FROM kb_skills s WHERE s.source_document_id = d.id AND s.user_id = d.user_id)
       + (SELECT COUNT(*) FROM kb_education e WHERE e.source_document_id = d.id AND e.user_id = d.user_id)
         AS facts_count
       FROM documents d
       WHERE d.user_id = ?
       ORDER BY d.is_master DESC, d.created_at DESC`;

  const stmt = docTypeFilter
    ? c.env.DB.prepare(sql).bind(user.id, docTypeFilter)
    : c.env.DB.prepare(sql).bind(user.id);
  const rows = await stmt.all<DocumentRow>();

  return c.json({
    documents: (rows.results ?? []).map(mapDocRow),
  });
});

documentRoutes.get("/diff", async (c) => {
  const user = c.get("user")!;
  const idA = c.req.query("a");
  const idB = c.req.query("b");
  if (!idA || !idB) {
    return c.json({ error: "Both query params 'a' and 'b' are required", code: "VALIDATION_ERROR" }, 400);
  }

  const docA = await c.env.DB.prepare(
    "SELECT id, title, version_label, language, extracted_text FROM documents WHERE id = ? AND user_id = ?",
  )
    .bind(idA, user.id)
    .first<{
      id: string;
      title: string;
      version_label: string | null;
      language: string;
      extracted_text: string | null;
    }>();

  const docB = await c.env.DB.prepare(
    "SELECT id, title, version_label, language, extracted_text FROM documents WHERE id = ? AND user_id = ?",
  )
    .bind(idB, user.id)
    .first<{
      id: string;
      title: string;
      version_label: string | null;
      language: string;
      extracted_text: string | null;
    }>();

  if (!docA || !docB) {
    return c.json({ error: "One or both documents were not found", code: "NOT_FOUND" }, 404);
  }

  const diff = computeLineDiff(docA.extracted_text ?? "", docB.extracted_text ?? "");
  return c.json({
    docA: {
      id: docA.id,
      title: docA.title,
      versionLabel: docA.version_label,
      language: docA.language === "en" ? "en" : "he",
    },
    docB: {
      id: docB.id,
      title: docB.title,
      versionLabel: docB.version_label,
      language: docB.language === "en" ? "en" : "he",
    },
    summary: diff.summary,
    lines: diff.lines,
  });
});

documentRoutes.post("/link", async (c) => {
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => null);
  const parsed = DocumentCreateLinkSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid link payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
      400,
    );
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const data = parsed.data;
  const sha = await sha256Hex(data.externalUrl);

  await c.env.DB.prepare(
    `INSERT INTO documents (
       id, user_id, doc_type, title, original_filename, mime_type, size_bytes, sha256,
       storage_mode, r2_key, inline_blob, external_url, version_label, target_role,
       language, is_master, local_only_processing, attach_enabled, relevance_tags_json,
       parse_status, parse_error, extracted_text, created_at, updated_at
     ) VALUES (?, ?, 'link', ?, NULL, 'text/uri-list', 0, ?, 'external_link', NULL, NULL, ?, NULL, NULL, ?, 0, ?, 0, ?, 'skipped', NULL, ?, ?, ?)`,
  )
    .bind(
      id,
      user.id,
      data.title,
      sha,
      data.externalUrl,
      data.language,
      data.localOnlyProcessing ? 1 : 0,
      JSON.stringify(data.relevanceTags),
      data.notes ?? null,
      now,
      now,
    )
    .run();

  await recordAudit(c.env.DB, {
    userId: user.id,
    action: "document.link_added",
    entityType: "document",
    entityId: id,
    summary: `Saved external reference link "${data.title}".`,
  });

  const row = await c.env.DB.prepare("SELECT * FROM documents WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<DocumentRow>();

  return c.json({ document: mapDocRow(row!) }, 201);
});

documentRoutes.post(
  "/upload",
  rateLimit({ keyPrefix: "doc-upload", limit: 20, windowMs: 60_000 }),
  async (c) => {
  const user = c.get("user")!;
  const formData = await c.req.formData().catch(() => null);
  if (!formData) {
    return c.json({ error: "Expected multipart/form-data upload", code: "VALIDATION_ERROR" }, 400);
  }

  const rawFiles = (
    [...formData.getAll("files"), ...formData.getAll("file")] as unknown[]
  ).filter(
    (entry): entry is File =>
      typeof entry === "object" && entry !== null && "arrayBuffer" in entry,
  );

  if (rawFiles.length === 0) {
    return c.json({ error: "No files attached in upload request", code: "NO_FILES" }, 400);
  }
  if (rawFiles.length > 20) {
    return c.json({ error: "Maximum 20 files per bulk upload batch", code: "TOO_MANY_FILES" }, 400);
  }

  // Parse shared metadata (or optional per-file metadata JSON array)
  const rawMetaJson = formData.get("meta");
  let perFileMeta: Array<Record<string, unknown>> = [];
  if (typeof rawMetaJson === "string" && rawMetaJson.trim()) {
    try {
      const parsedJson = JSON.parse(rawMetaJson) as unknown;
      if (Array.isArray(parsedJson)) {
        perFileMeta = parsedJson as Array<Record<string, unknown>>;
      }
    } catch {
      return c.json({ error: "Invalid JSON in meta field", code: "VALIDATION_ERROR" }, 400);
    }
  }

  const sharedTagsRaw = formData.get("relevanceTags");
  const sharedTags =
    typeof sharedTagsRaw === "string" && sharedTagsRaw.trim()
      ? sharedTagsRaw
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

  const results: Array<{
    document: DocumentRecord;
    deduplicated: boolean;
    warnings: string[];
    ingestSummary?: Awaited<ReturnType<typeof ingestCvIntoKb>>;
  }> = [];

  for (let i = 0; i < rawFiles.length; i++) {
    const file = rawFiles[i]!;
    const ext = getFileExtension(file.name);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return c.json(
        {
          error: `Unsupported file type ".${ext}" for "${file.name}". Supported: PDF, DOCX, TXT, MD, PNG, JPG, WEBP.`,
          code: "UNSUPPORTED_FILE_TYPE",
        },
        400,
      );
    }
    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      return c.json(
        {
          error: `File "${file.name}" must be between 1 byte and ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`,
          code: "INVALID_FILE_SIZE",
        },
        400,
      );
    }

    const fileOverride = perFileMeta[i] ?? {};
    const metaInput = {
      docType: (fileOverride.docType ?? formData.get("docType") ?? "cv") as string,
      title: (fileOverride.title ?? formData.get("title") ?? undefined) as string | undefined,
      versionLabel: (fileOverride.versionLabel ?? formData.get("versionLabel") ?? undefined) as
        | string
        | undefined,
      targetRole: (fileOverride.targetRole ?? formData.get("targetRole") ?? undefined) as
        | string
        | undefined,
      language: (fileOverride.language ?? formData.get("language") ?? undefined) as
        | string
        | undefined,
      isMaster:
        fileOverride.isMaster !== undefined
          ? Boolean(fileOverride.isMaster)
          : formData.get("isMaster") === "true",
      localOnlyProcessing:
        fileOverride.localOnlyProcessing !== undefined
          ? Boolean(fileOverride.localOnlyProcessing)
          : formData.get("localOnlyProcessing") === "true",
      attachEnabled:
        fileOverride.attachEnabled !== undefined
          ? Boolean(fileOverride.attachEnabled)
          : formData.get("attachEnabled") === "true",
      relevanceTags: Array.isArray(fileOverride.relevanceTags)
        ? (fileOverride.relevanceTags as string[])
        : sharedTags,
      clientExtractedText: (fileOverride.clientExtractedText ??
        formData.get("clientExtractedText") ??
        undefined) as string | undefined,
    };

    const metaParsed = DocumentUploadMetaSchema.safeParse(metaInput);
    if (!metaParsed.success) {
      return c.json(
        {
          error: `Invalid upload metadata for "${file.name}"`,
          code: "VALIDATION_ERROR",
          details: metaParsed.error.flatten(),
        },
        400,
      );
    }
    const meta = metaParsed.data;

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!hasValidMagicBytes(ext, bytes)) {
      return c.json(
        {
          error: `File signature of "${file.name}" does not match ".${ext}".`,
          code: "INVALID_FILE_SIGNATURE",
        },
        400,
      );
    }
    const sha = await sha256Hex(bytes);

    // SHA-256 deduplication per user
    const existing = await c.env.DB.prepare(
      "SELECT * FROM documents WHERE user_id = ? AND sha256 = ?",
    )
      .bind(user.id, sha)
      .first<DocumentRow>();

    if (existing) {
      results.push({
        document: mapDocRow(existing),
        deduplicated: true,
        warnings: ["Identical file already exists in Upload Center (SHA-256 match)."],
      });
      continue;
    }

    const docId = crypto.randomUUID();
    const now = new Date().toISOString();
    const stored = await storeOriginalFile(c.env, {
      userId: user.id,
      documentId: docId,
      originalFilename: file.name,
      mimeType: file.type || "application/octet-stream",
      bytes,
    });

    const extraction = extractDocumentText({
      bytes,
      mimeType: file.type || null,
      fileName: file.name,
      clientExtractedText: meta.clientExtractedText,
    });

    const language: Language = meta.language ?? extraction.languageHint;
    const parseStatus: ParseStatus =
      extraction.method === "unsupported"
        ? "skipped"
        : extraction.needsReview
          ? "needs_review"
          : "parsed";
    const parseError =
      extraction.warnings.length > 0 ? extraction.warnings.join(" ") : null;

    if (meta.isMaster && meta.docType === "cv") {
      await c.env.DB.prepare(
        "UPDATE documents SET is_master = 0 WHERE user_id = ? AND doc_type = 'cv'",
      )
        .bind(user.id)
        .run();
    }

    const derivedTitle =
      meta.title ||
      file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() ||
      file.name;

    await c.env.DB.prepare(
      `INSERT INTO documents (
         id, user_id, doc_type, title, original_filename, mime_type, size_bytes, sha256,
         storage_mode, r2_key, inline_blob, external_url, version_label, target_role,
         language, is_master, local_only_processing, attach_enabled, relevance_tags_json,
         parse_status, parse_error, extracted_text, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        docId,
        user.id,
        meta.docType,
        derivedTitle,
        file.name,
        file.type || "application/octet-stream",
        bytes.byteLength,
        sha,
        stored.storageMode,
        stored.r2Key,
        stored.inlineBlob,
        meta.versionLabel ?? null,
        meta.targetRole ?? null,
        language,
        meta.isMaster ? 1 : 0,
        meta.localOnlyProcessing ? 1 : 0,
        meta.attachEnabled ? 1 : 0,
        JSON.stringify(meta.relevanceTags),
        parseStatus,
        parseError,
        extraction.text || null,
        now,
        now,
      )
      .run();

    await recordAudit(c.env.DB, {
      userId: user.id,
      action: "document.uploaded",
      entityType: "document",
      entityId: docId,
      summary: `Uploaded ${meta.docType} (${stored.storageMode}, ${bytes.byteLength} bytes, localOnly=${meta.localOnlyProcessing}).`,
    });

    let ingestSummary: Awaited<ReturnType<typeof ingestCvIntoKb>> | undefined;
    if (meta.docType === "cv" && extraction.text.length >= 25) {
      try {
        ingestSummary = await ingestCvIntoKb(c.env, {
          userId: user.id,
          documentId: docId,
          extractedText: extraction.text,
        });
      } catch (err) {
        logError("document.cv_ingest_failed", err, { documentId: docId });
      }
    }

    const row = await c.env.DB.prepare("SELECT * FROM documents WHERE id = ? AND user_id = ?")
      .bind(docId, user.id)
      .first<DocumentRow>();

    results.push({
      document: mapDocRow(row!),
      deduplicated: false,
      warnings: extraction.warnings,
      ingestSummary,
    });
  }

  return c.json({ uploaded: results }, 201);
});

documentRoutes.get("/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT * FROM documents WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<DocumentRow>();

  if (!row) {
    return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  }
  return c.json({ document: mapDocDetail(row) });
});

documentRoutes.patch("/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = DocumentUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Invalid update payload", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
      400,
    );
  }

  const existing = await c.env.DB.prepare(
    "SELECT * FROM documents WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<DocumentRow>();
  if (!existing) {
    return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  }

  const d = parsed.data;
  const nextDocType = d.docType ?? existing.doc_type;
  const nextIsMaster =
    d.isMaster !== undefined ? (d.isMaster ? 1 : 0) : existing.is_master;

  if (nextIsMaster === 1 && nextDocType === "cv") {
    await c.env.DB.prepare(
      "UPDATE documents SET is_master = 0 WHERE user_id = ? AND doc_type = 'cv' AND id != ?",
    )
      .bind(user.id, id)
      .run();
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE documents
     SET title = ?, doc_type = ?, version_label = ?, target_role = ?, language = ?,
         is_master = ?, local_only_processing = ?, attach_enabled = ?,
         relevance_tags_json = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      d.title ?? existing.title,
      nextDocType,
      d.versionLabel !== undefined ? d.versionLabel : existing.version_label,
      d.targetRole !== undefined ? d.targetRole : existing.target_role,
      d.language ?? existing.language,
      nextIsMaster,
      d.localOnlyProcessing !== undefined
        ? d.localOnlyProcessing
          ? 1
          : 0
        : existing.local_only_processing,
      d.attachEnabled !== undefined
        ? d.attachEnabled
          ? 1
          : 0
        : existing.attach_enabled,
      d.relevanceTags !== undefined
        ? JSON.stringify(d.relevanceTags)
        : existing.relevance_tags_json,
      now,
      id,
      user.id,
    )
    .run();

  const updated = await c.env.DB.prepare(
    "SELECT * FROM documents WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<DocumentRow>();

  return c.json({ document: mapDocRow(updated!) });
});

documentRoutes.post("/:id/reparse", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as {
    overrideText?: string;
  };

  const row = await c.env.DB.prepare("SELECT * FROM documents WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<DocumentRow>();
  if (!row) {
    return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  }

  let text = body.overrideText?.trim() ?? "";
  let warnings: string[] = [];
  let parseStatus: ParseStatus = "parsed";

  if (!text) {
    const bytes = await readOriginalFile(c.env, {
      storageMode: row.storage_mode,
      r2Key: row.r2_key,
      inlineBlob: row.inline_blob,
    });
    if (!bytes) {
      return c.json({ error: "Original file not found in storage", code: "STORAGE_MISSING" }, 404);
    }
    const extraction = extractDocumentText({
      bytes,
      mimeType: row.mime_type,
      fileName: row.original_filename,
    });
    text = extraction.text;
    warnings = extraction.warnings;
    parseStatus = extraction.needsReview ? "needs_review" : "parsed";
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE documents SET extracted_text = ?, parse_status = ?, parse_error = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      text || null,
      parseStatus,
      warnings.length > 0 ? warnings.join(" ") : null,
      now,
      id,
      user.id,
    )
    .run();

  let ingestSummary: Awaited<ReturnType<typeof ingestCvIntoKb>> | undefined;
  if (row.doc_type === "cv" && text.length >= 25) {
    ingestSummary = await ingestCvIntoKb(c.env, {
      userId: user.id,
      documentId: id,
      extractedText: text,
    });
  }

  const updated = await c.env.DB.prepare(
    "SELECT * FROM documents WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<DocumentRow>();

  return c.json({
    document: mapDocDetail(updated!),
    warnings,
    ingestSummary,
  });
});

documentRoutes.post("/:id/signed-url", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const row = await c.env.DB.prepare(
    "SELECT id, storage_mode FROM documents WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<{ id: string; storage_mode: string }>();

  if (!row) {
    return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  }
  if (row.storage_mode === "external_link") {
    return c.json({ error: "External links do not have downloadable files", code: "NOT_DOWNLOADABLE" }, 400);
  }

  const secret = getSessionSecret(c.env);
  const ttlSeconds = 300; // 5 minutes short-lived URL
  const { token, expiresAt } = await signTimedToken(
    secret,
    `download:${user.id}:${id}`,
    ttlSeconds,
  );

  const url = `/api/documents/${encodeURIComponent(id)}/download?uid=${encodeURIComponent(user.id)}&exp=${expiresAt}&token=${encodeURIComponent(token)}`;

  return c.json({
    url,
    expiresAt: new Date(expiresAt * 1000).toISOString(),
  });
});

documentRoutes.delete("/:id", async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const row = await c.env.DB.prepare(
    "SELECT id, title, storage_mode, r2_key FROM documents WHERE id = ? AND user_id = ?",
  )
    .bind(id, user.id)
    .first<{ id: string; title: string; storage_mode: string; r2_key: string | null }>();

  if (!row) {
    return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  }

  await deleteOriginalFile(c.env, {
    storageMode: row.storage_mode,
    r2Key: row.r2_key,
  });

  await c.env.DB.prepare("DELETE FROM documents WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .run();

  await recordAudit(c.env.DB, {
    userId: user.id,
    action: "document.deleted",
    entityType: "document",
    entityId: id,
    summary: `Deleted document "${row.title}" and original stored bytes.`,
  });

  return c.json({ ok: true });
});
