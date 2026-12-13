# GoRaku (語楽)

**GoRaku (語楽)** adalah aplikasi belajar bahasa Jepang *offline-first* untuk **Web** dan **Android** dengan antarmuka bertema **Aizome** (indigo tradisional Jepang & kertas *Washi*). GoRaku menggabungkan pembaca novel & manga ber-OCR, kamus lokal Yomitan dengan *deinflection*, flashcard SRS (**FSRS**) yang kompatibel penuh dengan deck Anki (`.apkg`), simulasi ujian JLPT N5–N1, serta sinkronisasi lintas perangkat.

- **Aplikasi Web:** [https://goraku-beta.vercel.app](https://goraku-beta.vercel.app)
- **Unduh Aplikasi Android (APK):** [GitHub Releases (Latest)](https://github.com/i8know/GoRaku/releases/latest)
- **Application ID Android:** `app.goraku.mobile` *(Android 8.0 / API 26 ke atas)*

---

## Daftar Isi

- [Fitur Utama](#fitur-utama)
- [Penjadwal FSRS & Perilaku Harian](#penjadwal-fsrs--perilaku-harian)
- [Arsitektur & Teknologi](#arsitektur--teknologi)
- [Cara Memasang (Pengguna)](#cara-memasang-pengguna)
- [Pengembangan Lokal & Pengujian](#pengembangan-lokal--pengujian)
- [Build Android (Capacitor)](#build-android-capacitor)
- [Dokumentasi Teknis & Operasional](#dokumentasi-teknis--operasional)
- [Atribusi Data Terbuka & Penafian](#atribusi-data-terbuka--penafian)

---

## Fitur Utama

### 1. Flashcard SRS (FSRS) & Impor Deck Anki (`.apkg` / `.colpkg`)
- **Penjadwal FSRS modern (`ts-fsrs@5.4.2`):** menghitung stabilitas dan kesulitan tiap kartu secara adaptif, dilengkapi batas hari belajar harian ala Anki, kuota kartu baru & ulasan per deck, serta proyeksi beban 7 hari ke depan.
- **Impor Anki penuh secara lokal:** mendukung format klasik `.anki2` maupun modern `.anki21b` (Zstandard) menggunakan SQLite WASM di Web Worker, otomatis membentuk hierarki **Sub-Deck (`::`)** (termasuk pembagian level N5–N1) beserta media audio dan gambar offline di IndexedDB.
- **Pengalaman review bebas gangguan:** layar kartu bersih untuk desktop maupun layar sentuh (ketuk untuk membalik kartu, tombol penilaian di jangkauan ibu jari), pintasan keyboard (`Spasi`, `1–4`, `Ctrl+Z` *Undo*), tombol *Pelajari lebih (+5 kartu baru)*, toggle Furigana, pengucapan audio/TTS (`ja-JP`), serta ekspor & cadangan CSV/JSON.

### 2. Pembaca Novel (EPUB / TXT) & Pembaca Manga (CBZ / ZIP) dengan OCR Offline
- **Pembaca Novel (`Reader`):** membuka berkas **EPUB** (`foliate-js`) dan **TXT** (deteksi encoding otomatis UTF-8, Shift_JIS, dan EUC-JP), menjaga tag `<ruby><rt>` furigana, mendukung tata letak horizontal (*Yokogaki*) maupun vertikal klasik (*Tategaki*), 3 pilihan kertas baca (*Washi*, *Kohaku*, *Sumi*), dan pemulihan posisi halaman otomatis.
- **Pembaca Manga (`MangaReader`):** membuka arsip **CBZ/ZIP** maupun kumpulan gambar dengan mode 1/2 halaman kanan-ke-kiri (RTL), *preload* halaman sekitar, dukungan *pinch-zoom*, dan **OCR gelembung dialog vertikal/horizontal secara offline** (`tesseract.js` + model `jpn_vert` & `jpn` lokal tanpa mengunggah gambar ke server).

### 3. Kamus Offline Yomitan, Deinflection & Sentence Mining
- **Impor kamus format Yomitan v3 (ZIP):** mendukung kamus berbasis korpus terbuka seperti JMdict dan Jitendex melalui Web Worker bertahap, prioritas multi-kamus, dan pencarian cepat dari mana saja lewat **Command Palette (`Ctrl+K` / `⌘K`)**.
- **Mesin Deinflection lokal:** mengurai bentuk konjugasi berlapis (*Ichidan*, *Godan*, *Adj-i*, *Suru*, *Kuru*) kembali ke bentuk kamus lengkap dengan rantai perubahannya.
- **Sentence Mining 1 klik:** ketuk kata asing di novel, hasil OCR manga, atau **Studio Teks Bebas** (`/mining`) untuk otomatis mengekstrak kalimat konteks utuh (menjaga tanda baca `。！？` serta dialog `「...」`), menandai duplikat, dan menyimpannya langsung ke sub-deck pilihan.

### 4. Simulasi Ujian JLPT (N5–N1)
- Tersedia 5 paket latihan bergaya JLPT untuk tingkat **N5, N4, N3, N2, dan N1** yang mencakup 3 bagian: **Kosakata & Kanji**, **Tata Bahasa & Pemahaman Bacaan**, serta **Mendengarkan**.
- Dilengkapi pengecekan audio sebelum ujian, penghitung waktu per bagian, perhitungan skor skala JLPT, dan mode tinjauan jawaban setelah selesai.

### 5. Akun, Sinkronisasi Lintas Perangkat & Privasi *Offline-First*
- **Autentikasi & isolasi data:** pendaftaran email/kata sandi, **Login Google (OAuth PKCE)**, pemulihan kata sandi, isolasi ruang penyimpanan lokal penuh per pengguna (`userId`), serta migrasi aman data lokal lama.
- **Tetap jalan saat offline:** seluruh sesi review, bacaan, dan kamus bekerja tanpa internet; perubahan belajar dicatat di antrean *outbox* lokal dan otomatis disinkronkan saat koneksi kembali.
- **Sinkronisasi media kartu (opsional / opt-in):** nonaktif secara bawaan. Jika diaktifkan pengguna, media audio dan gambar flashcard disinkronkan secara deduplikasi (SHA-256), diunduh *on-demand* saat kartu dipelajari, dan dibatasi kuota penyimpanan privat per akun. Novel, manga, kamus Yomitan, dan hasil OCR **tidak pernah diunggah ke server**.
- **Kontrol akun & keamanan:** keluar hanya perangkat ini (`local`) atau keluar dari semua perangkat (`global`), ubah email/sandi, ekspor seluruh data pribadi ke JSON (tanpa token sensitif), hapus akun permanen langsung di dalam aplikasi, *Error Boundary* pemulihan gangguan + diagnostik bebas konten sensitif, CSP ketat, dan dukungan opsional CAPTCHA Cloudflare Turnstile.

### 6. Aplikasi Android & Pengingat Belajar Harian
- **Antarmuka *mobile-first*:** navigasi tab bawah + laci *Lainnya*, *safe-area* layar penuh, target sentuh minimal `44×44 px`, landing screen mobile ringkas, serta pengalihan otomatis ke Dashboard (`/beranda`) saat pengguna sudah masuk.
- **Integrasi native Android (Capacitor):** *deep link* autentikasi `goraku://auth/callback` lewat Chrome Custom Tab, impor `.apkg`/`.zip` langsung dari File Manager atau WhatsApp (*Buka dengan / Bagikan ke GoRaku*), ekspor/berbagi berkas lewat sistem Android, dan **pengingat belajar harian lokal opt-in** (*Local Notifications*, tanpa FCM/pelacak) yang menampilkan jumlah kartu jatuh tempo.

### 7. Dasbor Beranda & Analitik Progres
- Menampilkan jumlah kartu jatuh tempo hari ini, estimasi waktu belajar, target retensi, sisa kuota harian, proyeksi beban 7 hari, panduan langkah awal (*First-Run Checklist*), serta halaman Progres (peta panas aktivitas, tren kosakata, dan sebaran penguasaan JLPT).

---

## Penjadwal FSRS & Perilaku Harian

GoRaku menggunakan algoritma **FSRS** melalui paket [`ts-fsrs@5.4.2`](https://github.com/open-spaced-repetition/ts-fsrs) (`enable_short_term: false`) dan batas hari belajar ala Anki:

- **Pergantian hari belajar (`dayStartHour`):** bawaan pukul **04:00** waktu lokal (dapat diatur pada rentang `00:00–08:00` di Pengaturan). Hari belajar dihitung dari tanggal lokal `(now - dayStartHour jam)`. Kartu dengan interval $\ge 1$ hari dijadwalkan jatuh tempo tepat pada awal hari belajar ke-`interval` (pukul `dayStartHour:00`), bukan `now + interval × 24 jam`.
- **Target ingatan (`desiredRetention`):** bawaan **0.90** (90%), dapat diatur pada rentang `0.80–0.97`. Retensi lebih tinggi menghasilkan interval review lebih pendek (lebih sering mengulang).
- **Pemetaan tombol penilaian:**
  - `Lupa` (pintas `1`, kualitas `0`) $\rightarrow$ `Rating.Again`
  - `Sulit` (pintas `2`, kualitas `2`) $\rightarrow$ `Rating.Hard`
  - `Baik` (pintas `3`, kualitas `4`) $\rightarrow$ `Rating.Good`
  - `Mudah` (pintas `4`, kualitas `5`) $\rightarrow$ `Rating.Easy`
- **Pengulangan dalam sesi (*drill*):** kartu yang dinilai **Lupa** diantrekan ulang pada sesi yang sama sebagai latihan (*drill*). Penilaian kedua dan seterusnya pada kartu yang sama di sesi yang sama tidak mengubah status FSRS, tidak menambah `lapses`, dan tidak mencatat log baru di IndexedDB (`reviewLogs`).

### Migrasi Lazy Kartu SM-2 ke FSRS (`legacyToFsrs`)

Kartu dari jadwal SM-2 lama atau hasil impor `.apkg` (tanpa penanda `scheduler: "fsrs"`) dimigrasi secara *lazy* pada saat pertama kali dinilai tanpa mengubah jadwal sebelum kartu tersebut direview:

1. **Kartu yang belum pernah lulus review (`repetitions <= 0`):**
   - Diperlakukan sebagai kartu baru (`State.New`, `stability = 0`, `reps = 0`).
2. **Kartu yang sudah pernah direview (`repetitions > 0`):**
   - Status awal disetel ke `State.Review`.
   - **Stabilitas (`stability`)** didekati dari interval SM-2 dalam satuan hari dengan batas bawah `0.5` hari:
     $$\text{stability} = \max(0.5,\ \text{interval})$$
   - **Kesulitan (`difficulty`)** dipetakan secara monoton terbalik dari `easeFactor` SM-2 (rentang umum $1.3 - 3.0$, bawaan $2.5$) ke rentang FSRS $[1, 10]$ (semakin tinggi *ease factor*, semakin rendah *difficulty*):
     $$\text{difficulty} = \text{clamp}\!\left(10 - 4.5 \times (\text{easeFactor} - 1.3),\ 1,\ 10\right)$$
     Contoh nilai pemetaan:
     - `easeFactor = 1.3` $\rightarrow$ `difficulty = 10.0`
     - `easeFactor = 2.5` (bawaan SM-2) $\rightarrow$ `difficulty = 4.6`
     - `easeFactor = 3.0` $\rightarrow$ `difficulty = 2.35`
     - `easeFactor >= 3.3` $\rightarrow$ `difficulty = 1.0`

---

## Arsitektur & Teknologi

GoRaku memisahkan logika domain murni dari API browser/native agar satu basis kode berjalan konsisten di Web maupun Android:

```text
UI (React 19 Pages & Components)
  -> Application Services (review, library, import, sync, auth, reminders)
  -> Domain Core (src/core/: FSRS, session queue, sync merge, schemas, sanitizer — pure TS)
  -> Platform Ports (src/platform/ports.ts)
  -> Platform Adapters: src/platform/web/* (Web) | src/platform/native/* (Capacitor Android)
```

| Lapisan | Teknologi Utama |
| --- | --- |
| **Frontend & UI** | React 19, TypeScript 5.7, Vite 8, Tailwind CSS v4, Framer Motion, Lucide Icons |
| **State & Penyimpanan Lokal** | Zustand, Dexie (IndexedDB), `sql.js` (SQLite WASM), `fflate`, `fzstd` |
| **SRS & OCR Offline** | `ts-fsrs@5.4.2`, `tesseract.js` (`jpn` & `jpn_vert` lokal) |
| **Backend & Sinkronisasi** | Supabase (Auth, Postgres + RLS, Storage, Edge Functions) |
| **Aplikasi Mobile** | Capacitor 9 (`@capacitor/android`, `app`, `browser`, `filesystem`, `share`, `local-notifications`, `status-bar`, `splash-screen`) |
| **Pengujian & Keamanan** | Vitest, Playwright (E2E desktop & mobile), CodeQL, Dependabot, guard aset LFS & rahasia build |

---

## Cara Memasang (Pengguna)

### Menggunakan Versi Web
Buka langsung **[https://goraku-beta.vercel.app](https://goraku-beta.vercel.app)** di browser desktop atau ponsel (Chrome, Safari, Firefox, Edge).

### Memasang Aplikasi Android (APK)
1. Buka halaman **[GitHub Releases terbaru](https://github.com/i8know/GoRaku/releases/latest)** dari ponsel Android Anda (Android 8.0+).
2. Unduh berkas `.apk` pada bagian **Assets**.
3. Buka berkas APK dari **File Manager / Download** lalu ketuk **Instal** *(aktifkan izin "Instal dari sumber tidak dikenal" sekali saja jika diminta Android)*.

---

## Pengembangan Lokal & Pengujian

### Prasyarat
- **Node.js 24+** dan **npm**
- **Git LFS** (untuk menarik aset biner OCR Tesseract):
  ```bash
  git lfs install
  git lfs pull
  ```

### Konfigurasi Environment
Salin `.env.example` menjadi `.env.local` *(tidak pernah di-commit ke Git)* dan isi kredensial publik proyek Supabase Anda:

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<sb_publishable_atau_anon_key>
# Opsional — biarkan kosong untuk menonaktifkan CAPTCHA Cloudflare Turnstile:
VITE_CAPTCHA_SITE_KEY=
```

> **Peringatan keamanan:** Jangan pernah menaruh `service_role` atau `sb_secret_` di kode klien maupun berkas `.env*` klien.

### Perintah Pengembangan & Verifikasi

```bash
# Pasang dependensi
npm ci

# Jalankan server pengembangan lokal
npm run dev

# Verifikasi lengkap (batas arsitektur, typecheck, unit test, build produksi, guard LFS & rahasia)
npm run verify

# Uji regresi E2E desktop & mobile terhadap build produksi (Supabase di-mock di lapisan jaringan)
npm run test:e2e
npm run test:e2e:mobile
```

---

## Build Android (Capacitor)

Panduan lengkap Windows (Android Studio, JDK 21+, SDK API 37, USB debugging, dan penandatanganan *keystore* rilis) tersedia di [`docs/mobile/build-android.md`](docs/mobile/build-android.md). Ringkasnya:

```powershell
# 1. Build web (base '/') & sinkronkan aset ke proyek Android
npm run cap:sync

# 2. Bangun Debug APK (atau buka folder android/ di Android Studio)
Push-Location android
.\gradlew.bat assembleDebug
Pop-Location
```

Untuk membangun **Release APK** (`assembleRelease`) atau **Release AAB** (`bundleRelease`), siapkan *upload keystore* lokal di luar repositori dan berkas `android/keystore.properties` (ter-ignore Git) sesuai [`docs/mobile/build-android.md`](docs/mobile/build-android.md).

---

## Dokumentasi Teknis & Operasional

| Dokumen | Cakupan |
| --- | --- |
| [`docs/keamanan.md`](docs/keamanan.md) | Model ancaman, kontrol keamanan, daftar periksa dashboard, & tanggap insiden |
| [`docs/pencadangan.md`](docs/pencadangan.md) | Prosedur cadangan basis data terenkripsi (AES-256-GCM) & latihan pemulihan |
| [`docs/rilis.md`](docs/rilis.md) | Prosedur pemotongan rilis, migrasi produksi, dan *rollback* Vercel |
| [`docs/akun/setup-supabase.md`](docs/akun/setup-supabase.md) | Penyiapan autentikasi, RLS, Edge Function, dan bucket media Supabase |
| [`docs/akun/sinkronisasi.md`](docs/akun/sinkronisasi.md) | Rancangan sinkronisasi lintas perangkat, isolasi data, & media opsional |
| [`docs/mobile/arsitektur.md`](docs/mobile/arsitektur.md) | Arsitektur *ports & adapters* Web/Native (M0) |
| [`docs/mobile/build-android.md`](docs/mobile/build-android.md) | Panduan build Debug APK, Release APK/AAB, dan *signing* di Windows |
| [`docs/mobile/keamanan.md`](docs/mobile/keamanan.md) | Keamanan Android, CSP `https://localhost`, deep link, dan CORS |
| [`docs/mobile/uji-manual-android.md`](docs/mobile/uji-manual-android.md) | Daftar periksa uji manual pada perangkat Android fisik |
| [`docs/mobile/play-store.md`](docs/mobile/play-store.md) | Draf daftar periksa *Data Safety* dan pengajuan Google Play Store |

---

## Atribusi Data Terbuka & Penafian

- **JMdict & KANJIDIC2** — dikelola oleh *Electronic Dictionary Research and Development Group (EDRDG)*, berlisensi **CC BY-SA 4.0**.
- **Tatoeba** — korpus kalimat contoh komunitas, berlisensi **CC BY 2.0 FR**.
- **Penafian Resmi JLPT:** seluruh soal latihan dalam modul Simulasi Ujian JLPT GoRaku merupakan soal orisinal berbasis data leksikal terbuka dan **bukan** soal resmi dari *The Japan Foundation* maupun *Japan Educational Exchanges and Services (JEES)*.
- Rincian atribusi lengkap tersedia di dalam aplikasi pada halaman `/license`.
