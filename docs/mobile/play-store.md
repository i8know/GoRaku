# Daftar Periksa Pengajuan Google Play Store — GoRaku (DRAF)

> **Status:** DRAF — teks hukum/privasi dan jawaban formulir kepatuhan perlu ditinjau pemilik sebelum pengajuan publik ke Google Play Console.

---

## 1. Informasi Dasar & Kebijakan Privasi
- **Application ID:** `app.goraku.mobile` (permanen)
- **URL Kebijakan Privasi (wajib publik & aktif):** `https://goraku-beta.vercel.app/privasi`
- **URL Syarat Penggunaan:** `https://goraku-beta.vercel.app/syarat`
- **Jalur Penghapusan Akun (kebijakan Google Play Account Deletion):**
  - **Di dalam aplikasi:** Tab **Lainnya → Profil → Zona Berbahaya → Hapus akun permanen** (`/profile`).
  - **URL web penghapusan akun (untuk kolom Play Console):** `https://goraku-beta.vercel.app/profile` (mengharuskan masuk akun terlebih dahulu, menghapus akun beserta seluruh data tabel + bucket media di server dan lokal).

---

## 2. Draf Jawaban Formulir *Data Safety* (Berdasarkan Aliran Data Aktual GoRaku)

### Ringkasan Umum
- **Apakah aplikasi mengumpulkan atau membagikan data pengguna?** **Ya** (mengumpulkan untuk fungsi akun & sinkronisasi lintas perangkat; **tidak** membagikan ke pihak ketiga untuk iklan atau pemasaran).
- **Apakah seluruh data dienkripsi saat transmisi?** **Ya** (seluruh komunikasi ke Supabase Auth, Postgres, dan Storage wajib HTTPS/TLS; `usesCleartextTraffic="false"`).
- **Apakah pengguna dapat meminta penghapusan akun & data?** **Ya** (tersedia langsung di dalam aplikasi pada halaman Profil).
- **Iklan / SDK Analitik / Pelacak pihak ketiga:** **Tidak ada** (0 SDK iklan, 0 Google Analytics/Firebase Analytics, 0 crash reporter eksternal).

### Rincian Jenis Data yang Dikumpulkan (Pemroses: Supabase)

| Kategori Data Safety Play | Jenis Data Spesifik | Dikumpulkan? | Dibagikan? | Opsional? | Tujuan |
| --- | --- | --- | --- | --- | --- |
| **Informasi Pribadi** | Alamat email | Ya | Tidak | Tidak (wajib akun) | Fungsionalitas aplikasi, pengelolaan akun & autentikasi |
| **Informasi Pribadi** | Nama tampilan & target JLPT | Ya | Tidak | Tidak (wajib profil) | Fungsionalitas aplikasi, personalisasi belajar |
| **Konten buatan pengguna** | Deck, kartu flashcard, jadwal FSRS, riwayat ulasan, pengaturan | Ya | Tidak | Tidak (saat masuk akun) | Fungsionalitas aplikasi & sinkronisasi lintas perangkat |
| **File & Dokumen / Audio / Foto** | Media kartu (audio/gambar flashcard) | Ya *(hanya bila opt-in)* | Tidak | **Ya (nonaktif bawaan)** | Sinkronisasi media kartu lintas perangkat di bucket privat akun |
| **Data lokal yang TIDAK diunggah** | Novel EPUB/TXT, halaman manga CBZ/ZIP, kamus Yomitan, hasil OCR | **Tidak dikumpulkan ke server** | Tidak | — | Tetap 100% lokal di perangkat pengguna |
| **Lokasi, Kontak, Finansial, Kesehatan, Aktivitas Iklan** | — | **Tidak** | Tidak | — | Tidak pernah diakses atau dikumpulkan |

*(Catatan: Jika di masa depan pemilik mengaktifkan Cloudflare Turnstile melalui `VITE_CAPTCHA_SITE_KEY`, perbarui formulir Data Safety untuk mencantumkan data pencegahan penipuan/keamanan yang diproses Cloudflare sesuai `PrivacyPolicy.tsx`.)*

---

## 3. Target Audiens & Rating Konten
- **Target audiens (Target age group):** **Dewasa & remaja 13+ (Bukan ditujukan untuk anak-anak / *Not primarily directed to children*).** GoRaku adalah alat belajar bahasa Jepang mandiri dan impor materi pribadi (Anki/novel/manga); tidak mengikuti program *Families*.
- **Rating Konten (IARC Questionnaire):**
  - Tidak mengandung kekerasan, perjudian, transaksi uang riil, iklan, maupun interaksi sosial/chat antar pengguna.
  - Aplikasi mendukung impor materi pribadi lokal oleh pengguna (tidak ada konten UGC publik yang dibagikan antar pengguna).
  - Perkiraan rating: **Semua Umur / Everyone (E) / 3+**.
- **Deklarasi Izin Sensitif:**
  - `POST_NOTIFICATIONS`: dipakai hanya untuk pengingat belajar lokal opt-in.
  - Tidak ada izin lokasi, kamera, mikrofon, kontak, penyimpanan eksternal, maupun `SCHEDULE_EXACT_ALARM`.

---

## 4. Daftar Aset Grafis Store Listing (Perlu Disiapkan Pemilik)
- [ ] **App Icon (Play Console):** `512×512 px` PNG 32-bit (tanpa sudut transparan bulat — Google Play membentuk mask otomatis; gunakan latar Aizome `#12284A` + stempel `語`).
- [ ] **Feature Graphic:** `1024×500 px` PNG/JPEG (tema Aizome Indigo + tagline singkat bahasa Indonesia).
- [ ] **Tangkapan Layar Ponsel (minimal 2, disarankan 5–6, rasio 9:16 atau 16:9, sisi minimal 320 px):**
  1. Beranda & hero review harian (Aizome)
  2. Sesi Review flashcard FSRS (ketuk balik + 4 tombol penilaian)
  3. Daftar Deck & Impor `.apkg`
  4. Perpustakaan / Pembaca Novel atau Manga + OCR gelembung lokal
  5. Latihan Ujian JLPT N5–N1
  6. Pengaturan Sinkronisasi & Pengingat Belajar
- [ ] **Tangkapan Layar Tablet 7" & 10"** *(opsional untuk badge dukungan tablet; tata letak `768×1024` sudah teruji di M0)*.
- [ ] **Deskripsi Singkat (maks 80 karakter)** & **Deskripsi Lengkap (maks 4.000 karakter)** dalam bahasa Indonesia (draf perlu tinjauan akhir pemilik).
