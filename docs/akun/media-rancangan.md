# Rancangan Preflight Sinkronisasi Media Kartu GoRaku (Tahap B3)

Dokumen ini disusun pada **Task 0 (Preflight)** dan dilengkapi dengan keputusan **Task 1 (Ukur & Putuskan)** sebelum implementasi server/klien B3 dimulai. Seluruh temuan kode diverifikasi pada branch `feat/media-b3` berbasis `main` (`775c521`), dan seluruh batas Supabase Storage diverifikasi langsung dari dokumentasi resmi Supabase per **30 November 2026**.

---

## 1. Audit Titik Baca, Tulis, Salin, dan Hapus Media

Media kartu saat ini disimpan di basis data Dexie per pengguna `goraku-<userId>-decks` (`src/lib/deckDb.ts`, object store `media`, kunci `${deckId}::${name}`). Kartu merujuk media lewat nama berkas pada `StoredCard.audio`, `StoredCard.sentenceAudio`, dan `StoredCard.image`. Buku, halaman manga, cache OCR, dan kamus Yomitan berada di `goraku-<userId>-lexicon` (`src/lib/lexiconDb.ts`) dan **secara eksplisit di luar cakupan B3**.

| Operasi | Lokasi Kode | Perilaku Saat Ini (B2) | Catatan / Celah untuk B3 |
|---|---|---|---|
| **Tulis (`putMedia`)** | `src/workers/apkgImport.worker.ts:466` | Mengekstrak hanya berkas yang direferensikan kartu (`audio`, `sentenceAudio`, `image`) dari `.apkg` (termasuk dekompresi zstd) lalu menyimpannya per batch via `putMedia(deckId, files)`. | Perlu memberi sinyal antrean unggah B3 bila sinkronisasi media aktif (validasi magic bytes + resize gambar <= 1024 px). |
| **Tulis (`putMedia`)** | `src/lib/deckCards.ts:582-583` (`addMinedCardToDeck`, dipanggil dari `src/components/ReaderPopup.tsx:214` <- `MangaOcrPanel.tsx`) | Mengompresi crop gelembung manga via `compressBubbleImageForCard(blob, 800, 0.8)` lalu menyimpan sebagai `manga-bubble-${cardId}.${ext}`. | Sudah berukuran kecil (~20–80 KB WebP/JPEG); ikut masuk jalur unggah B3 bila aktif. |
| **Tulis (`putMedia`)** | `src/pages/Mining.tsx:162` | Memanggil `addMinedCardToDeck` tanpa `imageBlob` (teks saja). | Tidak menghasilkan blob media. |
| **Salin (Adopsi B1)** | `src/lib/legacyAdoption.ts:520-540` | Menyalin seluruh entri store `media` dari DB warisan `ma-immersion-decks` ke `goraku-<userId>-decks`. | Setelah adopsi, jika pengguna mengaktifkan sinkronisasi media, enqueue awal B3 akan memindai media lokal yang belum punya pemetaan `deck_media`. |
| **Baca (`getMedia`)** | `src/pages/Review.tsx:118-129` | Memanggil `getMedia(card.deckId \|\| deck.id, name)` (termasuk fallback ke deck induk di `deckDb.ts`), membuat `URL.createObjectURL`, dan melacak `missingMedia`. | Menjadi titik utama *on-demand download* + verifikasi SHA-256 + status `downloading`/`failed`/`over_quota` di Task 3 & 4. |
| **Baca (`getMedia`)** | `src/pages/DeckDetail.tsx:126, 658-675` | Memutar audio baris lewat `getMedia(c.deckId \|\| deckId, c.audio)` dengan fallback TTS + toast; ikon gambar hanya `<span title=...>` pasif. | Perlu *on-demand download* saat diputar, tombol eksplisit **"Unduh media deck ini"**, serta status unduh/gagal/coba lagi. |
| **Baca (Pratinjau Impor)** | `src/components/ImportDeckModal.tsx:456-498` | Meminta pratinjau audio/gambar langsung dari worker `.apkg` sebelum commit ke IndexedDB. | Berjalan dari berkas lokal yang sedang diimpor; tidak menyentuh server. |
| **Baca (Hitung)** | `src/lib/deckCards.ts:412` (`recoverOrphanedDecks`) | Memanggil `getDeckMediaCount(deckId)`. | Tetap baca lokal saja. |
| **Editor & Detail Modal** | `src/components/CardEditorModal.tsx`, `src/components/DeckDetailModal.tsx` | `CardEditorModal` belum menampilkan lampiran media kartu; `DeckDetailModal` hanya menampilkan ikon `volume`/`eye` tanpa tooltip/status. | Ditangani di Task 4 (strip lampiran media read-only + status & retry di editor; tooltip aksesibel di modal). |
| **Manga Manage** | `src/components/MangaManageModal.tsx` | Hanya mengelola urutan & pratinjau halaman buku manga di `lexiconDb`. | Di luar cakupan B3 (tetap lokal). |
| **Backup & Ekspor Akun** | `src/lib/scheduleBackup.ts`, `src/lib/accountData.ts` | `scheduleBackup.ts` tidak menyentuh media; `accountData.ts` mengekspor `StoredCard` (nama berkas) tanpa blob. | Di Task 6, `accountData.ts` menambahkan pemetaan `deckMedia` (nama, ukuran, hash, MIME) + catatan tanpa membundel blob besar. |
| **Hapus (Rollback Impor)** | `src/components/ImportDeckModal.tsx:369`, `src/workers/apkgImport.worker.ts:558` | Memanggil `deleteMedia(deckId, writtenMediaNames)` bila impor dibatalkan/gagal. | Harus membatalkan entri antrean unggah lokal tanpa mengirim tombstone palsu (`rollbackOnly`). |
| **Hapus Deck** | `src/pages/DeckDetail.tsx:738`, `src/lib/sync/engine.ts:822` | `deleteDeckData(deckId)` menghapus rentang `cards` + `media` (`${deckId}::`) + `reviewLogs`. | **Temuan Preflight:** di Task 3, penghapusan deck harus memancarkan tombstone `deck_media` untuk seluruh pemetaan deck tersebut sebelum menghapus lokal, lalu `media_gc()` membersihkan objek tak terpakai. |
| **Hapus Kartu** | `src/lib/deckCards.ts:588` (`removeCards`) | Menghapus `cards` & `srsCards`, tetapi **belum menghapus blob `media` yatim** maupun tombstone `deck_media`. | **Temuan Preflight:** di Task 3, cek apakah nama media kartu masih dipakai kartu lain di deck sama; jika tidak, hapus lokal + pancarkan tombstone `deck_media`. |
| **Pindah Kartu Antar-Deck** | `src/lib/deckCards.ts:635` (`moveCardsBetweenDecks`) | Memindahkan `cards` & `srsCards`, tetapi **belum menyalin blob `media` ke `toDeckId`** maupun memindahkan kunci `deck_media`. | **Temuan Preflight:** karena media dikunci `(deckId, name)`, di Task 3 `moveCardsBetweenDecks` wajib menyalin blob ke `toDeckId`, meng-upsert `deck_media(toDeckId, name)`, dan menghapus/tombstone `(fromDeckId, name)` bila tak lagi direferensikan kartu lain di `fromDeckId`. |
| **Hapus Akun** | `supabase/functions/delete-account/index.ts` | Hanya memanggil `auth.admin.deleteUser(user.id)` -> tabel Postgres cascade, **objek Storage TIDAK terhapus**. | **Temuan Wajib Task 6:** wajib daftar & hapus seluruh objek di prefix `<user_id>/` pada bucket `card-media` lewat Storage API sebelum `deleteUser`, dan batalkan penghapusan akun bila pembersihan Storage gagal. |

