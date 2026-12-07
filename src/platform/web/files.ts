import type { FilePickOptions, FilePort, FileShareOptions } from "../ports";

/**
 * Web file adapter wrapping hidden `<input type="file">`, anchor download,
 * Web Share API, and `URL.createObjectURL` / `URL.revokeObjectURL`.
 */
export function createWebFilePort(): FilePort {
  return {
    pickFiles(options: FilePickOptions = {}): Promise<File[]> {
      if (typeof document === "undefined") {
        return Promise.resolve([]);
      }
      return new Promise<File[]>((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        if (options.accept) input.accept = options.accept;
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
          window.removeEventListener("focus", onWindowFocus);
          input.remove();
          resolve(files);
        };

        const onWindowFocus = () => {
          // Some browsers do not fire `cancel` on file inputs when dismissed.
          setTimeout(() => {
            if (!settled) {
              const list = input.files ? Array.from(input.files) : [];
              finish(list);
            }
          }, 300);
        };

        input.addEventListener("change", () => {
          const list = input.files ? Array.from(input.files) : [];
          finish(list);
        });
        input.addEventListener("cancel", () => finish([]));

        document.body.appendChild(input);
        if (typeof window !== "undefined") {
          window.addEventListener("focus", onWindowFocus, { once: true });
        }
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
