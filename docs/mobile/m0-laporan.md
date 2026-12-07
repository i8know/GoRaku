# Laporan Akhir GoRaku M0 — Mobile-First UI + Platform Adapter

- **Branch:** `feat/mobile-m0` (berbasis `origin/main` @ `e09c57b`)
- **Tanggal:** 2026-12-07
- **Cakupan:** Persiapan arsitektur port/adaptor, ekstraksi domain murni (`src/core/`), dan penyempurnaan antarmuka *mobile-first* tanpa perubahan fitur, tanpa perubahan skema/migrasi `supabase/`, dan tanpa dependensi runtime baru.

---

## 1. Pengukuran Sebelum vs Sesudah (Keterikatan API Peramban di Luar `src/platform/web/`)

Pengukuran dilakukan terhadap seluruh berkas non-tes di `src/` (tidak termasuk `src/platform/web/` pada angka sesudah).

| Metrik Keterikatan | Sebelum (`main` @ `e09c57b`) | Sesudah (`feat/mobile-m0`, di luar `src/platform/web/`) | Catatan |
| --- | ---: | ---: | --- |
| `visibilitychange` (listener kode) | 2 (+1 komentar) | **0** (+2 komentar) | Dipindah ke `platform.lifecycle.subscribe` |
| `localStorage` (akses kode) | 6 (+7 teks/komentar) | **0** | Seluruh akses melalui `platform.storage` / `setItemStrict` |
| `navigator.clipboard` | 2 | **0** | Dipindah ke `platform.clipboard` |
| `window.location` | 4 | **0** | Dipindah ke `platform.authRedirect` & `platform.lifecycle` |
| `URL.createObjectURL` (panggilan kode) | 12 (+1 komentar) | **0** (+1 komentar) | Dipindah ke `platform.files` (`createObjectUrl` / `saveFile`) |
| `window.matchMedia` (langsung) | 2 | **0** | Dipindah ke `platform.lifecycle.matchMedia` |
| `<input type="file">` | 5 | **0** | Dipindah ke `platform.files.pickFiles` |
| `100vh` di komponen TSX (`Reader`, `MangaReader`) | 2 | **0** | Diganti kelas CSS `100dvh` + fallback `100vh` di `src/mobile.css` |
| `confirm` / `alert` / `prompt` native | 2 | **0** | Diganti pola toast (`AudioCheckModal`) & konfirmasi 2-langkah inline (`ExtraMaterialsModal`) |
| `online` / `offline` listener & `navigator.onLine` | 3 | **0** | Dipindah ke `platform.lifecycle` + hook `useOnlineStatus` |
| `safe-area-inset` (cakupan CSS) | 4 berkas | **5 berkas** | Ditambahkan di `src/mobile.css` (topbar, tab bar, drawer, toast, modal, HUD manga/reader) |
| Aturan CSS `min-height: 20–43px` | 43 aturan | **43 desktop / 0 < 44px pada `pointer: coarse`** | Kepadatan desktop (`pointer: fine`) tidak berubah; seluruh kontrol interaktif ≥ 44×44 px pada `pointer: coarse` |
| Panjang `src/components/Layout.tsx` | 1.406 baris | **568 baris** | Dipecah menjadi `Layout`, `DesktopSidebar`, `MobileTabBar`, `MobileDrawer`, `OfflineBanner`, `useNavItems`, `useOnlineStatus` |
| Allowlist pelanggaran batas arsitektur | 36 berkas (awal Task 0) | **0 berkas** | `tools/checkArchitectureBoundaries.mjs` memeriksa 146 berkas, 0 pelanggaran |
| `speechSynthesis` | 5 | 5 *(ditunda M1+)* | Lihat Bagian 3 |
| `new Worker` | 2 | 2 *(tetap Web Worker)* | Lihat Bagian 3 |
| `navigator.storage` | 3 | 3 *(ditunda M1+)* | Lihat Bagian 3 |
| `<a target="_blank">` / `window.open` | 2 (0 `window.open`) | 2 (0 `window.open`) | Tautan dokumentasi/lisensi statis dengan `rel="noopener noreferrer"` |

