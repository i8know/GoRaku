// Validasi keamanan media berbasis magic bytes (tanpa percaya ekstensi/Content-Type),
// penghitungan SHA-256 lewat Web Crypto API, serta resize gambar raster sisi klien (<= 1024 px).

import {
  isAllowedImageMime,
  isAllowedMediaMime,
  MAX_IMAGE_FILE_BYTES,
  MAX_IMAGE_LONG_EDGE_PX,
  maxBytesForMime,
  type AllowedMediaMime,
} from "../../core/sync/mediaConfig";

const EXT_FAMILY: Record<string, "audio" | "image" | "forbidden"> = {
  ".mp3": "audio",
  ".ogg": "audio",
  ".oga": "audio",
  ".opus": "audio",
  ".wav": "audio",
  ".m4a": "audio",
  ".mp4": "audio",
  ".weba": "audio",
  ".webm": "audio",
  ".jpg": "image",
  ".jpeg": "image",
  ".png": "image",
  ".webp": "image",
  ".gif": "image",
  ".svg": "forbidden",
  ".svgz": "forbidden",
  ".html": "forbidden",
  ".htm": "forbidden",
  ".js": "forbidden",
  ".mjs": "forbidden",
  ".exe": "forbidden",
  ".pdf": "forbidden",
};

const VALID_MP4_BRANDS = new Set([
  "M4A ",
  "M4B ",
  "M4P ",
  "mp41",
  "mp42",
  "isom",
  "iso2",
  "dash",
  "qt  ",
  "3gp4",
  "3gp5",
]);

export interface MediaSniffResult {
  ok: boolean;
  mime?: AllowedMediaMime;
  reason?: string;
}

function getExtension(fileName?: string): string {
  if (!fileName) return "";
  const clean = fileName.trim().split(/[?#]/)[0];
  const dot = clean.lastIndexOf(".");
  if (dot < 0) return "";
  return clean.slice(dot).toLowerCase();
}

function asciiAt(bytes: Uint8Array, start: number, len: number): string {
  if (start + len > bytes.length) return "";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

/**
 * Memindai potongan awal & akhir berkas untuk menolak SVG, HTML, dan polyglot skrip berbahaya.
 */
function containsDangerousTextSignature(bytes: Uint8Array): boolean {
  const headLen = Math.min(bytes.length, 4096);
  const headText = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, headLen))
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();

  if (
    headText.startsWith("<svg") ||
    headText.startsWith("<?xml") ||
    headText.startsWith("<!doctype svg") ||
    headText.startsWith("<!doctype html") ||
    headText.startsWith("<html") ||
    headText.startsWith("<script")
  ) {
    return true;
  }

  // Tolak polyglot yang menyisipkan tag <script atau <svg di awal/akhir file
  if (/<script[\s>]|<svg[\s>]|javascript:/i.test(headText)) {
    return true;
  }
  if (bytes.length > headLen) {
    const tailStart = Math.max(headLen, bytes.length - 2048);
    const tailText = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(tailStart));
    if (/<script[\s>]|<svg[\s>]/i.test(tailText)) {
      return true;
    }
  }
  return false;
}

function isValidMpegFrameHeader(bytes: Uint8Array, offset: number): boolean {
  if (offset + 4 > bytes.length) return false;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  if (b0 !== 0xff) return false;
  // Frame sync: 11 bit teratas = 1
  if ((b1 & 0xe0) !== 0xe0) return false;
  // MPEG version != 01 (reserved), layer != 00 (reserved)
  const version = (b1 >> 3) & 0x03;
  const layer = (b1 >> 1) & 0x03;
  if (version === 1 || layer === 0) return false;
  // Bitrate index != 1111 (bad), sample rate index != 11 (reserved)
  const bitrateIdx = (b2 >> 4) & 0x0f;
  const sampleRateIdx = (b2 >> 2) & 0x03;
  if (bitrateIdx === 0x0f || sampleRateIdx === 0x03) return false;
  return true;
}

/**
 * Mengidentifikasi MIME media HANYA dari magic bytes (mengabaikan `blob.type`),
 * menolak SVG/HTML/polyglot, dan menolak pemalsuan ekstensi lintas-keluarga (mis. PNG dinamai `.mp3`).
 */
