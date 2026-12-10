import type { FilePickOptions, FilePort, FileShareOptions } from "../ports";

const MOBILE_UA_RE = /Android|iPhone|iPad|iPod/i;
// Extensions commonly missing from mobile OS MimeTypeMap / UTI tables (greyed out when set in `accept`)
const CUSTOM_MOBILE_EXT_RE = /\.(?:apkg|colpkg|cbz|epub|tsv)(?:$|\s|,)/i;

/**
 * Android Chrome, Android WebView, and iOS Safari map `accept=".apkg,..."` through OS MIME tables
 * where `.apkg` / `.colpkg` / `.cbz` / `.epub` resolve to `null` and become unselectable (greyed out).
 * Omit `accept` on mobile browsers for these custom extensions so users can pick them freely,
 * while desktop file pickers keep extension filtering.
 */
export function resolveWebInputAccept(
  accept: string | undefined,
  userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
): string | undefined {
  if (!accept) return undefined;
  if (MOBILE_UA_RE.test(userAgent) && CUSTOM_MOBILE_EXT_RE.test(accept)) {
    return undefined;
  }
  return accept;
}

/**
 * Web file adapter wrapping hidden `<input type="file">`, anchor download,
 * Web Share API, and `URL.createObjectURL` / `URL.revokeObjectURL`.
 */
export function createWebFilePort(): FilePort {
  let cancelPendingPicker: (() => void) | null = null;

  return {
    pickFiles(options: FilePickOptions = {}): Promise<File[]> {
      if (typeof document === "undefined") {
        return Promise.resolve([]);
      }
      // Clean up any prior orphaned hidden input (e.g. if dismissed in a browser without `cancel`)
      cancelPendingPicker?.();
      cancelPendingPicker = null;

      return new Promise<File[]>((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        const effectiveAccept = resolveWebInputAccept(options.accept);
        if (effectiveAccept) input.accept = effectiveAccept;
        if (options.multiple) input.multiple = true;
        if (options.directory) {
          input.setAttribute("webkitdirectory", "");
          input.setAttribute("directory", "");
        }
        input.style.position = "fixed";
        input.style.left = "-9999px";
        input.style.opacity = "0";
        input.setAttribute("aria-hidden", "true");

        let settled = false;
        const finish = (files: File[]) => {
          if (settled) return;
          settled = true;
          if (cancelPendingPicker === cancelCurrent) {
            cancelPendingPicker = null;
          }
          input.remove();
          resolve(files);
        };

        const cancelCurrent = () => finish([]);
        cancelPendingPicker = cancelCurrent;

        // Rely on native `change` & `cancel` without a short `window.focus` timeout that races
        // against Android WebView / mobile Chrome / cloud-drive file resolution and drops `.apkg`.
        input.addEventListener("change", () => {
          const list = input.files ? Array.from(input.files) : [];
          finish(list);
        });
        input.addEventListener("cancel", () => finish([]));

        document.body.appendChild(input);
        input.click();
      });
    },

    async saveFile(blob: Blob, filename: string): Promise<void> {
      if (typeof document === "undefined" || typeof URL === "undefined") return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      if (anchor.style) anchor.style.display = "none";
      document.body?.appendChild?.(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove?.();
        setTimeout(() => URL.revokeObjectURL(url), 1_000);
      }
    },

    async shareFile(options: FileShareOptions): Promise<boolean> {
      if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
        return false;
      }
      try {
        const data: ShareData = {};
        if (options.title) data.title = options.title;
        if (options.text) data.text = options.text;
        if (options.url) data.url = options.url;
        if (options.file) {
          const files = [options.file];
          if (typeof navigator.canShare === "function" && !navigator.canShare({ files })) {
            return false;
          }
          data.files = files;
        }
        await navigator.share(data);
        return true;
      } catch {
        return false;
      }
    },

    createBlobUrl(blob: Blob): string {
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        return URL.createObjectURL(blob);
      }
      return `blob:fallback-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    },

    revokeBlobUrl(url: string): void {
      if (!url) return;
      try {
        if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(url);
        }
      } catch {
        // Ignore invalid or already-revoked URLs.
      }
    },
  };
}
