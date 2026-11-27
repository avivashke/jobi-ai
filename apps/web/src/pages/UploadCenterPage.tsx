import { useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import type { DocType, DocumentDetail, DocumentRecord, Language } from "@jobi/shared";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Link2,
  Lock,
  RefreshCw,
  Star,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { Bdi } from "../components/Bdi.js";
import type { AppPage } from "../components/Layout.js";
import { useI18n } from "../i18n/I18nContext.js";
import { ApiClientError, api } from "../lib/api.js";
import type { UploadResultItem } from "../lib/api.js";

interface UploadCenterPageProps {
  documents: DocumentRecord[];
  onRefresh: () => Promise<void>;
  onNavigate: (page: AppPage) => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadCenterPage({
  documents,
  onRefresh,
  onNavigate,
}: UploadCenterPageProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [docType, setDocType] = useState<Exclude<DocType, "link">>("cv");
  const [versionLabel, setVersionLabel] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [language, setLanguage] = useState<"" | Language>("");
  const [isMaster, setIsMaster] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const [attachEnabled, setAttachEnabled] = useState(false);
  const [tagsRaw, setTagsRaw] = useState("");

  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkNotes, setLinkNotes] = useState("");

  const [filterType, setFilterType] = useState<"all" | DocType>("all");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResults, setLastResults] = useState<UploadResultItem[] | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentDetail | null>(null);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  const handleFilesSelected = (list: FileList | null) => {
    if (!list) return;
    setSelectedFiles((prev) => [...prev, ...Array.from(list)].slice(0, 20));
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    handleFilesSelected(e.dataTransfer.files);
  };

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) return;
    setUploading(true);
    setError(null);
    setLastResults(null);
    try {
      const tags = tagsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.uploadFiles({
        files: selectedFiles,
        docType,
        versionLabel: versionLabel.trim() || undefined,
        targetRole: targetRole.trim() || undefined,
        language: language || undefined,
        isMaster: docType === "cv" ? isMaster : false,
        localOnlyProcessing: localOnly,
        attachEnabled: docType === "recommendation_letter" ? attachEnabled : false,
        relevanceTags: tags,
      });
      setLastResults(res.uploaded);
      setSelectedFiles([]);
      setVersionLabel("");
      setTargetRole("");
      setTagsRaw("");
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleAddLink = async (e: FormEvent) => {
    e.preventDefault();
    setUploading(true);
    setError(null);
    try {
      await api.addLink({
        title: linkTitle.trim(),
        externalUrl: linkUrl.trim(),
        language: language || "en",
        localOnlyProcessing: localOnly,
        relevanceTags: [],
        notes: linkNotes.trim() || undefined,
      });
      setLinkTitle("");
      setLinkUrl("");
      setLinkNotes("");
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save link");
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc: DocumentRecord) => {
    setBusyDocId(doc.id);
    try {
      const { url } = await api.getSignedDownloadUrl(doc.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Download failed");
    } finally {
      setBusyDocId(null);
    }
  };

  const handlePreview = async (doc: DocumentRecord) => {
    setBusyDocId(doc.id);
    try {
      const { document } = await api.getDocument(doc.id);
      setPreviewDoc(document);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Preview failed");
    } finally {
      setBusyDocId(null);
    }
  };

  const handleReparse = async (doc: DocumentRecord) => {
    setBusyDocId(doc.id);
    try {
      await api.reparseDocument(doc.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Reparse failed");
    } finally {
      setBusyDocId(null);
    }
  };

  const handleToggleLocalOnly = async (doc: DocumentRecord) => {
    setBusyDocId(doc.id);
    try {
      await api.updateDocument(doc.id, {
        localOnlyProcessing: !doc.localOnlyProcessing,
      });
      await onRefresh();
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDelete = async (doc: DocumentRecord) => {
    setBusyDocId(doc.id);
    try {
      await api.deleteDocument(doc.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Delete failed");
    } finally {
      setBusyDocId(null);
    }
  };

  const filteredDocs =
    filterType === "all"
      ? documents
      : documents.filter((d) => d.docType === filterType);

  const totalExtracted =
    lastResults?.reduce(
      (acc, r) =>
        acc +
        (r.ingestSummary
          ? r.ingestSummary.rolesAdded +
            r.ingestSummary.achievementsAdded +
            r.ingestSummary.skillsAdded +
            r.ingestSummary.educationAdded +
            r.ingestSummary.languagesAdded
          : 0),
      0,
    ) ?? 0;

  const totalConflicts =
    lastResults?.reduce(
      (acc, r) => acc + (r.ingestSummary?.conflictsRaised ?? 0),
      0,
    ) ?? 0;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">{t.upload.title}</h1>
        <p className="text-sm text-slate-600">{t.upload.subtitle}</p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center justify-between gap-2"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label={t.close}
            className="p-1 hover:bg-rose-100 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {lastResults && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>
                {t.upload.resultBannerTitle} ({lastResults.length})
              </span>
            </div>
            {totalConflicts > 0 && (
              <button
                type="button"
                onClick={() => onNavigate("kb")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>
                  {totalConflicts} {t.upload.conflictsFlagged} —{" "}
                  {t.upload.resolveConflictsNow}
                </span>
              </button>
            )}
          </div>
          {totalExtracted > 0 && (
            <p className="text-xs text-emerald-800">
              +{totalExtracted} {t.upload.factsExtracted}
            </p>
          )}
          {lastResults.some((r) => r.deduplicated) && (
            <p className="text-xs text-slate-700">{t.upload.deduplicated}</p>
          )}
          {lastResults
            .flatMap((r) => r.warnings)
            .map((w, i) => (
              <p key={i} className="text-xs text-amber-800">
                • {w}
              </p>
            ))}
        </div>
      )}

      {/* Bulk upload + External link grid */}
      <div className="grid lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleUpload}
          className="lg:col-span-2 rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4 shadow-2xs"
        >
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`rounded-xl border-2 border-dashed p-6 text-center transition cursor-pointer ${
              dragging
                ? "border-indigo-500 bg-indigo-50/70"
                : "border-slate-300 bg-slate-50/70 hover:border-indigo-400"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md,.markdown,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files)}
            />
            <UploadCloud
              className="w-9 h-9 text-indigo-600 mx-auto mb-2"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-slate-800">
              {t.upload.dropTitle}
            </p>
            <p className="text-xs text-slate-500 mt-1">{t.upload.dropHint}</p>
          </div>

          {selectedFiles.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-600">
                {t.upload.selectedFiles} ({selectedFiles.length})
              </p>
              <ul className="space-y-1">
                {selectedFiles.map((file, idx) => (
                  <li
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs"
                  >
                    <span className="truncate font-medium text-slate-800">
                      <Bdi>{file.name}</Bdi>{" "}
                      <span className="text-slate-400">
                        ({formatBytes(file.size)})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={t.delete}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.upload.docType}</span>
              <select
                value={docType}
                onChange={(e) =>
                  setDocType(e.target.value as Exclude<DocType, "link">)
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="cv">{t.upload.types.cv}</option>
                <option value="cover_letter">{t.upload.types.cover_letter}</option>
                <option value="recommendation_letter">
                  {t.upload.types.recommendation_letter}
                </option>
                <option value="certificate">{t.upload.types.certificate}</option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.upload.language}</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as "" | Language)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">{t.upload.langAuto}</option>
                <option value="he">{t.upload.langHe}</option>
                <option value="en">{t.upload.langEn}</option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.upload.versionLabel}</span>
              <input
                type="text"
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                placeholder="v2-fullstack"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-slate-700">
              <span>{t.upload.targetRole}</span>
              <input
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-medium text-slate-700">
            <span>{t.upload.relevanceTags}</span>
            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="backend, leadership, fintech"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </label>

          <div className="space-y-2 pt-1">
            {docType === "cv" && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isMaster}
                  onChange={(e) => setIsMaster(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>{t.upload.isMaster}</span>
              </label>
            )}

            {docType === "recommendation_letter" && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachEnabled}
                  onChange={(e) => setAttachEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>{t.upload.attachEnabled}</span>
              </label>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={localOnly}
                onChange={(e) => setLocalOnly(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span className="inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                {t.upload.localOnly}
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <p className="text-[11px] text-slate-500">{t.upload.privacyNotice}</p>
            <button
              type="submit"
              disabled={uploading || selectedFiles.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" aria-hidden="true" />
              <span>{uploading ? t.upload.uploading : t.upload.uploadBtn}</span>
            </button>
          </div>
        </form>

        {/* Add external link card */}
        <form
          onSubmit={handleAddLink}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3.5 shadow-2xs h-fit"
        >
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-indigo-600" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">
              {t.upload.addLinkTitle}
            </h2>
          </div>

          <label className="block space-y-1 text-xs font-medium text-slate-700">
            <span>{t.upload.linkTitleLabel}</span>
            <input
              type="text"
              required
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
              placeholder="GitHub Profile"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </label>

          <label className="block space-y-1 text-xs font-medium text-slate-700">
            <span>{t.upload.linkUrlLabel}</span>
            <input
              type="url"
              required
              dir="ltr"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://github.com/you"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </label>

          <label className="block space-y-1 text-xs font-medium text-slate-700">
            <span>{t.upload.linkNotesLabel}</span>
            <textarea
              rows={2}
              value={linkNotes}
              onChange={(e) => setLinkNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </label>

          <button
            type="submit"
            disabled={uploading || !linkTitle.trim() || !linkUrl.trim()}
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-900 hover:text-white hover:border-slate-900 disabled:opacity-50 transition cursor-pointer"
          >
            {t.upload.addLinkBtn}
          </button>
        </form>
      </div>

      {/* Document inventory */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              "all",
              "cv",
              "cover_letter",
              "recommendation_letter",
              "certificate",
              "link",
            ] as const
          ).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilterType(tab)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                filterType === tab
                  ? "bg-slate-900 text-white"
                  : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {tab === "all" ? t.upload.allFilter : t.upload.types[tab]}
            </button>
          ))}
        </div>

        {filteredDocs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
            <FileText
              className="w-8 h-8 text-slate-400 mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-slate-700">
              {t.upload.emptyTitle}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {t.upload.emptyDesc}
            </p>
          </div>
        ) : (
          <div className="grid gap-3">
            {filteredDocs.map((doc) => (
              <article
                key={doc.id}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 truncate">
                      <Bdi>{doc.title}</Bdi>
                    </h3>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      {t.upload.types[doc.docType]}
                    </span>
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 uppercase">
                      {doc.language}
                    </span>
                    {doc.isMaster && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <Star className="w-3 h-3 fill-current" />
                        {t.upload.masterBadge}
                      </span>
                    )}
                    {doc.localOnlyProcessing && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-white">
                        <Lock className="w-3 h-3" />
                        {t.upload.localOnlyBadge}
                      </span>
                    )}
                    {doc.attachEnabled && (
                      <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                        {t.upload.attachBadge}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    {doc.originalFilename && (
                      <span>
                        <Bdi>{doc.originalFilename}</Bdi> ({formatBytes(doc.sizeBytes)})
                      </span>
                    )}
                    {doc.externalUrl && (
                      <a
                        href={doc.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
                      >
                        <Bdi dir="ltr">{doc.externalUrl}</Bdi>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {doc.versionLabel && (
                      <span className="font-mono text-slate-600">
                        <Bdi>{doc.versionLabel}</Bdi>
                      </span>
                    )}
                    <span>
                      {t.upload.status[doc.parseStatus]}
                    </span>
                    {doc.factsCount > 0 && (
                      <span className="text-emerald-700 font-medium">
                        {doc.factsCount} {t.cvLibrary.factsLinked}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyDocId === doc.id}
                    onClick={() => handleToggleLocalOnly(doc)}
                    title={t.upload.localOnly}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                      doc.localOnlyProcessing
                        ? "border-slate-800 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </button>
                  {doc.extractedTextLength > 0 && (
                    <button
                      type="button"
                      disabled={busyDocId === doc.id}
                      onClick={() => handlePreview(doc)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{t.upload.viewText}</span>
                    </button>
                  )}
                  {doc.storageMode !== "external_link" && (
                    <>
                      <button
                        type="button"
                        disabled={busyDocId === doc.id}
                        onClick={() => handleReparse(doc)}
                        title={t.upload.reparse}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyDocId === doc.id}
                        onClick={() => handleDownload(doc)}
                        title={t.upload.downloadOriginal}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busyDocId === doc.id}
                    onClick={() => handleDelete(doc)}
                    title={t.delete}
                    className="inline-flex items-center rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Extracted text preview modal */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[82vh] flex flex-col shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 className="font-bold text-slate-900 truncate">
                <Bdi>{previewDoc.title}</Bdi>
              </h3>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label={t.close}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre
              dir={previewDoc.language === "he" ? "rtl" : "ltr"}
              className="p-5 text-xs sm:text-sm text-slate-800 whitespace-pre-wrap overflow-y-auto font-sans leading-relaxed"
            >
              {previewDoc.extractedText || "—"}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
