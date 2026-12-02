# Panduan Pencadangan, Pemulihan & Keep-Alive GoRaku (Tahap B4)

Dokumen ini menetapkan prosedur pencadangan (*backup*), pemulihan (*restore*), kewajiban penghapusan akun pasca-pemulihan, serta pencegahan *auto-pause* yang **aman untuk repositori publik**.

---

## 1. Realitas Paket Gratis Supabase (Diverifikasi 2 Desember 2026)

Berdasarkan dokumentasi resmi Supabase (`https://supabase.com/docs/guides/platform/backups`, `https://supabase.com/docs/guides/platform/billing-on-supabase` — diverifikasi **2 Desember 2026**):

| Kemampuan | Supabase Free Plan ($0/bln) | Supabase Pro ($25/bln+) |
|---|---|---|
| **Backup Harian Otomatis** | **Tidak tersedia** | Tersedia (retensi 7 hari) |
| **Point-in-Time Recovery (PITR)** | **Tidak tersedia** | Add-on berbayar (WAL archiving) |
| **Auto-Pause Inaktivitas** | Dijeda otomatis setelah **7 hari inaktif** | Tidak dijeda |
| **Rekomendasi Resmi Supabase** | Ekspor manual berkala via `supabase db dump` | Backup harian + PITR bila kritis |

> **Aturan Keras Repositori Publik:** Cadangan basis data **tidak pernah** dijalankan melalui GitHub Actions, **tidak pernah** diunggah sebagai artefak workflow, dan **tidak pernah** disimpan di dalam repositori Git maupun bucket Storage publik. Seluruh dump berjalan **hanya di mesin lokal pemilik** dan langsung dienkripsi dengan **AES-256-GCM + scrypt**.

---

## 2. Target RPO & RTO yang Jujur

| Frekuensi Cadangan Lokal Pemilik | RPO (*Recovery Point Objective*) | RTO (*Recovery Time Objective*) | Cakupan |
|---|---|---|---|
| **Mingguan** (rekomendasi minimum saat beta publik) | Hingga **7 hari** data perubahan server (catatan: salinan lokal di perangkat pengguna tetap utuh dan akan di-push ulang saat sinkronisasi!) | **15–30 menit** | Seluruh tabel PostgreSQL (`public.*`, `auth.*`) |
| **Harian** (saat trafik pengguna aktif meningkat) | Hingga **24 jam** | **15–30 menit** | Seluruh tabel PostgreSQL |

- **Yang tercakup oleh `db dump`:** seluruh tabel `profiles`, `user_settings`, `decks`, `cards`, `srs_cards`, `review_logs`, `daily_counters`, `media_objects`, `deck_media`, dan tabel autentikasi.
- **Yang TIDAK tercakup oleh `db dump`:** objek biner fisik di bucket Storage `card-media` (karena bersifat *opt-in*, cache salinan asli tetap berada di perangkat pengguna sumber dan dapat diunggah ulang otomatis jika diperlukan).

---

## 3. Prosedur Pencadangan Lokal Terenkripsi (`tools/backupDb.mjs`)

1. Siapkan direktori aman **di luar repositori Git** (mis. folder terenkripsi lokal atau sinkron ke Google Drive/OneDrive privat dengan 2FA aktif — **bukan** folder proyek GoRaku).
2. Setel `SUPABASE_DB_URL` (dari Dashboard Supabase → *Connect* → Direct/Pooler URI, hanya di sesi terminal sementara, jangan disimpan di `.env` repo) dan `GORAKU_BACKUP_PASSPHRASE` (minimal 12 karakter, simpan di password manager terpisah dari berkas cadangan):
   ```bash
   SUPABASE_DB_URL="postgresql://postgres:...@db.<project-ref>.supabase.co:5432/postgres" \
   GORAKU_BACKUP_PASSPHRASE="<frasa-sandi-kuat>" \
   node tools/backupDb.mjs --out "$HOME/goraku-private-backups"
   ```
3. Skrip mengalirkan keluaran `supabase db dump` langsung ke memori (tanpa menulis berkas plaintext sementara ke `os.tmpdir()`), mengenkripsinya menjadi `goraku-backup-YYYYMMDDTHHMMSSZ-<nonce>.sql.enc` (`AES-256-GCM`, kunci 256-bit diturunkan via `scrypt` dengan salt acak 16 byte & IV acak 12 byte + AAD) dengan tulis eksklusif `wx` (`0o600`), lalu **menimpa buffer plaintext & kunci di memori dengan nol** pada blok `finally`.
4. Simpan salinan terenkripsi di minimal 2 lokasi privat berbeda (aturan 3-2-1 ringan: disk lokal + cloud privat ber-2FA).

