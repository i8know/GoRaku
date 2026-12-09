import { App } from "@capacitor/app";
import type { PluginListenerHandle } from "@capacitor/core";
import { createWebLifecyclePort } from "../web/lifecycle";
import type { LifecycleEvent, LifecyclePort, MediaQueryHandle } from "../ports";

export interface NativeAppLifecyclePlugin {
  addListener(
    eventName: "appStateChange",
    listenerFunc: (state: { isActive: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "backButton",
    listenerFunc: (event: { canGoBack: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  minimizeApp(): Promise<void>;
}

/**
 * Native Capacitor Android lifecycle adapter.
 * Bridges `@capacitor/app` foreground/background state and hardware Back button events
 * alongside WebView online/offline and `matchMedia` listeners.
 */
export function createNativeLifecyclePort(
  appPlugin: NativeAppLifecyclePlugin = App,
): LifecyclePort {
  const web = createWebLifecyclePort();
  let active = true;

  return {
    isOnline(): boolean {
      return web.isOnline();
    },

    isVisible(): boolean {
      return active && web.isVisible();
    },

    subscribe(listener: (event: LifecycleEvent) => void): () => void {
      let disposed = false;
      const handles: PluginListenerHandle[] = [];

      const unsubWeb = web.subscribe((ev) => {
        if (ev.type === "online" || ev.type === "offline") {
          listener(ev);
        }
      });

      const register = async () => {
        try {
          const stateHandle = await appPlugin.addListener("appStateChange", ({ isActive }) => {
            active = isActive;
            listener({ type: isActive ? "foreground" : "background" });
          });
          if (disposed) {
            await stateHandle.remove();
          } else {
            handles.push(stateHandle);
          }
        } catch {
          // Ignore when running outside native container
        }

        try {
          const backHandle = await appPlugin.addListener("backButton", () => {
            listener({ type: "back-button" });
          });
          if (disposed) {
            await backHandle.remove();
          } else {
            handles.push(backHandle);
          }
        } catch {
          // Ignore when running outside native container
        }
      };

      void register();

      return () => {
        disposed = true;
        unsubWeb();
        for (const h of handles) {
          void h.remove().catch(() => {});
        }
        handles.length = 0;
      };
    },

    matchMedia(query: string): MediaQueryHandle {
      return web.matchMedia(query);
    },

    async minimizeApp(): Promise<void> {
      try {
        await appPlugin.minimizeApp();
      } catch {
        // Ignore outside Android runtime
      }
    },
  };
}
