import type { StorageMode } from "@jobi/shared";
import type { AppBindings } from "../env.js";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB hard cap per file
export const MAX_INLINE_FALLBACK_BYTES = 2 * 1024 * 1024; // 2 MB cap for D1 fallback

export interface StoredObjectResult {
  storageMode: StorageMode;
  r2Key: string | null;
  inlineBlob: Uint8Array | null;
}

/**
 * Stores untouched original bytes in R2 when bound, or safely falls back to D1 inline BLOB
 * (up to 2 MB) for zero-card/minimal free-tier setups where R2 is not yet enabled.
 */
export async function storeOriginalFile(
  env: AppBindings,
  params: {
    userId: string;
    documentId: string;
    originalFilename: string;
    mimeType: string;
    bytes: Uint8Array;
  },
): Promise<StoredObjectResult> {
  if (env.DOCS_BUCKET) {
    const safeExt = params.originalFilename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
    const r2Key = `users/${params.userId}/docs/${params.documentId}/${safeExt}`;
    await env.DOCS_BUCKET.put(r2Key, params.bytes, {
      httpMetadata: { contentType: params.mimeType },
      customMetadata: {
        userId: params.userId,
        documentId: params.documentId,
      },
    });
    return { storageMode: "r2", r2Key, inlineBlob: null };
  }

  if (params.bytes.byteLength > MAX_INLINE_FALLBACK_BYTES) {
    throw new Error(
      "R2 storage bucket is not configured and file exceeds the 2 MB inline D1 fallback limit.",
    );
  }

  return {
    storageMode: "d1_inline",
    r2Key: null,
    inlineBlob: params.bytes,
  };
}

export async function readOriginalFile(
  env: AppBindings,
  doc: {
    storageMode: string;
    r2Key: string | null;
    inlineBlob: Uint8Array | ArrayBuffer | number[] | null;
  },
): Promise<Uint8Array | null> {
  if (doc.storageMode === "r2" && doc.r2Key && env.DOCS_BUCKET) {
    const obj = await env.DOCS_BUCKET.get(doc.r2Key);
    if (!obj) return null;
    const buf = await obj.arrayBuffer();
    return new Uint8Array(buf);
  }
  if (doc.storageMode === "d1_inline" && doc.inlineBlob) {
    if (doc.inlineBlob instanceof Uint8Array) return doc.inlineBlob;
    if (doc.inlineBlob instanceof ArrayBuffer) return new Uint8Array(doc.inlineBlob);
    if (Array.isArray(doc.inlineBlob)) return new Uint8Array(doc.inlineBlob);
  }
  return null;
}

export async function deleteOriginalFile(
  env: AppBindings,
  doc: { storageMode: string; r2Key: string | null },
): Promise<void> {
  if (doc.storageMode === "r2" && doc.r2Key && env.DOCS_BUCKET) {
    await env.DOCS_BUCKET.delete(doc.r2Key);
  }
}
