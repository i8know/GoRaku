import React, { useEffect, useState } from "react";
import { Icon } from "../../ui";
import { useToastStore } from "../../store/useToastStore";

interface AudioCheckModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function AudioCheckModal({ isOpen, onClose }: AudioCheckModalProps) {
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const sampleText = "これは日本語のリスニング音声テストです。音量はちょうどいいですか？";

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if ("speechSynthesis" in window) {
          window.speechSynthesis.cancel();
        }
        setIsPlaying(false);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePlay = () => {
    if (!("speechSynthesis" in window)) {
      useToastStore.getState().notify("Browser Anda belum mendukung Speech Synthesis audio.");
      return;
    }

    window.speechSynthesis.cancel();
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(sampleText);
    utterance.lang = "ja-JP";
    utterance.rate = 0.9;

    utterance.onstart = () => setIsPlaying(true);
    utterance.onend = () => setIsPlaying(false);
    utterance.onerror = () => setIsPlaying(false);

    window.speechSynthesis.speak(utterance);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="audio-check-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          if ("speechSynthesis" in window) window.speechSynthesis.cancel();
          setIsPlaying(false);
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
    >
      <div className="w-full max-w-md bg-[var(--panel)] rounded-2xl border border-[var(--garis)] shadow-2xl overflow-hidden text-[var(--tinta)]">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-[var(--garis)] bg-[var(--tsuki)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--mizu-soft)] text-[var(--ai-teks)] flex items-center justify-center">
              <Icon name="volume" size={18} />
            </div>
            <h3 id="audio-check-title" className="font-bold text-base text-[var(--tinta)] [font-family:var(--font-serif)]">Cek Audio</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog cek audio"
            className="p-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-lg text-[var(--tinta-2)] hover:text-[var(--tinta)] hover:bg-[var(--mizu-soft)] transition-colors"
            title="Tutup dialog"
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          <p className="text-xs text-[var(--tinta-2)] leading-relaxed">
            Gunakan contoh ini untuk memastikan audionya berfungsi dengan baik di perangkat Anda sebelum memulai tes mendengarkan!
          </p>

          <div className="p-4 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)] text-center space-y-3">
            <p className="[font-family:var(--font-serif)] text-sm text-[var(--tinta)] font-medium leading-relaxed">
              「{sampleText}」
            </p>
            <p className="text-[11px] text-[var(--tinta-2)] italic">
              "Ini adalah tes audio latihan bahasa Jepang. Apakah suaranya terdengar jelas?"
            </p>

            <button
              type="button"
              onClick={handlePlay}
              className={
                isPlaying
                  ? "w-full py-2.5 px-4 min-h-[44px] rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-all bg-[var(--shu)] text-white shadow-sm"
                  : "btn-kon w-full !rounded-xl !py-2.5 !px-4 !text-xs min-h-[44px] shadow-sm"
              }
            >
              <Icon name={isPlaying ? "bell" : "play"} size={16} />
              <span>{isPlaying ? "Sedang Memutar Audio..." : "Putar Contoh Audio"}</span>
            </button>
          </div>

          <div className="text-[11px] text-[var(--tinta-2)] space-y-1 bg-[var(--mizu-soft)] p-3.5 rounded-xl border border-[var(--garis)]">
            <div className="font-bold text-[var(--ai-teks)] inline-flex items-center gap-1.5">
              <Icon name="volume" size={13} />
              <span>Tips Mendengarkan:</span>
            </div>
            <div>
              Gunakan headphone untuk kejernihan suara maksimal. Pastikan volume sistem Anda tidak dalam mode senyap.
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[var(--garis)] flex justify-end bg-[var(--tsuki)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[44px] sm:min-h-0 text-xs font-semibold rounded-xl bg-[var(--mizu-soft)] hover:brightness-95 text-[var(--tinta)] transition-colors"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}

