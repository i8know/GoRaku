import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { BrandMark, Icon, Button } from "../ui";
import CaptchaWidget from "../components/CaptchaWidget";
import { useOnlineStatus } from "../components/layout/useOnlineStatus";
import { useAuthStore } from "../store/useAuthStore";
import { isCaptchaEnabled } from "../lib/captcha";
import {
  extractSafeUrlAuthError,
  getPasswordStrength,
  sanitizeInternalRedirect,
} from "../lib/supabase";

export type AuthMode = "login" | "register" | "forgot";

export function resolveAuthModeFromSearch(search: string): AuthMode {
  const params = new URLSearchParams(search);
  const raw = params.get("mode")?.trim().toLowerCase();
  if (raw === "register" || raw === "signup") return "register";
  if (raw === "forgot") return "forgot";
  return "login";
}

export default function LoginPage() {
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const recoveryMode = useAuthStore((s) => s.recoveryMode);
  const isConfigured = useAuthStore((s) => s.isConfigured);
  const configError = useAuthStore((s) => s.configError);
  const signIn = useAuthStore((s) => s.signIn);
  const signUp = useAuthStore((s) => s.signUp);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const sendPasswordReset = useAuthStore((s) => s.sendPasswordReset);
  const resendConfirmation = useAuthStore((s) => s.resendConfirmation);

  const location = useLocation();
  const navigate = useNavigate();
  const redirectTarget = sanitizeInternalRedirect(
    (location.state as { from?: unknown } | null)?.from,
    "/beranda",
  );

  const [mode, setMode] = useState<AuthMode>(() =>
    resolveAuthModeFromSearch(location.search),
  );
  const prevSearchRef = useRef(location.search);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreedPrivacy, setAgreedPrivacy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const isOnline = useOnlineStatus();
  const captchaEnabled = isCaptchaEnabled();
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetTick, setCaptchaResetTick] = useState(0);

  useEffect(() => {
    if (prevSearchRef.current !== location.search) {
      prevSearchRef.current = location.search;
      setMode(resolveAuthModeFromSearch(location.search));
      setError("");
      setNotice("");
      setPendingConfirmationEmail("");
    }
    const urlError = extractSafeUrlAuthError(location.search, location.hash);
    if (urlError) {
      setError(urlError);
    }
  }, [location.search, location.hash]);

  if (status === "loading") {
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
          <p
            className="welcome-copy text-sm text-[var(--tinta-2)]"
            role="status"
            aria-live="polite"
          >
            Memeriksa sesi autentikasi…
          </p>
        </div>
      </main>
    );
  }

  if (recoveryMode) {
    return <Navigate to="/atur-ulang-sandi" replace />;
  }

  if (status === "signedIn" && user) {
    return <Navigate to={redirectTarget} replace />;
  }

  const strength = getPasswordStrength(password);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError("");
    setNotice("");
    setPendingConfirmationEmail("");
    setPassword("");
    setConfirmPassword("");
    if (captchaEnabled) {
      setCaptchaToken(null);
      setCaptchaResetTick((n) => n + 1);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setError("Sedang offline. Sambungkan internet untuk melanjutkan.");
      return;
    }
    if (!isConfigured) {
      setError(
        configError ||
          "Layanan autentikasi belum dikonfigurasi pada environment aplikasi ini.",
      );
      return;
    }

    const cleanEmail = email.trim();
    const cleanName = name.trim();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Masukkan alamat email yang valid.");
      return;
    }

    if (captchaEnabled && !captchaToken) {
      setError("Selesaikan verifikasi keamanan (CAPTCHA) terlebih dahulu sebelum melanjutkan.");
      return;
    }

    const tokenForRequest = captchaEnabled ? (captchaToken ?? undefined) : undefined;
    const consumeCaptcha = () => {
      if (captchaEnabled) {
        setCaptchaToken(null);
        setCaptchaResetTick((n) => n + 1);
      }
    };

    if (mode === "forgot") {
      setError("");
      setNotice("");
      setSubmitting(true);
      const res = await sendPasswordReset(cleanEmail, tokenForRequest);
      consumeCaptcha();
      setSubmitting(false);
      if (res.error) {
        setError(res.error);
        return;
      }
      setNotice(
        "Jika alamat email terdaftar di GoRaku, tautan atur ulang kata sandi telah dikirim. Periksa kotak masuk atau folder spam Anda.",
      );
      return;
    }

    if (mode === "register") {
      if (!cleanName) {
        setError("Nama lengkap wajib diisi untuk membuat akun baru.");
        return;
      }
      if (!agreedPrivacy) {
        setError(
          "Anda wajib menyetujui Kebijakan Privasi dan Syarat Penggunaan sebelum mendaftar.",
        );
        return;
      }
      if (!strength.valid) {
        setError("Kata sandi minimal terdiri dari 8 karakter.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Konfirmasi kata sandi tidak cocok.");
        return;
      }
    } else if (!password) {
      setError("Masukkan kata sandi akun Anda.");
      return;
    }

    setError("");
    setNotice("");
    setSubmitting(true);

    if (mode === "register") {
      const res = await signUp({
        email: cleanEmail,
        password,
        name: cleanName,
        captchaToken: tokenForRequest,
      });
      consumeCaptcha();
      setSubmitting(false);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.needsEmailConfirmation) {
        setPendingConfirmationEmail(cleanEmail);
        setNotice(
          "Jika alamat email ini belum terdaftar, kami telah mengirimkan tautan konfirmasi ke kotak masuk Anda. Jika Anda sudah memiliki akun, silakan masuk atau gunakan Lupa kata sandi.",
        );
        return;
      }
      navigate(redirectTarget, { replace: true });
      return;
    }

    const res = await signIn(cleanEmail, password, tokenForRequest);
    consumeCaptcha();
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
      if (res.error.toLowerCase().includes("belum terverifikasi")) {
        setPendingConfirmationEmail(cleanEmail);
      }
      return;
    }
    navigate(redirectTarget, { replace: true });
  };

  const handleGoogleSignIn = async () => {
    if (!isOnline) {
      setError("Sedang offline. Sambungkan internet untuk masuk dengan Google.");
      return;
    }
    if (!isConfigured) {
      setError(
        configError ||
          "Layanan autentikasi belum dikonfigurasi pada environment aplikasi ini.",
      );
      return;
    }
    setError("");
    setNotice("");
    setSubmitting(true);
    const res = await signInWithGoogle(redirectTarget);
    if (res.error) {
      setSubmitting(false);
      setError(res.error);
    }
  };

  const handleResend = async () => {
    if (!pendingConfirmationEmail) return;
    if (!isOnline) {
      setError("Sedang offline. Sambungkan internet untuk mengirim ulang email verifikasi.");
      return;
    }
    setError("");
    setSubmitting(true);
    const res = await resendConfirmation(pendingConfirmationEmail);
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setNotice(
      "Jika alamat email tersebut masih menunggu verifikasi, tautan konfirmasi baru telah dikirim. Periksa kotak masuk atau folder spam Anda.",
    );
  };

  const titleText =
    pendingConfirmationEmail
      ? "Cek email kamu"
      : mode === "register"
        ? "Buat akun"
        : mode === "forgot"
          ? "Lupa kata sandi"
          : "Masuk";

  const subtitleText =
    pendingConfirmationEmail
      ? "Satu langkah lagi sebelum mulai belajar: konfirmasi alamat email Anda melalui tautan yang kami kirimkan."
      : mode === "register"
        ? "Buat akun GoRaku agar ruang belajar Anda terpisah aman di perangkat ini."
        : mode === "forgot"
          ? "Masukkan email akun Anda untuk menerima tautan atur ulang kata sandi."
          : "Masuk ke akun GoRaku untuk mengakses deck, bacaan, dan progres belajarmu.";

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
        <h1>{titleText}</h1>
        <p className="welcome-copy text-xs text-[var(--tinta-2)]">
          {subtitleText}
        </p>

        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-[var(--garis)] bg-[var(--mizu-soft)] px-3.5 py-2.5 text-xs text-[var(--ai-teks)] flex items-start gap-2"
          >
            <Icon name="offline" size={15} className="shrink-0 mt-0.5" />
            <span>
              Sedang offline. Sambungkan internet untuk masuk, mendaftar, atau mengatur ulang kata sandi.
            </span>
          </div>
        )}

        {!isConfigured && (
          <div
            role="alert"
            className="mt-4 rounded-xl border px-3.5 py-2.5 text-xs text-[var(--tinta)]"
            style={{
              borderColor: "color-mix(in srgb, var(--shu) 38%, transparent)",
              background: "color-mix(in srgb, var(--shu) 10%, transparent)",
            }}
          >
            <strong className="block font-semibold text-[var(--shu-teks)] mb-0.5">
              Autentikasi Belum Dikonfigurasi
            </strong>
            <span>
              {configError ||
                "Tambahkan VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY pada environment untuk mengaktifkan masuk dan pendaftaran."}
            </span>
          </div>
        )}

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

        {pendingConfirmationEmail ? (
          <div className="auth-form space-y-3">
            <Button
              className="outline-button w-full justify-center"
              disabled={submitting || !isOnline}
              onClick={() => void handleResend()}
            >
              Kirim ulang email verifikasi
            </Button>
            <Button
              className="outline-button w-full justify-center"
              onClick={() => switchMode("login")}
            >
              Kembali ke halaman Masuk
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form" noValidate>
            {mode === "register" && (
              <label className="field">
                <span>Nama lengkap</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="Nama tampilan Anda"
                  autoComplete="name"
                  maxLength={60}
                  required
                  aria-invalid={Boolean(error && !name.trim())}
                />
              </label>
            )}

            <label className="field">
              <span>Email</span>
              <input
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError("");
                }}
                placeholder="nama@email.com"
                autoComplete="email"
                required
                autoFocus
              />
            </label>

            {mode !== "forgot" && (
              <label className="field">
                <span>Kata sandi</span>
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError("");
                    }}
                    placeholder={mode === "register" ? "Minimal 8 karakter" : "Kata sandi Anda"}
                    autoComplete={mode === "register" ? "new-password" : "current-password"}
                    required
                    className="w-full !pr-11"
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                    title={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-1 min-w-[36px] min-h-[36px] max-sm:min-w-[44px] max-sm:min-h-[44px] inline-flex items-center justify-center rounded-md border-0 bg-transparent text-[var(--teks-redup)] hover:text-[var(--tinta)] cursor-pointer"
                  >
                    <Icon name={showPassword ? "eye-off" : "eye"} size={16} />
                  </button>
                </div>
              </label>
            )}

            {mode === "register" && (
              <>
                <div
                  className="mb-3 -mt-1 space-y-1"
                  aria-live="polite"
                >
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
                  <span>Konfirmasi kata sandi</span>
                  <div className="relative flex items-center">
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (error) setError("");
                      }}
                      placeholder="Ulangi kata sandi"
                      autoComplete="new-password"
                      required
                      className="w-full !pr-11"
                    />
                    <button
                      type="button"
                      aria-pressed={showConfirmPassword}
                      aria-label={
                        showConfirmPassword
                          ? "Sembunyikan konfirmasi kata sandi"
                          : "Tampilkan konfirmasi kata sandi"
                      }
                      title={
                        showConfirmPassword
                          ? "Sembunyikan konfirmasi kata sandi"
                          : "Tampilkan konfirmasi kata sandi"
                      }
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      className="absolute right-1 min-w-[36px] min-h-[36px] max-sm:min-w-[44px] max-sm:min-h-[44px] inline-flex items-center justify-center rounded-md border-0 bg-transparent text-[var(--teks-redup)] hover:text-[var(--tinta)] cursor-pointer"
                    >
                      <Icon name={showConfirmPassword ? "eye-off" : "eye"} size={16} />
                    </button>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 mb-4 text-xs text-[var(--tinta)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={agreedPrivacy}
                    onChange={(e) => {
                      setAgreedPrivacy(e.target.checked);
                      if (error) setError("");
                    }}
                    className="mt-0.5 shrink-0 accent-[var(--ai)]"
                  />
                  <span>
                    Saya telah membaca dan menyetujui{" "}
                    <Link to="/privasi" className="text-[var(--ai-teks)] font-semibold underline">
                      Kebijakan Privasi
                    </Link>{" "}
                    dan{" "}
                    <Link to="/syarat" className="text-[var(--ai-teks)] font-semibold underline">
                      Syarat Penggunaan
                    </Link>
                    .
                  </span>
                </label>
              </>
            )}

            {mode === "login" && (
              <div className="flex justify-end mb-3 -mt-1">
                <button
                  type="button"
                  onClick={() => switchMode("forgot")}
                  className="text-xs font-semibold text-[var(--ai-teks)] hover:underline bg-transparent border-0 px-1.5 py-1 min-h-[36px] max-sm:min-h-[44px] cursor-pointer"
                >
                  Lupa kata sandi?
                </button>
              </div>
            )}

            {captchaEnabled && (
              <CaptchaWidget
                resetTick={captchaResetTick}
                onTokenChange={setCaptchaToken}
              />
            )}

            <Button
              className="btn-kon"
              type="submit"
              disabled={
                submitting ||
                !isConfigured ||
                !isOnline ||
                (mode === "register" && !agreedPrivacy)
              }
            >
              <Icon name="check" size={18} />
              {submitting
                ? "Memproses…"
                : mode === "register"
                  ? "Daftar"
                  : mode === "forgot"
                    ? "Kirim tautan reset"
                    : "Masuk"}
            </Button>
          </form>
        )}

        {!pendingConfirmationEmail && (
          <>
            <p className="auth-toggle">
              {mode === "register"
                ? "Sudah punya akun? "
                : mode === "forgot"
                  ? "Ingat kata sandi Anda? "
                  : "Belum punya akun? "}
              <button
                type="button"
                onClick={() =>
                  switchMode(mode === "register" || mode === "forgot" ? "login" : "register")
                }
              >
                {mode === "register" || mode === "forgot" ? "Masuk" : "Daftar"}
              </button>
            </p>

            {mode !== "forgot" && (
              <>
                <div className="auth-divider">
                  <span>atau</span>
                </div>
                <div className="auth-socials">
                  <Button
                    className="outline-button"
                    disabled={submitting || !isConfigured || !isOnline}
                    onClick={() => void handleGoogleSignIn()}
                  >
                    Masuk dengan Google
                  </Button>
                </div>
              </>
            )}
          </>
        )}

        <div className="mt-5 flex items-center justify-center gap-3 flex-wrap text-xs">
          <Link to="/" className="auth-back !mt-0">
            Kembali ke beranda
          </Link>
          <span aria-hidden="true" className="text-[var(--garis)]">•</span>
          <Link to="/privasi" className="auth-back !mt-0">
            Privasi
          </Link>
          <span aria-hidden="true" className="text-[var(--garis)]">•</span>
          <Link to="/syarat" className="auth-back !mt-0">
            Syarat
          </Link>
        </div>
      </div>
    </main>
  );
}
