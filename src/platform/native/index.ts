import type { PlatformAdapter } from "../ports";

/**
 * Error thrown by unimplemented native Capacitor stubs during M0.
 * Replaced with Capacitor plugins in M1 when `Capacitor.isNativePlatform()` is true.
 */
export class NotImplementedError extends Error {
  constructor(capability: string) {
    super(`NotImplemented: native platform capability "${capability}" is scheduled for M1.`);
    this.name = "NotImplementedError";
  }
}

function notImplemented(capability: string): never {
  throw new NotImplementedError(capability);
}

/**
 * Native Capacitor adapter stub (M0 only).
 * Every method throws `NotImplementedError` so M1 can plug in real native implementations incrementally.
 */
export function createNativePlatformAdapter(): PlatformAdapter {
  return {
    kind: "native",
    storage: {
      getItem: () => notImplemented("storage.getItem"),
      setItem: () => notImplemented("storage.setItem"),
      setItemStrict: () => notImplemented("storage.setItemStrict"),
      removeItem: () => notImplemented("storage.removeItem"),
      keys: () => notImplemented("storage.keys"),
    },
    secureStorage: {
      getItem: () => notImplemented("secureStorage.getItem"),
      setItem: () => notImplemented("secureStorage.setItem"),
      removeItem: () => notImplemented("secureStorage.removeItem"),
    },
    files: {
      pickFiles: () => notImplemented("files.pickFiles"),
      saveFile: () => notImplemented("files.saveFile"),
      shareFile: () => notImplemented("files.shareFile"),
      createBlobUrl: () => notImplemented("files.createBlobUrl"),
      revokeBlobUrl: () => notImplemented("files.revokeBlobUrl"),
    },
    clipboard: {
      writeText: () => notImplemented("clipboard.writeText"),
    },
    notifications: {
      getPermission: () => notImplemented("notifications.getPermission"),
      requestPermission: () => notImplemented("notifications.requestPermission"),
      schedule: () => notImplemented("notifications.schedule"),
      cancel: () => notImplemented("notifications.cancel"),
    },
    authRedirect: {
      redirectTo: () => notImplemented("authRedirect.redirectTo"),
      getCurrentOrigin: () => notImplemented("authRedirect.getCurrentOrigin"),
      getCurrentPathname: () => notImplemented("authRedirect.getCurrentPathname"),
      getCurrentHref: () => notImplemented("authRedirect.getCurrentHref"),
      openExternal: () => notImplemented("authRedirect.openExternal"),
      reload: () => notImplemented("authRedirect.reload"),
      assign: () => notImplemented("authRedirect.assign"),
      onReturnUrl: () => notImplemented("authRedirect.onReturnUrl"),
    },
    ocr: {
      isAvailable: () => notImplemented("ocr.isAvailable"),
      recognize: () => notImplemented("ocr.recognize"),
    },
    lifecycle: {
      isOnline: () => notImplemented("lifecycle.isOnline"),
      isVisible: () => notImplemented("lifecycle.isVisible"),
      subscribe: () => notImplemented("lifecycle.subscribe"),
      matchMedia: () => notImplemented("lifecycle.matchMedia"),
    },
  };
}
