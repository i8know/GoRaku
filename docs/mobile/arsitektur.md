# Arsitektur Mobile-First & Platform Adapter GoRaku (Tahap M0)

Dokumen ini menetapkan batas arsitektur GoRaku untuk mempersiapkan paket Android berbasis Capacitor (Tahap M1) tanpa mengubah perilaku aplikasi web produksi yang berjalan di Vercel.

---

## 1. Diagram Lapisan Arsitektur

```text
UI (halaman & komponen React)
  -> layanan aplikasi (review, library, import, sync, auth, reminders)
  -> domain inti murni (`src/core/`: FSRS, antrean sesi, aturan merge sinkronisasi, skema, sanitizer)
  -> port platform (`src/platform/ports.ts`: antarmuka murni saja)
  -> adaptor platform:
       - `src/platform/web/*`    (default produksi web)
       - `src/platform/native/*` (stub M0; diaktifkan pada M1 lewat `Capacitor.isNativePlatform()`)
```

Pemilihan adaptor hanya boleh terjadi di **satu titik masuk tunggal**: `src/platform/index.ts`.

---

## 2. Daftar Port Platform (`src/platform/ports.ts`)

| Port | Tanggung Jawab | Implementasi Web (`src/platform/web`) | Rencana Native (M1) |
|---|---|---|---|
| `StoragePort` | Penyimpanan nilai kunci (preferensi/metadata ringan) + helper terisolasi pengguna | Pembungkus `localStorage` (aman saat kuota penuh / mode privat) | `@capacitor/preferences` / fallback aman |
| `SecureStoragePort` | Penyimpanan token sesi autentikasi (`getItem`/`setItem`/`removeItem`) | Pembungkus `localStorage` (identik dengan perilaku Supabase web saat ini) | Keystore Android terenkripsi |
| `FilePort` | Memilih berkas (`pickFiles`), mengunduh/menyimpan berkas (`saveFile`), berbagi (`shareFile`), serta pembuatan/pencabutan Blob URL (`createBlobUrl`/`revokeBlobUrl`) | `<input type="file">` tersembunyi, anchor `download` + `URL.createObjectURL`/`revokeObjectURL`, Web Share API | `@capacitor/filesystem`, `@capacitor/share`, file picker native |
| `ClipboardPort` | Menyalin teks ke papan klip dengan fallback ramah browser lama | `navigator.clipboard.writeText` + fallback `textarea` | `@capacitor/clipboard` |
| `NotificationPort` | Izin, penjadwalan, dan pembatalan pengingat belajar | Stub web aman (no-op / Web Notification opsional) | `@capacitor/local-notifications` |
| `AuthRedirectPort` | Membentuk URL redirect autentikasi (`redirectTo`), membuka tautan eksternal (`openExternal`), menangani return URL, dan navigasi/reload level platform | `window.location.origin + path`, `window.open(..., "noopener,noreferrer")`, reload/assign | Custom URL scheme (`id.goraku.app://auth-callback`) + Capacitor Browser / App URL listener |
| `OcrPort` | Antarmuka pengenalan teks gambar manga (OCR) | Pembungkus `tesseractProvider` (Worker WASM + aset lokal `/tesseract/`) | Google ML Kit / native OCR (M1+) |
| `TtsPort` | Pengucapan teks Jepang (*text-to-speech*) | Pembungkus `window.speechSynthesis` (dipertahankan perilakunya) | Native Android TTS (M1+) |
| `LifecyclePort` | Langganan perubahan visibilitas (`foreground`/`background`), status jaringan (`online`/`offline`), tombol kembali (*back-button*), serta kueri media (`matchMedia`) | `document` `visibilitychange`, `window` `online`/`offline` & `navigator.onLine`, `window.matchMedia`, no-op back-button | `@capacitor/app` (`appStateChange`, `backButton`) & `@capacitor/network` |

> **Catatan lapisan data utama:** Dexie (`IndexedDB`) tetap menjadi implementasi basis data lokal pada web dan tidak ditulis ulang di M0; seluruh nama basis data per-pengguna (`goraku-<userId>-*`) dipertahankan identik.

---

## 3. Aturan Ketat Batas Modul (Dipaksa pada `npm run verify`)

Skrip `tools/checkArchitectureBoundaries.mjs` dijalankan otomatis pada setiap `npm run verify` dan akan menggagalkan build apabila salah satu aturan dilanggar:

1. **UI dan layanan tidak boleh mengimpor `src/platform/web` atau `src/platform/native` secara langsung.**
   Seluruh pemanggil di luar `src/platform/` wajib mengimpor hanya melalui `src/platform` (`src/platform/index.ts` atau `src/platform/ports.ts`).
2. **`src/core/` wajib murni (bebas browser dan bebas framework).**
   Berkas di dalam `src/core/` dilarang mengimpor `react`, `zustand`, `dexie`, `src/platform`, atau merujuk global browser (`window`, `document`, `localStorage`, `navigator`, `URL.createObjectURL`).
3. **API browser yang telah dipetakan ke port dilarang dipanggil langsung di luar `src/platform/web`.**
   Mencakup `localStorage`, `window.location`, `createObjectURL`, `<input type="file">`, `confirm`/`alert`/`prompt`, `navigator.clipboard`, `matchMedia`, `window.open`, `visibilitychange`, dan pendengar `online`/`offline` (`navigator.onLine`). Daftar pengecualian (*allowlist*) pada skrip mulai dari baseline dan diturunkan hingga **kosong (`0`)** di akhir M0 untuk seluruh port yang dimigrasikan.
