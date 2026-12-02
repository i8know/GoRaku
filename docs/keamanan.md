# Arsitektur Keamanan, Model Ancaman & Operasi GoRaku (Tahap B4)

Dokumen ini mendokumentasikan kontrol keamanan GoRaku menjelang pembukaan beta publik, daftar periksa konfigurasi dasbor pemilik, kebijakan triase kerentanan, prosedur respons insiden, serta batasan cakupan. Struktur bagian 1–2 dan 5–7 dirancang agar dapat langsung dirujuk pada bab keamanan dan pengujian tugas akhir/skripsi.

---

## 1. Model Ancaman (*Threat Model*)

| Domain | Aset yang Dilindungi | Ancaman Utama | Kontrol Terpasang (Tahap B1–B4) | Risiko Sisa (*Residual Risk*) |
|---|---|---|---|---|
| **Autentikasi & Sesi** | Kredensial akun, token sesi, privasi keberadaan akun | Pencurian perangkat, enumerasi email terdaftar, loop 401 saat sesi dicabut di perangkat lain | Default **Keluar** hanya lokal (`signOut({ scope: "local" })`); opsi terpisah **Keluar dari semua perangkat** (`scope: "global"`) di Pengaturan; pesan galat generik anti-enumerasi pada masuk/daftar/reset; `handleRevokedSession()` membersihkan sesi & memutus loop 401 dengan aman. | Token akses JWT bersifat *stateless*, sehingga sesi yang dicabut secara global tetap berlaku hingga waktu kedaluwarsa JWT (`exp`, disarankan ≤ 1 jam). |
| **Isolasi Data & RLS** | Deck, kartu, jadwal FSRS, riwayat ulasan, profil | Kebocoran data lintas akun di server atau pada peramban bersama (*shared browser*) | PostgreSQL *Row-Level Security* (`auth.uid() = user_id`) di seluruh 8 tabel + bucket privat `card-media`; ruang penyimpanan lokal per `userId` (`goraku-<uid>-*`, `::userId`) dengan kunci akses saat belum masuk (`unauthenticatedScopeLocked`). | Pengguna yang meninggalkan sesi aktif pada perangkat publik tanpa menekan "Keluar" masih memaparkan data lokal pada profil browser tersebut. |
| **Sinkronisasi (B2)** | Integritas jadwal FSRS, deck, kartu, dan penghitung harian | Konflik multi-perangkat, kebangkitan data terhapus (*resurrection*), unggah sebelum persetujuan | Penggabungan deterministik LWW + *tombstone* untuk hapus & reset progres; kunci lintas-tab + *single-flight*; unggahan diblokir hingga `profile.consent_version === CURRENT_CONSENT_VERSION` (`2026-12-02-b4`). | Perubahan berbarengan pada kolom kartu yang sama saat offline memakai strategi *Last-Write-Wins* sehingga suntingan lebih lama tertimpa. |
| **Media Kartu (B3)** | Audio & gambar kartu, kuota Storage (50 MB/akun) | Unggah file berbahaya (SVG/HTML/JS/spoof MIME), penyalahgunaan kuota, akses URL publik | Opt-in (default mati); validasi ketat ekstensi, MIME, batas ukuran, dan *magic bytes*; menolak SVG/HTML/skrip; reservasi kuota atomik di RPC DB; bucket privat dengan *signed URL* berumur pendek (300 detik). | Tidak ada pemindaian antivirus/malware tingkat server terhadap berkas gambar/audio biner yang lolos pengecekan *magic bytes*. |
| **XSS, Clickjacking & CSP** | DOM aplikasi, sesi lokal, konten kartu impor `.apkg` | Injeksi HTML/skrip dari kartu `.apkg` pihak ketiga, *clickjacking*, kebocoran *referrer* | Sanitasi ketat HTML inline (`ankiText.ts`); CSP `<meta>` ketat (`script-src 'self' 'wasm-unsafe-eval'`, tanpa `'unsafe-inline'` skrip, origin Supabase eksak); header HTTP `vercel.json` (`frame-ancestors 'none'`, `base-uri 'self'`, `object-src 'none'`, `form-action 'self'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`); uji regresi CSP otomatis pada Chromium. | `style-src` masih mengizinkan `'unsafe-inline'` untuk kebutuhan gaya dinamis React/Tailwind/Framer Motion; mitigasi utama tetap di `script-src` ketat & sanitasi DOM. |
| **Rahasia & Diagnostik** | Kunci `service_role`/`sb_secret_`, email, konten kartu | Kunci server terbawa ke bundel `dist/`, tercetak di `console`, atau tersalin di laporan galat | `tools/checkSecretsInDist.mjs` di `postbuild:check` (mendeteksi `sb_secret_`, `service_role`, JWT payload `role: service_role`, PEM private key, serta env `VITE_*`); uji audit `src/` melarang `console.log` & pola sensitif; `buildDiagnosticReport()` menyaring token, email, path, dan teks CJK kartu. | Kesalahan manusia memasukkan rahasia ke repositori publik di luar `dist/` tetap memerlukan GitHub *Secret Scanning* + *Push Protection*. |
| **Rantai Pasok & CI** | Dependensi `npm` dan GitHub Actions | Kerentanan kritis paket pihak ketiga, penyusupan aksi CI, hak akses token berlebih | Dependabot mingguan berkelompok (`npm` & `github-actions`); job CI `audit` menggagalkan build pada kerentanan produksi `high`/`critical`; CodeQL JS/TS; `permissions: {}` atau `contents: read` minimal di seluruh workflow. | Kerentanan *zero-day* sebelum terbit di advisory GitHub/npm tetap membutuhkan pemantauan berkala. |
| **Penyalahgunaan Daftar/Reset** | Kuota Auth/email Supabase, reputasi domain | Bot mendaftar massal atau membanjiri email reset sandi | Dukungan opsional **Cloudflare Turnstile** di belakang feature flag `VITE_CAPTCHA_SITE_KEY` (mati secara default); skrip hanya dimuat lazy di `/login`; CSP kondisional ketat (`https://challenges.cloudflare.com` tanpa wildcard). | Selama `VITE_CAPTCHA_SITE_KEY` belum diaktifkan & rahasia belum dipasang di Supabase, perlindungan hanya mengandalkan *rate limit* bawaan Supabase Auth. |
| **Pencadangan & Pemulihan** | Kelangsungan data pengguna di Supabase Free Plan | Kehilangan data tak sengaja (Free Plan tanpa backup harian/PITR), bocornya dump di repo publik | Dump **tidak pernah** berjalan di GitHub Actions/artefak; skrip lokal `tools/backupDb.mjs` menolak menulis di dalam repo Git dan mengenkripsi dengan AES-256-GCM + `scrypt`; `tools/restoreDb.mjs` tidak mengeksekusi `psql` otomatis. | RPO bergantung pada kedisiplinan pemilik menjalankan cadangan lokal berkala (lihat `docs/pencadangan.md`). |

