# Keamanan & Konfigurasi Backend Android GoRaku (Capacitor M1)

Dokumen ini melengkapi [docs/keamanan.md](../keamanan.md) khusus untuk aplikasi Android berbasis Capacitor (`appId`: `app.goraku.mobile`, origin lokal WebView: `https://localhost`).

---

## 1. Content-Security-Policy (CSP) di Origin `https://localhost`

Aplikasi Android memuat bundel produksi `dist/` secara lokal melalui server internal Capacitor (`server.androidScheme: "https"`, `server.cleartext: false`) pada origin **`https://localhost`**.

CSP `<meta>` di `index.html` (diproses oleh `src/lib/csp.ts` saat `vite build`) berlaku langsung di WebView Android:
- `default-src 'self'` → mencakup seluruh aset lokal `https://localhost` (JS, CSS, JSON, font lokal, aset Tesseract).
- `script-src 'self' 'wasm-unsafe-eval'` → mengizinkan `sql.js` dan `tesseract.js` WebAssembly lokal tanpa menambah `'unsafe-inline'` maupun `'unsafe-eval'`.
- `worker-src 'self' blob:` → mengizinkan Web Worker lokal (`apkgImport.worker`, `yomitanImport.worker`, dan `/tesseract/worker.min.js`) di WebView Android.
- `connect-src 'self' blob: data: <VITE_SUPABASE_URL_ORIGIN>` → membatasi permintaan jaringan hanya ke origin proyek Supabase yang dikonfigurasi saat build (dan origin Cloudflare Turnstile jika `VITE_CAPTCHA_SITE_KEY` disetel). Tidak ada wildcard `*`.
- `img-src 'self' data: blob:` dan `media-src 'self' data: blob:` → mendukung pratinjau media kartu dan halaman manga dari IndexedDB.
- `object-src 'none'; base-uri 'self'; form-action 'self'` → tetap aktif di meta CSP.

---

## 2. Perbedaan Header HTTP `vercel.json` vs WebView Android & Mitigasinya

Header respons HTTP yang dikonfigurasi di `vercel.json` **tidak dikirim oleh server lokal Capacitor** pada aplikasi Android. Tabel berikut merangkum proteksi yang hilang dan mitigasinya di Android:

| Header `vercel.json` (Web) | Status di Android M1 | Risiko bila hilang | Mitigasi di Android M1 |
| --- | --- | --- | --- |
| `Content-Security-Policy: frame-ancestors 'none'` & `X-Frame-Options: DENY` | Tidak berlaku (meta CSP tidak mendukung `frame-ancestors`) | Clickjacking via `<iframe>` | Aplikasi berjalan di dalam WebView tunggal terisolasi (bukan halaman publik yang dapat di-embed situs pihak ketiga); WebView tidak memuat URL eksternal (`server.url` tidak disetel). |
| `Strict-Transport-Security` (HSTS Vercel) | Tidak berlaku pada server lokal | Downgrade HTTP cleartext | `android:usesCleartextTraffic="false"` di `AndroidManifest.xml`, `server.cleartext: false` dan `android.allowMixedContent: false` di `capacitor.config.ts`, serta seluruh endpoint Supabase memakai HTTPS. |
| `X-Content-Type-Options: nosniff` | Tidak berlaku | MIME sniffing | Seluruh aset dibundel statis di dalam APK yang ditandatangani (tidak ada unggahan publik yang disajikan balik dari WebView); sanitasi HTML kartu tetap berjalan via `sanitizeInline`. |
| `Referrer-Policy: strict-origin-when-cross-origin` | Tidak berlaku | Kebocoran path ke origin lain | Aplikasi berjalan di `https://localhost`; OAuth dibuka di Chrome Custom Tab (`@capacitor/browser`) dan tautan eksternal menggunakan `rel="noopener noreferrer"`. |
| `Permissions-Policy: camera=(), microphone=(), geolocation=()` | Tidak berlaku | Akses sensor tanpa izin | `AndroidManifest.xml` **tidak** mendeklarasikan izin `CAMERA`, `RECORD_AUDIO`, `ACCESS_*_LOCATION`, maupun izin penyimpanan; sistem operasi Android menolak akses perangkat keras tersebut di level OS. |
| `Cross-Origin-Opener-Policy: same-origin-allow-popups` | Tidak berlaku | Akses `window.opener` | OAuth dijalankan melalui Chrome Custom Tab + PKCE (`goraku://auth/callback`), bukan popup lintas-origin di dalam WebView. |

---

## 3. Penguatan Konfigurasi Android Native

1. **WebView Debugging mati di build rilis:**
   - `capacitor.config.ts` menyetel `android.webContentsDebuggingEnabled: false`.
   - `MainActivity.java` menyetel `WebView.setWebContentsDebuggingEnabled(isDebuggable)` hanya ketika `ApplicationInfo.FLAG_DEBUGGABLE` aktif (build debug), sehingga APK/AAB rilis tidak pernah membuka DevTools WebView.
2. **Larangan Cleartext & Mixed Content:**
   - `android:usesCleartextTraffic="false"` di `AndroidManifest.xml`.
   - `server.cleartext: false` & `android.allowMixedContent: false` di `capacitor.config.ts`.
