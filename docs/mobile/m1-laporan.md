# Laporan Akhir GoRaku M1 — Aplikasi Android Capacitor

- **Branch:** `feat/mobile-m1` (berbasis `origin/main` @ `6ea466c` setelah PR M0 #17 digabungkan)
- **Tanggal:** 2026-12-09
- **Identitas Permanen Aplikasi:** `appId = "app.goraku.mobile"` (`src/core/mobileConfig.ts`), `appName = "GoRaku"`, skema deep link M1 `goraku://auth/callback`.

---

## 1. Dependensi yang Dipasang (Versi Exact / Pinned) & Justifikasi

Seluruh paket di-pin persis (`--save-exact`) pada **Capacitor 9** (major terbaru per Desember 2026, mendukung Node 24+, JDK 21+/25, Gradle 9.8.2, dan Android SDK 37 — melampaui persyaratan Google Play API 36 per 31 Agustus 2026).

### Runtime Dependencies (8 paket)
| Paket | Versi Pinned | Justifikasi |
| --- | --- | --- |
| `@capacitor/core` | `9.1.1` | Runtime jembatan Capacitor & deteksi `Capacitor.isNativePlatform()` |
| `@capacitor/app` | `9.0.2` | Siklus hidup foreground/background, tombol Back Android, `appUrlOpen` & `getLaunchUrl` |
| `@capacitor/browser` | `9.0.2` | Membuka OAuth Google di Chrome Custom Tab (Google memblokir WebView tersemat) |
| `@capacitor/filesystem` | `9.0.0` | Menulis berkas ekspor ke direktori Cache & membaca URI `content://`/`file://` dari "Buka dengan / Bagikan" |
| `@capacitor/share` | `9.0.2` | Membagikan/menyimpan berkas ekspor via Share Sheet Android (pengganti `<a download>`) |
| `@capacitor/local-notifications` | `9.0.0` | Pengingat belajar harian lokal (inexact, tanpa FCM/push, kanal Android 8+, izin Android 13+) |
| `@capacitor/status-bar` | `9.0.2` | Penyelarasan gaya & warna status bar Aizome Indigo (`#12284A`) |
| `@capacitor/splash-screen` | `9.0.2` | Menutup splash screen native mulus setelah aplikasi React termuat |

### Dev Dependencies (2 paket)
| Paket | Versi Pinned | Justifikasi |
| --- | --- | --- |
| `@capacitor/cli` | `9.1.1` | CLI sinkronisasi `cap sync android` & inisialisasi proyek |
| `@capacitor/android` | `9.1.1` | Platform proyek native Android (`android/`, Gradle 9.8.2, `minSdk 26`, `targetSdk 37`) |

Tidak ada dependensi lain di luar 10 paket yang diizinkan. `npm audit --omit=dev --audit-level=high` mengembalikan **0 kerentanan**.

---

## 2. Ringkasan Pekerjaan yang Dibangun

1. **Konfigurasi Capacitor & Proyek Android (`android/`, `capacitor.config.ts`, `src/core/mobileConfig.ts`):**
   - `webDir: "dist"`, `server.androidScheme: "https"`, `cleartext: false`, tanpa `server.url` (100% lokal offline), `allowMixedContent: false`, `webContentsDebuggingEnabled: false`.
   - `AndroidManifest.xml`: `allowBackup="false"`, `usesCleartextTraffic="false"`, hanya izin `INTERNET` dan `POST_NOTIFICATIONS` (0 izin penyimpanan, 0 `SCHEDULE_EXACT_ALARM`), mendukung potret + lanskap, intent filter `goraku://auth/callback`, serta intent `ACTION_VIEW` & `ACTION_SEND` untuk `.apkg`/`.colpkg`/`.zip`.
   - `MainActivity.java`: menyalakan `WebView.setWebContentsDebuggingEnabled` hanya saat `ApplicationInfo.FLAG_DEBUGGABLE` aktif (mati total di rilis), dan menormalisasi `ACTION_SEND` (`EXTRA_STREAM`) ke `ACTION_VIEW` agar "Bagikan ke GoRaku" melewati alur impor yang sama.
   - Ikon adaptif Android (`mipmap-anydpi-v26` + monochrome Android 13+ + raster `mdpi–xxxhdpi`), ikon notifikasi putih `ic_stat_goraku.xml`, dan splash screen Aizome Indigo + stempel `語` merah *shu* yang diturunkan dari `public/favicon.svg`.
   - `tools/capSync.mjs` & `tools/checkLfsAssets.mjs`: menjamin base `/` (menolak `APP_BASE_PATH`/`FIGMA_PUBLIC_URL` dan kebocoran `/GoRaku/`) serta memastikan berkas OCR WASM & traineddata asli (bukan pointer Git LFS) ada di `dist/` dan `android/app/src/main/assets/public/`.
2. **Adaptor Native (`src/platform/native/*`) & Seleksi Otomatis (`src/platform/index.ts`):**
   - `src/platform/index.ts` memilih `createNativePlatformAdapter()` hanya ketika `Capacitor.isNativePlatform()` bernilai `true`; perilaku web 100% tidak berubah.
   - `AuthRedirectPort` native + PKCE (`src/lib/supabase.ts`, `src/store/useAuthStore.ts`, `src/core/authDeepLink.ts`): membuka Google OAuth lewat Chrome Custom Tab (`skipBrowserRedirect: true`), menukar kode PKCE lewat `exchangeCodeForSession`, mendukung cold start & warm start dengan deduplikasi, menutup Custom Tab otomatis, dan menolak host/path callback di luar allow-list `goraku://auth/callback`.
   - `FilePort` native: memvalidasi batas ukuran berkas (512 MB) dengan pesan Indonesia yang jelas, mengekspor melalui `Directory.Cache` + Share Sheet Android, dan membaca URI `content://`/`file://` dari "Buka dengan / Bagikan" langsung ke `ImportDeckModal`.
   - `LifecyclePort` native + `NativeAppBridge.tsx` (dimuat lazy **hanya** pada native sehingga bundel awal web tetap ramping): menangani foreground/background, tombol Back Android (tutup modal → konfirmasi keluar tengah sesi review → router back → minimize pada layar akar), dan navigasi ketuk notifikasi ke layar review.
   - **Temuan & perbaikan nyata dari inspeksi APK (`aapt2` `.gz` stripping):** Android `aapt2` otomatis mendekompresi berkas `.gz` di `assets/` dan membuang ekstensi `.gz` (`jpn_vert.traineddata.gz` → `jpn_vert.traineddata`). `src/lib/ocr/tesseractProvider.ts` diperbarui agar otomatis jatuh kembali ke `.traineddata` (`gzip: false`) saat `.traineddata.gz` mengembalikan 404, sehingga OCR offline di APK Android tidak terkena 404, sementara web tetap memakai `.traineddata.gz` (`gzip: true`). `android/app/build.gradle` juga menambahkan `androidResources { noCompress += ['wasm', 'traineddata'] }`.
   - Fallback TTS Jepang (`src/lib/tts.ts`): menampilkan pesan toast tenang sekali per sesi ketika paket suara TTS Jepang belum terpasang di perangkat.
3. **Pengingat Belajar Harian (`src/core/studyReminder.ts`, `src/lib/studyReminders.ts`, `Settings.tsx`):**
   - Opt-in bawaan (`remind: false`, waktu bawaan `19:00`), tersimpan per pengguna di `useAppStore`.
   - Izin `POST_NOTIFICATIONS` hanya diminta saat pengguna mengaktifkan toggle secara eksplisit; bila ditolak, menampilkan panduan Pengaturan Android tanpa pernah mengganggu (*no nagging*).
   - Penjadwalan ulang harian inexact (tanpa `SCHEDULE_EXACT_ALARM`) pada kanal **"Pengingat belajar"** (`importance: 3`, tanpa getar spam) dengan jumlah kartu jatuh tempo real dari FSRS (`Ada X kartu menunggu. Mulai sesi singkat?` atau fallback generik), diperbarui saat foreground, selesai sesi review, setelah sync pull, serta dibatalkan saat keluar akun dan hapus akun.
4. **Dokumentasi:**
   - [build-android.md](build-android.md), [keamanan.md](keamanan.md), [uji-manual-android.md](uji-manual-android.md), [play-store.md](play-store.md).

---

## 3. Apa yang Benar-Benar Dijalankan & Diverifikasi

- **`npm run verify`:** LULUS — `checkArchitectureBoundaries` (158 berkas, 0 pelanggaran, allowlist 0), `tsc --noEmit`, **57 berkas tes / 340 tes unit & integrasi lulus** (naik dari baseline 53 berkas / 316 tes), Vite build produksi, dan `postbuild:check`.
- **`npm run cap:sync`:** LULUS — membangun `dist/` (`base: '/'`), menyinkronkan 7 plugin ke `android/`, memverifikasi 223 berkas aset `dist/` & `android/` (0 pointer LFS, 0 kebocoran `/GoRaku/`).
- **Gradle Debug APK (`./gradlew.bat assembleDebug --no-daemon` dengan Android Studio JBR OpenJDK `25.0.4.1`, Android SDK `37.0`, Gradle `9.8.2`):** **BUILD SUCCESSFUL** — menghasilkan `android/app/build/outputs/apk/debug/app-debug.apk` (**36,1 MB**). Isi ZIP APK diverifikasi langsung berisi `assets/public/index.html`, `assets/capacitor.config.json`, seluruh `tesseract-core-*.wasm` (~2,85 MB masing-masing), `worker.min.js`, dan seluruh `jpn*.traineddata` (2,47–3,04 MB).
- **E2E Web & Mobile (Playwright):**
  - `npm run test:e2e`: **5/5 skenario desktop B4 lulus** dalam 10,63 detik (0 pelanggaran CSP).
  - `node e2e/mobileSmoke.e2e.mjs --skip-build`: **lulus seluruh skenario** dalam 22,94 detik (0 overflow horizontal pada 5 *viewport*, 0 pelanggaran CSP).
- **`npm audit --omit=dev --audit-level=high`:** **0 kerentanan produksi**.

---

## 4. Langkah Manual Tersisa untuk Pemilik

1. **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs:** tambahkan `goraku://auth/callback` (dan `goraku://auth/callback**` bila diperlukan untuk query `?next=...`).
2. **Supabase Edge Function `delete-account` (`ALLOWED_ORIGINS`):** perbarui secret agar menyertakan `https://localhost`, mis.:
   ```bash
   supabase secrets set ALLOWED_ORIGINS="https://goraku-beta.vercel.app,https://localhost"
   ```
3. **Pengujian di Ponsel Android Nyata:** pasang `android/app/build/outputs/apk/debug/app-debug.apk` melalui USB debugging / Android Studio dan jalankan daftar periksa di [uji-manual-android.md](uji-manual-android.md).
4. **Rilis Produksi Play Store:** buat keystore lokal di luar repositori, isi `android/keystore.properties` (gitignored), aktifkan Google Play App Signing, bangun AAB (`./gradlew bundleRelease`), dan tinjau draf di [play-store.md](play-store.md).

---

## 5. Keterbatasan yang Diketahui & Yang Belum Diverifikasi

- **Keterbatasan M1 (sesuai keputusan desain):**
  - Tidak ada push notification (FCM) — hanya pengingat lokal harian.
  - Android App Links (`assetlinks.json`) ditunda ke M2 (M1 memakai *custom scheme* `goraku://`).
  - Token sesi Supabase masih disimpan pada penyimpanan privat WebView (`allowBackup="false"`); peningkatan ke Android Keystore / EncryptedSharedPreferences dijadwalkan untuk M2.
  - Platform iOS (`ios/`) belum dibuat.
- **Belum diverifikasi langsung pada perangkat fisik (memerlukan ponsel Android nyata & kredensial Supabase pemilik):**
  - Pemasangan & eksekusi runtime APK di ponsel Android fisik (Chrome Custom Tab OAuth Google end-to-end, deep link email konfirmasi, intent "Buka dengan / Bagikan" dari Files & WhatsApp, Share Sheet ekspor, OCR Tesseract di Android WebView, suara TTS perangkat, alarm notifikasi lokal +2 menit, tombol Back fisik, dan hapus akun end-to-end ke Edge Function produksi).
  - Build release AAB (`./gradlew bundleRelease`) dengan keystore penandatanganan milik pemilik.
