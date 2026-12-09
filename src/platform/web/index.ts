import type { PlatformAdapter } from "../ports";
import { createWebAuthRedirectPort } from "./authRedirect";
import { createWebClipboardPort } from "./clipboard";
import { createWebFilePort } from "./files";
import { createWebLifecyclePort } from "./lifecycle";
import { createWebNotificationPort } from "./notifications";
import { createWebOcrPort } from "./ocr";
import { createWebSecureStoragePort, createWebStoragePort } from "./storage";

export function createWebPlatformAdapter(): PlatformAdapter {
  return {
    kind: "web",
    storage: createWebStoragePort(),
    secureStorage: createWebSecureStoragePort(),
    files: createWebFilePort(),
    clipboard: createWebClipboardPort(),
    notifications: createWebNotificationPort(),
    authRedirect: createWebAuthRedirectPort(),
    ocr: createWebOcrPort(),
    lifecycle: createWebLifecyclePort(),
  };
}
