import React, { useEffect, useState } from "react";
import { platform } from "../platform";
import {
  lookup,
  type LookupResultItem,
} from "../lib/dictionaryLookup";
import type { OcrCacheRecord } from "../lib/lexiconDb";
import type {
  NaturalPixelBox,
  OcrPreprocessOptions,
} from "../lib/mangaCoordinates";
import type {
  OcrLanguage,
  OcrModelVariant,
  OcrProgressInfo,
} from "../lib/ocr/ocrProvider";
import { splitBubbleIntoSentences } from "../lib/ocr/ocrProvider";
import {
  extractSentenceAround,
  type ExtractedSentence,
} from "../lib/sentenceExtractor";
import { speakJapanese } from "../lib/tts";
import { Icon } from "../ui";
import ReaderPopup from "./ReaderPopup";

export interface MangaOcrPanelProps {
  bookTitle: string;
  bookVolume?: string;
  pageIndex: number;
  pageFileName?: string;
  bbox: NaturalPixelBox | null;
  rawCropBlob: Blob | null;
  preprocessedBlob: Blob | null;
  ocrRunning: boolean;
  ocrProgress: OcrProgressInfo | null;
  ocrError: string | null;
  lang: OcrLanguage;
  modelVariant: OcrModelVariant;
  preprocessOpts: OcrPreprocessOptions;
  editedText: string;
  confirmedText: string;
  confidence?: number;
  elapsedMs?: number;
  cachedBubbles: OcrCacheRecord[];
  activeCacheId?: number;
  activeDictCount: number;
  onChangeEditedText: (text: string) => void;
  onConfirmText: (text: string) => void;
  onReOcr: (
    nextLang: OcrLanguage,
    nextVariant: OcrModelVariant,
    nextOpts: OcrPreprocessOptions,
  ) => void;
  onSelectCachedBubble: (entry: OcrCacheRecord) => void;
  onDeleteCachedBubble: (id: number) => void;
  onClearPageCache: () => void;
  onOpenDictManager: () => void;
  onCardMined: (word: string, deckTitle: string) => void;
  onClosePanel: () => void;
}