---

## 2. Referensi Dokumentasi Resmi yang Diverifikasi (2 Desember 2026)

Seluruh perilaku eksternal yang diandalkan pada Tahap B4 diverifikasi pada **2 Desember 2026**:

| Topik | Sumber Resmi | Intisari Verifikasi |
|---|---|---|
| **Supabase Auth CAPTCHA** | `https://supabase.com/docs/guides/auth/auth-captcha` | Mendukung Cloudflare Turnstile & hCaptcha; token dikirim via `options: { captchaToken }` pada `signUp`, `signInWithPassword`, dan `resetPasswordForEmail`. Diaktifkan di Supabase Dashboard → *Authentication → Bot and Abuse Protection / Attack Protection*. |
| **Cloudflare Turnstile CSP** | `https://developers.cloudflare.com/turnstile/reference/content-security-policy/` | Membutuhkan `https://challenges.cloudflare.com` pada `script-src` dan `frame-src` (serta `connect-src` bila verifikasi klien memanggilnya); tidak memerlukan wildcard maupun `'unsafe-inline'` untuk skrip. |
| **Supabase `signOut` Scopes** | `https://supabase.com/docs/guides/auth/signout` | Default `supabase-js` adalah `global` (mencabut semua sesi); `local` hanya mencabut perangkat ini; `others` mencabut selain perangkat ini. Token akses JWT tetap sah hingga kedaluwarsa (`exp`). |
| **Supabase Free Plan Backups** | `https://supabase.com/docs/guides/platform/backups` | Paket Gratis **tidak** menyediakan backup harian otomatis maupun PITR; rekomendasi resmi adalah ekspor berkala via `supabase db dump`. |
| **Vercel Security Headers & HSTS** | `https://vercel.com/docs/headers/security-headers` | Vercel mengirim `Strict-Transport-Security` secara otomatis (`max-age=63072000; includeSubDomains; preload` pada `*.vercel.app`), sehingga `vercel.json` **tidak** menduplikasinya. |
| **GitHub Actions Schedule & CodeQL** | `https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#schedule` & `https://docs.github.com/en/code-security/code-scanning/introduction-to-code-scanning/about-code-scanning-with-codeql` | Workflow terjadwal di repositori publik dinonaktifkan otomatis setelah **60 hari** tanpa aktivitas repo; CodeQL untuk JavaScript/TypeScript gratis pada repositori publik. |