---

## 2. Perilaku Setiap Layar Saat Media Hilang, Lambat, atau Gagal

| Layar | Kondisi Saat Ini (B2) | Risiko / Bug Ditemukan | Perbaikan di Task 4 |
|---|---|---|---|
| **Review (`src/pages/Review.tsx`)** | Menampilkan `.rv-missing-media` netral untuk gambar/audio hilang; klik audio jatuh ke Web Speech API (TTS); tidak ada `<img>` rusak. | Belum membedakan status *sedang mengunduh*, *gagal unduh*, atau *melebihi kuota*; belum ada tombol **Coba lagi**; tinggi area gambar bisa bergeser saat blob selesai diunduh. | Tambah state per-slot (`ready \| loading \| missing \| failed \| over_quota`), wadah tinggi stabil (*no layout jump*), tombol **Coba lagi** fokus-terlihat, fallback TTS tetap instan. |
| **Detail Deck (`src/pages/DeckDetail.tsx`)** | Audio fallback ke TTS + toast; ikon gambar `<span>` pasif. | Belum ada tombol **"Unduh media deck ini"** untuk persiapan offline; tidak ada umpan balik unduh on-demand/gagal saat memutar audio; tidak ada pratinjau/status gambar. | Tambah aksi **"Unduh media deck ini"** (dengan progres & batal), unduh on-demand saat klik audio + tombol coba lagi jika gagal, dan badge/tooltip status media yang jelas. |
| **Editor Kartu (`src/components/CardEditorModal.tsx`)** | Hanya form teks; media (`audio`, `sentenceAudio`, `image`) tidak ditampilkan sama sekali. | Pengguna tidak tahu kartu memiliki lampiran media atau apakah blob-nya hilang/gagal/melebihi kuota saat menyunting kartu. | Tambah blok ringkas lampiran media (read-only) di pratinjau/bawah form dengan status lokal/mengunduh/hilang/gagal/kuota, putar audio (fallback TTS), dan tombol **Coba lagi**. |
| **Modal Detail Deck (`src/components/DeckDetailModal.tsx`)** | Ikon `volume`/`eye` polos tanpa teks/title. | Tidak jelas bagi pengguna apakah media sudah tersedia lokal atau perlu diunduh. | Tambahkan `title` & `aria-label` informatif konsisten dengan `DeckDetail.tsx`. |
| **Popup Reader & Panel OCR Manga (`ReaderPopup.tsx`, `MangaOcrPanel.tsx`)** | Menampilkan pratinjau crop `bubbleImageBlob` dari memori via `URL.createObjectURL`. | Tidak ada handler `onError` jika decode gambar gagal -> berpotensi ikon gambar rusak di peramban. | Tambah fallback `onError` netral (tanpa ikon gambar rusak) + catatan ringkas bila sinkronisasi media aktif/nonaktif. |

