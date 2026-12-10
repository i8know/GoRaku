import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import type { PluginListenerHandle } from "@capacitor/core";
import { AIZOME_KON_HEX, ANDROID_WEBVIEW_ORIGIN, AUTH_CALLBACK_URL } from "../../core/mobileConfig";
import { sanitizeDeepLinkNextPath } from "../../core/authDeepLink";
import type { AuthRedirectPort } from "../ports";

export interface NativeAppUrlPlugin {
  addListener(
    eventName: "appUrlOpen",
    listenerFunc: (event: { url: string }) => void,
  ): Promise<PluginListenerHandle>;
  getLaunchUrl(): Promise<{ url: string } | undefined>;
}

export interface NativeBrowserPlugin {
  open(options: { url: string; toolbarColor?: string }): Promise<void>;
  close(): Promise<void>;
}

/**
 * Native Capacitor Android auth redirect adapter.
 *
 * - Builds custom-scheme callback URLs (`goraku://auth/callback`) so Supabase OAuth
 *   and email verification links return directly to GoRaku.
 * - Opens external auth URLs in Chrome Custom Tabs (`Browser.open`), because Google
 *   OAuth rejects embedded WebViews.
 * - Exposes both warm-start (`appUrlOpen`) and cold-start (`getLaunchUrl`) listeners.
 */
export function createNativeAuthRedirectPort(
  appPlugin: NativeAppUrlPlugin = App,
  browserPlugin: NativeBrowserPlugin = Browser,
): AuthRedirectPort {
  return {
    redirectTo(routePath = "/beranda"): string {
      const cleanNext = sanitizeDeepLinkNextPath(routePath, "/beranda");
      if (cleanNext === "/beranda") {
        return AUTH_CALLBACK_URL;
      }
      return `${AUTH_CALLBACK_URL}?next=${encodeURIComponent(cleanNext)}`;
    },

    getCurrentOrigin(): string {
      if (typeof window !== "undefined" && window.location?.origin) {
        return window.location.origin;
      }
      return ANDROID_WEBVIEW_ORIGIN;
    },

    getCurrentPathname(): string {
      if (typeof window !== "undefined" && window.location?.pathname) {
        return window.location.pathname;
      }
      return "/";
    },

    getCurrentHref(): string {
      if (typeof window !== "undefined" && window.location?.href) {
        return window.location.href;
      }
      return `${ANDROID_WEBVIEW_ORIGIN}/`;
    },

    async openExternal(url: string): Promise<void> {
      await browserPlugin.open({
        url,
        toolbarColor: AIZOME_KON_HEX,
      });
    },

    async closeExternal(): Promise<void> {
      try {
        await browserPlugin.close();
      } catch {
        // Browser may already be closed by the system after deep-link handoff.
      }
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

    onReturnUrl(listener: (url: string) => void): () => void {
      let disposed = false;
      let handle: PluginListenerHandle | null = null;

      void appPlugin
        .addListener("appUrlOpen", (ev) => {
          if (!disposed && ev?.url) {
            listener(ev.url);
          }
        })
        .then((h) => {
          if (disposed) {
            void h.remove().catch(() => {});
          } else {
            handle = h;
          }
        })
        .catch(() => {});

      return () => {
        disposed = true;
        if (handle) {
          void handle.remove().catch(() => {});
          handle = null;
        }
      };
    },

    async getInitialReturnUrl(): Promise<string | null> {
      try {
        const res = await appPlugin.getLaunchUrl();
        return res?.url ? res.url : null;
      } catch {
        return null;
      }
    },
  };
}