export function sniffMediaMime(bytes: Uint8Array, fileName?: string): MediaSniffResult {
  if (!bytes || bytes.length < 4) {
    return { ok: false, reason: "Berkas media kosong atau terlalu pendek." };
  }

  const ext = getExtension(fileName);
  if (ext && EXT_FAMILY[ext] === "forbidden") {
    return {
      ok: false,
      reason: `Ekstensi berkas (${ext}) tidak diizinkan demi keamanan.`,
    };
  }

  if (containsDangerousTextSignature(bytes)) {
    return {
      ok: false,
      reason: "Berkas mengandung penanda SVG/HTML/skrip yang ditolak demi keamanan.",
    };
  }

  let detected: AllowedMediaMime | null = null;

  // 1. Gambar raster
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detected = "image/jpeg";
  } else if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    detected = "image/png";
  } else if (
    bytes.length >= 6 &&
    (asciiAt(bytes, 0, 6) === "GIF87a" || asciiAt(bytes, 0, 6) === "GIF89a")
  ) {
    detected = "image/gif";
  } else if (
    bytes.length >= 12 &&
    asciiAt(bytes, 0, 4) === "RIFF" &&
    asciiAt(bytes, 8, 4) === "WEBP"
  ) {
    detected = "image/webp";
  }
  // 2. Audio
  else if (
    bytes.length >= 12 &&
    asciiAt(bytes, 0, 4) === "RIFF" &&
    asciiAt(bytes, 8, 4) === "WAVE"
  ) {
    detected = "audio/wav";
  } else if (bytes.length >= 4 && asciiAt(bytes, 0, 4) === "OggS") {
    detected = "audio/ogg";
  } else if (bytes.length >= 3 && asciiAt(bytes, 0, 3) === "ID3") {
    detected = "audio/mpeg";
  } else if (
    bytes.length >= 12 &&
    asciiAt(bytes, 4, 4) === "ftyp" &&
    VALID_MP4_BRANDS.has(asciiAt(bytes, 8, 4))
  ) {
    detected = "audio/mp4";
  } else if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    detected = "audio/webm";
  } else if (isValidMpegFrameHeader(bytes, 0)) {
    detected = "audio/mpeg";
  }

  if (!detected || !isAllowedMediaMime(detected)) {
    return {
      ok: false,
      reason: "Format biner berkas tidak dikenali sebagai audio atau gambar raster yang diizinkan.",
    };
  }

  // Tolak pemalsuan ekstensi lintas jenis (mis. PNG diganti nama menjadi .mp3)
  if (ext && EXT_FAMILY[ext]) {
    const detectedFamily = detected.startsWith("image/") ? "image" : "audio";
    if (EXT_FAMILY[ext] !== detectedFamily) {
      return {
        ok: false,
        reason: `Isi berkas (${detected}) tidak cocok dengan ekstensi (${ext}).`,
      };
    }
  }

  return { ok: true, mime: detected };
}

/**
 * Menghitung hash SHA-256 (64 karakter hex huruf kecil) menggunakan Web Crypto API.
 */