---

## 3. Jenis Berkas Nyata & Daftar Izin (*Allowlist*) Media

Dari format paket `.apkg` Anki nyata (termasuk `apkg.test.ts` yang memakai `.oga` dari NHK audio deck) dan crop gelembung manga (`compressBubbleImageForCard` menghasilkan `.webp` atau `.jpg`):

- **Diizinkan (Audio & Gambar Raster saja — diverifikasi lewat *magic bytes* di klien + `allowed_mime_types` bucket + SQL CHECK):**
  - Audio: `audio/mpeg` (`.mp3`), `audio/ogg` (`.ogg`, `.oga`, `.opus`), `audio/wav` (`.wav`), `audio/mp4` (`.m4a`), `audio/webm` (`.weba`, `.webm` audio).
  - Gambar raster: `image/jpeg` (`.jpg`, `.jpeg`), `image/png` (`.png`), `image/webp` (`.webp`), `image/gif` (`.gif`).
- **Ditolak Keras:**
  - `image/svg+xml` (`.svg` — risiko eksekusi skrip/XSS).
  - Seluruh berkas non-media (`text/html`, `application/javascript`, PDF, arsip ZIP, polyglot, maupun berkas yang ekstensinya dipalsukan seperti PNG diganti nama menjadi `.mp3`—deteksi klien selalu mengutamakan *magic bytes* dan menolak ketidakcocokan atau tipe terlarang).

---

## 4. Batas Resmi Supabase Storage (Paket Gratis) & Tabel Anggaran Kuota