> **Alasan memilih Cloudflare Turnstile (dibanding hCaptcha):** Ukuran skrip lebih ringan, tidak menampilkan teka-teki visual yang menghambat aksesibilitas keyboard/screen reader pada sebagian besar pengguna, gratis hingga volume besar, dan hanya memerlukan satu origin CSP eksak (`https://challenges.cloudflare.com`).

---

## 3. Daftar Periksa Dasbor Pemilik (*Owner Dashboard Checklist*)

Pengaturan di bawah ini berada di luar repositori dan **wajib** diverifikasi oleh pemilik sebelum membuka aplikasi ke publik. Kode tetap berjalan aman (*fail-safe*) jika pengaturan opsional belum aktif.

### A. Supabase Dashboard (Proyek Produksi `readvluddbualzbskbib`)
1. **JWT Expiry:** *Authentication → Settings* → pastikan masa berlaku JWT ≤ `3600` detik (1 jam) agar pencabutan sesi global cepat berlaku.
2. **Site URL & Redirect URLs:** *Authentication → URL Configuration* → pastikan `Site URL` adalah `https://goraku-beta.vercel.app` dan *Redirect URLs* hanya mencantumkan origin tepercaya (`https://goraku-beta.vercel.app/**` serta `http://localhost:8443/**` untuk dev bila perlu).
3. **CAPTCHA / Attack Protection (Opsional, direkomendasikan sebelum publik):**
   - Buat situs baru di Cloudflare Dashboard → *Turnstile* (domain: `goraku-beta.vercel.app`, mode *Managed*).
   - Salin **Secret Key** → tempel **hanya** di Supabase Dashboard → *Authentication → Attack Protection / Bot and Abuse Protection* → pilih **Cloudflare Turnstile** → aktifkan & simpan. (**Jangan pernah** menaruh Secret Key di repositori Git atau variabel `VITE_*` Vercel.)
   - Salin **Site Key** (kunci publik) → pasang di Vercel Environment Variables sebagai `VITE_CAPTCHA_SITE_KEY` lalu lakukan *redeploy* produksi.
   - **Penting:** Aktifkan di Supabase dan deploy `VITE_CAPTCHA_SITE_KEY` di Vercel secara bersamaan; bila Supabase mengaktifkan CAPTCHA sementara build Vercel belum memiliki `VITE_CAPTCHA_SITE_KEY`, proses daftar/masuk akan ditolak server.
4. **Edge Function Secrets:** Pastikan `ALLOWED_ORIGINS` berisi origin produksi eksak (`https://goraku-beta.vercel.app`), tanpa `*`.
5. **Email & Rate Limits:** Pantau batas pengiriman email bawaan Supabase Free Plan; siapkan SMTP kustom jika jumlah pendaftaran harian meningkat.

### B. Vercel Dashboard
1. **Environment Variables (Production):**
   - `VITE_SUPABASE_URL` (URL proyek produksi)
   - `VITE_SUPABASE_PUBLISHABLE_KEY` (kunci publik `sb_publishable_...` — **bukan** `service_role`/`sb_secret_`)
   - `VITE_CAPTCHA_SITE_KEY` (opsional; kosongkan jika CAPTCHA belum diaktifkan di Supabase)
2. **Git LFS:** Pastikan opsi *Git Large File Storage (LFS)* tetap aktif agar aset `/tesseract/*` tidak menjadi file pointer.
3. **Preview Deployments:** Gunakan proyek Supabase **TEST** (bukan produksi) untuk variabel lingkungan Preview jika diaktifkan.

