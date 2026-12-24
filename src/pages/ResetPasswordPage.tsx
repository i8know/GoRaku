import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BrandMark, Button, Icon } from "../ui";
import { useAuthStore } from "../store/useAuthStore";
import { extractSafeUrlAuthError, getPasswordStrength } from "../lib/supabase";

export default function ResetPasswordPage() {
  const status = useAuthStore((s) => s.status);
  const recoveryMode = useAuthStore((s) => s.recoveryMode);
  const isConfigured = useAuthStore((s) => s.isConfigured);
  const updatePassword = useAuthStore((s) => s.updatePassword);
  const clearRecoveryMode = useAuthStore((s) => s.clearRecoveryMode);

  const location = useLocation();
  const navigate = useNavigate();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const urlError = extractSafeUrlAuthError(location.search, location.hash);
    if (urlError) {
      setError(urlError);
    }
  }, [location.search, location.hash]);

  const strength = getPasswordStrength(newPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!strength.valid) {
      setError("Kata sandi baru minimal terdiri dari 8 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    setError("");
    setNotice("");
    setSubmitting(true);
    const res = await updatePassword(newPassword);
    setSubmitting(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    clearRecoveryMode();
    setNotice("Kata sandi berhasil diperbarui. Mengalihkan ke dashboard…");
    navigate("/beranda", { replace: true });
  };

  const hasValidSession = status === "signedIn" || recoveryMode;

  return (
    <main className="auth">
      <div className="auth-card">
        <div className="brand">
          <BrandMark size={40} />
          <span className="brand-copy">
            <strong>語楽</strong>
            <small>GORAKU</small>
          </span>
        </div>

        <h1>Atur Ulang Kata Sandi</h1>
        <p className="welcome-copy text-xs text-[var(--teks-redup)]">
          Masukkan kata sandi baru untuk akun GoRaku Anda.
        </p>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg border px-3 py-2 text-xs font-medium text-[var(--shu-teks)]"
            style={{
              borderColor: "color-mix(in srgb, var(--shu) 38%, transparent)",
              background: "color-mix(in srgb, var(--shu) 10%, transparent)",
            }}
          >
            {error}
          </p>
        )}

        {notice && (
          <p
            role="status"
            aria-live="polite"
            className="mt-4 rounded-lg border border-[var(--garis)] bg-[var(--mizu-soft)] px-3 py-2 text-xs font-medium text-[var(--ai-teks)]"
          >
            {notice}
          </p>
        )}

        {status === "loading" ? (
          <p
            className="mt-5 text-center text-sm text-[var(--teks-redup)]"
            role="status"
            aria-live="polite"
          >
            Memverifikasi tautan pemulihan…
          </p>
        ) : !isConfigured || !hasValidSession ? (
          <div className="auth-form space-y-3 text-center">
            <p className="text-xs text-[var(--teks-redup)]">
              Tautan pemulihan tidak valid, sudah digunakan, atau telah kedaluwarsa.
            </p>
            <Link to="/login" className="outline-button w-full justify-center no-underline">
              Kembali ke halaman Masuk
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form" noValidate>
            <label className="field">
              <span>Kata sandi baru</span>
              <div className="relative flex items-center">
                <input
                  type={showNewPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="Minimal 8 karakter"
                  autoComplete="new-password"
                  required
                  autoFocus
                  className="w-full !pr-11"
                />
                <button
                  type="button"
                  aria-pressed={showNewPassword}
                  aria-label={showNewPassword ? "Sembunyikan kata sandi baru" : "Tampilkan kata sandi baru"}
                  title={showNewPassword ? "Sembunyikan kata sandi baru" : "Tampilkan kata sandi baru"}
                  onClick={() => setShowNewPassword((v) => !v)}
                  className="absolute right-1 min-w-[36px] min-h-[36px] max-sm:min-w-[44px] max-sm:min-h-[44px] inline-flex items-center justify-center rounded-md border-0 bg-transparent text-[var(--teks-redup)] hover:text-[var(--tinta)] cursor-pointer"
                >
                  <Icon name={showNewPassword ? "eye-off" : "eye"} size={16} />
                </button>
              </div>
            </label>

            <div className="mb-3 -mt-1 space-y-1" aria-live="polite">
              <div className="flex gap-1.5" aria-hidden="true">
                {[1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className="h-1.5 flex-1 rounded-full transition-colors"
                    style={{
                      background:
                        strength.score >= step
                          ? strength.score === 3
                            ? "var(--ok)"
                            : "var(--ai)"
                          : "var(--garis)",
                    }}
                  />
                ))}
              </div>
              <p className="text-[11px] text-[var(--teks-redup)]">
                Kekuatan sandi: <strong className="text-[var(--tinta)]">{strength.label}</strong>
              </p>
            </div>

            <label className="field">
              <span>Konfirmasi kata sandi baru</span>
              <div className="relative flex items-center">
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="Ulangi kata sandi baru"
                  autoComplete="new-password"
                  required
                  className="w-full !pr-11"
                />
                <button
                  type="button"
                  aria-pressed={showConfirmPassword}
                  aria-label={
                    showConfirmPassword
                      ? "Sembunyikan konfirmasi kata sandi baru"
                      : "Tampilkan konfirmasi kata sandi baru"
                  }
                  title={
                    showConfirmPassword
                      ? "Sembunyikan konfirmasi kata sandi baru"
                      : "Tampilkan konfirmasi kata sandi baru"
                  }
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  className="absolute right-1 min-w-[36px] min-h-[36px] max-sm:min-w-[44px] max-sm:min-h-[44px] inline-flex items-center justify-center rounded-md border-0 bg-transparent text-[var(--teks-redup)] hover:text-[var(--tinta)] cursor-pointer"
                >
                  <Icon name={showConfirmPassword ? "eye-off" : "eye"} size={16} />
                </button>
              </div>
            </label>

            <Button className="btn-kon" type="submit" disabled={submitting}>
              <Icon name="check" size={18} />
              {submitting ? "Menyimpan…" : "Simpan Kata Sandi Baru"}
            </Button>
          </form>
        )}

        <Link to="/" className="auth-back">
          Kembali ke beranda
        </Link>
      </div>
    </main>
  );
}
