# Daftar Periksa Uji Manual Android (Ponsel Nyata — GoRaku M1)

Jalankan daftar uji ini pada ponsel Android fisik setelah memasang `android/app/build/outputs/apk/debug/app-debug.apk` dan menyelesaikan pengaturan manual Supabase di [keamanan.md](keamanan.md) (`goraku://auth/callback` pada Redirect URLs dan `https://localhost` pada `ALLOWED_ORIGINS` Edge Function `delete-account`).

---

## 1. Pemasangan & Tampilan Awal
- [ ] **Install APK:** `adb install -r android\app\build\outputs\apk\debug\app-debug.apk` berhasil tanpa peringatan izin penyimpanan/lokasi.
- [ ] **Ikon & Splash:** Ikon launcher tampil dengan stempel `語` merah *shu* di atas latar biru *Aizome* (`#12284A`); splash screen biru *Aizome* muncul singkat lalu berpindah mulus ke aplikasi tanpa layar putih panjang.
- [ ] **Status Bar & Safe Area:** Status bar rapi (teks terang di atas latar gelap / tidak menutupi header topbar); bilah navigasi bawah 5 tab tidak bertabrakan dengan gesture bar sistem.

## 2. Autentikasi & Deep Link (`goraku://auth/callback`)
- [ ] **Daftar akun baru + konfirmasi email (deep link):** Daftar dengan email baru → buka tautan konfirmasi di aplikasi email ponsel → sistem membuka GoRaku via `goraku://auth/callback` (uji baik saat aplikasi tertutup/*cold start* maupun saat berjalan di latar/*warm start*) → masuk otomatis ke `/beranda`.
- [ ] **Masuk & keluar (email/sandi):** Keluar dari menu **Lainnya → Keluar** → masuk kembali dengan email & sandi → data lokal tetap terisolasi per akun.
- [ ] **Masuk dengan Google (Chrome Custom Tab):** Ketuk **Masuk dengan Google** → terbuka di **Chrome Custom Tab** (bukan WebView tersemat, tidak diblokir Google `disallowed_useragent`) → setelah memilih akun Google, Custom Tab menutup otomatis dan kembali ke `/beranda` dalam status masuk.

## 3. Mode Pesawat (Offline-First) & Sinkronisasi
- [ ] **Belajar saat Mode Pesawat:** Nyalakan **Mode Pesawat** → banner tenang Aizome *"Sedang offline"* muncul; tombol **Sinkronkan sekarang** di Pengaturan nonaktif, tetapi **Review kartu** (ketuk kartu untuk balik, nilai kartu, Undo) dan pembaca tetap berfungsi penuh tanpa galat.
- [ ] **Sinkronisasi kembali saat online:** Matikan Mode Pesawat → banner offline hilang → perubahan review yang dibuat saat offline tersinkron otomatis ke Supabase (cek di perangkat kedua / browser web).

## 4. Impor `.apkg`, "Buka dengan / Bagikan", dan Ekspor + Share
- [ ] **Impor `.apkg` kecil (< 5 MB):** Buka **Deck → menu aksi → Impor .apkg** → pilih berkas `.apkg` kecil → proses parsing Web Worker selesai dan kartu + media muncul normal.
- [ ] **Impor `.apkg` besar (50–200 MB):** Impor berkas `.apkg` besar → aplikasi tidak crash/OOM; jika berkas melebihi batas aman 512 MB, muncul pesan galat bahasa Indonesia yang jelas.
- [ ] **Buka `.apkg` dari Files / WhatsApp ("Buka dengan" & "Bagikan"):** Ketuk berkas `.apkg` di aplikasi **Files** atau **WhatsApp** → pilih **Buka dengan GoRaku** atau **Bagikan ke GoRaku** → GoRaku langsung membuka halaman `/deck` dengan modal **Impor Deck** berisi berkas tersebut.
- [ ] **Ekspor + Android Share Sheet:** Di **Pengaturan → Ekspor jadwal belajar (JSON)** dan **Profil → Ekspor data saya (JSON)** → lembar **Bagikan (Share Sheet)** native Android muncul (bisa disimpan ke Drive/Files atau dikirim), bukan tautan download rusak.

## 5. OCR Manga & TTS Bahasa Jepang
- [ ] **OCR offline pada 1 gambar manga:** Impor 1 arsip manga CBZ/ZIP → buka pembaca manga → aktifkan mode **Pilih Gelembung (OCR)** dan seret 1 gelembung teks Jepang → Tesseract WASM + model `jpn_vert.traineddata` lokal berjalan offline di `https://localhost` dan menghasilkan teks Jepang (tanpa 404 atau pelanggaran CSP).
- [ ] **TTS bahasa Jepang:** Ketuk tombol audio pada kartu tanpa audio rekaman asli:
  - Jika suara TTS `ja-JP` terpasang di ponsel: ucapan bahasa Jepang terdengar jelas.
  - Jika suara `ja-JP` belum terpasang: muncul pesan toast tenang satu kali dengan panduan memasang paket suara di *Pengaturan perangkat → Teks ke Ucapan* (tidak crash dan tidak terus-menerus mengganggu).

## 6. Pengingat Belajar (Notifikasi Lokal Android 13+)
- [ ] **Opt-in & izin `POST_NOTIFICATIONS`:** Buka **Pengaturan → Pengingat belajar** → saat pertama kali nyalakan toggle, dialog izin notifikasi sistem muncul (tidak pernah muncul sendiri saat baru buka aplikasi).
- [ ] **Uji tolak izin:** Jika izin ditolak, toggle kembali mati dan muncul panduan tenang cara menyalakan izin di Pengaturan Android (tidak memaksa/nagging).
- [ ] **Uji notifikasi +2 menit:** Berikan izin notifikasi → setel waktu pengingat ke **2 menit dari waktu sekarang** → tutup/kunci layar → notifikasi kanal **Pengingat belajar** muncul dengan teks jumlah kartu jatuh tempo (mis. *"Ada X kartu menunggu. Mulai sesi singkat?"*) → mengetuk notifikasi langsung membuka layar Review. *(Catatan: karena penjadwalan memakai inexact alarm hemat baterai tanpa `SCHEDULE_EXACT_ALARM`, sistem Android dapat menggeser waktu beberapa menit saat mode hemat daya aktif.)*

## 7. Tombol Kembali (Back), Rotasi, Persistensi & Hapus Akun
- [ ] **Perilaku tombol Back Android (4 kasus):**
  1. Saat modal / *bottom sheet* **Lainnya** terbuka → Back menutup modal/sheet (tidak keluar aplikasi).
  2. Saat di tengah sesi **Review** aktif → Back memunculkan modal konfirmasi *"Keluar dari sesi review?"* (tidak keluar mendadak).
  3. Saat di halaman turunan (mis. `/deck/:id` atau `/settings`) → Back kembali ke halaman sebelumnya.
  4. Saat di layar akar (`/beranda` atau `/login`) → Back meminimalkan aplikasi ke latar belakang.
- [ ] **Rotasi layar (Potret ↔ Lanskap):** Putar ponsel di `/beranda`, `/deck`, `/review`, dan pembaca manga → tidak ada overflow horizontal maupun crash, progres review tetap terjaga.
- [ ] **Tutup paksa (*kill app*) & buka kembali:** Geser GoRaku keluar dari *Recent Apps* lalu buka lagi → sesi login, deck, kartu, dan jadwal FSRS tetap utuh.
- [ ] **Hapus data aplikasi (*Clear App Data*):** Hapus data GoRaku di Pengaturan Android lalu buka lagi → aplikasi bersih di `/login` (karena `allowBackup="false"`, tidak ada sisa token/data akun lama); setelah login ulang, deck/kartu/jadwal FSRS pulih dari sinkronisasi Supabase.
- [ ] **Hapus akun di dalam aplikasi:** Masuk dengan akun uji khusus → buka **Lainnya → Profil → Zona Berbahaya → Hapus akun permanen** → ketik kata konfirmasi → akun, data server, media server, data lokal, dan pengingat notifikasi terhapus bersih, lalu kembali ke layar publik (pastikan `https://localhost` sudah masuk `ALLOWED_ORIGINS` Supabase).