### C. GitHub Repository Settings (Repositori Publik)
1. **Secret Scanning & Push Protection:** *Settings → Code security* → aktifkan **Secret scanning** dan **Push protection** (gratis untuk repositori publik, tanpa mengirim kode ke pihak ketiga).
2. **Repository Variables untuk Keep-Alive:** *Settings → Secrets and variables → Actions → Variables* (tab **Variables**, bukan Secrets, karena hanya menyimpan nilai publik) → tambahkan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` agar `.github/workflows/keepalive.yml` aktif.
3. **Branch Protection pada `main`:** Wajibkan *Pull Request* dan lulus seluruh status check CI (`verify`, `audit`, `e2e`, `CodeQL (JavaScript / TypeScript)`), serta nonaktifkan *force push*.

### D. Google Cloud Console (Google OAuth)
1. Pastikan *Authorized JavaScript origins* memuat `https://goraku-beta.vercel.app` dan *Authorized redirect URIs* memuat `https://readvluddbualzbskbib.supabase.co/auth/v1/callback`.
2. Uji ulang tombol "Lanjutkan dengan Google" setelah header `Cross-Origin-Opener-Policy: same-origin-allow-popups` aktif di produksi.

---

## 4. Kebijakan Triase `npm audit` & Pengecualian Berbatas Waktu

1. **Gerbang CI:** Job `audit` pada `.github/workflows/ci.yml` menjalankan `npm audit --omit=dev --audit-level=high` (menggagalkan PR bila ada kerentanan produksi `high`/`critical`), serta menjalankan `npm audit --audit-level=moderate` sebagai peringatan non-blokir.
2. **Langkah Triase saat Temuan Muncul:**
   - Cek apakah paket berada di `dependencies` (terbawa ke klien) atau hanya `devDependencies`.
   - Periksa GHSA/CVE: apakah fungsi rentan benar-benar dapat dicapai oleh alur aplikasi GoRaku?
   - Lakukan pembaruan patch/minor teraman dalam **commit terpisah** (jangan `npm audit fix --force` membabi buta), lalu verifikasi dengan `npm run verify` dan `npm run test:e2e`.
3. **Pengecualian Sementara (*False Positive* / Belum Ada Patch):**
   - Hanya diizinkan bila kerentanan terbukti tidak dapat dieksploitasi pada arsitektur klien statis GoRaku atau perbaikan *upstream* belum tersedia.
   - Wajib dicatat di tabel bawah ini dengan **ID Advisory**, **Alasan Teknis**, **Mitigasi Kompensasi**, dan **Tanggal Kedaluwarsa** (maksimal 30 hari sejak dicatat) untuk ditinjau ulang:

| Advisory / Paket | Alasan Teknis | Mitigasi | Kedaluwarsa |
|---|---|---|---|
| *(Saat ini kosong — `npm audit` per 2 Desember 2026: 0 kerentanan)* | — | — | — |

---

## 5. Panduan Respons Insiden (*Incident Response Playbooks*)

### A. Kunci Rahasia Bocor (`sb_secret_`, `service_role`, DB URI, atau Turnstile Secret)
1. **Cabut & putar kunci segera (< 15 menit):**
   - Kunci Supabase: *Project Settings → API Keys* → putar kunci rahasia / *Database Settings → Reset database password*.
   - Turnstile Secret: Cloudflare Dashboard → *Turnstile → Rotate secret*, lalu perbarui di Supabase Attack Protection.
2. **Audit dampak:** Periksa log Supabase Auth, Database, dan Storage dalam rentang waktu sejak kebocoran terjadi.
3. **Bersihkan riwayat bila sempat masuk Git:** Hapus berkas/commit dari riwayat Git (`git filter-repo`) — namun tetap anggap kunci lama **sudah kompromi permanen** (rotasi adalah mitigasi utama, bukan sekadar hapus commit).
4. **Cegah terulang:** Pastikan `tools/checkSecretsInDist.mjs` dan GitHub Push Protection aktif.

### B. Akun Pengguna Dikompromikan
1. Minta pengguna segera klik **Keluar dari semua perangkat** di *Pengaturan → Akun* (atau cabut sesi pengguna melalui Supabase Dashboard → *Authentication → Users*).
2. Minta pengguna mengganti kata sandi (atau kirim tautan atur ulang sandi) dan mengganti sandi akun Google bila masuk lewat OAuth.
3. Ingatkan bahwa token JWT *stateless* sesi lama akan benar-benar berhenti bekerja setelah masa `exp` habis (≤ 1 jam).
4. Periksa apakah ada perubahan data tidak wajar pada profil/deck dan bantu pemulihan bila diperlukan.

