import type { OcrPort, OcrResult } from "../ports";

/**
 * Web OCR adapter delegating lazily to `defaultOcrProvider` (Tesseract WASM worker).
 * Keeping the import dynamic ensures Tesseract is never bundled on routes that do not use OCR.
 */
export function createWebOcrPort(): OcrPort {
  return {
    isAvailable(): boolean {
      return typeof Worker !== "undefined";
    },

    async recognize(
      image: Blob | string,
      options?: { lang?: string },
    ): Promise<OcrResult> {
      const { defaultOcrProvider } = await import("../../lib/ocr/tesseractProvider");
      const blob =
        typeof image === "string" ? await (await fetch(image)).blob() : image;
      const lang =
        options?.lang === "jpn" || options?.lang === "jpn_vert"
          ? options.lang
          : "jpn_vert";
      const out = await defaultOcrProvider.recognize(blob, { lang });
      return { text: out.text, confidence: out.confidence };
    },
  };
}