---

## 2. Port, Adaptor, Stub Native, dan Domain Core

### Port & Adaptor (`src/platform/`)
- **Kontrak port (`src/platform/ports.ts`):** `StoragePort`, `SecureStoragePort`, `FilePort`, `ClipboardPort`, `NotificationPort`, `AuthRedirectPort`, `OcrPort`, `LifecyclePort`, serta `PlatformAdapter`.
- **Entrypoint tunggal (`src/platform/index.ts`):** mengekspor `platform`, `getPlatform`, `setPlatformAdapter`, dan `resetPlatformAdapter` (satu-satunya tempat pemilihan adaptor; M1 tinggal memilih adaptor native saat `Capacitor.isNativePlatform()` bernilai `true`).
- **Adaptor web (`src/platform/web/`):** `storage.ts`, `files.ts`, `clipboard.ts`, `notifications.ts`, `authRedirect.ts`, `ocr.ts`, `lifecycle.ts`, `index.ts`.
  - Nilai `AuthRedirectPort.redirectTo(path)` pada web identik per-byte dengan `window.location.origin + path` sebelumnya (`useAuthStore.ts` tidak lagi membaca `window.location` secara langsung).
  - `StoragePort.setItemStrict` mempertahankan penanganan `QuotaExceededError` (toast di `reviewStorage.ts` dan retry resumable di `legacyAdoption.ts`).
- **Stub native M0 (`src/platform/native/index.ts`):** seluruh metode melempar `NotImplementedError` hingga implementasi plugin Capacitor di M1.
- **Pengujian:** uji unit adaptor web (`src/platform/__tests__/webAdapters.test.ts`) dan uji kontrak lintas-adaptor (`src/platform/__tests__/portContract.test.ts`) yang dapat langsung dipakai ulang oleh adaptor native M1.

### Modul Domain Murni (`src/core/`)
12 modul murni diekstrak tanpa impor DOM, Dexie, Zustand, React, ataupun `src/platform`:
1. `src/core/studyDay.ts`
2. `src/core/srs.ts`
3. `src/core/fsrsScheduler.ts`
4. `src/core/reviewSession.ts`
5. `src/core/dailyLimits.ts`
6. `src/core/sessionQueue.ts`
7. `src/core/ankiText.ts`
8. `src/core/kana.ts`
9. `src/core/basePath.ts`
10. `src/core/questionPack.ts`
11. `src/core/sync/merge.ts`
12. `src/core/sync/mediaConfig.ts`

Seluruh 75 titik impor di `src/`, `tools/`, dan `vite.config.ts` sudah diarahkan ke `src/core/*`, dan seluruh shim sementara telah dihapus.

### Penjaga Batas Arsitektur (`tools/checkArchitectureBoundaries.mjs`)
- Dijalankan otomatis pada `npm run verify` (`npm run check:arch`).
- Menegakkan 3 aturan: (1) UI/layanan tidak boleh mengimpor `src/platform/web` atau `src/platform/native` langsung; (2) `src/core/` harus bebas impor browser/DOM/Dexie/Zustand/React/platform; (3) tidak boleh ada akses langsung API peramban terport di luar `src/platform/web/`.
- Diuji oleh `tools/__tests__/architectureBoundaries.test.ts`.

---

## 3. Titik Penggunaan Browser API yang Sengaja Belum Dimigrasi (Alasan & Rencana M1+)

