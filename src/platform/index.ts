/**
 * Single platform entrypoint for GoRaku.
 *
 * UI and application services MUST import platform capabilities exclusively from here
 * (never from `src/platform/web` or `src/platform/native`).
 * Automatically selects the native Capacitor Android adapter when
 * `Capacitor.isNativePlatform()` returns true, and the web adapter otherwise.
 */

import { Capacitor } from "@capacitor/core";
import type { PlatformAdapter } from "./ports";
import { createNativePlatformAdapter, initNativeShell, setNativeStatusBarTheme } from "./native";
import { createWebPlatformAdapter } from "./web";

export * from "./ports";

function selectDefaultAdapter(): PlatformAdapter {
  try {
    if (typeof Capacitor?.isNativePlatform === "function" && Capacitor.isNativePlatform()) {
      return createNativePlatformAdapter();
    }
  } catch {
    // Fall back to web adapter in non-browser/SSR/test environments.
  }
  return createWebPlatformAdapter();
}

let activeAdapter: PlatformAdapter = selectDefaultAdapter();

export function getPlatform(): PlatformAdapter {
  return activeAdapter;
}

/**
 * Initializes native Android chrome (StatusBar & SplashScreen) when running natively.
 * Strict no-op on web.
 */
export async function initPlatformShell(): Promise<void> {
  if (activeAdapter.kind !== "native") return;
  const theme =
    typeof document !== "undefined" && document.documentElement.dataset.theme === "dark"
      ? "dark"
      : "light";
  await initNativeShell(theme);
}

/**
 * Syncs the native Android StatusBar color when the user toggles Washi/Sumi-Ai theme.
 * Strict no-op on web.
 */
export function syncPlatformStatusBar(theme: "light" | "dark"): void {
  if (activeAdapter.kind !== "native") return;
  void setNativeStatusBarTheme(theme);
}

/**
 * Proxy forwarding all port lookups to the currently active adapter so tests
 * calling `setPlatformAdapter(...)` transparently override every consumer.
 */
export const platform: PlatformAdapter = {
  get kind() {
    return activeAdapter.kind;
  },
  get storage() {
    return activeAdapter.storage;
  },
  get secureStorage() {
    return activeAdapter.secureStorage;
  },
  get files() {
    return activeAdapter.files;
  },
  get clipboard() {
    return activeAdapter.clipboard;
  },
  get notifications() {
    return activeAdapter.notifications;
  },
  get authRedirect() {
    return activeAdapter.authRedirect;
  },
  get ocr() {
    return activeAdapter.ocr;
  },
  get lifecycle() {
    return activeAdapter.lifecycle;
  },
};

export function setPlatformAdapter(adapter: PlatformAdapter): void {
  activeAdapter = adapter;
}

export function resetPlatformAdapter(): void {
  activeAdapter = selectDefaultAdapter();
}
