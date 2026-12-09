import { normalizeBasePath, resolveBaseAssetHref } from "../../core/basePath";
import type { AuthRedirectPort } from "../ports";

/**
 * Web auth redirect and top-level navigation adapter.
 * Produces byte-identical URLs to the previous `getAuthRedirectUrl` implementation.
 */
export function createWebAuthRedirectPort(): AuthRedirectPort {
  const getCurrentOrigin = (): string =>
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://localhost";

  return {
    redirectTo(routePath = "/beranda"): string {
      const origin = getCurrentOrigin();
      const base = normalizeBasePath(
        typeof import.meta !== "undefined" ? import.meta.env?.BASE_URL : "/",
      );
      const cleanRoute = routePath.startsWith("/") ? routePath : `/${routePath}`;
      const pathWithBase = resolveBaseAssetHref(cleanRoute, base);
      return `${origin.replace(/\/+$/, "")}${pathWithBase}`;
    },

    getCurrentOrigin,

    getCurrentPathname(): string {
      if (typeof window === "undefined" || !window.location?.pathname) return "/";
      return window.location.pathname;
    },

    getCurrentHref(): string {
      if (typeof window === "undefined" || !window.location?.href) {
        return "http://localhost/";
      }
      return window.location.href;
    },

    async openExternal(url: string): Promise<void> {
      if (typeof window === "undefined") return;
      window.open(url, "_blank", "noopener,noreferrer");
    },

    reload(): void {
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    },

    assign(url: string): void {
      if (typeof window !== "undefined") {
        window.location.assign(url);
      }
    },

    onReturnUrl(_listener: (url: string) => void): () => void {
      // Web handles OAuth/email callbacks directly via browser navigation + detectSessionInUrl.
      return () => {};
    },
  };
}