export async function computeSha256Hex(
  input: Uint8Array | ArrayBuffer | Blob,
): Promise<string> {
  let buf: ArrayBuffer;
  if (input instanceof Blob) {
    buf = await input.arrayBuffer();
  } else if (input instanceof Uint8Array) {
    buf = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
  } else {
    buf = input;
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto API (crypto.subtle) tidak tersedia untuk menghitung SHA-256.");
  }
  const digest = await subtle.digest("SHA-256", buf);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function isValidSha256Hex(hash: string): boolean {
  return /^[0-9a-f]{64}$/.test(hash);
}

/**
 * Menghitung dimensi baru gambar agar sisi terpanjang <= `maxLongEdge` (mempertahankan aspek rasio).
 * Jika sudah <= `maxLongEdge`, mengembalikan dimensi asli dan `resized = false`.
 */
export function computeResizedDimensions(
  width: number,
  height: number,
  maxLongEdge: number = MAX_IMAGE_LONG_EDGE_PX,
): { width: number; height: number; resized: boolean } {
  if (width <= 0 || height <= 0 || maxLongEdge <= 0) {
    return { width: Math.max(1, width), height: Math.max(1, height), resized: false };
  }
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) {
    return { width, height, resized: false };
  }
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

/**
 * Memperkecil gambar raster di sisi klien bila dimensi > 1024 px atau ukuran > 1,5 MB.
 * Mempertahankan berkas asli tanpa re-encode apabila sudah memenuhi kedua batas tersebut.
 */
export async function resizeImageIfNeeded(
  blob: Blob,
  mime: AllowedMediaMime,
  maxLongEdge: number = MAX_IMAGE_LONG_EDGE_PX,
): Promise<{ blob: Blob; mime: AllowedMediaMime; resized: boolean }> {
  if (!isAllowedImageMime(mime) || mime === "image/gif") {
    return { blob, mime, resized: false };
  }
  if (typeof createImageBitmap !== "function") {
    return { blob, mime, resized: false };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
    const dims = computeResizedDimensions(bitmap.width, bitmap.height, maxLongEdge);
    if (!dims.resized && blob.size <= MAX_IMAGE_FILE_BYTES) {
      return { blob, mime, resized: false };
    }

    const encodeWithCanvas = async (
      targetMime: "image/webp" | "image/jpeg",
      quality: number,
    ): Promise<Blob | null> => {
      if (typeof OffscreenCanvas !== "undefined") {
        const canvas = new OffscreenCanvas(dims.width, dims.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(bitmap!, 0, 0, dims.width, dims.height);
        return canvas.convertToBlob({ type: targetMime, quality });
      }
      if (typeof document !== "undefined") {
        const canvas = document.createElement("canvas");
        canvas.width = dims.width;
        canvas.height = dims.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(bitmap!, 0, 0, dims.width, dims.height);
        return new Promise<Blob | null>((resolve) => {
          canvas.toBlob((out) => resolve(out), targetMime, quality);
        });
      }
      return null;
    };

    const preferredMime: "image/webp" | "image/jpeg" =
      mime === "image/jpeg" ? "image/jpeg" : "image/webp";

    for (const quality of [0.85, 0.72, 0.58]) {
      let out = await encodeWithCanvas(preferredMime, quality);
      let outMime: AllowedMediaMime = preferredMime;
      if (!out && preferredMime === "image/webp") {
        out = await encodeWithCanvas("image/jpeg", quality);
        outMime = "image/jpeg";
      }
      if (out && out.size > 0 && out.size <= MAX_IMAGE_FILE_BYTES) {
        return { blob: out, mime: outMime, resized: true };
      }
    }

    // Fallback: kembalikan hasil kompresi terendah bila tetap ada
    const last = await encodeWithCanvas("image/jpeg", 0.5);
    if (last && last.size > 0 && last.size < blob.size) {
      return { blob: last, mime: "image/jpeg", resized: true };
    }
    return { blob, mime, resized: false };
  } catch {
    return { blob, mime, resized: false };
  } finally {
    bitmap?.close?.();
  }
}

/**
 * Validasi penuh + resize (bila gambar) + SHA-256 sebelum reservasi & unggah ke server.
 */
export async function prepareMediaBlobForUpload(
  blob: Blob,
  fileName?: string,
): Promise<
  | { ok: true; blob: Blob; bytes: Uint8Array; mime: AllowedMediaMime; hash: string; size: number; resized: boolean }
  | { ok: false; code: "UNSUPPORTED_MIME" | "FILE_TOO_LARGE"; reason: string }
> {
  const initialBytes = new Uint8Array(await blob.arrayBuffer());
  const sniff = sniffMediaMime(initialBytes, fileName);
  if (!sniff.ok || !sniff.mime) {
    return {
      ok: false,
      code: "UNSUPPORTED_MIME",
      reason: sniff.reason ?? "Tipe media tidak diizinkan.",
    };
  }

  let finalBlob = blob;
  let finalMime = sniff.mime;
  let finalBytes = initialBytes;
  let resized = false;

  if (isAllowedImageMime(finalMime)) {
    const res = await resizeImageIfNeeded(blob, finalMime);
    if (res.resized) {
      finalBlob = res.blob;
      finalMime = res.mime;
      finalBytes = new Uint8Array(await finalBlob.arrayBuffer());
      resized = true;
    }
  }

  const maxCap = maxBytesForMime(finalMime);
  if (finalBytes.byteLength < 1 || finalBytes.byteLength > maxCap) {
    const capMb = (maxCap / (1024 * 1024)).toFixed(1).replace(/\.0$/, "");
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      reason: `Ukuran berkas (${(finalBytes.byteLength / (1024 * 1024)).toFixed(2)} MB) melebihi batas maksimum ${capMb} MB.`,
    };
  }

  const hash = await computeSha256Hex(finalBytes);
  return {
    ok: true,
    blob: new Blob([finalBytes], { type: finalMime }),
    bytes: finalBytes,
    mime: finalMime,
    hash,
    size: finalBytes.byteLength,
    resized,
  };
}
