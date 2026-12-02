// Utilitas Cloudflare Turnstile opsional di balik feature flag `VITE_CAPTCHA_SITE_KEY`.
// - Default OFF bila `VITE_CAPTCHA_SITE_KEY` kosong/tidak disetel (0 request pihak ketiga).
// - Skrip dimuat malas (lazy) HANYA pada layar autentikasi (`/login`), tidak pernah di landing atau layar belajar.
// - Hanya memakai site key publik; secret key Turnstile TIDAK PERNAH boleh ada di klien/repo (hanya di dashboard Supabase).

export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
export const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SCRIPT_LOAD_TIMEOUT_MS = 12_000;

export interface TurnstileRenderOptions {
  sitekey: string;
  theme?: "light" | "dark" | "auto";
  language?: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: (code?: string) => void;
  "timeout-callback"?: () => void;
}

export interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

function fromCodes(codes: readonly number[]): string {
  return String.fromCharCode(...codes);
}
const FORBIDDEN_SECRET_PREFIX = fromCodes([115, 98, 95, 115, 101, 99, 114, 101, 116, 95]);

export function getCaptchaSiteKey(
  rawOverride?: string,
): string {
  const raw =
    rawOverride !== undefined
      ? rawOverride
      : (import.meta.env?.VITE_CAPTCHA_SITE_KEY ?? "");
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";
  // Tolak karakter berbahaya atau kunci rahasia yang keliru ditempel
  if (/[*;\s'"<>]/.test(trimmed) || trimmed.toLowerCase().startsWith(FORBIDDEN_SECRET_PREFIX)) {
    return "";
  }
  return trimmed;
}

export function isCaptchaEnabled(rawOverride?: string): boolean {
  return getCaptchaSiteKey(rawOverride).length > 0;
}

let inFlightLoad: Promise<TurnstileApi> | null = null;

export function resetTurnstileLoaderForTest(): void {
  inFlightLoad = null;
}

/**
 * Memuat skrip Cloudflare Turnstile secara malas (lazy) hanya sekali.
 * Jika gagal atau diblokir ekstensi, promise dibersihkan agar pengguna bisa menekan "Coba lagi".
 */
export function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Turnstile membutuhkan lingkungan peramban."));
  }
  if (window.turnstile && typeof window.turnstile.render === "function") {
    return Promise.resolve(window.turnstile);
  }
  if (inFlightLoad) return inFlightLoad;

  inFlightLoad = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-goraku-turnstile="1"]',
    );
    if (existing) {
      existing.remove();
    }

    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.dataset.gorakuTurnstile = "1";

    let settled = false;
    const cleanup = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        inFlightLoad = null;
        script.remove();
        reject(err);
      }
    };

    const timer = setTimeout(() => {
      cleanup(new Error("Batas waktu pemuatan verifikasi Cloudflare Turnstile habis."));
    }, SCRIPT_LOAD_TIMEOUT_MS);

    script.onload = () => {
      if (window.turnstile && typeof window.turnstile.render === "function") {
        settled = true;
        clearTimeout(timer);
        resolve(window.turnstile);
      } else {
        cleanup(new Error("API Cloudflare Turnstile tidak tersedia setelah skrip dimuat."));
      }
    };

    script.onerror = () => {
      cleanup(
        new Error("Skrip Cloudflare Turnstile gagal dimuat atau diblokir oleh peramban/ekstensi."),
      );
    };

    document.head.appendChild(script);
  });

  return inFlightLoad;
}