1. **`speechSynthesis` (5 berkas: `src/lib/tts.ts`, `src/pages/Review.tsx`, `src/components/jlpt/AudioCheckModal.tsx`, `src/components/jlpt/TestReviewView.tsx`, `src/components/jlpt/TestSessionRunner.tsx`):** dibiarkan utuh di M0 agar pemilihan suara Jepang dan event `onend`/`onerror` tidak mengalami regresi perilaku. Akan dibungkus ke `TtsPort` saat implementasi TTS native Capacitor di M1+.
2. **`new Worker` (2 berkas: `src/components/ImportDeckModal.tsx`, `src/components/DictionaryManagerModal.tsx`):** Web Worker untuk parsing `.apkg` dan kamus Yomitan berjalan penuh baik di peramban web maupun Capacitor Android WebView.
3. **`navigator.storage` (3 berkas: `src/lib/deckDb.ts`, `src/lib/localStorageSummary.ts`, `src/store/useReviewStore.ts`):** API kuota/persistensi penyimpanan web (`persist()`/`estimate()`); pengecekan ruang disk native ditangani di M1.
4. **Progres OCR streaming di `src/components/MangaOcrPanel.tsx`:** `OcrPort` (`src/platform/web/ocr.ts`) sudah tersedia untuk panggilan pengenalan satu-langkah, sedangkan callback progres Tesseract real-time dipertahankan hingga adaptor ML Kit native ditambahkan di M1.
5. **Tautan statis `<a target="_blank" rel="noopener noreferrer">` (2 berkas: `src/components/DictionaryManagerModal.tsx`, `src/pages/LicenseAttribution.tsx`):** tautan dokumentasi/lisensi pihak ketiga statis (tidak ada panggilan `window.open`).

---

## 4. Audit UI Mobile-First & Daftar Tangkapan Layar

Seluruh audit visual dijalankan menggunakan Playwright Chromium terhadap build produksi (`node e2e/mobileSmoke.e2e.mjs --capture-audit`) pada 5 *viewport*: `360×640`, `390×844`, `412×915`, `768×1024`, dan `844×390` (lanskap).

### Perbaikan Utama yang Dilakukan Selama Audit
- **Navigasi terpisah:** `DesktopSidebar` hanya tampil pada `> 720px` (flyout hover dibatasi ketat pada `@media (hover: hover) and (pointer: fine)` baik di JS maupun CSS), sedangkan `≤ 720px` menggunakan `MobileTabBar` 5 tab (Beranda, Deck + lencana jatuh tempo, Pustaka, JLPT, Lainnya) + `MobileDrawer` *bottom sheet*.
- **Target sentuh & input mobile:** semua kontrol interaktif mencapai ≥ 44×44 px pada `@media (pointer: coarse)`, dan spesifisitas `.field input` diperbaiki agar seluruh input formulir ≥ 16 px pada mobile (mencegah auto-zoom iOS Safari).
- **Review mobile:** ketuk permukaan kartu untuk membalik (dengan pengaman agar tombol audio/aksi tidak ikut membalik kartu), tombol "Tampilkan jawaban" dan 4 tombol penilaian 2×2 berada di zona jempol bawah tanpa tertutup `MobileTabBar`, pintasan keyboard desktop tetap utuh.
- **Modal *bottom sheet* & perbaikan tumpang tindih:** modal (`.imp-modal`, `.modal`, `.ce-modal`, `.dict-modal-dialog`) berubah menjadi *bottom sheet* dengan header/footer lengket, area aman bawah, dan animasi geser vertikal tanpa skala; tumpang tindih tombol tutup `×` terhadap indikator langkah `4` pada header `ImportDeckModal` di `390×844` ditemukan saat inspeksi tangkapan layar dan langsung diperbaiki + diuji otomatis.
- **UX Offline:** `OfflineBanner` Aizome tenang aktif via `LifecyclePort`, menonaktifkan hanya aksi yang membutuhkan jaringan (Masuk/Daftar/Google di `LoginPage`, Sinkronkan/GC/Hapus media server/Ubah email di `Settings`, Ubah sandi di `Profile`, Unduh media deck di `DeckDetail`), sementara sesi review, pembaca, dan pengelolaan lokal tetap berjalan 100% offline.

