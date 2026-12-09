import type { LifecycleEvent, LifecyclePort, MediaQueryHandle } from "../ports";

/**
 * Web lifecycle adapter bridging `visibilitychange`, `online`/`offline`, and `matchMedia`.
 */
export function createWebLifecyclePort(): LifecyclePort {
  return {
    isOnline(): boolean {
      if (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean") {
        return true;
      }
      return navigator.onLine;
    },

    isVisible(): boolean {
      if (typeof document === "undefined" || typeof document.visibilityState !== "string") {
        return true;
      }
      return document.visibilityState === "visible";
    },

    subscribe(listener: (event: LifecycleEvent) => void): () => void {
      const onVisibility = () => {
        if (typeof document === "undefined") return;
        listener({
          type: document.visibilityState === "hidden" ? "background" : "foreground",
        });
      };
      const onOnline = () => listener({ type: "online" });
      const onOffline = () => listener({ type: "offline" });
      const onPageHide = () => listener({ type: "background" });

      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVisibility);
      }
      if (typeof window !== "undefined") {
        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
        window.addEventListener("pagehide", onPageHide);
      }

      return () => {
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", onVisibility);
        }
        if (typeof window !== "undefined") {
          window.removeEventListener("online", onOnline);
          window.removeEventListener("offline", onOffline);
          window.removeEventListener("pagehide", onPageHide);
        }
      };
    },

    matchMedia(query: string): MediaQueryHandle {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return {
          matches: false,
          subscribe: () => () => {},
        };
      }
      const mql = window.matchMedia(query);
      return {
        get matches() {
          return mql.matches;
        },
        subscribe(listener: (matches: boolean) => void): () => void {
          const handler = (ev: MediaQueryListEvent) => listener(ev.matches);
          if (typeof mql.addEventListener === "function") {
            mql.addEventListener("change", handler);
            return () => mql.removeEventListener("change", handler);
          }
          // Legacy Safari <14 fallback
          const legacy = mql as MediaQueryList & {
            addListener?: (cb: (ev: MediaQueryListEvent) => void) => void;
            removeListener?: (cb: (ev: MediaQueryListEvent) => void) => void;
          };
          legacy.addListener?.(handler);
          return () => legacy.removeListener?.(handler);
        },
      };
    },
  };
}