### Rotasi Passphrase
- Ganti `GORAKU_BACKUP_PASSPHRASE` minimal setiap **6 bulan** atau segera bila dicurigai bocor.
- Simpan riwayat passphrase lama secara berlabel tanggal di password manager sampai cadangan lama melewati masa retensi (mis. 90 hari) lalu hapus cadangan kadaluarsa.

---

## 4. Prosedur & Latihan Pemulihan (*Restore Drill Checklist*)

Selalu latih pemulihan hanya pada **proyek Supabase TES** terlebih dahulu — jangan pernah langsung ke produksi sebelum diverifikasi:

1. **Dekripsi cadangan secara lokal (tanpa auto-eksekusi):**
   ```bash
   GORAKU_BACKUP_PASSPHRASE="<frasa-sandi>" \
   node tools/restoreDb.mjs "$HOME/goraku-private-backups/goraku-backup-20261202T040000Z.sql.enc"
   ```
2. Skrip akan mencetak perintah `psql` yang tepat ke layar (berkas plaintext ditulis di `os.tmpdir()` dengan izin `0600`).
3. Jalankan perintah `psql` tersebut secara sadar terhadap basis data tujuan (`SUPABASE_RESTORE_DB_URL` milik proyek TES):
   ```bash
   psql "$SUPABASE_RESTORE_DB_URL" -v ON_ERROR_STOP=1 -f "/tmp/goraku-restore-....sql"
   ```
4. **Segera hapus berkas `.sql` plaintext sementara** sesudah `psql` selesai.
5. **Terapkan ulang penghapusan akun** yang terjadi setelah tanggal cadangan (lihat Bagian 5 di bawah).
6. **Verifikasi pasca-pulih pada proyek TES:**
   ```bash
   node supabase/tests/rls_smoke_test.mjs
   node supabase/tests/sync_b2_rpc_test.mjs
   node supabase/tests/media_b3_rls_test.mjs
   ```
7. *(Status latihan otomatis di lingkungan build ini: enkripsi/dekripsi AES-256-GCM & verifikasi integritas tag telah diuji penuh oleh `src/lib/__tests__/backupCryptoB4.test.ts`; eksekusi `db dump` + `psql` nyata terhadap proyek Supabase TES dilakukan manual oleh pemilik karena kredensial `SUPABASE_TEST_DB_URL` tidak berada di lingkungan CI/agen.)*

---

## 5. Kewajiban Penghapusan Akun Pasca-Pemulihan

Jika pengguna A menghapus akunnya pada hari ke-5, lalu pada hari ke-6 terjadi insiden yang memaksa pemulihan dari cadangan hari ke-3, **akun pengguna A tidak boleh hidup kembali** (melanggar kebijakan privasi & hak penghapusan data).

**Prosedur wajib:**
1. Setiap kali penghapusan akun terjadi secara manual/insidental atau dicatat melalui log audit administratif di luar basis data utama, catat **hanya pasangan minimal `{ user_id, deleted_at_utc }`** (tanpa email, nama, atau data belajar) dalam buku catatan privat lokal terenkripsi bersama arsip cadangan.
2. Segera setelah menjalankan `psql` restore dari cadangan bertanggal `T_backup`, saring seluruh entri dengan `deleted_at_utc > T_backup`.
3. Untuk setiap `user_id` tersebut:
   - Kosongkan objek Storage di prefix `<user_id>/*` pada bucket `card-media`.
   - Jalankan `auth.admin.deleteUser(user_id)` (melalui Dashboard Supabase → *Authentication → Users* atau skrip admin lokal) sehingga seluruh baris Postgres ikut terhapus lewat `ON DELETE CASCADE`.

---

## 6. Keep-Alive Paket Gratis (`.github/workflows/keepalive.yml`)

- Workflow `.github/workflows/keepalive.yml` berjalan setiap Senin & Kamis pukul `04:00 UTC` dengan **`permissions: {}`** dan hanya memanggil `GET ${VITE_SUPABASE_URL}/auth/v1/health` memakai Repository Variables publik (`VITE_SUPABASE_URL` & `VITE_SUPABASE_PUBLISHABLE_KEY`).
- **Keterbatasan resmi (GitHub Docs, diverifikasi 2 Desember 2026):** GitHub secara otomatis **menonaktifkan workflow terjadwal (`schedule`) setelah 60 hari berturut-turut tanpa aktivitas commit pada repositori publik**.
- Karena itu, workflow keep-alive ini hanyalah **pengganjal sementara (*stop-gap*)** selama masa uji/skripsi di paket Free — untuk operasional jangka panjang tanpa risiko jeda 7 hari dan dengan backup otomatis harian, naikkan proyek ke **Supabase Pro**.