### Daftar 27 Tangkapan Layar Audit (Disimpan Lokal di `docs/mobile/audit/`, Tidak Di-commit ke Git)
- `docs/mobile/audit/390x844-login.png`
- `docs/mobile/audit/390x844-beranda.png`
- `docs/mobile/audit/390x844-drawer-open.png`
- `docs/mobile/audit/390x844-library.png`
- `docs/mobile/audit/390x844-decks.png`
- `docs/mobile/audit/390x844-decks-import-modal.png`
- `docs/mobile/audit/390x844-review-front.png`
- `docs/mobile/audit/390x844-review-back.png`
- `docs/mobile/audit/390x844-settings.png`
- `docs/mobile/audit/390x844-settings-offline.png`
- `docs/mobile/audit/360x640-login.png`
- `docs/mobile/audit/360x640-beranda.png`
- `docs/mobile/audit/360x640-deck.png`
- `docs/mobile/audit/360x640-deck-ps-n1-review.png`
- `docs/mobile/audit/360x640-library.png`
- `docs/mobile/audit/360x640-settings.png`
- `docs/mobile/audit/412x915-beranda.png`
- `docs/mobile/audit/412x915-deck.png`
- `docs/mobile/audit/412x915-deck-ps-n1-review.png`
- `docs/mobile/audit/412x915-settings.png`
- `docs/mobile/audit/768x1024-beranda.png`
- `docs/mobile/audit/768x1024-deck.png`
- `docs/mobile/audit/768x1024-library.png`
- `docs/mobile/audit/768x1024-settings.png`
- `docs/mobile/audit/844x390-beranda.png`
- `docs/mobile/audit/844x390-deck.png`
- `docs/mobile/audit/844x390-deck-ps-n1-review.png`

---

## 5. Hasil Verifikasi

- **`npm run verify`:** LULUS — `checkArchitectureBoundaries` (146 berkas, 0 pelanggaran, allowlist 0), `tsc --noEmit`, **53 berkas tes / 316 tes unit & integrasi lulus** (naik dari baseline 49 berkas / 296 tes), Vite build produksi bersih, serta `postbuild:check` (guard LFS & pemindai rahasia dist) lulus.
- **Tes sinkronisasi B2/B3 & isolasi DB per-pengguna:** seluruh rangkaian B2/B3 (`syncEngine`, `syncConvergence`, `outboxCapture`, `specialOpsSync`, `mediaSyncEngine`, `mediaTwoDevicesIntegration`, `mediaDeletionAndExport`, `userIsolation`, `legacyAdoption`, `accountLifecycle`, `accountSafetyB4`) lulus tanpa perubahan nama DB (`goraku-<uid>-decks`, `goraku-<uid>-lexicon`, `goraku-<uid>-question-packs`).
- **E2E Desktop B4 (`npm run test:e2e`):** LULUS — 5/5 skenario kritis lulus dalam 14,61 detik (0 pelanggaran CSP).
- **E2E Mobile & Audit Multi-Viewport (`npm run test:e2e:mobile`):** LULUS — nav split `1280×800` vs `390×844`, smoke lengkap `390×844` (masuk, tab bar 5 item ≥ 44px, drawer Lainnya, perpustakaan, deck + modal impor tanpa tumpang tindih, review ketuk-balik + nilai kartu tanpa tertutup tab bar, pengaturan + mode offline), dan 0 overflow horizontal di `360×640`, `390×844`, `412×915`, `768×1024`, serta `844×390` (0 pelanggaran CSP, 0 page error).

---

## 6. Ketidakpastian & Daftar Tunda ke M1 (Capacitor Android)

- **Pengujian perangkat fisik nyata:** seluruh audit visual dan sentuh di M0 diverifikasi pada Chromium headless dengan emulasi `isMobile` & `hasTouch`; perilaku *software keyboard* iOS Safari / Android WebView (`visualViewport` resize) dan *safe-area notch* fisik perlu diverifikasi ulang di perangkat nyata saat pembungkusan M1.
- **Ditunda ke M1:**
  1. Inisialisasi proyek Capacitor Android, *signing keystore*, konfigurasi deep link OAuth (`AuthRedirectPort` native + skema URL kustom / App Links).
  2. Implementasi adaptor native di `src/platform/native/`: `SecureStoragePort` (Android Keystore / EncryptedSharedPreferences), `FilePort` (Filesystem + Share sheet), `NotificationPort` (Local Notifications), `LifecyclePort` (App state + hardware back button), `OcrPort` (ML Kit on-device), dan `TtsPort` (native TTS).
  3. Penanganan kuota penyimpanan native (`navigator.storage` alternatif) dan gestur geser opsional pada layar review jika diinginkan.
