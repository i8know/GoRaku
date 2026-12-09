import type { ClipboardPort } from "../ports";

/**
 * Web clipboard adapter using `navigator.clipboard.writeText` with a textarea fallback.
 */
export function createWebClipboardPort(): ClipboardPort {
  return {
    async writeText(text: string): Promise<boolean> {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch {
        // Fall through to execCommand fallback below.
      }

      if (typeof document === "undefined") return false;
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch {
        return false;
      }
    },
  };
}