Diverifikasi dari dokumentasi resmi Supabase per **30 November 2026**:
- **Dokumentasi acuan:**
  - `https://supabase.com/docs/guides/storage/uploads/file-limits` (Batas ukuran berkas & konfigurasi bucket `file_size_limit`)
  - `https://supabase.com/docs/guides/storage/buckets/creating-buckets` (Konfigurasi `allowed_mime_types` & bucket privat)
  - `https://supabase.com/docs/guides/storage/security/access-control` (Kebijakan RLS pada `storage.objects` memakai `bucket_id` & `storage.foldername(name)`)
  - `https://supabase.com/docs/guides/storage/management/delete-objects` (Peringatan resmi agar **tidak** menjalankan `DELETE FROM storage.objects` lewat SQL; penghapusan wajib memakai Storage API `.remove()`, maksimal 1.000 objek per permintaan; penghapusan baris SQL/`auth.users` **tidak** cascade ke objek fisik Storage)
  - `https://supabase.com/docs/guides/platform/billing-on-supabase` (Batas Paket Gratis Supabase)

### Ringkasan Batas Paket Gratis Supabase (*Free Plan*, $0/bulan)

| Sumber Daya | Batas Resmi Free Plan | Implikasi bagi B3 |
|---|---|---|
| **Total File Storage (`S`)** | **1 GB** (`1.024 MB`) gabungan semua bucket | Hard ceiling seluruh pengguna di satu proyek; wajib kuota keras per akun di server. |
| **Batas per Berkas Global** | **50 MB** (tidak bisa dinaikkan di Free) | Bucket `card-media` dibatasi jauh lebih ketat via `file_size_limit = 3.145.728` byte (**3 MB**). |
| **Egress (Bandwidth)** | **5 GB uncached egress** + **5 GB cached egress** / bulan | Unduhan bucket privat via `download()` terhitung *uncached egress* (5 GB/bulan); cache permanen di IndexedDB klien + dedup hash wajib agar tiap hash hanya diunduh 1x per perangkat. |
| **Penghapusan Objek** | Storage API `.remove()` maks. **1.000 objek/batch** | `media_gc()` hanya mengembalikan path; klien & Edge Function `delete-account` menghapus fisik via `.remove()` dalam batch <= 100–500 objek. |
| **Auto-Pause Proyek** | Dijeda otomatis setelah **7 hari inaktif** | Sama seperti B2; data tetap aman dan pulih saat proyek dibangunkan. |

### Tabel Anggaran Kuota per Pengguna (`S = 1.024 MB`, Margin Keamanan 20% -> `S_efektif = 819 MB`)

| Jumlah Pengguna Aktif (`U`) | Kasar (`S / U`) | Dengan Margin Aman 20% (`S_efektif / U`) | Pemakaian Total Jika Kuota Default = **50 MB** & Semua Penuh | Catatan |
|---:|---:|---:|---:|---|
| **5** | 204,8 MB | **163,8 MB** | 250 MB (24,4% dari 1 GB) | Sangat longgar; aman pada Free Plan |
| **10** | 102,4 MB | **81,9 MB** | 500 MB (48,8% dari 1 GB) | Aman dengan ruang sisa >50% |
| **20** | 51,2 MB | **41,0 MB** | 1.000 MB (97,7% dari 1 GB) | Batas atas Free Plan bila 100% opt-in & penuh; praktis aman karena sifat opt-in |
| **50** | 20,5 MB | **16,4 MB** | 2.500 MB (244% — **melebihi Free Plan**) | Perlu turunkan konstanta kuota ke **15 MB/akun** atau naik ke paket Pro (100 GB) |

**Catatan anggaran Egress (5 GB/bulan):** Jika 1 pengguna penuh kuota 50 MB menyinkronkan ke perangkat kedua, terpakai 50 MB *uncached egress* (maks. ~100 sinkronisasi perangkat penuh/bulan di seluruh proyek). Dengan cache lokal permanen & *on-demand download*, pemakaian egress harian per sesi review (20–50 kartu baru bermedia audio ~25 KB) hanya ~0,5–1,25 MB/sesi.

---

## 5. Hasil Pengukuran & Keputusan (Task 1 — Gerbang Keputusan)

### 5.1 Alat Ukur & Ketersediaan Sampel `.apkg`