### C. Korupsi Data (Kesalahan Migrasi / Bug Sinkronisasi)
1. **Hentikan penyebaran:** Rollback frontend di Vercel (lihat `docs/rilis.md`) atau minta pengguna menjeda sinkronisasi di *Pengaturan → Sinkronisasi* agar perangkat yang masih sehat tidak tertimpa.
2. **Evaluasi ruang lingkup:** Tentukan apakah kerusakan hanya pada satu akun atau massal di basis data.
3. **Pulihkan dengan hati-hati:** Gunakan `tools/restoreDb.mjs` pada cadangan terenkripsi terakhir yang bersih (uji dulu di proyek TEST), lalu **terapkan ulang semua permintaan hapus akun** yang terjadi setelah stempel waktu cadangan (lihat `docs/pencadangan.md` §5).
4. Catat akar masalah dan tambahkan uji regresi sebelum merilis perbaikan.

### D. Pendaftaran Massal / Serangan Bot (*Mass Sign-Ups*)
1. **Aktifkan CAPTCHA segera:** Pasang Cloudflare Turnstile di Supabase *Attack Protection* + setel `VITE_CAPTCHA_SITE_KEY` di Vercel dan *redeploy*.
2. **Ketatkan batas Auth:** Turunkan *rate limit* pendaftaran & email di Supabase Dashboard → *Authentication → Rate Limits*.
3. **Bersihkan akun sampah:** Identifikasi akun bot (mis. belum terkonfirmasi massal dalam jendela waktu sempit) dan hapus melalui konsol admin Supabase dengan verifikasi hati-hati agar tidak menyentuh akun pengguna sah.

---

## 6. Daftar Periksa Keamanan Sebelum Rilis (Termasuk Skrip Integrasi Manual)

Sebelum menggabungkan PR rilis ke `main`:
1. **Gerbang Otomatis (Lokal & CI):**
   - [ ] `npm run verify` lulus (typecheck, seluruh tes Vitest, build produksi, LFS guard, secret guard `dist/`).
   - [ ] `npm run test:e2e` lulus (0 pelanggaran CSP, 0 galat konsol).
   - [ ] `npm audit --omit=dev --audit-level=high` bernilai 0 kerentanan tinggi/kritis.
   - [ ] CodeQL tidak melaporkan temuan keamanan baru.
2. **Skrip Integrasi Manual terhadap Proyek Supabase TEST (WAJIB bila menyentuh Auth, SQL, Sync, Media, atau Edge Function):**
   Gunakan variabel lingkungan proyek **TEST** (bukan produksi):
   ```bash
   # Setel SUPABASE_TEST_URL, SUPABASE_TEST_PUBLISHABLE_KEY, dan kredensial uji di sesi shell lokal
   node supabase/tests/rls_smoke_test.mjs
   node supabase/tests/sync_b2_rpc_test.mjs
   node supabase/tests/sync_two_devices.mjs
   node supabase/tests/media_b3_rls_test.mjs
   node supabase/tests/media_two_accounts.mjs
   ```
3. **Verifikasi Manual Browser (jika menyentuh header/Auth/CAPTCHA):**
   - [ ] Uji "Keluar" di Perangkat A tidak mengeluarkan Perangkat B; uji "Keluar dari semua perangkat" mencabut sesi lain.
   - [ ] Uji login Google OAuth setelah perubahan header HTTP.
   - [ ] Uji mode offline setelah muat pertama.

---

## 7. Batasan Cakupan (Apa yang TIDAK Dicakup Tahap B4)

Agar ekspektasi operasional dan pelaporan akademik tetap jujur, hal-hal berikut **tidak** termasuk cakupan B4:
- **WAF kustom & mitigasi DDoS lanjutan** di luar perlindungan bawaan infrastruktur Vercel dan Supabase.
- **Pengujian penetrasi (*penetration testing*) formal** oleh pihak ketiga independen.
- **Tinjauan hukum profesional** terhadap teks `PrivacyPolicy.tsx` dan `TermsOfService.tsx` (keduanya masih berstatus *draf — perlu ditinjau* oleh manusia sebelum peluncuran komersial).
- **Pemindaian antivirus/malware sisi server** untuk berkas media unggahan pengguna (selain validasi MIME, ukuran, ekstensi, dan *magic bytes*).
- **Pencadangan otomatis harian & Point-in-Time Recovery (PITR)** yang hanya tersedia pada paket Supabase berbayar.
- **Telemetri kesalahan jarak jauh / analitik pihak ketiga** (sengaja tidak dipasang demi privasi; diagnostik 100% lokal di perangkat pengguna).
