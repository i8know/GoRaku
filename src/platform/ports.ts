/**
 * Platform port contracts for GoRaku (M0).
 *
 * All UI and application services depend only on these interfaces via `src/platform`.
 * Concrete browser implementations live in `src/platform/web/*`; native Capacitor
 * stubs live in `src/platform/native/*` and will be wired in M1.
 */

export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  /** Writes to persistent storage and rethrows QuotaExceededError / SecurityError instead of swallowing. */
  setItemStrict(key: string, value: string): void;
  removeItem(key: string): void;
  keys(): string[];
}

export interface SecureStoragePort {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
}

export interface FilePickOptions {
  accept?: string;
  multiple?: boolean;
  directory?: boolean;
}

export interface FileShareOptions {
  title?: string;
  text?: string;
  url?: string;
  file?: File;
}

export interface FilePort {
  pickFiles(options?: FilePickOptions): Promise<File[]>;
  saveFile(blob: Blob, filename: string): Promise<void>;
  shareFile(options: FileShareOptions): Promise<boolean>;
  createBlobUrl(blob: Blob): string;
  revokeBlobUrl(url: string): void;
}

export interface ClipboardPort {
  writeText(text: string): Promise<boolean>;
}

export type NotificationPermissionState = "granted" | "denied" | "prompt" | "unsupported";

export interface NotificationScheduleOptions {
  id: number;
  title: string;
  body: string;
  at: Date;
}

export interface NotificationPort {
  getPermission(): Promise<NotificationPermissionState>;
  requestPermission(): Promise<Exclude<NotificationPermissionState, "prompt">>;
  schedule(options: NotificationScheduleOptions): Promise<boolean>;
  cancel(id: number): Promise<void>;
}

export interface AuthRedirectPort {
  redirectTo(path?: string): string;
  getCurrentOrigin(): string;
  getCurrentPathname(): string;
  getCurrentHref(): string;
  openExternal(url: string): Promise<void>;
  reload(): void;
  assign(url: string): void;
  onReturnUrl(listener: (url: string) => void): () => void;
}

export interface OcrResult {
  text: string;
  confidence?: number;
}

export interface OcrPort {
  isAvailable(): boolean;
  recognize(image: Blob | string, options?: { lang?: string }): Promise<OcrResult>;
}

export type LifecycleEvent =
  | { type: "foreground" }
  | { type: "background" }
  | { type: "online" }
  | { type: "offline" }
  | { type: "back-button" };

export interface MediaQueryHandle {
  readonly matches: boolean;
  subscribe(listener: (matches: boolean) => void): () => void;
}

export interface LifecyclePort {
  isOnline(): boolean;
  isVisible(): boolean;
  subscribe(listener: (event: LifecycleEvent) => void): () => void;
  matchMedia(query: string): MediaQueryHandle;
}

export interface PlatformAdapter {
  readonly kind: "web" | "native";
  readonly storage: StoragePort;
  readonly secureStorage: SecureStoragePort;
  readonly files: FilePort;
  readonly clipboard: ClipboardPort;
  readonly notifications: NotificationPort;
  readonly authRedirect: AuthRedirectPort;
  readonly ocr: OcrPort;
  readonly lifecycle: LifecyclePort;
}
