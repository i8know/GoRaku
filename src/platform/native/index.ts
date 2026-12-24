import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import { AIZOME_KON_HEX, AIZOME_SUMI_HEX } from "../../core/mobileConfig";
import { createWebClipboardPort } from "../web/clipboard";
import { createWebOcrPort } from "../web/ocr";
import type { PlatformAdapter } from "../ports";
import { createNativeAuthRedirectPort } from "./authRedirect";
import { createNativeFilePort } from "./files";
import { createNativeLifecyclePort } from "./lifecycle";
import { createNativeNotificationPort } from "./notifications";
import { createNativeSecureStoragePort, createNativeStoragePort } from "./storage";

export { createNativeAuthRedirectPort } from "./authRedirect";
export { createNativeFilePort } from "./files";
export { createNativeLifecyclePort } from "./lifecycle";
export { createNativeNotificationPort } from "./notifications";
export { createNativeSecureStoragePort, createNativeStoragePort } from "./storage";

/**
 * Updates the native Android status bar background to match Washi (light) or Sumi-Ai (dark) mode.
 * Safe no-op outside native runtime or on Android 15+ edge-to-edge bars.
 */
export async function setNativeStatusBarTheme(theme: "light" | "dark"): Promise<void> {
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({
      color: theme === "dark" ? AIZOME_SUMI_HEX : AIZOME_KON_HEX,
    });
  } catch {
    // Ignore on Android 15+ where edge-to-edge handles bar background automatically or outside native
  }
}

/**
 * Configures native Android Aizome status bar styling and hides the splash screen
 * once the React tree is mounted. Safe no-op outside native runtime.
 */
export async function initNativeShell(theme: "light" | "dark" = "light"): Promise<void> {
  await setNativeStatusBarTheme(theme);
  try {
    await SplashScreen.hide();
  } catch {
    // Ignore outside native container
  }
}

/**
 * Full native Capacitor Android platform adapter (M1).
 */
export function createNativePlatformAdapter(): PlatformAdapter {
  return {
    kind: "native",
    storage: createNativeStoragePort(),
    secureStorage: createNativeSecureStoragePort(),
    files: createNativeFilePort(),
    clipboard: createWebClipboardPort(),
    notifications: createNativeNotificationPort(),
    authRedirect: createNativeAuthRedirectPort(),
    ocr: createWebOcrPort(),
    lifecycle: createNativeLifecyclePort(),
  };
}