3. **Izin Minimum (`AndroidManifest.xml`):**
   - Hanya `android.permission.INTERNET` dan `android.permission.POST_NOTIFICATIONS` (Android 13+, diminta secara eksplisit hanya ketika pengguna menyalakan toggle **Pengingat belajar**).
   - **Tidak ada** izin penyimpanan (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_*`) dan **tidak ada** izin alarm presisi (`SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM`).
4. **Cadangan Otomatis Dinonaktifkan (`android:allowBackup="false"`):**
   - **Alasan keamanan:** mencegah token sesi WebView, database IndexedDB, dan data akun tersalin ke Google Drive Auto Backup atau diekstrak melalui `adb backup`.
   - **Trade-off:** saat pengguna mengganti ponsel atau memasang ulang aplikasi, data lokal tidak ikut dipulihkan oleh Android Backup; pengguna memulihkan deck, kartu, jadwal FSRS, dan pengaturan melalui login + sinkronisasi akun Supabase (dan media kartu jika opt-in B3 aktif). Buku/novel, manga, dan kamus Yomitan tetap bersifat lokal per perangkat.
5. **Validasi Ketat Deep Link (`src/core/authDeepLink.ts`):**
   - Callback autentikasi hanya menerima skema persis `goraku:`, host `auth`, dan path `/callback` (`goraku://auth/callback`).
   - Skema, host, atau path lain ditolak sebelum memanggil Supabase Auth; parameter `?next=` disanitasi agar bebas *open redirect*.

---

## 4. Risiko Penyimpanan Sesi M1 & Rencana Peningkatan M2

- **Kondisi M1 (`SecureStoragePort`):** token sesi Supabase (refresh token + access token) masih disimpan pada penyimpanan privat WebView (`localStorage` yang terisolasi per UID aplikasi di Android, dengan `allowBackup="false"`).
- **Risiko tersisa:** pada perangkat yang di-*root* atau bila ada celah XSS di dalam WebView, penyimpanan `localStorage` lebih mudah dibaca dibanding penyimpanan terenkripsi perangkat keras.
- **Rencana M2:** mengganti implementasi `src/platform/native/storage.ts` (`createNativeSecureStoragePort`) dengan plugin berbasis **Android Keystore / EncryptedSharedPreferences** (tanpa mengubah satu pun pemanggil di UI, store, atau `src/lib/supabase.ts` karena sudah terisolasi di balik `SecureStoragePort`).

---

## 5. Langkah Manual Pemilik di Dashboard (WAJIB Sebelum Uji Login & Hapus Akun di Android)

Langkah berikut **tidak dijalankan otomatis** dan harus dilakukan manual oleh pemilik pada proyek Supabase (uji & produksi):

### A. Supabase Auth → Redirect URLs
Buka **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**, lalu tambahkan:
1. `goraku://auth/callback`
2. (Opsional jika template email/OAuth membawa query `?next=...` dan Supabase menolak pencocokan persis) `goraku://auth/callback**` atau `goraku://**`

Pastikan URL web produksi (`https://goraku-beta.vercel.app/**`) tetap dipertahankan agar login web tidak berubah.

### B. Edge Function `delete-account` → Secret `ALLOWED_ORIGINS`
Permintaan dari Capacitor Android menggunakan header `Origin: https://localhost`. Perbarui secret `ALLOWED_ORIGINS` pada proyek Supabase agar menyertakan origin web dan Android:

```bash
supabase secrets set ALLOWED_ORIGINS="https://goraku-beta.vercel.app,https://localhost"
```

*(Untuk proyek uji, sertakan juga URL preview/uji yang dipakai. Jangan pernah menaruh `service_role` atau `sb_secret_` di kode klien maupun repositori.)*

### C. Android App Links (`assetlinks.json` — Ditunda ke M2)
M1 memakai *custom scheme* `goraku://auth/callback`. Kelemahan *custom scheme* adalah aplikasi lain di ponsel secara teoretis dapat mendaftarkan skema yang sama (dialog pemilih aplikasi muncul). Untuk produksi jangka panjang (M2), disarankan beralih ke **Android App Links (`https://goraku-beta.vercel.app/auth/callback`)**:
1. Ambil sidik jari **SHA-256** sertifikat penandatangan aplikasi dari Google Play Console (**Setup → App signing → App signing key certificate**).
2. Sajikan berkas JSON statis di `public/.well-known/assetlinks.json` dengan `package_name: "app.goraku.mobile"` dan `sha256_cert_fingerprints`.
3. Tambahkan `<intent-filter android:autoVerify="true">` untuk `https://goraku-beta.vercel.app` di `AndroidManifest.xml` dan perbarui `AUTH_CALLBACK_URL`.

---

## 6. Verifikasi Kebijakan Penghapusan Akun Google Play

Google Play mewajibkan aplikasi yang mendukung pembuatan akun menyediakan jalur penghapusan akun yang mudah ditemukan di dalam aplikasi:
- **Jalur di dalam aplikasi Android:** Tab bawah **Lainnya → Profil → Zona Berbahaya → Hapus akun permanen** (rute `/profile`, memanggil `deleteCurrentUserAccount` di `src/lib/accountData.ts`).
- **Yang terhapus:** seluruh baris database pengguna (via Edge Function `delete-account` + `ON DELETE CASCADE`), objek media privat di bucket `card-media`, seluruh data lokal (IndexedDB, localStorage, preferensi), serta jadwal notifikasi pengingat lokal dibatalkan otomatis.
