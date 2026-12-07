/**
 * Single platform entrypoint for GoRaku.
 *
 * UI and application services MUST import platform capabilities exclusively from here
 * (never from `src/platform/web` or `src/platform/native`).
 * In M1, `selectDefaultAdapter` will switch to `createNativePlatformAdapter()` when
 * `Capacitor.isNativePlatform()` returns true.
 */

import type { PlatformAdapter } from "./ports";
import { createWebPlatformAdapter } from "./web";

export * from "./ports";

let activeAdapter: PlatformAdapter = createWebPlatformAdapter();

export function getPlatform(): PlatformAdapter {
  return activeAdapter;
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
  activeAdapter = createWebPlatformAdapter();
}