- Alat CLI pengembang telah dibuat di `tools/measureMedia.mjs` (Node murni tanpa dependensi baru; mendukung manifest JSON Anki 2.0/2.1 dan protobuf zstd Anki 2.1b serta penghitungan note SQLite).
- Blok baca-saja **"Penyimpanan di perangkat ini"** telah ditambahkan di `Pengaturan` (`src/pages/Settings.tsx` + `src/lib/localStorageSummary.ts`) untuk menampilkan `navigator.storage.estimate()` serta rincian jumlah & ukuran lokal media kartu, novel, halaman manga, dan kamus Yomitan.
- **Ketersediaan sampel nyata:** Tidak ada berkas `.apkg` sampel di dalam repositori ini saat pengukuran dilakukan, sehingga profil deck umum di bawah ditandai sebagai **Estimasi** sampai pemilik menjalankan `node tools/measureMedia.mjs <deck1.apkg> <deck2.apkg>` terhadap deck pribadinya. Fungsi `measureApkgBuffer()` telah diverifikasi otomatis terhadap paket `.apkg` sintetis pada unit test (`src/lib/__tests__/localStorageSummary.test.tsx`).

### 5.2 Profil Ukuran Media Deck Umum (**Estimasi**)

| Tipe Deck Anki Umum | Komposisi Media Tipikal (**Estimasi**) | Estimasi Byte / Kartu | Estimasi Total 1.000 Kartu | Muat dalam Kuota Default 50 MB? |
|---|---|---:|---:|---|
| **Daftar frekuensi / kosakata teks** (Core teks) | Tanpa audio/gambar | 0 B | 0 MB | Ya (0% kuota) |
| **Deck kosakata + audio kata (`.mp3`/`.oga`)** | 1 audio singkat (~12–25 KB) per kartu | ~18 KB | ~18 MB | **Ya** (~2.700 kartu) |
| **Deck kalimat + audio kata & kalimat** (mis. Core 2K/6K audio) | 2 audio (~15 KB + ~30 KB) per kartu | ~45 KB | ~45 MB | **Ya untuk ~1.100 kartu** (deck 6K penuh perlu pilih sebagian / berhenti rapi saat kuota penuh) |
| **Deck mining manga / anime bergambar** (crop gelembung <= 1024 px WebP/JPEG + audio) | 1 gambar terkompresi (~40–90 KB) + 1 audio (~25 KB) | ~85 KB | ~85 MB | **Ya untuk ~550–600 kartu mining** |

### 5.3 Keputusan Arsitektur Tahap B3

1. **Apakah sinkronisasi media kartu layak di bawah Supabase Free Plan (1 GB Storage, 5 GB uncached egress)?**
   - **Ya — dengan syarat ketat:** bersifat ***opt-in* per akun (default nonaktif)**, **dibatasi kuota keras di sisi server**, **content-addressed (deduplikasi SHA-256)**, gambar di-resize di klien, dan **unduhan bersifat *on-demand* (tidak *eager prefetch*)** lalu di-cache permanen di IndexedDB.
   - Tanpa kuota keras & opt-in, satu deck anime/Core 6K bermedia penuh (150–400 MB) akan langsung menghabiskan 1 GB Free Plan hanya oleh 2–3 pengguna.
2. **Konstanta Default Konservatif (terpusat di `src/lib/sync/mediaConfig.ts`):**
   - **Kuota per akun:** **50 MB** (`52.428.800` byte) — aman untuk 5–15 pengguna aktif opt-in di Free Plan 1 GB, dan mudah diturunkan (mis. 15–20 MB) bila pengguna opt-in melampaui 20 akun.
   - **Batas per berkas:** **3 MB** audio (`3.145.728` byte) dan **1,5 MB** gambar raster sesudah resize (`1.572.864` byte).
   - **Resize gambar sisi klien:** maksimal **1024 px** pada sisi terpanjang (pertahankan berkas asli jika sudah `<= 1024 px` dan <= 1,5 MB).
   - **Konkurensi transfer:** maksimal **3 unggahan/unduhan paralel**.
3. **Apa yang Tetap Lokal & Panduan Pengguna:**
   - **Tetap lokal (tidak pernah disinkronkan di B3):** buku/novel (EPUB/TXT), halaman manga (CBZ/ZIP/gambar), cache OCR, dan kamus Yomitan (alasan ukuran puluhan–ratusan MB per berkas serta hak cipta konten pengguna).
   - **Panduan pengguna (ditampilkan di Pengaturan & Kebijakan Privasi):** *"Buku, manga, dan kamus tetap tersimpan lokal di perangkat ini — impor ulang berkasnya jika kamu berpindah ke perangkat baru."*

