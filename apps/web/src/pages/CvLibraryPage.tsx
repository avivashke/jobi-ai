import { useState } from "react";
import type { DocumentDetail, DocumentDiffResponse, DocumentRecord } from "@jobi/shared";
import { Download, FileDiff, Lock, RefreshCw, Star, X } from "lucide-react";
import { Bdi } from "../components/Bdi.js";
import { useI18n } from "../i18n/I18nContext.js";
import { ApiClientError, api } from "../lib/api.js";

interface CvLibraryPageProps {
  documents: DocumentRecord[];
  onRefresh: () => Promise<void>;
}

export function CvLibraryPage({ documents, onRefresh }: CvLibraryPageProps) {
  const { t } = useI18n();
  const cvs = documents.filter((d) => d.docType === "cv");

  const [docA, setDocA] = useState<string>(cvs[0]?.id ?? "");
  const [docB, setDocB] = useState<string>(cvs[1]?.id ?? "");
  const [diff, setDiff] = useState<DocumentDiffResponse | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingDoc, setEditingDoc] = useState<DocumentDetail | null>(null);
  const [overrideText, setOverrideText] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedA = docA || cvs[0]?.id || "";
  const selectedB = docB || cvs[1]?.id || "";

  const handleSetMaster = async (id: string) => {
    setBusy(true);
    try {
      await api.updateDocument(id, { isMaster: true });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (id: string) => {
    const { url } = await api.getSignedDownloadUrl(id);
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleCompare = async () => {
    if (!selectedA || !selectedB) return;
    setLoadingDiff(true);
    setError(null);
    try {
      const res = await api.diffDocuments(selectedA, selectedB);
      setDiff(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to compute diff");
    } finally {
      setLoadingDiff(false);
    }
  };

  const openEditor = async (id: string) => {
    setBusy(true);
    try {
      const { document } = await api.getDocument(id);
      setEditingDoc(document);
      setOverrideText(document.extractedText ?? "");
    } finally {
      setBusy(false);
    }
  };

  const saveOverrideAndReparse = async () => {
    if (!editingDoc) return;
    setBusy(true);
    try {
      await api.reparseDocument(editingDoc.id, overrideText);
      setEditingDoc(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Reparse failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">{t.cvLibrary.title}</h1>
        <p className="text-sm text-slate-600">{t.cvLibrary.subtitle}</p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {cvs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
          <FileDiff className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-700">{t.cvLibrary.emptyTitle}</p>
          <p className="text-xs text-slate-500">{t.cvLibrary.emptyDesc}</p>
        </div>
      ) : (
        <>
          {/* CV cards */}
          <div className="grid md:grid-cols-2 gap-4">
            {cvs.map((cv) => (
              <article
                key={cv.id}
                className={`rounded-2xl border bg-white p-5 space-y-3 shadow-2xs ${
                  cv.isMaster ? "border-emerald-300 ring-1 ring-emerald-200/70" : "border-slate-200/80"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-slate-900 truncate">
                        <Bdi>{cv.title}</Bdi>
                      </h2>
                      {cv.isMaster && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                          <Star className="w-3 h-3 fill-current" />
                          {t.upload.masterBadge}
                        </span>
                      )}
                      {cv.localOnlyProcessing && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-white">
                          <Lock className="w-3 h-3" />
                          {t.upload.localOnlyBadge}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                      {cv.versionLabel && (
                        <span className="font-mono bg-slate-100 px-2 py-0.5 rounded">
                          <Bdi>{cv.versionLabel}</Bdi>
                        </span>
                      )}
                      {cv.targetRole && (
                        <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded">
                          <Bdi>{cv.targetRole}</Bdi>
                        </span>
                      )}
                      <span className="uppercase">{cv.language}</span>
                      <span>
                        {cv.factsCount} {t.cvLibrary.factsLinked}
                      </span>
                    </div>
                  </div>
                </div>

                {cv.extractedTextPreview && (
                  <p
                    dir={cv.language === "he" ? "rtl" : "ltr"}
                    className="text-xs text-slate-600 line-clamp-3 bg-slate-50 rounded-xl p-3 border border-slate-100"
                  >
                    {cv.extractedTextPreview}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {!cv.isMaster && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSetMaster(cv.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>{t.cvLibrary.setMaster}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEditor(cv.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t.cvLibrary.editExtracted}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload(cv.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.upload.downloadOriginal}</span>
                  </button>
                </div>
              </article>
            ))}
          </div>

          {/* Diff Comparator */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4 shadow-2xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <FileDiff className="w-5 h-5 text-indigo-600" aria-hidden="true" />
                <h2 className="text-lg font-bold text-slate-900">
                  {t.cvLibrary.diffTitle}
                </h2>
              </div>
              <p className="text-xs text-slate-600">{t.cvLibrary.diffDesc}</p>
            </div>

            {cvs.length < 2 ? (
              <p className="text-sm text-slate-500 py-4">{t.cvLibrary.needTwoCvs}</p>
            ) : (
              <>
                <div className="grid sm:grid-cols-3 gap-3 items-end">
                  <label className="space-y-1 text-xs font-medium text-slate-700">
                    <span>{t.cvLibrary.selectDocA}</span>
                    <select
                      value={selectedA}
                      onChange={(e) => setDocA(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {cvs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title} {c.versionLabel ? `(${c.versionLabel})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1 text-xs font-medium text-slate-700">
                    <span>{t.cvLibrary.selectDocB}</span>
                    <select
                      value={selectedB}
                      onChange={(e) => setDocB(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {cvs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title} {c.versionLabel ? `(${c.versionLabel})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    disabled={loadingDiff || !selectedA || !selectedB}
                    onClick={handleCompare}
                    className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition cursor-pointer"
                  >
                    {loadingDiff ? t.loading : t.cvLibrary.compareBtn}
                  </button>
                </div>

                {diff && (
                  <div className="space-y-3 pt-2">
                    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                      <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5">
                        +{diff.summary.added} {t.cvLibrary.added}
                      </span>
                      <span className="rounded-full bg-rose-100 text-rose-800 px-2.5 py-0.5">
                        -{diff.summary.removed} {t.cvLibrary.removed}
                      </span>
                      <span className="rounded-full bg-slate-100 text-slate-700 px-2.5 py-0.5">
                        {diff.summary.unchanged} {t.cvLibrary.unchanged}
                      </span>
                    </div>

                    <div
                      dir={diff.docB.language === "he" ? "rtl" : "ltr"}
                      className="rounded-xl border border-slate-200 overflow-hidden text-xs font-mono divide-y divide-slate-100 max-h-[460px] overflow-y-auto"
                    >
                      {diff.lines.map((line, i) => (
                        <div
                          key={i}
                          className={`px-3 py-1.5 flex items-start gap-3 ${
                            line.type === "add"
                              ? "bg-emerald-50 text-emerald-950"
                              : line.type === "remove"
                                ? "bg-rose-50 text-rose-950 line-through decoration-rose-400/70"
                                : "bg-white text-slate-700"
                          }`}
                        >
                          <span className="w-4 shrink-0 font-bold select-none opacity-60">
                            {line.type === "add" ? "+" : line.type === "remove" ? "-" : " "}
                          </span>
                          <span className="whitespace-pre-wrap break-words flex-1">
                            {line.text || " "}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </>
      )}

      {/* Edit extracted text & reparse modal */}
      {editingDoc && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900">
                  {t.cvLibrary.editExtracted}: <Bdi>{editingDoc.title}</Bdi>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t.cvLibrary.editExtractedHint}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                aria-label={t.close}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={14}
              dir={editingDoc.language === "he" ? "rtl" : "ltr"}
              value={overrideText}
              onChange={(e) => setOverrideText(e.target.value)}
              className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 font-sans"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={saveOverrideAndReparse}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {busy ? t.saving : t.upload.reparse}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
