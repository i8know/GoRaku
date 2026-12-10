import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { ArchiveLimitError, MAX_APKG_MEDIA_TOTAL_BYTES } from "../../lib/archiveLimits";
import { createWebFilePort } from "../web/files";
import type { FilePickOptions, FilePort, FileShareOptions } from "../ports";

export interface NativeFilesystemPlugin {
  writeFile(options: {
    path: string;
    data: string;
    directory?: Directory;
    recursive?: boolean;
  }): Promise<{ uri: string }>;
  appendFile(options: {
    path: string;
    data: string;
    directory?: Directory;
  }): Promise<void>;
  readFile(options: {
    path: string;
    directory?: Directory;
  }): Promise<{ data: string | Blob }>;
  stat(options: { path: string; directory?: Directory }): Promise<{ size: number }>;
  getUri(options: { path: string; directory: Directory }): Promise<{ uri: string }>;
}

export interface NativeSharePlugin {
  share(options: {
    title?: string;
    text?: string;
    url?: string;
    files?: string[];
    dialogTitle?: string;
  }): Promise<{ activityType?: string }>;
}

const ARCHIVE_EXTENSION_RE = /\.(?:apkg|colpkg|zip)$/i;
// Write cache exports in 1.5 MB chunks (multiple of 3 bytes so base64 never splits mid-triplet)
const BASE64_CHUNK_BYTES = 1_536_000;

function sanitizeCacheFilename(raw: string): string {
  const leaf = raw.replace(/\\/g, "/").split("/").pop() ?? "goraku-export.bin";
  const cleaned = leaf.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "");
  return cleaned || `goraku-export-${Date.now()}.bin`;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  }
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, i + step);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const cleaned = base64.includes(",") ? base64.slice(base64.indexOf(",") + 1) : base64;
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(cleaned, "base64");
    const out = new Uint8Array(new ArrayBuffer(buf.byteLength));
    out.set(buf);
    return out;
  }
  const binary = atob(cleaned);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function formatLimitMb(bytes: number): number {
  return Math.max(1, Math.round(bytes / (1024 * 1024)));
}

function validateFileSize(file: Pick<File, "name" | "size">, maxBytes?: number): void {
  const effectiveMax =
    maxBytes ?? (ARCHIVE_EXTENSION_RE.test(file.name) ? MAX_APKG_MEDIA_TOTAL_BYTES : undefined);
  if (effectiveMax !== undefined && file.size > effectiveMax) {
    throw new ArchiveLimitError(
      `Ukuran berkas "${file.name}" (${formatLimitMb(file.size)} MB) melebihi batas aman ${formatLimitMb(effectiveMax)} MB.`,
    );
  }
}

async function writeBlobToCache(
  fsPlugin: NativeFilesystemPlugin,
  blob: Blob,
  filename: string,
): Promise<string> {
  const cachePath = `exports/${Date.now()}-${sanitizeCacheFilename(filename)}`;

  if (blob.size <= BASE64_CHUNK_BYTES) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const written = await fsPlugin.writeFile({
      path: cachePath,
      data: uint8ArrayToBase64(bytes),
      directory: Directory.Cache,
      recursive: true,
    });
    return written.uri;
  }

  let offset = 0;
  let first = true;
  while (offset < blob.size) {
    const slice = blob.slice(offset, Math.min(blob.size, offset + BASE64_CHUNK_BYTES));
    const bytes = new Uint8Array(await slice.arrayBuffer());
    const chunkBase64 = uint8ArrayToBase64(bytes);
    if (first) {
      await fsPlugin.writeFile({
        path: cachePath,
        data: chunkBase64,
        directory: Directory.Cache,
        recursive: true,
      });
      first = false;
    } else {
      await fsPlugin.appendFile({
        path: cachePath,
        data: chunkBase64,
        directory: Directory.Cache,
      });
    }
    offset += bytes.byteLength;
  }

  const { uri } = await fsPlugin.getUri({ path: cachePath, directory: Directory.Cache });
  return uri;
}

/**
 * Native Capacitor Android file adapter.
 *
 * - Picking delegates to WebView's hidden file input (streamed directly to Web Workers without
 *   extra full-memory copies) and enforces archive size limits with clear Indonesian messages.
 * - Saving/exporting writes to `Directory.Cache` and opens Android's native Share sheet
 *   (because `<a download>` blob links do not work in Android WebView).
 * - `readIncomingFile` loads `content://` or `file://` URIs received via "Open with / Share to GoRaku".
 */
export function createNativeFilePort(
  fsPlugin: NativeFilesystemPlugin = Filesystem,
  sharePlugin: NativeSharePlugin = Share,
): FilePort {
  const web = createWebFilePort();

  return {
    async pickFiles(options: FilePickOptions = {}): Promise<File[]> {
      const files = await web.pickFiles(options);
      for (const file of files) {
        validateFileSize(file, options.maxBytes);
      }
      return files;
    },

    async saveFile(blob: Blob, filename: string): Promise<void> {
      const uri = await writeBlobToCache(fsPlugin, blob, filename);
      await sharePlugin.share({
        title: filename,
        url: uri,
        files: [uri],
        dialogTitle: `Simpan atau bagikan ${filename}`,
      });
    },

    async shareFile(options: FileShareOptions): Promise<boolean> {
      try {
        let fileUri: string | undefined;
        if (options.file) {
          fileUri = await writeBlobToCache(fsPlugin, options.file, options.file.name);
        }
        await sharePlugin.share({
          title: options.title,
          text: options.text,
          url: fileUri ?? options.url,
          ...(fileUri ? { files: [fileUri] } : {}),
          dialogTitle: options.title ?? "Bagikan dari GoRaku",
        });
        return true;
      } catch {
        return false;
      }
    },

    createBlobUrl(blob: Blob): string {
      return web.createBlobUrl(blob);
    },

    revokeBlobUrl(url: string): void {
      web.revokeBlobUrl(url);
    },

    async readIncomingFile(
      uri: string,
      suggestedName = "imported-deck.apkg",
      maxBytes = MAX_APKG_MEDIA_TOTAL_BYTES,
    ): Promise<File> {
      // Pre-check file size via stat when supported by the provider to reject oversized archives early.
      try {
        const info = await fsPlugin.stat({ path: uri });
        if (typeof info?.size === "number" && info.size > maxBytes) {
          throw new ArchiveLimitError(
            `Ukuran berkas "${suggestedName}" (${formatLimitMb(info.size)} MB) melebihi batas aman ${formatLimitMb(maxBytes)} MB.`,
          );
        }
      } catch (err) {
        if (err instanceof ArchiveLimitError) throw err;
        // Some Android content providers do not expose stat() size before reading; enforce after read.
      }

      const res = await fsPlugin.readFile({ path: uri });
      const data = res.data;

      if (typeof Blob !== "undefined" && data instanceof Blob) {
        validateFileSize({ name: suggestedName, size: data.size }, maxBytes);
        return new File([data], suggestedName, {
          type: data.type || "application/octet-stream",
        });
      }

      const bytes = base64ToUint8Array(String(data ?? ""));
      validateFileSize({ name: suggestedName, size: bytes.byteLength }, maxBytes);
      return new File([bytes], suggestedName, { type: "application/octet-stream" });
    },
  };
}
