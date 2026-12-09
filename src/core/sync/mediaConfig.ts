// Konstanta terpusat untuk sinkronisasi media kartu (Tahap B3).
// Ubah `DEFAULT_MEDIA_QUOTA_BYTES` di sini & di migrasi/RPC server bila anggaran kuota berubah.

export const MEDIA_BUCKET_NAME = "card-media";

/** Kuota penyimpanan media per akun (default konservatif: 50 MB). */
export const DEFAULT_MEDIA_QUOTA_BYTES = 50 * 1024 * 1024; // 52.428.800 byte

/** Batas maksimum per berkas audio (3 MB). */
export const MAX_AUDIO_FILE_BYTES = 3 * 1024 * 1024; // 3.145.728 byte

/** Batas maksimum per berkas gambar raster sesudah resize (1,5 MB). */
export const MAX_IMAGE_FILE_BYTES = Math.round(1.5 * 1024 * 1024); // 1.572.864 byte

/** Dimensi maksimum sisi terpanjang gambar setelah resize sisi klien (px). */
export const MAX_IMAGE_LONG_EDGE_PX = 1024;

/** Maksimal unggahan/unduhan media berjalan paralel per tab. */
export const MAX_PARALLEL_TRANSFERS = 3;

export const ALLOWED_AUDIO_MIME_TYPES = [
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/mp4",
  "audio/webm",
] as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

export const ALLOWED_MEDIA_MIME_TYPES = [
  ...ALLOWED_AUDIO_MIME_TYPES,
  ...ALLOWED_IMAGE_MIME_TYPES,
] as const;

export type AllowedMediaMime = (typeof ALLOWED_MEDIA_MIME_TYPES)[number];

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_MEDIA_MIME_TYPES);
const ALLOWED_IMAGE_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);

export function isAllowedMediaMime(mime: string): mime is AllowedMediaMime {
  return ALLOWED_MIME_SET.has(mime);
}

export function isAllowedImageMime(mime: string): boolean {
  return ALLOWED_IMAGE_SET.has(mime);
}

export function maxBytesForMime(mime: string): number {
  return isAllowedImageMime(mime) ? MAX_IMAGE_FILE_BYTES : MAX_AUDIO_FILE_BYTES;
}