export default function MangaOcrPanel({
  bookTitle,
  bookVolume,
  pageIndex,
  pageFileName,
  bbox,
  rawCropBlob,
  preprocessedBlob,
  ocrRunning,
  ocrProgress,
  ocrError,
  lang,
  modelVariant,
  preprocessOpts,
  editedText,
  confirmedText,
  confidence,
  elapsedMs,
  cachedBubbles,
  activeCacheId,
  activeDictCount,
  onChangeEditedText,
  onConfirmText,
  onReOcr,
  onSelectCachedBubble,
  onDeleteCachedBubble,
  onClearPageCache,
  onOpenDictManager,
  onCardMined,
  onClosePanel,
}: MangaOcrPanelProps) {
  const [rawCropUrl, setRawCropUrl] = useState<string | null>(null);
  const [procCropUrl, setProcCropUrl] = useState<string | null>(null);
  const [showPreprocessedImg, setShowPreprocessedImg] = useState(false);

  // Pengaturan lokal untuk tombol "OCR Ulang"
  const [localLang, setLocalLang] = useState<OcrLanguage>(lang);
  const [localVariant, setLocalVariant] =
    useState<OcrModelVariant>(modelVariant);
  const [localOpts, setLocalOpts] =
    useState<OcrPreprocessOptions>(preprocessOpts);

  // State pencarian kata kamus & sorotan rentang karakter yang cocok
  const [highlightedRange, setHighlightedRange] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const [popupState, setPopupState] = useState<{
    anchorRect: { x: number; y: number; bottom: number };
    matchedText: string;
    results: LookupResultItem[];
    extractedSentence: ExtractedSentence;
    candidateSentences?: Array<{
      label: string;
      sentenceHighlightedHtml: string;
    }>;
  } | null>(null);

  useEffect(() => {
    setLocalLang(lang);
  }, [lang]);

  useEffect(() => {
    setLocalVariant(modelVariant);
  }, [modelVariant]);

  useEffect(() => {
    setLocalOpts(preprocessOpts);
  }, [preprocessOpts]);

  useEffect(() => {
    setHighlightedRange(null);
    setPopupState(null);
  }, [confirmedText, pageIndex, bbox]);

  useEffect(() => {
    if (!rawCropBlob) {
      setRawCropUrl(null);
      return;
    }
    const url = platform.files.createBlobUrl(rawCropBlob);
    setRawCropUrl(url);
    return () => platform.files.revokeBlobUrl(url);
  }, [rawCropBlob]);

  useEffect(() => {
    if (!preprocessedBlob) {
      setProcCropUrl(null);
      return;
    }
    const url = platform.files.createBlobUrl(preprocessedBlob);
    setProcCropUrl(url);
    return () => platform.files.revokeBlobUrl(url);
  }, [preprocessedBlob]);

  const clickableText = confirmedText.trim() || editedText.trim();
  const chars = Array.from(clickableText);

  const handleCharacterClick = async (
    charIdx: number,
    e: React.MouseEvent<HTMLElement>,
  ) => {
    e.stopPropagation();
    const targetEl = e.currentTarget;
    const rect = targetEl.getBoundingClientRect();

    // Konversi indeks array codepoint (Array.from) ke indeks UTF-16 string untuk `lookup(text, startIndex)`
    const utf16Index = chars.slice(0, charIdx).join("").length;
    const lookupRes = await lookup(clickableText, utf16Index);

    const matchLen =
      lookupRes.matchedLength > 0
        ? lookupRes.matchedLength
        : (chars[charIdx]?.length ?? 1);
    const matchedText =
      lookupRes.matchedText ||
      clickableText.slice(utf16Index, utf16Index + matchLen);

    setHighlightedRange({
      start: utf16Index,
      end: utf16Index + matchLen,
    });

    const extractedSentence = extractSentenceAround(
      clickableText,
      utf16Index,
      matchLen,
    );

    const bubbleSentences = splitBubbleIntoSentences(clickableText);
    const candidateSentences: Array<{
      label: string;
      sentenceHighlightedHtml: string;
    }> = [];

    if (bubbleSentences.length > 1) {
      // 1. Kalimat spesifik tempat kata target berada
      candidateSentences.push({
        label: "Kalimat Target Saja",
        sentenceHighlightedHtml: extractedSentence.sentenceHighlightedHtml,
      });

      // 2. Seluruh teks dalam gelembung dengan kata target ditandai
      const fullBubbleHighlighted =
        clickableText.slice(0, utf16Index) +
        `<b>${matchedText}</b>` +
        clickableText.slice(utf16Index + matchLen);

      candidateSentences.push({
        label: "Seluruh Gelembung Dialog",
        sentenceHighlightedHtml: fullBubbleHighlighted,
      });

      // 3. Tiap kalimat individual lain yang ada di gelembung tersebut
      bubbleSentences.forEach((s, idx) => {
        if (s !== extractedSentence.sentencePlain) {
          candidateSentences.push({
            label: `Kalimat ${idx + 1}: ${s.length > 16 ? s.slice(0, 16) + "…" : s}`,
            sentenceHighlightedHtml: s,
          });
        }
      });
    }

    setPopupState({
      anchorRect: {
        x: rect.left,
        y: rect.top,
        bottom: rect.bottom,
      },
      matchedText,
      results: lookupRes.results,
      extractedSentence,
      candidateSentences:
        candidateSentences.length > 1 ? candidateSentences : undefined,
    });
  };

  const chapterLabel = bookVolume
    ? `${bookVolume} • Hal. ${pageIndex + 1}${pageFileName ? ` (${pageFileName})` : ""}`
    : `Hal. ${pageIndex + 1}${pageFileName ? ` (${pageFileName})` : ""}`;

  return (
    <section
      aria-label="Panel Hasil OCR Gelembung Manga"
      className="border-t px-4 py-3.5 z-30 flex flex-col gap-3"
      style={{
        background: "#122033",
        borderColor: "#23364F",
        color: "#E8EFF7",
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Baris Header Panel OCR + Daftar Cache Gelembung di Halaman Ini */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span
            className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded text-white"
            style={{ background: "#2F6A9A" }}
          >
            OCR Gelembung • Hal. {pageIndex + 1}
          </span>
          {bbox && (
            <span className="text-[11.5px] font-mono text-[#93ABC2]">
              Kotak Asli: {bbox.w}×{bbox.h} px ({bbox.x}, {bbox.y})
            </span>
          )}
          {typeof confidence === "number" && (
            <span className="text-[11.5px] font-mono text-[#5EC4A2]">
              Keyakinan: {confidence}%
            </span>
          )}
          {typeof elapsedMs === "number" && (
            <span className="text-[11.5px] font-mono text-[#93ABC2]">
              ({elapsedMs} ms)
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {cachedBubbles.length > 0 && (
            <button
              type="button"
              onClick={onClearPageCache}
              className="rounded-lg px-2.5 py-1 min-h-[34px] max-sm:min-h-[44px] text-[11.5px] border text-[#D6E3F0] hover:bg-[#1A2F4A] transition cursor-pointer"
              style={{ borderColor: "#647E9C" }}
              title="Hapus seluruh cache OCR pada halaman ini"
            >
              Bersihkan Cache Hal. ({cachedBubbles.length})
            </button>
          )}
          <button
            type="button"
            onClick={onClosePanel}
            className="rounded-lg min-w-[34px] min-h-[34px] max-sm:min-w-[44px] max-sm:min-h-[44px] inline-flex items-center justify-center border text-[#E8EFF7] hover:bg-[#1A2F4A] transition cursor-pointer"
            style={{ borderColor: "#647E9C" }}
            title="Tutup panel OCR"
            aria-label="Tutup panel OCR"
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      </div>

      {/* Daftar Pil Cache Gelembung pada Halaman Ini */}
      {cachedBubbles.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="text-[11px] text-[#93ABC2] shrink-0 mr-1">
            Tersimpan di halaman ini:
          </span>
          {cachedBubbles.map((item, idx) => {
            const isSelected = activeCacheId === item.id;
            return (
              <div
                key={item.id ?? idx}
                className="inline-flex items-center rounded-lg border text-[11.5px] overflow-hidden shrink-0"
                style={{
                  borderColor: isSelected ? "#8EBCE0" : "#647E9C",
                  background: isSelected
                    ? "rgba(78, 145, 198, 0.28)"
                    : "#0D1726",
                }}
              >
                <button
                  type="button"
                  onClick={() => onSelectCachedBubble(item)}
                  className="px-2.5 py-1.5 min-h-[34px] max-sm:min-h-[44px] truncate max-w-[180px] text-left hover:bg-[#1A2F4A] cursor-pointer"
                  lang="ja"
                  title={item.text || "(Teks kosong)"}
                >
                  #{idx + 1}: {item.text || "(kosong)"}
                </button>
                {item.id !== undefined && (
                  <button
                    type="button"
                    onClick={() => onDeleteCachedBubble(item.id!)}
                    className="px-2 py-1.5 min-w-[30px] min-h-[34px] max-sm:min-w-[40px] max-sm:min-h-[44px] text-[#93ABC2] hover:text-[#FF8E78] border-l cursor-pointer"
                    style={{ borderColor: "#23364F" }}
                    title="Hapus cache gelembung ini"
                    aria-label={`Hapus gelembung ${idx + 1}`}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Indikator Progress Unduhan / Inisialisasi / Pengenalan Tesseract */}
      {ocrRunning && (
        <div
          className="rounded-xl border px-3.5 py-2.5 flex flex-col gap-1.5"
          style={{
            borderColor: "#2F6A9A",
            background: "rgba(47, 106, 154, 0.18)",
          }}
        >
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-[#E8EFF7]">
              {ocrProgress?.status ?? "Menjalankan OCR pada gelembung..."}
            </span>
            <span className="font-mono text-[#8EBCE0]">
              {Math.round((ocrProgress?.progress ?? 0) * 100)}%
            </span>
          </div>
          <div
            className="w-full h-1.5 rounded-full overflow-hidden"
            role="progressbar"
            aria-label="Progres OCR gelembung"
            aria-valuenow={Math.round((ocrProgress?.progress ?? 0) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{ background: "#0D1726" }}
          >
            <div
              className="h-full transition-all duration-150"
              style={{
                background: "#8EBCE0",
                width: `${Math.max(6, Math.round((ocrProgress?.progress ?? 0) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Pesan Error OCR (Panel tetap terbuka agar pengguna bisa mengetik manual) */}
      {ocrError && (
        <div
          role="alert"
          className="rounded-xl border px-3.5 py-2 text-[12px] text-[#FF8E78]"
          style={{
            borderColor: "rgba(224, 99, 70, 0.45)",
            background: "rgba(224, 99, 70, 0.14)",
          }}
        >
          {ocrError}. Anda tetap dapat mengetik atau memperbaiki teks secara
          manual di kotak bawah, atau menekan <strong>OCR Ulang</strong>.
        </div>
      )}

      {/* Tampilan Berdampingan: Kiri = Crop Gambar & Pengaturan OCR Ulang, Kanan = Editor & Teks Klik Kamus */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Kolom Kiri: Gambar Crop Gelembung + Pengaturan OCR Ulang */}
        <div
          className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col gap-3 rounded-xl border p-3"
          style={{ borderColor: "#23364F", background: "#0D1726" }}
        >
          {/* Gambar Crop */}
          <div
            className="flex flex-col items-center justify-center rounded-lg border p-2 min-h-[130px] sm:w-44 lg:w-full shrink-0"
            style={{ background: "#0A121F", borderColor: "#23364F" }}
          >
            {rawCropUrl || procCropUrl ? (
              <>
                <img
                  src={
                    showPreprocessedImg
                      ? (procCropUrl ?? rawCropUrl!)
                      : rawCropUrl!
                  }
                  alt="Hasil crop gelembung dialog"
                  className="max-h-40 w-auto object-contain rounded"
                />
                {procCropUrl && (
                  <button
                    type="button"
                    onClick={() => setShowPreprocessedImg((v) => !v)}
                    className="mt-1.5 text-[11px] text-[#93ABC2] underline hover:text-[#E8EFF7] cursor-pointer"
                  >
                    {showPreprocessedImg
                      ? "Tampilkan Crop Asli"
                      : "Lihat Citra Pra-pemrosesan OCR"}
                  </button>
                )}
              </>
            ) : (
              <p className="text-[11.5px] text-[#93ABC2] text-center px-2">
                Seret kotak di atas gelembung dialog pada halaman manga, atau
                ketik manual di sebelah kanan.
              </p>
            )}
          </div>

          {/* Kontrol OCR Ulang (Bahasa jpn_vert/jpn, Varian Data, Pra-pemrosesan) */}
          <div className="flex-1 flex flex-col gap-2 text-[12px]">
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#93ABC2]">
                  Arah Teks OCR:
                </span>
                <select
                  value={localLang}
                  onChange={(e) => setLocalLang(e.target.value as OcrLanguage)}
                  className="rounded-lg border px-2 py-1.5 min-h-[36px] max-sm:min-h-[44px] text-[12px] text-[#E8EFF7]"
                  style={{ borderColor: "#647E9C", background: "#122033" }}
                >
                  <option value="jpn_vert">Vertikal (jpn_vert)</option>
                  <option value="jpn">Horizontal (jpn)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#93ABC2]">
                  Data Bahasa:
                </span>
                <select
                  value={localVariant}
                  onChange={(e) =>
                    setLocalVariant(e.target.value as OcrModelVariant)
                  }
                  className="rounded-lg border px-2 py-1.5 min-h-[36px] max-sm:min-h-[44px] text-[12px] text-[#E8EFF7]"
                  style={{ borderColor: "#647E9C", background: "#122033" }}
                >
                  <option value="best">Best (Akurasi Tinggi)</option>
                  <option value="fast">Fast (Ringan)</option>
                </select>
              </label>
            </div>

            {/* Sakelar Pra-pemrosesan */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11.5px] text-[#D6E3F0]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[var(--ai)]"
                  checked={localOpts.grayscale}
                  onChange={(e) =>
                    setLocalOpts((o) => ({ ...o, grayscale: e.target.checked }))
                  }
                />
                <span>Grayscale</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[var(--ai)]"
                  checked={localOpts.binarize}
                  onChange={(e) =>
                    setLocalOpts((o) => ({ ...o, binarize: e.target.checked }))
                  }
                />
                <span>Binarisasi (Hitam-Putih)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[var(--ai)]"
                  checked={localOpts.upscaleIfSmall}
                  onChange={(e) =>
                    setLocalOpts((o) => ({
                      ...o,
                      upscaleIfSmall: e.target.checked,
                    }))
                  }
                />
                <span>Perbesar Otomatis</span>
              </label>
            </div>

            <button
              type="button"
              disabled={ocrRunning || !rawCropBlob}
              onClick={() => onReOcr(localLang, localVariant, localOpts)}
              className="mt-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 min-h-[36px] max-sm:min-h-[44px] text-[12px] font-semibold border hover:bg-[#1A2F4A] disabled:opacity-40 transition cursor-pointer"
              style={{
                borderColor: "#647E9C",
                background: "#122033",
                color: "#E8EFF7",
              }}
            >
              <Icon name="refresh" size={14} /> OCR Ulang dengan Pengaturan Ini
            </button>
          </div>
        </div>

        {/* Kolom Kanan: Kotak Edit Teks + Teks Karakter Dapat Diklik */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          {/* 1. Kotak Edit Teks OCR / Input Manual */}
          <div
            className="rounded-xl border p-3 flex flex-col gap-2"
            style={{ borderColor: "#23364F", background: "#0D1726" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="manga-ocr-edit-textarea"
                className="text-[11.5px] font-semibold text-[#D6E3F0]"
              >
                1. Edit Teks Hasil OCR / Ketik Manual:
              </label>
              <div className="flex items-center gap-2">
                {editedText.trim() && (
                  <button
                    type="button"
                    onClick={() => speakJapanese(editedText)}
                    aria-label="Dengarkan pengucapan teks gelembung"
                    className="inline-flex items-center gap-1 text-[11.5px] text-[#D6E3F0] hover:text-white px-2.5 py-1 min-h-[34px] max-sm:min-h-[44px] rounded-lg border cursor-pointer"
                    style={{ borderColor: "#647E9C" }}
                    title="Dengarkan pengucapan teks gelembung"
                  >
                    <Icon name="volume" size={13} /> Dengarkan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onConfirmText(editedText)}
                  className="inline-flex items-center gap-1 rounded-lg px-3 py-1 min-h-[34px] max-sm:min-h-[44px] text-[12px] font-semibold hover:opacity-95 text-white transition cursor-pointer"
                  style={{ background: "#2F6A9A" }}
                >
                  <Icon name="check" size={14} /> Konfirmasi &amp; Simpan
                </button>
              </div>
            </div>

            <textarea
              id="manga-ocr-edit-textarea"
              lang="ja"
              rows={2}
              value={editedText}
              onChange={(e) => onChangeEditedText(e.target.value)}
              placeholder="Hasil OCR akan muncul di sini. Anda juga dapat langsung mengetik atau mengoreksi teks bahasa Jepang di kotak ini..."
              className="w-full rounded-xl border px-3 py-2 text-[15px] leading-relaxed text-[#E8EFF7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8EBCE0]"
              style={{ borderColor: "#647E9C", background: "#122033" }}
            />
          </div>

          {/* 2. Area Teks Karakter Dapat Diklik -> Memanggil lookup(text, startIndex) & ReaderPopup */}
          <div
            className="rounded-xl border p-3.5 flex flex-col gap-2"
            style={{ borderColor: "#2C4566", background: "#16273E" }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[#8EBCE0]">
                2. Klik Karakter/Kata di Bawah untuk Membuka Kamus Yomitan &amp;
                Tambah ke Deck:
              </span>
              <span className="text-[11px] text-[#93ABC2]">
                Kamus aktif: {activeDictCount}
              </span>
            </div>

            {chars.length === 0 ? (
              <p className="text-[12.5px] text-[#93ABC2] py-2">
                Belum ada teks. Seret kotak pada gelembung dialog di halaman
                manga atau ketik teks di kotak atas.
              </p>
            ) : (
              <div
                lang="ja"
                className="flex flex-wrap items-baseline gap-y-1 text-[21px] font-medium leading-relaxed py-1 select-none"
              >
                {(() => {
                  let utf16Cursor = 0;
                  return chars.map((ch, idx) => {
                    const charStart = utf16Cursor;
                    const charEnd = charStart + ch.length;
                    utf16Cursor = charEnd;

                    const isHighlighted =
                      highlightedRange !== null &&
                      charStart >= highlightedRange.start &&
                      charEnd <= highlightedRange.end;

                    return (
                      <button
                        key={`${idx}-${ch}`}
                        type="button"
                        onClick={(e) => void handleCharacterClick(idx, e)}
                        className="px-0.5 rounded cursor-pointer transition-colors hover:bg-[#2F6A9A]/50 hover:text-white bg-transparent border-0"
                        style={{
                          font: "inherit",
                          background: isHighlighted
                            ? "rgba(47, 106, 154, 0.55)"
                            : "transparent",
                          color: isHighlighted ? "#FFFFFF" : "#E8EFF7",
                          borderBottom: isHighlighted
                            ? "2px solid #8EBCE0"
                            : "1px dashed rgba(142, 188, 224, 0.32)",
                        }}
                        title={`Klik untuk mencari kata mulai dari "${ch}"`}
                      >
                        {ch}
                      </button>
                    );
                  });
                })()}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Popup Kamus Yomitan & Sentence Mining yang Sama dengan Pembaca Novel */}
      {popupState && (
        <ReaderPopup
          anchorRect={popupState.anchorRect}
          matchedText={popupState.matchedText}
          results={popupState.results}
          extractedSentence={popupState.extractedSentence}
          bookTitle={bookTitle}
          chapterLabel={chapterLabel}
          activeDictCount={activeDictCount}
          bubbleImageBlob={rawCropBlob}
          candidateSentences={popupState.candidateSentences}
          onCardMined={(word, deckTitle) => {
            onCardMined(word, deckTitle);
          }}
          onOpenDictManager={onOpenDictManager}
          onClose={() => {
            setPopupState(null);
            setHighlightedRange(null);
          }}
        />
      )}
    </section>
  );
}

