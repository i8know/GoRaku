import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteDictionaryCascade,
  listDictionaries,
  setDictionaryEnabled,
  updateDictionaryPriorities,
  type DictionaryRecord,
} from "../lib/lexiconDb";
import { sanitizeHttpUrl } from "../lib/archiveLimits";
import { getActiveStorageUserId } from "../lib/userStorageScope";
import { platform } from "../platform";
import { Icon } from "../ui";
import type {
  YomitanImportStage,
  YomitanWorkerRequest,
  YomitanWorkerResponse,
} from "../workers/yomitanImport.worker";

function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "accent" | "sage" | "neutral";
}) {
  const styles: Record<string, React.CSSProperties> = {
    accent: {
      background: "var(--mizu-soft)",
      color: "var(--ai-teks)",
    },
    sage: {
      background: "color-mix(in srgb, var(--ok) 16%, transparent)",
      color: "var(--ok)",
    },
    neutral: {
      background: "var(--tsuki)",
      color: "var(--teks-redup)",
      border: "1px solid var(--garis)",
    },
  };
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium"
      style={styles[tone]}
    >
      {children}
    </span>
  );
}

function Btn({
  children,
  variant = "primary",
  size = "md",
  icon,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "danger";
  size?: "sm" | "md";
  icon?: React.ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const sizeClass =
    size === "sm"
      ? "px-3 py-1.5 min-h-[36px] max-sm:min-h-[44px] text-[12px]"
      : "px-4 py-2 min-h-[40px] max-sm:min-h-[44px] text-[13px]";
  const variantStyles: Record<string, React.CSSProperties> = {
    primary: {
      background: "var(--kon)",
      color: "#FFFFFF",
      borderColor: "transparent",
    },
    secondary: {
      background: "var(--tsuki)",
      color: "var(--tinta)",
      borderColor: "var(--garis-kontrol)",
    },
    danger: {
      background: "color-mix(in srgb, var(--shu) 14%, transparent)",
      color: "var(--shu-teks)",
      borderColor: "color-mix(in srgb, var(--shu) 42%, transparent)",
    },
  };
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-xl border font-medium transition-opacity disabled:opacity-45 cursor-pointer ${sizeClass}`}
      style={variantStyles[variant]}
    >
      {icon}
      {children}
    </button>
  );
}

interface DictionaryManagerModalProps {
  open: boolean;
  onClose: () => void;
  onDictionariesChanged?: (dicts: DictionaryRecord[]) => void;
}

const STAGE_LABELS: Record<YomitanImportStage, string> = {
  membuka_zip: "Membuka ZIP & Validasi",
  membaca_tag: "Mengimpor Tag Kamus",
  menyimpan_istilah: "Menyimpan Entri Kamus",
  menyimpan_meta: "Menyimpan Metadata Frekuensi/Pitch",
  membersihkan: "Membersihkan Data Sementara",
};

export default function DictionaryManagerModal({
  open,
  onClose,
  onDictionariesChanged,
}: DictionaryManagerModalProps) {
  const [dictionaries, setDictionaries] = useState<DictionaryRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // State impor
  const [importing, setImporting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [progress, setProgress] = useState<{
    stage: YomitanImportStage;
    percent: number;
    currentFile: string;
    processedFiles: number;
    totalFiles: number;
    importedTerms: number;
    message: string;
  } | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [expandedAttrId, setExpandedAttrId] = useState<number | null>(null);

  const workerRef = useRef<Worker | null>(null);

  const refreshDictionaries = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await listDictionaries();
      setDictionaries(list);
      onDictionariesChanged?.(list);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memuat daftar kamus.",
      );
    } finally {
      setLoadingList(false);
    }
  }, [onDictionariesChanged]);

  useEffect(() => {
    if (!open || importing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, importing, onClose]);

  useEffect(() => {
    if (open) {
      void refreshDictionaries();
    }
  }, [open, refreshDictionaries]);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  const startImportFile = async (file: File) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setImporting(true);
    setCancelling(false);
    setProgress({
      stage: "membuka_zip",
      percent: 1,
      currentFile: file.name,
      processedFiles: 0,
      totalFiles: 1,
      importedTerms: 0,
      message: `Membaca berkas ${file.name}...`,
    });

    try {
      const buffer = await file.arrayBuffer();
      const worker = new Worker(
        new URL("../workers/yomitanImport.worker.ts", import.meta.url),
        { type: "module" },
      );
      workerRef.current = worker;

      worker.onmessage = (event: MessageEvent<YomitanWorkerResponse>) => {
        const msg = event.data;
        if (!msg) return;

        if (msg.type === "progress") {
          setProgress({
            stage: msg.stage,
            percent: msg.percent,
            currentFile: msg.currentFile,
            processedFiles: msg.processedFiles,
            totalFiles: msg.totalFiles,
            importedTerms: msg.importedTerms,
            message: msg.message,
          });
          return;
        }

        if (msg.type === "complete") {
          worker.terminate();
          workerRef.current = null;
          setImporting(false);
          setCancelling(false);
          setProgress(null);
          setSuccessMsg(
            `Berhasil mengimpor kamus "${msg.dictionary.title}" (${msg.dictionary.termCount.toLocaleString("id-ID")} entri istilah).`,
          );
          void refreshDictionaries();
          return;
        }

        if (msg.type === "cancelled") {
          worker.terminate();
          workerRef.current = null;
          setImporting(false);
          setCancelling(false);
          setProgress(null);
          setErrorMsg(msg.message);
          void refreshDictionaries();
          return;
        }

        if (msg.type === "error") {
          worker.terminate();
          workerRef.current = null;
          setImporting(false);
          setCancelling(false);
          setProgress(null);
          setErrorMsg(msg.message);
          void refreshDictionaries();
        }
      };

      worker.onerror = (err) => {
        worker.terminate();
        workerRef.current = null;
        setImporting(false);
        setCancelling(false);
        setProgress(null);
        setErrorMsg(
          err.message || "Terjadi kesalahan pada Web Worker impor kamus.",
        );
      };

      const req: YomitanWorkerRequest = {
        type: "import-yomitan",
        buffer,
        fileName: file.name,
        replaceExisting,
        userId: getActiveStorageUserId(),
      };
      worker.postMessage(req, [buffer]);
    } catch (err) {
      setImporting(false);
      setCancelling(false);
      setProgress(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal membaca berkas ZIP kamus.",
      );
    }
  };

  const handlePickDictionaryZip = async () => {
    const files = await platform.files.pickFiles({
      accept: ".zip,application/zip",
      multiple: false,
    });
    const file = files[0];
    if (!file) return;
    void startImportFile(file);
  };

  const handleCancelImport = () => {
    if (!workerRef.current || !importing) return;
    setCancelling(true);
    const req: YomitanWorkerRequest = { type: "cancel" };
    workerRef.current.postMessage(req);
  };

  const handleToggleEnabled = async (dict: DictionaryRecord) => {
    if (dict.id == null) return;
    await setDictionaryEnabled(dict.id, !dict.enabled);
    await refreshDictionaries();
  };

  const handleMovePriority = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= dictionaries.length) return;
    const reordered = [...dictionaries];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    const ids = reordered
      .map((d) => d.id)
      .filter((id): id is number => typeof id === "number");
    await updateDictionaryPriorities(ids);
    await refreshDictionaries();
  };

  const handleDeleteDictionary = async (dict: DictionaryRecord) => {
    if (dict.id == null || deletingId != null) return;
    setDeletingId(dict.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteDictionaryCascade(dict.id);
      setSuccessMsg(`Kamus "${dict.title}" berhasil dihapus.`);
      await refreshDictionaries();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal menghapus kamus.",
      );
    } finally {
      setDeletingId(null);
    }
  };

  if (!open) return null;

  return (
    <div
      className="dict-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(10, 18, 31, 0.62)", backdropFilter: "blur(4px)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !importing) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dict-modal-title"
        className="dict-modal-dialog w-full max-w-3xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
        style={{
          background: "var(--panel)",
          borderColor: "var(--garis)",
          color: "var(--tinta)",
        }}
      >
        {/* Header */}
        <div
          className="px-6 py-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: "var(--garis)", background: "var(--tsuki)" }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: "var(--mizu-soft)",
                color: "var(--ai-teks)",
              }}
            >
              <Icon name="book" size={18} />
            </div>
            <div className="min-w-0">
              <h2 id="dict-modal-title" className="text-[17px] font-semibold leading-tight" style={{ fontFamily: "var(--font-serif)" }}>
                Kelola Kamus Yomitan
              </h2>
              <p className="text-[12px]" style={{ color: "var(--teks-redup)" }}>
                Impor kamus ZIP berformat Yomitan (JMdict / Jitendex) untuk fitur
                pembaca novel &amp; sentence mining
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={importing ? undefined : onClose}
            disabled={importing}
            className="min-w-[36px] min-h-[36px] max-sm:min-w-[44px] max-sm:min-h-[44px] rounded-lg flex items-center justify-center transition-colors hover:bg-[var(--mizu-soft)] disabled:opacity-40 cursor-pointer shrink-0"
            style={{ color: "var(--teks-redup)" }}
            title="Tutup (Esc)"
            aria-label="Tutup dialog kamus"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Petunjuk Unduh & Lisensi */}
          <div
            className="rounded-xl p-4 border text-[12.5px] leading-relaxed"
            style={{
              background: "var(--tsuki)",
              borderColor: "var(--garis)",
              color: "var(--teks-redup)",
            }}
          >
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="font-semibold text-[13px]" style={{ color: "var(--tinta)" }}>
                Petunjuk Unduh Kamus (Format Yomitan v3)
              </div>
              <Badge tone="accent">100% Lokal di Browser</Badge>
            </div>
            <p className="mt-1.5">
              Aplikasi ini tidak membundel data kamus secara bawaan. Unduh arsip{" "}
              <code
                className="px-1.5 py-0.5 rounded border text-[11.5px]"
                style={{
                  background: "var(--panel)",
                  borderColor: "var(--garis)",
                  color: "var(--tinta)",
                }}
              >
                .zip
              </code>{" "}
              kamus berformat Yomitan (jangan diekstrak), lalu unggah di bawah ini:
            </p>
            <ul className="mt-2 space-y-1 list-disc list-inside text-[12px]">
              <li>
                <strong style={{ color: "var(--tinta)" }}>JMdict (Bahasa Inggris / Indonesia)</strong>:{" "}
                <a
                  href="https://yomitan.wiki/dictionaries/"
                  target="_blank"
                  rel="noreferrer"
                  className="underline font-medium"
                  style={{ color: "var(--ai-teks)" }}
                >
                  yomitan.wiki/dictionaries
                </a>{" "}
                (pilih <code>JMdict_english.zip</code>)
              </li>
              <li>
                <strong style={{ color: "var(--tinta)" }}>Jitendex (JMdict yang diperkaya contoh)</strong>:{" "}
                <a
                  href="https://jitendex.org"
                  target="_blank"
                  rel="noreferrer"
                  className="underline font-medium"
                  style={{ color: "var(--ai-teks)" }}
                >
                  jitendex.org
                </a>
              </li>
            </ul>
            <p className="mt-2 text-[11px]" style={{ color: "var(--teks-redup)" }}>
              Lisensi data: Kamus berbasis JMdict merupakan hak cipta{" "}
              <strong>
                Electronic Dictionary Research and Development Group (EDRDG)
              </strong>{" "}
              dan didistribusikan di bawah lisensi{" "}
              <a
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                CC BY-SA 4.0
              </a>
              .
            </p>
          </div>

          {/* Area Impor ZIP */}
          <div
            className="rounded-xl p-5 border border-dashed"
            style={{
              background: "var(--panel)",
              borderColor: "var(--garis)",
            }}
          >
            {!importing ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-[14px] font-medium">
                    Tambah Kamus Baru (.zip)
                  </div>
                  <div className="text-[12px] mt-0.5" style={{ color: "var(--tinta-2)" }}>
                    Mendukung berkas <code>index.json</code>,{" "}
                    <code>term_bank_N.json</code>, <code>tag_bank_N.json</code>,
                    dan <code>term_meta_bank_N.json</code>.
                  </div>
                  <label className="inline-flex items-center gap-2 mt-2.5 text-[12px] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={replaceExisting}
                      onChange={(e) => setReplaceExisting(e.target.checked)}
                      className="rounded"
                    />
                    <span style={{ color: "var(--tinta-2)" }}>
                      Timpa jika kamus dengan nama yang sama sudah ada
                    </span>
                  </label>
                </div>

                <Btn
                  variant="primary"
                  icon={<Icon name="upload" size={15} />}
                  onClick={() => void handlePickDictionaryZip()}
                >
                  Pilih ZIP Kamus
                </Btn>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-semibold">
                      {progress
                        ? STAGE_LABELS[progress.stage]
                        : "Memproses Kamus..."}
                    </div>
                    <div
                      className="text-[12px] mt-0.5"
                      style={{ color: "var(--tinta-2)" }}
                    >
                      {progress?.message}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-[15px] font-semibold">
                      {progress?.percent ?? 0}%
                    </div>
                    {progress && progress.totalFiles > 0 && (
                      <div
                        className="text-[11px] font-mono"
                        style={{ color: "var(--tinta-2)" }}
                      >
                        Berkas {progress.processedFiles}/{progress.totalFiles}
                      </div>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                <div
                  className="w-full h-2.5 rounded-full overflow-hidden"
                  role="progressbar"
                  aria-label="Progres impor kamus Yomitan"
                  aria-valuenow={progress?.percent ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  style={{ background: "var(--garis)" }}
                >
                  <div
                    className="h-full transition-all duration-200 rounded-full"
                    style={{
                      width: `${Math.max(2, progress?.percent ?? 2)}%`,
                      background: "var(--ai)",
                    }}
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div
                    className="text-[12px] font-mono"
                    style={{ color: "var(--tinta-2)" }}
                  >
                    Entri tersimpan:{" "}
                    <strong>
                      {(progress?.importedTerms ?? 0).toLocaleString("id-ID")}
                    </strong>
                    {progress?.currentFile ? ` • ${progress.currentFile}` : ""}
                  </div>

                  <Btn
                    variant="danger"
                    size="sm"
                    disabled={cancelling}
                    onClick={handleCancelImport}
                  >
                    {cancelling ? "Membatalkan..." : "Batal"}
                  </Btn>
                </div>
              </div>
            )}
          </div>

          {/* Pesan Error / Sukses */}
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl px-4 py-3 border text-[13px] flex items-start justify-between gap-3"
              style={{
                background: "color-mix(in srgb, var(--shu) 12%, transparent)",
                borderColor: "color-mix(in srgb, var(--shu) 38%, transparent)",
                color: "var(--shu-teks)",
              }}
            >
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-xs underline shrink-0 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl px-4 py-3 border text-[13px] flex items-start justify-between gap-3"
              style={{
                background: "color-mix(in srgb, var(--ok) 14%, transparent)",
                borderColor: "color-mix(in srgb, var(--ok) 38%, transparent)",
                color: "var(--ok)",
              }}
            >
              <span>{successMsg}</span>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                className="text-xs underline shrink-0 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {/* Daftar Kamus Terpasang */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="text-[14px] font-semibold">
                Daftar Kamus Terpasang ({dictionaries.length})
              </div>
              <span className="text-[11.5px]" style={{ color: "var(--tinta-2)" }}>
                Urutan atas memiliki prioritas pencarian lebih tinggi
              </span>
            </div>

            {loadingList ? (
              <div
                className="rounded-xl p-8 text-center text-[13px]"
                style={{
                  background: "var(--tsuki)",
                  color: "var(--tinta-2)",
                }}
              >
                Memuat daftar kamus...
              </div>
            ) : dictionaries.length === 0 ? (
              <div
                className="rounded-xl p-8 border text-center"
                style={{
                  background: "var(--tsuki)",
                  borderColor: "var(--garis)",
                }}
              >
                <div className="text-[14px] font-medium">
                  Belum ada kamus yang diimpor
                </div>
                <p
                  className="text-[12.5px] mt-1 max-w-md mx-auto"
                  style={{ color: "var(--tinta-2)" }}
                >
                  Unggah arsip ZIP kamus Yomitan (seperti{" "}
                  <code>JMdict_english.zip</code>) agar Anda dapat mengeklik kata
                  saat membaca novel.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {dictionaries.map((dict, idx) => {
                  const isDeleting = deletingId === dict.id;
                  const showAttr = expandedAttrId === dict.id;

                  return (
                    <div
                      key={dict.id ?? dict.title}
                      className="rounded-xl p-4 border transition-all"
                      style={{
                        background: dict.enabled
                          ? "var(--tsuki)"
                          : "var(--panel)",
                        borderColor: "var(--garis)",
                        opacity: dict.enabled ? 1 : 0.72,
                      }}
                    >
                      <div className="flex items-start justify-between gap-4 flex-wrap">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {/* Toggle Aktif / Nonaktif */}
                          <input
                            type="checkbox"
                            checked={dict.enabled}
                            onChange={() => void handleToggleEnabled(dict)}
                            disabled={importing || isDeleting}
                            aria-label={`${dict.enabled ? "Nonaktifkan" : "Aktifkan"} kamus ${dict.title}`}
                            className="mt-1 w-4 h-4 rounded accent-[var(--ai)] cursor-pointer"
                            title={
                              dict.enabled ? "Nonaktifkan kamus" : "Aktifkan kamus"
                            }
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className="font-mono text-[11px] px-2 py-0.5 rounded font-semibold"
                                style={{
                                  background: "var(--panel)",
                                  color: "var(--tinta-2)",
                                }}
                              >
                                #{idx + 1}
                              </span>
                              <h3 className="text-[15px] font-semibold truncate">
                                {dict.title}
                              </h3>
                              <Badge tone={dict.enabled ? "sage" : "neutral"}>
                                {dict.enabled ? "Aktif" : "Nonaktif"}
                              </Badge>
                              <Badge tone="neutral">v{dict.format}</Badge>
                            </div>

                            <div
                              className="text-[12px] mt-1 flex items-center gap-3 flex-wrap"
                              style={{ color: "var(--tinta-2)" }}
                            >
                              <span>Revisi: {dict.revision}</span>
                              <span>•</span>
                              <span>
                                <strong>
                                  {dict.termCount.toLocaleString("id-ID")}
                                </strong>{" "}
                                istilah
                              </span>
                              {dict.tagCount ? (
                                <>
                                  <span>•</span>
                                  <span>
                                    {dict.tagCount.toLocaleString("id-ID")} tag
                                  </span>
                                </>
                              ) : null}
                              {dict.metaCount ? (
                                <>
                                  <span>•</span>
                                  <span>
                                    {dict.metaCount.toLocaleString("id-ID")} meta
                                  </span>
                                </>
                              ) : null}
                            </div>

                            {dict.description && (
                              <p
                                className="text-[12px] mt-1.5 line-clamp-2"
                                style={{ color: "var(--tinta-2)" }}
                              >
                                {dict.description}
                              </p>
                            )}

                            {/* Tombol tampilkan atribusi */}
                            <div className="mt-2 flex items-center gap-3 text-[11.5px]">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAttrId(
                                    showAttr ? null : (dict.id ?? null),
                                  )
                                }
                                className="underline font-medium cursor-pointer"
                                style={{ color: "var(--ai-teks)" }}
                              >
                                {showAttr
                                  ? "Sembunyikan Atribusi & Metadata"
                                  : "Lihat Atribusi & Lisensi"}
                              </button>
                              {(() => {
                                const safeUrl = sanitizeHttpUrl(dict.url);
                                return safeUrl ? (
                                  <a
                                    href={safeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="underline"
                                    style={{ color: "var(--tinta-2)" }}
                                  >
                                    Situs Sumber
                                  </a>
                                ) : null;
                              })()}
                            </div>

                            {showAttr && (
                              <div
                                className="mt-2.5 p-3 rounded-lg border text-[11.5px] whitespace-pre-wrap leading-relaxed"
                                style={{
                                  background: "var(--panel)",
                                  borderColor: "var(--garis)",
                                  color: "var(--tinta-2)",
                                }}
                              >
                                {dict.author && (
                                  <div className="mb-1">
                                    <strong>Pembuat:</strong> {dict.author}
                                  </div>
                                )}
                                <div>
                                  <strong>Atribusi Lisensi:</strong>{" "}
                                  {dict.attribution ||
                                    "Data kamus diimpor pengguna. Jika berbasis JMdict/EDRDG, berlisensi di bawah CC BY-SA 4.0."}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Kontrol Prioritas & Hapus */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleMovePriority(idx, -1)}
                            disabled={idx === 0 || importing || isDeleting}
                            aria-label={`Naikkan prioritas ${dict.title}`}
                            className="min-w-[36px] min-h-[36px] max-sm:min-w-[44px] max-sm:min-h-[44px] rounded-lg border text-[13px] font-medium disabled:opacity-35 cursor-pointer"
                            style={{
                              borderColor: "var(--garis-kontrol)",
                              background: "var(--panel)",
                              color: "var(--tinta)",
                            }}
                            title="Naikkan prioritas"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMovePriority(idx, 1)}
                            disabled={
                              idx === dictionaries.length - 1 ||
                              importing ||
                              isDeleting
                            }
                            aria-label={`Turunkan prioritas ${dict.title}`}
                            className="min-w-[36px] min-h-[36px] max-sm:min-w-[44px] max-sm:min-h-[44px] rounded-lg border text-[13px] font-medium disabled:opacity-35 cursor-pointer"
                            style={{
                              borderColor: "var(--garis-kontrol)",
                              background: "var(--panel)",
                              color: "var(--tinta)",
                            }}
                            title="Turunkan prioritas"
                          >
                            ↓
                          </button>
                          <Btn
                            variant="danger"
                            size="sm"
                            disabled={importing || isDeleting}
                            onClick={() => void handleDeleteDictionary(dict)}
                          >
                            {isDeleting ? "Menghapus..." : "Hapus"}
                          </Btn>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="px-6 py-3.5 border-t flex items-center justify-between"
          style={{ borderColor: "var(--garis)", background: "var(--tsuki)" }}
        >
          <span className="text-[12px]" style={{ color: "var(--tinta-2)" }}>
            Total kamus aktif:{" "}
            <strong>{dictionaries.filter((d) => d.enabled).length}</strong> dari{" "}
            {dictionaries.length}
          </span>
          <Btn variant="secondary" disabled={importing} onClick={onClose}>
            Selesai
          </Btn>
        </div>
      </div>
    </div>
  );
}
