import { useToastStore } from "../store/useToastStore";

let warnedMissingJapaneseVoice = false;

/** Reset one-time voice warning flag (for unit tests). */
export function resetTtsWarningForTest(): void {
  warnedMissingJapaneseVoice = false;
}

/**
 * Checks whether the current browser / WebView has at least one Japanese TTS voice installed.
 * Returns `"unknown"` when the voice list has not yet finished asynchronous loading.
 */
export function checkJapaneseTtsVoiceStatus(): "available" | "missing" | "unsupported" | "unknown" {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return "unsupported";
  }
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!Array.isArray(voices) || voices.length === 0) {
      return "unknown";
    }
    const hasJa = voices.some((v) => v.lang.toLowerCase().startsWith("ja"));
    return hasJa ? "available" : "missing";
  } catch {
    return "unsupported";
  }
}

function notifyMissingTtsOnce(message: string): void {
  if (warnedMissingJapaneseVoice) return;
  warnedMissingJapaneseVoice = true;
  try {
    useToastStore.getState().notify(message);
  } catch {
    // Ignore outside React/store runtime
  }
}

/**
 * Mengucapkan teks bahasa Jepang menggunakan Web Speech API (`speechSynthesis` ja-JP)
 * yang berjalan langsung di browser/WebView tanpa memerlukan backend.
 * Jika mesin TTS atau paket suara Jepang belum terpasang, tampilkan pesan tenang sekali per sesi.
 */
export function speakJapanese(text: string, rate = 0.95): boolean {
  const cleaned = text.replace(/<[^>]*>/g, "").trim();
  if (!cleaned) return false;

  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    notifyMissingTtsOnce(
      "Suara sistem (TTS) tidak tersedia di perangkat ini.",
    );
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = "ja-JP";
    utterance.rate = rate;

    const voices = window.speechSynthesis.getVoices();
    const jpVoice =
      voices.find((v) => v.lang === "ja-JP" || v.lang === "ja_JP") ??
      voices.find((v) => v.lang.toLowerCase().startsWith("ja"));

    if (jpVoice) {
      utterance.voice = jpVoice;
    } else if (voices.length > 0) {
      notifyMissingTtsOnce(
        "Suara TTS bahasa Jepang belum terpasang di perangkat ini. Pasang data suara Jepang di Pengaturan perangkat → Teks ke Ucapan.",
      );
    }

    utterance.onerror = () => {
      notifyMissingTtsOnce(
        "Gagal memutar suara TTS bahasa Jepang. Pastikan paket suara Jepang terpasang di Pengaturan perangkat.",
      );
    };

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    notifyMissingTtsOnce(
      "Suara sistem (TTS) tidak dapat diputar di perangkat ini.",
    );
    return false;
  }
}
