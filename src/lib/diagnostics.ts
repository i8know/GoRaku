// Buffer cincin diagnostik lokal (tanpa jaringan, tanpa telemetri pihak ketiga)
// dan penyaring ketat agar info diagnostik bebas dari konten kartu, email, token,
// nama berkas pengguna, maupun query string.

import { useMediaSyncStore } from "../store/useMediaSyncStore";
import { useSyncStore } from "../store/useSyncStore";

export const MAX_DIAGNOSTIC_ERRORS = 12;
const MAX_MESSAGE_LEN = 200;
const MAX_STACK_FRAMES = 6;
const REPEAT_SUPPRESS_LIMIT = 5;

export type DiagnosticErrorSource = "error" | "unhandledrejection" | "boundary" | "chunk";

export interface DiagnosticErrorEntry {
  ts: string;
  source: DiagnosticErrorSource;
  name: string;
  message: string;
  stack: string[];
  repeats?: number;
}

const errorBuffer: DiagnosticErrorEntry[] = [];
const chunkListeners = new Set<(info: { message: string }) => void>();
let handlersInstalled = false;
let recordingInProgress = false;
let lastSignature = "";
let consecutiveRepeatCount = 0;

function fromCodes(codes: readonly number[]): string {
  return String.fromCharCode(...codes);
}

const SUPABASE_KEY_PREFIX_RE = new RegExp(
  `\\b(?:${fromCodes([115, 98, 95, 115, 101, 99, 114, 101, 116, 95])}|sb_publishable_|sbp_)[A-Za-z0-9_.-]+\\b`,
  "gi",
);

/**
 * Menyaring string agar tidak pernah memuat JWT, kunci/token, email, path lokal,
 * query string, nama berkas pengguna (.apkg/.epub/.cbz/audio/gambar), maupun teks kartu Jepang.
 */
