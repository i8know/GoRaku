# Panduan Setup Supabase & Deploy Produksi GoRaku (Tahap B1–B3)

Dokumen ini menjelaskan langkah konfigurasi proyek Supabase, environment lokal, GitHub Actions, serta pemeriksaan keamanan sebelum merilis Tahap B1–B3 ke produksi.

## 1. Environment Variables & Keamanan Kunci

Klien GoRaku hanya membutuhkan dua variabel publik pada waktu build Vite:

- `VITE_SUPABASE_URL` — URL proyek Supabase Anda (mis. `https://<project-ref>.supabase.co`).
- `VITE_SUPABASE_PUBLISHABLE_KEY` — menerima **Publishable key** (`sb_publishable_...`) atau kunci legacy **`anon`**.

> **Penting:** Kunci rahasia (`sb_secret_...` atau JWT `service_role`) **dilarang keras** berada di `.env.local`, variabel `VITE_*`, repositori Git, maupun kode klien mana pun. Klien (`src/lib/supabase.ts`) dan workflow deploy produksi akan menolak memulai/membangun jika mendeteksi kunci rahasia tersebut.

Template tanpa nilai tersedia di `.env.example`.

## 2. Pengaturan Dashboard Supabase

1. **Skema SQL, Storage & RLS:**
   - Ikuti petunjuk di `supabase/README.md` untuk menerapkan seluruh migrasi berurutan:
     - `supabase/migrations/202611190001_init_accounts_b1.sql` (akun & RLS dasar)
     - `supabase/migrations/202611240001_harden_constraints.sql` (constraint keamanan)
     - `supabase/migrations/202611270001_sync_b2.sql` (RPC merge sinkronisasi B2)
     - `supabase/migrations/202611300001_media_b3.sql` (bucket privat `card-media`, tabel `media_objects`/`deck_media`, kebijakan `storage.objects`, RPC kuota keras & GC B3)
   - Verifikasi isolasi antar-pengguna & kuota menggunakan skrip di `supabase/tests/` terhadap proyek **TES** (bukan produksi).
2. **Authentication → URL Configuration:**
   - **Site URL:** arahkan ke URL utama produksi Anda (mis. `https://<username>.github.io/GoRaku/`).
   - **Redirect URLs:** tambahkan semua rute pengalihan yang dipakai autentikasi dan reset kata sandi, dengan mempertimbangkan subpath (`APP_BASE_PATH`):
     - `http://localhost:8443/**`
     - `http://localhost:5173/**`
     - `https://<username>.github.io/GoRaku/**`
     - `https://<username>.github.io/GoRaku/atur-ulang-sandi`
3. **Authentication → Providers:**
   - Pastikan provider **Email** aktif (konfirmasi email aktif agar alur "Cek email kamu" & kirim ulang verifikasi berfungsi).
   - Untuk **Masuk dengan Google**, aktifkan provider **Google**, masukkan Client ID & Client Secret Google Cloud Anda, dan daftarkan Authorized Redirect URI milik proyek Supabase Anda pada Google Cloud Console.
4. **Edge Function `delete-account` (Wajib Redeploy pada Tahap B3):**
   - Deploy / redeploy `supabase/functions/delete-account` (termasuk helper `storagePurge.ts`) ke Supabase Edge Functions setiap kali diperbarui:
     ```bash
     npx supabase functions deploy delete-account
     ```
   - Setel secret `ALLOWED_ORIGINS` agar mencakup origin produksi GoRaku (pisahkan dengan koma bila ada beberapa origin, tanpa garis miring di akhir):
     ```bash
     npx supabase secrets set ALLOWED_ORIGINS="https://goraku-beta.vercel.app"
     ```
   - Supabase secara otomatis menyuntikkan `SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY` ke lingkungan server Deno Edge Function tersebut.
   - **Urutan aman B3:** fungsi memverifikasi JWT pemanggil via `auth.getUser()`, menghapus terlebih dahulu seluruh objek media pengguna pada bucket privat `card-media` (`<user_id>/*`) via Storage API `.list()` + `.remove()`, dan **hanya jika pembersihan Storage sukses total** baru memanggil `auth.admin.deleteUser(user.id)` (yang menghapus seluruh baris `public.*` lewat `ON DELETE CASCADE`). Bila pembersihan Storage gagal, fungsi mengembalikan HTTP `500` tanpa menghapus akun agar tidak meninggalkan berkas yatim (*orphaned files*).

## 3. GitHub Pages & Content-Security-Policy (CSP)

Workflow `.github/workflows/deploy-pages.yml` menjalankan dua tahap:

1. **Verifikasi dasar (`npm run verify`)** tanpa memerlukan rahasia Supabase (memastikan aplikasi tetap terbuild dan semua tes lolos ketika variabel Supabase kosong).
2. **Build produksi subpath (`/GoRaku/`)** menyuntikkan:
   - `APP_BASE_PATH=/GoRaku/`
   - `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` dari GitHub **Repository Variables** atau **Secrets** (disarankan menyimpannya di Repository Variables karena sifatnya memang publik, namun workflow mendukung `vars.*` maupun `secrets.*`).
   - Build produksi akan gagal secara eksplisit jika salah satu variabel kosong atau memakai kunci `sb_secret_` / `service_role`.
   - Plugin Vite (`goraku-supabase-csp` di `vite.config.ts`) otomatis menyuntikkan **origin persis** (`new URL(VITE_SUPABASE_URL).origin`) ke direktif `connect-src` pada `<meta http-equiv="Content-Security-Policy">` saat build/dev tanpa wildcard (`*.supabase.co`) maupun protokol tambahan yang tidak perlu.

## 4. Daftar Periksa Sebelum Rilis Publik

- [ ] Ganti semua placeholder **`[ISI OLEH PEMILIK]`** di `src/pages/PrivacyPolicy.tsx` (`/privasi`) dan `src/pages/TermsOfService.tsx` (`/syarat`), lalu tinjau ulang isi draf legal sesuai hukum setempat.
- [ ] Uji manual pendaftaran email baru, konfirmasi email, lupa kata sandi (`/atur-ulang-sandi`), login Google OAuth, ganti nama/level profil, dan hapus akun pada proyek Supabase uji coba Anda.
