import React, { useEffect, useRef, useState } from "react";
import { Icon, Button } from "../ui";
import {
  buildDiagnosticReport,
  isChunkLoadError,
  recordDiagnosticError,
  subscribeChunkLoadError,
} from "../lib/diagnostics";

export type ErrorBoundaryScope = "app" | "review" | "reader";

export interface ErrorFallbackViewProps {
  scope: ErrorBoundaryScope;
  error: unknown;
  onGoHome: () => void;
  onReload?: () => void;
}

export function ErrorFallbackView({
  scope,
  error,
  onGoHome,
  onReload,
}: ErrorFallbackViewProps) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const [copyStatus, setCopyStatus] = useState<string>("");
  const chunkFailed = isChunkLoadError(error);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const title = chunkFailed
    ? "Pembaruan aplikasi perlu dimuat ulang"
    : scope === "review"
      ? "Sesi ulasan mengalami kendala"
      : scope === "reader"
        ? "Pembaca mengalami kendala"
        : "Terjadi gangguan tak terduga";

  const copy = chunkFailed
    ? "Versi baru GoRaku mungkin baru saja dirilis sehingga sebagian berkas lama tidak ditemukan. Muat ulang halaman untuk melanjutkan."
    : "Tampilan ini berhenti karena galat internal, tetapi data belajarmu tetap tersimpan aman secara lokal di perangkat ini.";

  const handleReload = () => {
    if (onReload) {
      onReload();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  const handleCopyDiagnostics = async () => {
    const report = buildDiagnosticReport({ extraError: error });
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(report);
        setCopyStatus("Info diagnostik (tanpa data pribadi) berhasil disalin.");
        return;
      }
    } catch {
      // Fallback textarea di bawah
    }
    try {
      if (typeof document !== "undefined") {
        const ta = document.createElement("textarea");
        ta.value = report;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        setCopyStatus("Info diagnostik (tanpa data pribadi) berhasil disalin.");
        return;
      }
    } catch {
      // Abaikan
    }
    setCopyStatus("Gagal menyalin otomatis. Coba muat ulang halaman.");
  };

  return (
    <main className={`eb-screen${scope !== "app" ? " eb-screen--scoped" : ""}`} role="alert">
      <section className="eb-card" aria-labelledby="eb-heading">
        <p className="eyebrow">PEMULIHAN GORAKU</p>
        <h1 id="eb-heading" ref={headingRef} tabIndex={-1} className="eb-title">
          {title}
        </h1>
        <p className="eb-copy">{copy}</p>

        <div className="eb-actions">
          <Button className="pg-primary" onClick={handleReload}>
            <Icon name="refresh" size={16} /> Muat ulang
          </Button>
          <Button className="outline-button" onClick={onGoHome}>
            <Icon name="home" size={16} /> Kembali ke beranda
          </Button>
          <Button className="outline-button" onClick={() => void handleCopyDiagnostics()}>
            <Icon name="cards" size={16} /> Salin info diagnostik
          </Button>
        </div>

        <p className="eb-status" role="status" aria-live="polite">
          {copyStatus || "Info diagnostik hanya mencatat versi, rute, status sinkronisasi, dan kode galat tanpa teks kartu, email, atau token."}
        </p>
      </section>
    </main>
  );
}

interface ErrorBoundaryProps {
  scope?: ErrorBoundaryScope;
  resetKey?: string;
  onNavigateHome?: () => void;
  onReload?: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: unknown;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: unknown): void {
    recordDiagnosticError(
      error,
      isChunkLoadError(error) ? "chunk" : "boundary",
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.hasError &&
      this.props.resetKey !== undefined &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onNavigateHome) {
      this.props.onNavigateHome();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.assign("/beranda");
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorFallbackView
          scope={this.props.scope ?? "app"}
          error={this.state.error}
          onGoHome={this.handleGoHome}
          onReload={this.props.onReload}
        />
      );
    }
    return this.props.children;
  }
}

/**
 * Menampilkan spanduk pemulihan satu klik jika modul lazy gagal dimuat di luar render
 * (mis. setelah deploy versi baru di Vercel saat pengguna berpindah halaman).
 */
export function ChunkLoadRecoveryHost() {
  const [staleChunk, setStaleChunk] = useState(false);

  useEffect(() => {
    return subscribeChunkLoadError(() => {
      setStaleChunk(true);
    });
  }, []);

  if (!staleChunk) return null;

  return (
    <div className="eb-banner" role="alert" aria-live="assertive">
      <div className="eb-banner-inner">
        <span>
          Versi baru GoRaku sudah tersedia atau sebagian halaman gagal dimuat. Muat ulang untuk melanjutkan.
        </span>
        <Button
          className="pg-primary"
          onClick={() => {
            if (typeof window !== "undefined") {
              window.location.reload();
            }
          }}
        >
          <Icon name="refresh" size={15} /> Muat ulang
        </Button>
      </div>
    </div>
  );
}

export default ErrorBoundary;