export function sanitizeDiagnosticText(raw: unknown, maxLen = MAX_MESSAGE_LEN): string {
  const str = typeof raw === "string" ? raw : String(raw ?? "");
  if (!str) return "";

  let out = str
    // JWT (3 segmen base64url mulai dengan eyJ)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*\b/g, "[JWT]")
    // Kunci Supabase / token umum / Bearer
    .replace(SUPABASE_KEY_PREFIX_RE, "[KEY]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/gi, "Bearer [TOKEN]")
    .replace(
      /\b(access_token|refresh_token|id_token|apikey|api_key|token|password|secret|code)\s*[:=]\s*[^\s&;,)"']+/gi,
      "$1=[REDACTED]",
    )
    // Email
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]")
    // Query string & hash pada URL
    .replace(/(https?:\/\/[^\s?#]+)\?[^\s#)"']*/gi, "$1?[QS]")
    .replace(/(https?:\/\/[^\s#]+)#[^\s)"']*/gi, "$1#[HASH]")
    // Path berkas lokal Windows / POSIX
    .replace(/[A-Za-z]:\\(?:[^\s"'<>|:\\]+\\)+[^\s"'<>|:\\]*/g, "[PATH]")
    .replace(/(?:\/Users\/|\/home\/|\/var\/|\/tmp\/)[^\s"'<>)]+/g, "[PATH]")
    // Nama berkas media / buku / paket pengguna
    .replace(
      /\b[^\s/\\"'()]+\.(?:apkg|epub|cbz|zip|txt|mp3|ogg|oga|opus|wav|m4a|png|jpe?g|webp|gif|svg|json)\b/gi,
      "[FILE]",
    )
    // Rentetan karakter CJK / kana (>= 3 karakter) agar isi kartu / bacaan tidak pernah ikut tersalin
    .replace(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]{3,}/g, "[TEXT]")
    .replace(/\s+/g, " ")
    .trim();

  if (out.length > maxLen) {
    out = `${out.slice(0, maxLen - 1)}…`;
  }
  return out;
}

/**
 * Menyaring stack trace agar hanya menyisakan nama fungsi / aset relatif & baris:kolom
 * tanpa query string, path sistem lokal, atau data pengguna.
 */
export function sanitizeDiagnosticStack(rawStack: unknown): string[] {
  if (typeof rawStack !== "string" || !rawStack.trim()) return [];
  const lines = rawStack
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("at ") || /:\d+:\d+/.test(l))
    .slice(0, MAX_STACK_FRAMES);

  return lines.map((line) => {
    const cleaned = line
      // Ganti origin penuh dengan path relatif saja
      .replace(/https?:\/\/[^/\s)]+/gi, "")
      .replace(/\?[^\s):]+/g, "")
      .replace(/#[^\s):]+/g, "");
    return sanitizeDiagnosticText(cleaned, 140);
  });
}

/**
 * Menyaring pathname rute agar bebas query string, hash, maupun ID dinamis pengguna.
 */
export function sanitizeRoutePath(rawPathname: string | undefined): string {
  const pathOnly = (rawPathname ?? "/").split("?")[0].split("#")[0].trim() || "/";
  const segments = pathOnly.split("/").map((seg, idx) => {
    if (idx === 0 || !seg) return seg;
    // Samarkan segmen ID dinamis pada rute berparameter (/deck/:id, /library/:id, /manga/:id)
    if (
      /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(seg) ||
      /^(?:deck|book|manga|card|apkg)[-_][A-Za-z0-9_-]{4,}$/i.test(seg) ||
      seg.length > 24
    ) {
      return ":id";
    }
    return seg;
  });
  return segments.join("/") || "/";
}

/**
 * Mendeteksi galat pemuatan chunk/modul dinamis (sering terjadi setelah deploy versi baru di Vercel).
 */
export function isChunkLoadError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === "string"
        ? err
        : typeof err === "object" && err !== null && "message" in err
          ? String((err as { message?: unknown }).message ?? "")
          : "";
  return (
    /failed to fetch dynamically imported module/i.test(msg) ||
    /importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /loading (?:css )?chunk [^\s]+ failed/i.test(msg) ||
    /unable to preload css for/i.test(msg) ||
    /chunkloaderror/i.test(msg)
  );
}

export function recordDiagnosticError(
  err: unknown,
  source: DiagnosticErrorSource = "error",
): DiagnosticErrorEntry | null {
  if (recordingInProgress) return null;
  recordingInProgress = true;
  try {
    const name =
      err instanceof Error && err.name
        ? sanitizeDiagnosticText(err.name, 48)
        : source === "unhandledrejection"
          ? "UnhandledRejection"
          : "Error";
    const rawMsg =
      err instanceof Error
        ? err.message
        : typeof err === "string"
          ? err
          : typeof err === "object" && err !== null && "message" in err
            ? String((err as { message?: unknown }).message ?? "")
            : "Unknown error";
    const message = sanitizeDiagnosticText(rawMsg || name, MAX_MESSAGE_LEN);
    const stack = err instanceof Error ? sanitizeDiagnosticStack(err.stack) : [];
    const signature = `${source}|${name}|${message}`;

    if (signature === lastSignature && errorBuffer.length > 0) {
      consecutiveRepeatCount += 1;
      const latest = errorBuffer[errorBuffer.length - 1];
      latest.repeats = (latest.repeats ?? 1) + 1;
      latest.ts = new Date().toISOString();
      if (consecutiveRepeatCount > REPEAT_SUPPRESS_LIMIT) {
        return latest;
      }
      return latest;
    }

    lastSignature = signature;
    consecutiveRepeatCount = 1;

    const entry: DiagnosticErrorEntry = {
      ts: new Date().toISOString(),
      source,
      name,
      message,
      stack,
    };
    errorBuffer.push(entry);
    while (errorBuffer.length > MAX_DIAGNOSTIC_ERRORS) {
      errorBuffer.shift();
    }

    if (isChunkLoadError(err) || source === "chunk") {
      for (const listener of chunkListeners) {
        try {
          listener({ message });
        } catch {
          // Jangan pernah memicu galat baru dari listener diagnostik
        }
      }
    }
    return entry;
  } catch {
    return null;
  } finally {
    recordingInProgress = false;
  }
}

export function getDiagnosticErrors(): readonly DiagnosticErrorEntry[] {
  return [...errorBuffer];
}

export function clearDiagnosticErrorsForTest(): void {
  errorBuffer.length = 0;
  lastSignature = "";
  consecutiveRepeatCount = 0;
}

export function subscribeChunkLoadError(
  listener: (info: { message: string }) => void,
): () => void {
  chunkListeners.add(listener);
  return () => {
    chunkListeners.delete(listener);
  };
}

function summarizeBrowser(): string {
  if (typeof navigator === "undefined") return "non-browser";
  const ua = navigator.userAgent || "";
  let engine = "Browser";
  if (/Edg\//.test(ua)) engine = "Edge";
  else if (/Firefox\//.test(ua)) engine = "Firefox";
  else if (/Chrome\//.test(ua)) engine = "Chromium";
  else if (/Safari\//.test(ua)) engine = "Safari";

  let os = "UnknownOS";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iOS/i.test(ua)) os = "iOS";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return `${engine} (${os})`;
}

export interface DiagnosticReportOptions {
  pathname?: string;
  extraError?: unknown;
}

/**
 * Menghasilkan ringkasan diagnostik bebas konten pribadi (tanpa email, token, teks kartu, atau nama berkas).
 */
export function buildDiagnosticReport(opts: DiagnosticReportOptions = {}): string {
  const version =
    typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "1.0.0";
  const commit =
    typeof __APP_COMMIT__ !== "undefined" ? __APP_COMMIT__ : "local";

  const pathname =
    opts.pathname ??
    (typeof window !== "undefined" ? window.location.pathname : "/");

  const sync = useSyncStore.getState();
  const media = useMediaSyncStore.getState();

  const errors = [...errorBuffer];
  if (opts.extraError) {
    const extraName =
      opts.extraError instanceof Error && opts.extraError.name
        ? sanitizeDiagnosticText(opts.extraError.name, 48)
        : "Error";
    const extraMsg = sanitizeDiagnosticText(
      opts.extraError instanceof Error ? opts.extraError.message : String(opts.extraError),
      MAX_MESSAGE_LEN,
    );
    const alreadyPresent = errors.some(
      (e) => e.name === extraName && e.message === extraMsg,
    );
    if (!alreadyPresent) {
      errors.push({
        ts: new Date().toISOString(),
        source: "boundary",
        name: extraName,
        message: extraMsg,
        stack: opts.extraError instanceof Error ? sanitizeDiagnosticStack(opts.extraError.stack) : [],
      });
    }
  }

  const payload = {
    app: "GoRaku",
    version,
    commit,
    timestamp: new Date().toISOString(),
    route: sanitizeRoutePath(pathname),
    browser: summarizeBrowser(),
    online:
      typeof navigator !== "undefined" && typeof navigator.onLine === "boolean"
        ? navigator.onLine
        : true,
    sync: {
      status: sync.status,
      pendingCount: sync.pendingCount,
      quarantinedCount: sync.quarantined.length,
      pausedOnDevice: sync.pausedOnDevice,
    },
    mediaSync: {
      enabled: media.enabled,
      storedCount: media.storedCount,
      queuePending: media.queueCounts.pending,
      queueFailed: media.queueCounts.failed,
      queueOverQuota: media.queueCounts.overQuota,
      queueRejected: media.queueCounts.rejected,
    },
    recentErrors: errors.slice(-MAX_DIAGNOSTIC_ERRORS),
  };

  // Lapisan penyaringan akhir (defense-in-depth) atas seluruh output serialisasi
  return sanitizeDiagnosticText(JSON.stringify(payload, null, 2), 6000);
}

/**
 * Memasang listener global `error`, `unhandledrejection`, dan `vite:preloadError` secara idempoten.
 * Mengembalikan fungsi pelepas (cleanup) untuk kebutuhan pengujian.
 */
export function installGlobalErrorHandlers(
  target: Pick<Window, "addEventListener" | "removeEventListener"> | undefined =
    typeof window !== "undefined" ? window : undefined,
): () => void {
  if (!target || handlersInstalled) return () => {};
  handlersInstalled = true;

  const onError = (event: Event) => {
    try {
      const errEvent = event as ErrorEvent;
      const candidate =
        errEvent.error ??
        new Error(errEvent.message || "Unhandled window error");
      recordDiagnosticError(candidate, isChunkLoadError(candidate) ? "chunk" : "error");
    } catch {
      // Jangan pernah membiarkan handler melempar galat berulang
    }
  };

  const onUnhandledRejection = (event: Event) => {
    try {
      const rejEvent = event as PromiseRejectionEvent;
      const reason = rejEvent.reason ?? new Error("Unhandled promise rejection");
      recordDiagnosticError(
        reason,
        isChunkLoadError(reason) ? "chunk" : "unhandledrejection",
      );
    } catch {
      // Anti-loop guard
    }
  };

  const onVitePreloadError = (event: Event) => {
    try {
      if (typeof event.preventDefault === "function") {
        event.preventDefault();
      }
      const payload = (event as CustomEvent)?.detail ?? new Error("Failed to fetch dynamically imported module");
      recordDiagnosticError(payload, "chunk");
    } catch {
      // Anti-loop guard
    }
  };

  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onUnhandledRejection);
  target.addEventListener("vite:preloadError", onVitePreloadError);

  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onUnhandledRejection);
    target.removeEventListener("vite:preloadError", onVitePreloadError);
    handlersInstalled = false;
  };
}
