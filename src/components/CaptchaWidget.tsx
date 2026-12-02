import { useEffect, useRef, useState } from "react";
import { Button, Icon } from "../ui";
import {
  getCaptchaSiteKey,
  isCaptchaEnabled,
  loadTurnstileScript,
} from "../lib/captcha";

export type CaptchaWidgetState = "idle" | "loading" | "ready" | "verified" | "error";

export interface CaptchaWidgetProps {
  /** Override site key untuk pengujian; bawaan membaca `VITE_CAPTCHA_SITE_KEY`. */
  siteKeyOverride?: string;
  /** Status awal (hanya untuk uji render keadaan gagal/siap). */
  initialStateForTest?: CaptchaWidgetState;
  /** Naikkan angka ini untuk mereset token sekali pakai sesudah submit / ganti mode. */
  resetTick?: number;
  onTokenChange: (token: string | null) => void;
}

export default function CaptchaWidget({
  siteKeyOverride,
  initialStateForTest,
  resetTick = 0,
  onTokenChange,
}: CaptchaWidgetProps) {
  const siteKey = getCaptchaSiteKey(siteKeyOverride);
  const enabled = isCaptchaEnabled(siteKeyOverride);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  onTokenChangeRef.current = onTokenChange;

  const [state, setState] = useState<CaptchaWidgetState>(
    initialStateForTest ?? (enabled ? "loading" : "idle"),
  );
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!enabled || !siteKey) return;
    let alive = true;
    setState("loading");
    onTokenChangeRef.current(null);

    void loadTurnstileScript()
      .then((api) => {
        if (!alive || !containerRef.current) return;
        containerRef.current.innerHTML = "";
        setState("ready");
        widgetIdRef.current = api.render(containerRef.current, {
          sitekey: siteKey,
          theme: "light",
          language: "id",
          callback: (token: string) => {
            if (!alive) return;
            setState("verified");
            onTokenChangeRef.current(token);
          },
          "expired-callback": () => {
            if (!alive) return;
            setState("ready");
            onTokenChangeRef.current(null);
          },
          "timeout-callback": () => {
            if (!alive) return;
            setState("error");
            onTokenChangeRef.current(null);
          },
          "error-callback": () => {
            if (!alive) return;
            setState("error");
            onTokenChangeRef.current(null);
          },
        });
      })
      .catch(() => {
        if (!alive) return;
        setState("error");
        onTokenChangeRef.current(null);
      });

    return () => {
      alive = false;
      if (widgetIdRef.current && typeof window !== "undefined" && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Abaikan galat pembersihan widget
        }
      }
      widgetIdRef.current = null;
    };
  }, [enabled, siteKey, retryTick]);

  useEffect(() => {
    if (!enabled || resetTick === 0) return;
    onTokenChangeRef.current(null);
    if (widgetIdRef.current && typeof window !== "undefined" && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        setState("ready");
      } catch {
        setRetryTick((n) => n + 1);
      }
    }
  }, [enabled, resetTick]);

  if (!enabled) return null;

  return (
    <div
      className="mb-3 rounded-xl border border-[var(--garis)] bg-[var(--tsuki)] p-3"
      role="group"
      aria-label="Verifikasi keamanan anti-bot"
    >
      <div
        ref={containerRef}
        className="min-h-[65px] flex items-center justify-center"
      />
      <div className="mt-1.5 text-xs text-[var(--tinta-2)]" role="status" aria-live="polite">
        {state === "loading" && <span>Memuat verifikasi keamanan…</span>}
        {state === "verified" && (
          <span className="text-[var(--kon)] font-medium">Verifikasi keamanan selesai.</span>
        )}
        {state === "error" && (
          <div className="space-y-2">
            <p className="m-0 text-[var(--shu)] font-medium">
              Verifikasi keamanan (Cloudflare Turnstile) gagal dimuat atau diblokir oleh ekstensi
              peramban. Izinkan <code>challenges.cloudflare.com</code> lalu muat ulang verifikasi.
            </p>
            <Button
              className="outline-button"
              onClick={() => setRetryTick((n) => n + 1)}
            >
              <Icon name="refresh" size={14} /> Muat ulang verifikasi
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
