# Panduan Rilis, Migrasi Basis Data & Rollback GoRaku

Dokumen operasional ringkas ini menjelaskan cara memotong rilis produksi ke Vercel (`https://goraku-beta.vercel.app`), menjalankan migrasi SQL secara aman pada proyek Supabase produksi, serta melakukan *rollback* bila terjadi insiden.

---

## 1. Memotong Rilis (*Cutting a Release*)

Branch **`main`** adalah cabang produksi (terhubung langsung ke deployment produksi Vercel). Jangan pernah melakukan *push* langsung ke `main`.

1. **Siapkan cabang fitur/perbaikan:** Buat cabang dari `main` (mis. `feat/...` atau `fix/...`) dan buka *Pull Request* ke `main`.
2. **Verifikasi otomatis lokal & CI:**
   - Pastikan seluruh job `.github/workflows/ci.yml` hijau:
     - `verify` (`typecheck`, seluruh tes Vitest, `vite build`, `checkLfsAssets`, `checkSecretsInDist`)
     - `audit` (`npm audit --omit=dev --audit-level=high`)
     - `e2e` (Playwright Chromium terhadap `vite preview` build produksi, 0 pelanggaran CSP)
   - Pastikan `.github/workflows/codeql.yml` tidak melaporkan temuan baru.
3. **Verifikasi manual terhadap proyek Supabase TEST** (wajib jika rilis mengubah autentikasi, migrasi SQL, RPC sinkronisasi, media B3, atau Edge Function):
   - Jalankan skrip di `supabase/tests/*.mjs` terhadap proyek **TEST** (daftar lengkap di `docs/keamanan.md` §6).
   - Jika ada perubahan header/CSP/OAuth/CAPTCHA, uji pada URL Preview Vercel terlebih dahulu.
4. **Gabungkan PR (*Merge*) ke `main`:** Vercel otomatis membangun dan menerbitkan produksi ke `https://goraku-beta.vercel.app`.
5. **Uji asap pasca-rilis (< 5 menit):**
   - Buka `https://goraku-beta.vercel.app` di jendela penyamaran (*incognito*).
   - Pastikan halaman Landing & `/login` termuat tanpa galat konsol maupun pelanggaran CSP.
   - Uji masuk akun, buka `/deck`, jalankan 1 ulasan kartu, periksa status sinkronisasi, lalu keluar.

---

## 2. Menjalankan Migrasi SQL Secara Aman di Produksi Supabase

Daftar migrasi historis berada di `supabase/migrations/`:
- `202611190001_init_accounts_b1.sql`
- `202611240001_harden_constraints.sql`
- `202611270001_sync_b2.sql`
- `202611300001_media_b3.sql`

Setiap kali ada perubahan skema/RPC/RLS baru, ikuti urutan wajib berikut:

1. **Cadangkan produksi terlebih dahulu (WAJIB):**
   Jalankan `tools/backupDb.mjs` dari mesin lokal ke folder aman **di luar repositori Git** (lihat `docs/pencadangan.md` §3). Jangan pernah menjalankan migrasi produksi tanpa berkas `.sql.enc` segar.
2. **Tulis SQL yang aditif & idempoten:**
   - Gunakan `IF NOT EXISTS`, `CREATE OR REPLACE`, dan hindari `DROP COLUMN`/`DROP TABLE` yang memutus klien versi lama sebelum frontend baru aktif.
   - Selalu sertakan kebijakan RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) pada setiap tabel baru.
3. **Uji pada proyek Supabase TEST terlebih dahulu:**
   - Jalankan berkas SQL migrasi di proyek TEST.
   - Jalankan verifikasi SQL (`supabase/tests/*_verification.sql`) dan seluruh skrip `supabase/tests/*.mjs`.
4. **Terapkan ke produksi:**
   - Jalankan SQL yang sama persis di Supabase Dashboard → *SQL Editor* proyek produksi (atau via CLI yang tertaut ke ref proyek yang benar).
   - Jika Edge Function berubah (mis. `supabase/functions/delete-account`), lakukan deploy terpisah:
     ```bash
     npx supabase functions deploy delete-account
     ```
   - Periksa kembali daftar rahasia Edge Function (`npx supabase secrets list`) hanya untuk memastikan nama variabel seperti `ALLOWED_ORIGINS` tetap tersedia (jangan pernah menempelkan nilai rahasia ke dokumen/log publik).
5. **Baru gabungkan PR frontend** yang bergantung pada kolom/RPC baru tersebut (pola *expand-and-contract*: skema dulu, kode klien menyusul).

---

## 3. Prosedur Rollback

### A. Rollback Frontend di Vercel (Tercepat — < 1 menit)
1. Buka Vercel Dashboard → proyek GoRaku → tab **Deployments**.
2. Pilih deployment produksi sebelumnya yang berstatus *Ready* dan terbukti stabil.
3. Klik menu (`...`) → **Instant Rollback** → konfirmasi.
4. Setelah layanan kembali normal, buat PR `git revert <commit-sha>` ke `main` agar riwayat Git tetap sinkron dengan kode yang berjalan di produksi.

> **Catatan Chunk Lazy:** Karena pengguna dengan tab lama yang terbuka mungkin masih meminta chunk JS versi lama setelah rollback/deploy baru, `ErrorBoundary` dan `ChunkLoadRecoveryHost` akan menawarkan tombol satu klik **"Muat ulang"** alih-alih layar kosong.

### B. Rollback Migrasi Basis Data
- **Pilihan utama (*Forward-Fix*):** Untuk perubahan aditif (kolom baru, indeks baru, fungsi RPC baru), **jangan** memulihkan seluruh dump hanya karena bug kecil pada kode — cukup rollback frontend di Vercel atau terapkan patch SQL *forward-fix* yang memperbaiki logika RPC/policy.
- **Pilihan terakhir (Pemulihan Penuh dari Cadangan):** Hanya digunakan bila terjadi kerusakan/kehilangan data massal yang tidak bisa diperbaiki lewat *forward-fix*:
  1. Rollback frontend Vercel terlebih dahulu agar klien tidak menulis data baru ke kondisi rusak.
  2. Ikuti prosedur dekripsi & pemulihan `tools/restoreDb.mjs` pada `docs/pencadangan.md` §4 (selalu verifikasi dulu di proyek TEST bila memungkinkan).
  3. Terapkan ulang seluruh permintaan hapus akun yang tercatat setelah waktu pembuatan dump (`docs/pencadangan.md` §5).
