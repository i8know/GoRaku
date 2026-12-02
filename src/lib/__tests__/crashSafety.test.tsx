import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import ErrorBoundary, { ErrorFallbackView } from "../../components/ErrorBoundary";
import {
  buildDiagnosticReport,
  clearDiagnosticErrorsForTest,
  getDiagnosticErrors,
  installGlobalErrorHandlers,
  isChunkLoadError,
  MAX_DIAGNOSTIC_ERRORS,
  recordDiagnosticError,
  sanitizeDiagnosticText,
  sanitizeRoutePath,
  subscribeChunkLoadError,
} from "../diagnostics";

describe("B4 Task 1 — Error Boundary, Global Handlers & Diagnostik Bebas Rahasia", () => {
  afterEach(() => {
    clearDiagnosticErrorsForTest();
  });

  it("1) ErrorBoundary menangkap galat render dan merender layar pemulihan tenang (maks 1 tombol --shu)", () => {
    const boom = new Error("Render crash internal");
    const derived = ErrorBoundary.getDerivedStateFromError(boom);
    expect(derived.hasError).toBe(true);
    expect(derived.error).toBe(boom);

    const boundary = new ErrorBoundary({ scope: "app", children: null });
    boundary.componentDidCatch(boom);
    expect(getDiagnosticErrors().length).toBe(1);
    expect(getDiagnosticErrors()[0].source).toBe("boundary");

    const html = renderToString(
      <ErrorFallbackView scope="app" error={boom} onGoHome={() => {}} />,
    );
    expect(html).toContain("Terjadi gangguan tak terduga");
    expect(html).toContain("Muat ulang");
    expect(html).toContain("Kembali ke beranda");
    expect(html).toContain("Salin info diagnostik");
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('aria-live="polite"');
    // Maksimal 1 aksi utama (--shu / pg-primary)
    expect((html.match(/class="[^"]*pg-primary[^"]*"/g) ?? []).length).toBe(1);

    const readerHtml = renderToString(
      <ErrorFallbackView scope="reader" error={boom} onGoHome={() => {}} />,
    );
    expect(readerHtml).toContain("Pembaca mengalami kendala");
  });

  it("2) Galat chunk-load pasca-deploy terdeteksi dan menawarkan muat ulang satu klik", () => {
    const chunkErr = new TypeError(
      "Failed to fetch dynamically imported module: https://goraku-beta.vercel.app/assets/Decks-abc123.js",
    );
    expect(isChunkLoadError(chunkErr)).toBe(true);
    expect(isChunkLoadError(new Error("ChunkLoadError: Loading chunk 12 failed"))).toBe(true);
    expect(isChunkLoadError(new Error("Network timeout biasa"))).toBe(false);

    const html = renderToString(
      <ErrorFallbackView scope="app" error={chunkErr} onGoHome={() => {}} />,
    );
    expect(html).toContain("Pembaruan aplikasi perlu dimuat ulang");
    expect(html).toContain("Muat ulang");
  });

  it("3) Info diagnostik menyensor total JWT, kunci, email, query string, path, nama berkas, dan teks kartu Jepang", () => {
    const fakeJwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiZW1haWwiOiJzZWNyZXRAZXhhbXBsZS5jb20ifQ.sig123456";
    const sensitiveError = new Error(
      `Failed for user@example.com with Bearer superSecretBearer99999, ` +
        `${fakeJwt}, sb_secret_danger999, sb_publishable_abc123, ` +
        `access_token=tok_xyz999, file C:\\Users\\Roy\\rahasia.apkg, ` +
        `audio_kata.mp3, kartu 毎日りんごを食べます`,
    );
    sensitiveError.stack =
      `Error: boom\n` +
      `    at renderCard (https://goraku-beta.vercel.app/assets/Review-xyz.js?token=leak123:42:11)\n` +
      `    at loadFile (C:\\Users\\Roy\\novel-pribadi.epub:10:2)`;

    recordDiagnosticError(sensitiveError, "error");
    const report = buildDiagnosticReport({
      pathname: "/deck/550e8400-e29b-41d4-a716-446655440000/review?token=secretQuery#access_token=abc",
      extraError: sensitiveError,
    });

    expect(report).not.toContain("user@example.com");
    expect(report).not.toContain("superSecretBearer99999");
    expect(report).not.toContain("eyJhbGciOi");
    expect(report).not.toContain("sb_secret_danger999");
    expect(report).not.toContain("sb_publishable_abc123");
    expect(report).not.toContain("tok_xyz999");
    expect(report).not.toContain("rahasia.apkg");
    expect(report).not.toContain("audio_kata.mp3");
    expect(report).not.toContain("novel-pribadi.epub");
    expect(report).not.toContain("毎日りんごを食べます");
    expect(report).not.toContain("secretQuery");
    expect(report).not.toContain("leak123");
    expect(report).not.toContain("550e8400-e29b-41d4-a716-446655440000");

    expect(sanitizeRoutePath("/deck/550e8400-e29b-41d4-a716-446655440000/review?foo=bar")).toBe(
      "/deck/:id/review",
    );
    expect(sanitizeDiagnosticText("https://example.com/a?code=123#tok=456")).not.toContain("123");
  });

  it("4) Handler global bounded pada ring buffer, tidak loop saat galat berulang, dan tidak gagal meski listener melempar", () => {
    const listeners = new Map<string, Set<(ev: Event) => void>>();
    const fakeWindow = {
      addEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
        if (typeof fn !== "function") return;
        const set = listeners.get(type) ?? new Set();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
        if (typeof fn !== "function") return;
        listeners.get(type)?.delete(fn);
      },
    };

    const cleanup = installGlobalErrorHandlers(
      fakeWindow as unknown as Pick<Window, "addEventListener" | "removeEventListener">,
    );
    const chunkSpy = vi.fn();
    const unsubChunk = subscribeChunkLoadError(chunkSpy);
    // Pasang listener yang melempar galat untuk membuktikan handler tidak loop/crash
    const unsubThrowing = subscribeChunkLoadError(() => {
      throw new Error("throwing listener");
    });

    try {
      const dispatch = (type: string, ev: unknown) => {
        for (const fn of listeners.get(type) ?? []) {
          fn(ev as Event);
        }
      };

      // Kirim lebih dari kapasitas buffer -> tetap dibatasi MAX_DIAGNOSTIC_ERRORS
      for (let i = 0; i < MAX_DIAGNOSTIC_ERRORS + 8; i++) {
        dispatch("error", { error: new Error(`Unique failure #${i}`) });
      }
      expect(getDiagnosticErrors().length).toBe(MAX_DIAGNOSTIC_ERRORS);

      // Kirim galat berulang identik 20x -> menyatu jadi 1 entri (anti-loop)
      for (let i = 0; i < 20; i++) {
        dispatch("unhandledrejection", { reason: new Error("Repeated loop error") });
      }
      const list = getDiagnosticErrors();
      expect(list[list.length - 1].message).toContain("Repeated loop error");
      expect(list[list.length - 1].repeats).toBe(20);

      // Kirim vite:preloadError -> memanggil subscriber chunk tanpa crash
      const preventDefault = vi.fn();
      dispatch("vite:preloadError", {
        preventDefault,
        detail: new Error("Failed to fetch dynamically imported module"),
      });
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(chunkSpy).toHaveBeenCalledOnce();
    } finally {
      unsubChunk();
      unsubThrowing();
      cleanup();
    }
  });
});
