# Arsitektur & Operasional Sinkronisasi Multi-Perangkat GoRaku (Tahap B2 & B3)

Dokumen ini menjelaskan rancangan teknis, aturan penggabungan (*merge rules*), aliran data, hasil pengukuran, batas paket gratis Supabase, panduan operasional, serta keputusan terbuka dari mesin sinkronisasi **local-first** GoRaku Tahap B2 (data belajar) dan Tahap B3 (sinkronisasi media kartu opsional berkuota keras).

---

## 1. Gambaran Arsitektur (*Local-First*)

GoRaku mempertahankan prinsip **local-first**: seluruh aktivitas belajar (menilai kartu FSRS, Undo, menambah/menyunting kartu, membaca novel/manga, kamus Yomitan) tetap membaca dan menulis langsung ke penyimpanan peramban (`localStorage` + `IndexedDB/Dexie`) tanpa pernah menunggu jaringan. Server Supabase berfungsi sebagai salinan tersinkronisasi per akun di belakang *Row Level Security* (RLS).

### Komponen Utama

1. **ID Stabil (`src/lib/stableId.ts`):**
   - Deck dan kartu baru memakai UUID kriptografis (`crypto.randomUUID()` dengan fallback `crypto.getRandomValues`, tanpa `Math.random()`).
   - Impor CSV/JSON memakai hash konten deterministik sinkron (`dual-cyrb53 + tail panjang`) atas `word + reading + meaning` yang dinormalisasi NFC & trim, dengan akhiran `-2`, `-3` untuk baris kembar di berkas yang sama.
2. **Skema Dexie v5 & Outbox Terkoalesensi (`src/lib/deckDb.ts`, `src/lib/sync/storeCapture.ts`):**
   - Tabel per pengguna `syncOutbox` (`++id, [entity+key], entity, status, clientTs`), `syncMeta` (`key`), serta tabel B3 `deckMediaMap` (`id, deckId, hash`) dan `mediaTransferQueue` (`++id, [deckId+name], status, nextRetryAt`).
   - Mutasi pada `useAppStore` (hanya field identitas deck — field turunan `due`, `total`, `progress`, `updated` diabaikan) dan `useReviewStore` ditangkap via diff snapshot; mutasi kartu/log/media di `deckDb.ts` (termasuk dari Web Worker impor `.apkg`) ditangkap per batch.
   - Banyak perubahan pada `(entity, key)` yang sama menyatu (*coalesce*) menjadi satu baris di outbox.
   - `withSyncCaptureSuppressed()` mencegah gema (*echo loop*) ketika data hasil *pull* diterapkan ke penyimpanan lokal.
3. **Push Batch Atomik via RPC (`supabase/migrations/202611270001_sync_b2.sql`, `202611300001_media_b3.sql`, `src/lib/sync/engine.ts`):**
   - Tujuh fungsi sinkronisasi PostgreSQL `security invoker` dengan `set search_path = public` (hanya `authenticated`): `sync_upsert_settings`, `sync_upsert_decks`, `sync_upsert_cards`, `sync_upsert_srs`, `sync_upsert_counters`, `sync_insert_review_logs`, serta `sync_upsert_deck_media` (hanya dipanggil saat opt-in B3 aktif).
   - Urutan kirim terjamin: `settings -> decks (induk sebelum sub-deck) -> cards -> srs_cards -> daily_counters -> review_logs -> deck_media` dalam batch 250 baris dengan `yieldToEventLoop()` antar batch agar UI tetap responsif.
   - Kegagalan per baris (mis. melebihi CHECK ukuran 64 KB atau FK hilang `23503`) dikembalikan dalam daftar `rejected` dan dipindahkan ke status `quarantined` tanpa menggagalkan baris valid lainnya.
4. **Pull Inkremental Berhalaman, Kunci Lintas Tab & Mesin Media B3 (`src/lib/sync/engine.ts`, `mediaSync.ts`, `tabLock.ts`, `syncController.ts`):**
   - Paginasi *keyset* 250 baris/halaman terurut `(updated_at ASC, pk ASC)` dengan jendela tumpang-tindih (*overlap window*) 5 detik untuk melindungi terhadap perbedaan jam transaksi server; `review_logs` memakai kursor monotonic `id > last_id`.
   - Seluruh isi kartu hasil *pull* disanitasi ulang dengan `sanitizeInline()`.
   - Kunci lintas-tab menggunakan `navigator.locks` (*Web Locks API*) dengan fallback lease `localStorage` 20 detik (terpisah untuk cakupan `"sync"` dan `"media"`).
   - Tanpa WebSocket/Realtime (CSP tetap utuh); pemicu berbasis event (login + consent valid, debounce outbox 2,5 detik, `online`, `visibilitychange`, dan polling rendah setiap 60 detik hanya saat tab terlihat dengan ambang *idle pull* 5 menit).
   - **Gerbang Persetujuan:** unggahan data studi maupun media kartu diblokir total hingga `profiles.consent_version === CURRENT_CONSENT_VERSION` (`2026-11-30-b3`). Media kartu juga bersifat **opt-in** (nonaktif secara default per akun).

---

## 2. Tabel Aturan Penggabungan (*Merge Rules*)

Seluruh aturan diimplementasikan identik pada sisi server (SQL RPC) dan sisi klien (`src/lib/sync/merge.ts`), bersifat **idempoten** dan **independen terhadap urutan** (*order-independent*):

| Entitas / Tabel | Kunci Primer | Aturan Penggabungan | Pemecah Seri (*Tie-Breaker*) | Hapus / Reset |
|---|---|---|---|---|
| `user_settings` | `(user_id)` | Last-Writer-Wins (LWW) pada `client_updated_at` (ms) | Baris yang lebih dulu ada bertahan (`incoming > current`) | Tidak dihapus (selalu upsert; cascade saat hapus akun) |
| `decks` | `(user_id, id)` | LWW pada `client_updated_at` (ms); field turunan tidak dikirim | Baris yang lebih dulu ada bertahan | Soft-delete `deleted_at` (LWW); edit lebih lama tidak membangkitkan tombstone |
| `cards` | `(user_id, deck_id, id)` | LWW pada `client_updated_at` (ms); sanitasi HTML saat pull | Baris yang lebih dulu ada bertahan | Soft-delete `deleted_at` (LWW); pindah deck = tombstone kunci lama + upsert kunci baru |
| `srs_cards` | `(user_id, deck_id, card_id)` | `last_review` lebih besar menang | Jika `last_review` seri, `reps` lebih besar menang | `deleted_at` (epoch ms); baris hidup hanya jika `last_review > deleted_at` (review baru sesudah reset membangkitkan kembali) |
| `daily_counters` | `(user_id, deck_id, study_day)` | `GREATEST` per kolom (`new_introduced`, `extra_new`, `reviewed_count`, `last_activity`) dalam epoch `reset_at` yang sama | Nilai maksimum bertahan | `reset_at` (epoch ms) lebih besar mendominasi & mereset seluruh counter hari tsb |
| `review_logs` | `UNIQUE (user_id, device_id, card_id, reviewed_at)` | Append-only idempoten (`ON CONFLICT DO NOTHING`) | Duplikat diabaikan tanpa galat | Append-only di server (statistik lokal mengikuti tabel lokal; Undo sebelum push membatalkan antrean outbox) |
| `deck_media` *(B3 opt-in)* | `(user_id, deck_id, name)` | LWW pada `client_updated_at` (ms); merujuk `hash` SHA-256 pada `media_objects` | Baris yang lebih dulu ada bertahan | Soft-delete `deleted_at` (epoch ms); pindah kartu menyalin pemetaan ke `deck_id` baru tanpa unggah ulang hash sama; `media_gc()` membersihkan `media_objects` & Storage bila tak lagi direferensikan |

---

## 3. Diagram Alir Data (DFD Level 1)

```mermaid
flowchart LR
    U["Pengguna (Peramban)"] --> UI["Antarmuka GoRaku (Review, Deck, Settings)"]
    UI --> LS["Zustand + localStorage (decks, settings, deckLimits)"]
    UI --> IDB["Dexie v4 IndexedDB (cards, reviewLogs, kv/SRS)"]
    UI --> LOC["Penyimpanan Lokal Khusus Perangkat (media, buku, manga, kamus, ujian)"]

    LS -->|Diff snapshot| CAP["Penangkap Perubahan (storeCapture & deckDb)"]
    IDB -->|Batch wrapper| CAP
    CAP -->|Coalesce per entity+key| OB["Dexie syncOutbox & syncMeta"]

    OB --> ENG["Mesin Sinkronisasi (tabLock + single-flight + consent gate)"]
    ENG -->|"Push RPC batch (250/batch)"| RPC["Supabase PostgreSQL Merge RPCs (RLS + security invoker)"]
    RPC --> DB[("PostgreSQL (user_settings, decks, cards, srs_cards, daily_counters, review_logs)")]
    DB -->|"Pull keyset (250/halaman)"| ENG
    ENG -->|"withSyncCaptureSuppressed + sanitizeInline"| LS
    ENG -->|"withSyncCaptureSuppressed + sanitizeInline"| IDB
```

---

## 4. Diagram Urutan (*Sequence Diagrams*)

### 4.1 Sinkronisasi Pertama (*First Sync*)

```mermaid
sequenceDiagram
    participant A as Perangkat A (Lokal)
    participant OB as Dexie syncOutbox
    participant S as Supabase (RPC + RLS)
    participant B as Perangkat B (Kosong)

    A->>A: Verifikasi login & consent_version = 2026-11-27-b2
    A->>OB: enqueueInitialLocalDataOnce() (tanpa body kartu seed utuh)
    loop Per entitas (250 baris/batch)
        A->>S: RPC sync_upsert_* / sync_insert_review_logs
        S-->>A: { applied, skipped, rejected }
        A->>OB: Hapus baris sukses / karantina baris rejected
    end
    A->>S: Pull inkremental & simpan kursor syncMeta
    B->>B: Login akun sama + consent B2
    loop Paginasi keyset 250 baris/halaman
        B->>S: SELECT ... WHERE updated_at >= cursor ORDER BY updated_at, pk
        S-->>B: Halaman baris + kursor akhir
        B->>B: Terapkan via withSyncCaptureSuppressed + sanitizeInline + hitung deck.total
    end
```

### 4.2 Sunting & Review Offline lalu Rekoneksi

```mermaid
sequenceDiagram
    participant U as Pengguna (Offline)
    participant L as Store & Dexie Lokal
    participant OB as syncOutbox
    participant C as syncController
    participant S as Supabase

    U->>L: Review kartu / edit kartu / tambah deck (instan, 0 tunggu jaringan)
    L->>OB: Coalesce perubahan ke syncOutbox (status = pending)
    C->>C: Event offline -> status UI "Offline (N)"
    Note over U,S: Pengguna tetap belajar normal saat offline
    C->>C: Event online / tab kembali terlihat
    C->>S: Push batch RPC dari syncOutbox
    S-->>C: { applied, skipped, rejected }
    C->>S: Pull inkremental (window overlap 5 detik)
    S-->>C: Perubahan dari perangkat lain
    C->>L: Merge lokal + segarkan status UI "Tersinkron"
```

### 4.3 Resolusi Konflik (Edit Kartu LWW & Review SRS Paralel)

```mermaid
sequenceDiagram
    participant A as Perangkat A
    participant S as Supabase Merge RPC
    participant B as Perangkat B

    Note over A,B: Keduanya offline menyunting kartu C1 & mereview kartu C2
    A->>S: sync_upsert_cards(C1, ts=1000) & sync_upsert_srs(C2, last_review=1000)
    S-->>A: applied (C1 ts=1000, C2 lr=1000)
    B->>S: sync_upsert_cards(C1, ts=2000) & sync_upsert_srs(C2, last_review=1500)
    S->>S: LWW 2000 > 1000 (menang); SRS 1500 > 1000 (menang)
    S-->>B: applied (C1 ts=2000, C2 lr=1500)
    A->>S: Pull inkremental
    S-->>A: C1 (ts=2000) & C2 (lr=1500)
    A->>A: Kedua perangkat konvergen ke state identik
```

### 4.4 Reset Progres & Bangkit Kembali (*Revive*)

```mermaid
sequenceDiagram
    participant A as Perangkat A
    participant S as Supabase
    participant B as Perangkat B

    A->>A: Pengguna klik Reset Progres (t=5000)
    A->>S: sync_upsert_srs(deleted_at=5000) & sync_upsert_counters(reset_at=5000)
    S-->>A: applied (tombstone tercatat)
    B->>S: Push review lama dari offline (last_review=4000)
    S->>S: 4000 <= deleted_at(5000) -> ditolak secara aman (skipped)
    B->>S: Pull inkremental
    S-->>B: srs_cards(deleted_at=5000) & daily_counters(reset_at=5000)
    B->>B: Hapus SRS & counter lokal (tidak pernah bangkit oleh pull ulang)
    B->>B: Pengguna mereview kartu lagi (t=8000)
    B->>S: sync_upsert_srs(last_review=8000)
    S->>S: 8000 > deleted_at(5000) -> kartu hidup kembali (applied)
```

### 4.5 Sinkronisasi Media Kartu Opsional (Tahap B3)

#### 4.5.1 Alur Unggah Media (Validasi → Reservasi Kuota → Storage → Commit → `deck_media`)

```mermaid
sequenceDiagram
    participant C as Klien (mediaSync.ts)
    participant DB as Supabase RPC + RLS
    participant ST as Bucket Privat card-media

    C->>C: Cek opt-in ON + consent 2026-11-30-b3 + tabLock("media")
    C->>C: Sniff magic bytes (tolak SVG/spoof) + resize gambar <= 1024px + hitung SHA-256
    C->>DB: RPC media_reserve(hash, size, mime) [advisory lock + cek kuota 50 MB]
    alt Sudah tersimpan (dedupe)
        DB-->>C: { ok: true, needs_upload: false, deduped: true }
    else Kuota penuh
        DB-->>C: { ok: false, code: "QUOTA_EXCEEDED" }
        C->>C: Hentikan antrean rapi (status = over_quota, tampilkan pesan tenang)
    else Perlu unggah
        DB-->>C: { ok: true, needs_upload: true, path: "<uid>/<sha256>" }
        C->>ST: storage.from("card-media").upload("<uid>/<sha256>", blob)
        ST-->>C: Kebijakan RLS verifikasi prefix & baris reserved + size <= reserved
        C->>DB: RPC media_commit(hash) [verifikasi objek Storage & tandai stored]
        DB-->>C: { ok: true, status: "stored", used_bytes }
    end
    C->>DB: sync_upsert_deck_media(deck_id, name, hash, size, mime, ts)
```

#### 4.5.2 Alur Unduh On-Demand (+ Verifikasi SHA-256 + Cache IndexedDB)

```mermaid
sequenceDiagram
    participant UI as Review / DeckDetail / Editor
    participant M as ensureMediaAvailable (mediaSync.ts)
    participant IDB as Dexie media & deckMediaMap
    participant ST as Bucket Privat card-media

    UI->>M: ensureMediaAvailable(deckId, name)
    M->>IDB: Cek blob lokal getMedia(deckId, name)
    alt Sudah ada di cache lokal
        IDB-->>M: Blob lokal
        M-->>UI: { status: "ready", fromNetwork: false } (0 request jaringan)
    else Belum ada lokal & opt-in ON
        M->>IDB: Baca deckMediaMap(deckId, name) -> hash
        M->>ST: Dedup in-flight per hash + semaphore <= 3 paralel: .download("<uid>/<hash>")
        ST-->>M: Blob terautentikasi (tanpa ubah CSP; render via URL.createObjectURL)
        M->>M: Verifikasi SHA-256(blob) === hash & sniff magic bytes (tolak SVG)
        M->>IDB: Simpan permanen ke store media lokal
        M-->>UI: { status: "ready", fromNetwork: true }
    else Offline / gagal / hanya di perangkat sumber
        M-->>UI: { status: "offline" | "failed" | "missing" } -> TTS instan & tombol Coba lagi
    end
```

#### 4.5.3 Alur Garbage Collection (`media_gc` → Storage `.remove()`)

```mermaid
sequenceDiagram
    participant C as Klien (runMediaGc)
    participant DB as Supabase RPC media_gc()
    participant ST as Bucket Privat card-media

    Note over C: Otomatis maks 1x/6 jam atau manual ("Bersihkan penyimpanan")
    C->>DB: RPC media_gc(grace_seconds, stale_reserve_seconds)
    DB->>DB: Hapus baris media_objects tanpa referensi deck_media aktif & reservasi kedaluwarsa
    DB-->>C: { deleted_count, freed_bytes, paths: ["<uid>/<hash>", ...] }
    loop Batch <= 100 path
        C->>ST: storage.from("card-media").remove(batchPaths)
        ST-->>C: Objek fisik terhapus dari S3/Storage
    end
    C->>C: Perbarui meteran kuota & simpan META_LAST_MEDIA_GC_AT
```

---

## 5. Pengukuran Teramati & Batas Paket Gratis Supabase

### Hasil Pengukuran B2 (Simulasi `fake-indexeddb` + `MockSyncServer`)

Diukur langsung melalui `src/lib/sync/__tests__/firstSyncAndLargeDeck.test.ts` (batch push 250, halaman pull 250):

| Metrik | Nilai Terukur | Keterangan |
|---|---|---|
| Unggah awal 5.000 kartu (termasuk 1x simulasi reload di tengah jalan) | **25,1 detik** (`25.127 ms`) | Di `fake-indexeddb` pure-JS; termasuk 21 RPC push + 26 halaman pull awal |
| Jumlah permintaan RPC push untuk 5.000 kartu + 1 deck | **21 permintaan RPC** | Tepat `ceil(5000 / 250) + 1 = 21` (total siklus awal dengan pull pertama: 47 permintaan) |
| Jumlah permintaan unduh 5.000 kartu di perangkat B | **26 permintaan** | 20 halaman `cards` (250/halaman) + 6 permintaan awal tabel lainnya |
| Delta memori JS Heap saat unggah 5.000 kartu | **+0,82 MB** | Berkat batching 250 baris & `yieldToEventLoop()` |
| Ukuran outbox 1 hari simulasi (100 ulasan + 5 edit kartu) | **206 baris / 94,7 KB** | ~100 baris `srs_cards` + 100 baris `review_logs` + 5 `cards` + 1 `daily_counters` |
| Rata-rata ukuran payload per `review_log` | **254 byte** | JSON payload bersih (~25 KB/hari untuk 100 ulasan; ~9,3 MB/tahun/pengguna sebelum overhead indeks PG) |
| Permintaan saat *idle* (tab terlihat) | **1,2 req/menit** | 6 SELECT ringan tiap 5 menit (`SYNC_IDLE_PULL_INTERVAL_MS = 300_000 ms`) |
| Permintaan saat tab tersembunyi (*hidden*) / keluar akun / dijeda | **0 req/menit** | Dihentikan total di `syncController.ts` |

### Hasil Pengukuran B3 (Simulasi 2 Perangkat `fake-indexeddb` + `MockSyncServer`)

Diukur langsung melalui `src/lib/sync/__tests__/mediaTwoDevicesIntegration.test.ts` (maks. 3 transfer paralel, validasi magic bytes + SHA-256):

| Metrik | Nilai Terukur | Keterangan |
|---|---|---|
| Unggah 31 objek unik (20 audio @ 16 KB + 10 PNG @ 4 KB + 1 audio bersama @ 16 KB = **376 KB**) | **47,8 ms** (`~7.865 KB/s` lokal; 31 upload Storage, 4 dedup SHA-256, 2 berkas berbahaya ditolak) | Di `fake-indexeddb` + `MockSyncServer`; pada jaringan nyata dibatasi bandwidth unggah klien & maks. 3 koneksi paralel |
| Permintaan unduh Storage saat sync awal Perangkat B | **0 permintaan** | Unduhan media murni *on-demand* (tidak pernah *eager prefetch*) |
| Sesi review 5 kartu (5 audio + 5 gambar) di Perangkat B | **10 permintaan / 100 KB** (pertama kali) → **0 req / 0 B** (saat diputar ulang offline) | Setelah verifikasi SHA-256, blob di-cache permanen ke IndexedDB |
| Aksi **"Unduh media deck ini"** (sisa 25 referensi dari total 35) | **21 permintaan jaringan / 276 KB** (`skippedLocal=10`, `downloaded=25`) | Hemat 4 permintaan berkat deduplikasi hash lintas kartu |
| Trafik Storage & `deck_media` saat sakelar opt-in OFF (bawaan) | **0 permintaan / 0 B** | Perilaku identik 100% dengan Tahap B2 |

### Batas Paket Gratis Supabase (Diverifikasi dari Dokumentasi Resmi per 30 November 2026)

Batas resmi **Supabase Free Plan ($0/bulan)** yang perlu dipantau pengelola (lihat juga rincian & tautan dokumentasi di `docs/akun/media-rancangan.md`):

- **Ukuran Basis Data:** **500 MB** per proyek (Shared CPU, ~500 MB RAM). Dengan ~254 byte/log (+ overhead indeks ~2–3x), 500 MB menampung ratusan ribu kartu dan log, namun pertumbuhan `review_logs` jangka panjang perlu dipantau.
- **Storage (Tahap B3 — bucket privat `card-media`):** **1 GB** (`1.024 MB`) total penyimpanan file gabungan semua bucket, dengan batas global **50 MB/berkas** (bucket `card-media` dibatasi ketat ke **3 MB** via `file_size_limit`, dan kuota keras server **50 MB/akun** secara default). Penghapusan wajib memakai Storage API `.remove()` (maks. **1.000 objek/permintaan**) — menghapus baris Postgres atau `auth.users` **tidak** meng-cascade ke objek Storage.
- **Egress (Transfer Data):** **5 GB** *uncached egress* dan **5 GB** *cached egress* per bulan. Unduhan terautentikasi bucket privat terhitung *uncached egress*, sehingga *on-demand download* + cache permanen IndexedDB + deduplikasi SHA-256 sangat penting menjaga egress rendah.
- **Monthly Active Users (MAU):** hingga **50.000 MAU** untuk Supabase Auth.
- **Edge Functions:** **500.000 pemanggilan/bulan** (dipakai untuk `delete-account` yang membersihkan Storage sebelum menghapus user).
- **Proyek Aktif:** maksimal **2 proyek aktif** per organisasi (1 produksi + 1 proyek tes).
- **Auto-Pause Inaktivitas:** proyek Free **dijeda otomatis setelah 7 hari tanpa aktivitas/kueri** (data tetap aman dan dapat dipulihkan dari dashboard Supabase, namun sinkronisasi akan gagal sampai proyek dibangunkan kembali).
- **Backup Otomatis:** tidak termasuk di paket Free (ekspor JSON manual tetap penting bagi pengguna).

---

## 6. Panduan Operasional

### Menjeda Sinkronisasi pada Satu Perangkat
1. Buka **Pengaturan → Sinkronisasi** (`/settings#sinkronisasi`).
2. Aktifkan sakelar **Jeda sinkronisasi di perangkat ini**.
3. Preferensi disimpan per akun (`goraku-sync-paused::<userId>`). Aktivitas belajar tetap tersimpan lokal dan langsung disinkronkan saat sakelar dimatikan kembali.

### Mereset / Membersihkan Satu Perangkat
- **Keluar akun normal:** tekan **Keluar**. Aplikasi mencoba membilas (*flush*) outbox maksimal 3 detik terlebih dahulu; bila masih ada perubahan tertunda, muncul peringatan dan data tetap aman di perangkat untuk sesi berikutnya.
- **Menghapus data situs lokal pada satu perangkat:** jika data situs peramban dibersihkan lalu pengguna masuk lagi, seluruh deck, kartu teks, jadwal FSRS, riwayat ulasan, counter harian, dan pengaturan akan diunduh otomatis dari server (kecuali media lokal, buku, manga, dan kamus).

### Memulihkan Baris Terkarantina (*Quarantined Rows*)
- Bila sebuah baris ditolak constraint server (mis. `23514` ukuran kartu > 64 KB atau judul deck > 200 karakter), baris tersebut masuk status `quarantined` agar tidak memblokir perubahan lain.
- Di **Pengaturan → Sinkronisasi**, daftar baris terkarantina menampilkan entitas, kunci, dan alasan penolakan:
  - Sunting kartu/deck agar memenuhi batas, lalu tekan **Coba lagi** untuk mengembalikan baris ke antrean `pending`.
  - Atau tekan **Abaikan** untuk menghapus baris tersebut dari outbox lokal (perubahan lokal tetap ada, hanya tidak lagi dicoba unggah).

### Menjalankan Skrip Uji Integrasi pada Proyek Tes Supabase
Jangan pernah arahkan ke proyek produksi. Setel variabel lingkungan proyek tes lalu jalankan:
```bash
node supabase/tests/sync_b2_rpc_test.mjs
node supabase/tests/sync_two_devices.mjs
node supabase/tests/media_b3_rls_test.mjs
node supabase/tests/media_two_accounts.mjs
```

### Operasional Penyimpanan Media Kartu (Tahap B3)

- **Mengubah kuota per akun (bawaan 50 MB):**
  1. Ubah konstanta `DEFAULT_MEDIA_QUOTA_BYTES` pada satu berkas klien: `src/lib/sync/mediaConfig.ts`.
  2. Buat migrasi SQL kecil baru untuk memperbarui nilai kembalian fungsi `public._media_quota_bytes()` di Postgres (agar kuota keras server ikut berubah secara sinkron; tidak ada klien yang bisa melewati batas server).
- **Penghapusan media server oleh pengguna (*Hapus media saya dari server*):**
  - Tersedia di **Pengaturan → Penyimpanan media** (`/settings#penyimpanan-media`) dengan konfirmasi ketik `HAPUS MEDIA`. Menghapus seluruh objek `<user_id>/*` pada bucket `card-media` dan metadata `media_objects`/`deck_media` server hingga kuota kembali 0 B, sambil membiarkan berkas media lokal di perangkat tetap utuh.
- **Menangani kapasitas Storage Free Plan 1 GB yang mendekati penuh:**
  1. Pantau pemakaian bucket `card-media` di Dashboard Supabase (*Storage → Usage*).
  2. Jika jumlah pengguna opt-in melampaui ~15–20 akun aktif, turunkan `_media_quota_bytes()` (mis. ke `15–20 MB` untuk pengguna baru/berikutnya) atau arahkan pengguna menjalankan **Bersihkan penyimpanan** (*GC*).
  3. Bila pertumbuhan melampaui batas Free Plan (1 GB Storage / 5 GB *uncached egress*), tingkatkan ke paket Pro (100 GB Storage, 250 GB egress).
- **Redeploy Edge Function `delete-account`:**
  - Wajib dijalankan ulang (`npx supabase functions deploy delete-account`) setelah migrasi B3 agar penghapusan akun turut membersihkan seluruh objek di bucket `card-media` sebelum menghapus `auth.users`, dengan secret `ALLOWED_ORIGINS` menunjuk origin produksi (`https://goraku-beta.vercel.app`).

---

## 7. Keputusan Terbuka untuk Pengelola

1. **Nilai kuota per akun B3:** Default konservatif ditetapkan pada **50 MB/akun** (aman hingga ~15–20 pengguna opt-in penuh pada 1 GB Free Plan). Keputusan: pertahankan 50 MB, turunkan ke 20–25 MB untuk menampung lebih banyak pengguna Free Plan, atau naikkan pada paket Pro?
2. **Kuota lebih besar untuk rencana berbayar di masa depan:** Arsitektur saat ini menyimpan fungsi kuota di `_media_quota_bytes()` yang mudah dikembangkan menjadi tabel/kolom tier per akun bila kelak ada paket berbayar.
3. **Kebijakan resize gambar sisi klien:** Saat ini gambar kartu diperkecil ke maks. **1024 px** sisi terpanjang (batas 1,5 MB; file <= 1024 px & <= 1,5 MB dipertahankan asli). Keputusan: apakah 1024 px sudah optimal untuk crop gelembung manga & ilustrasi kartu, atau ingin batas lebih kecil (mis. 800 px) agar hemat kuota?
4. **Buku/novel, halaman manga, dan kamus Yomitan:** Saat ini diputuskan **tetap lokal** (impor ulang di perangkat baru) karena ukuran puluhan–ratusan MB dan hak cipta konten pengguna. Keputusan: konfirmasi tetap lokal selamanya atau pernah direncanakan integrasi penyimpanan pribadi eksternal (mis. Google Drive/BYOS) jauh di masa depan?
5. **Keputusan B2 yang masih terbuka:** Opsi A sinkronisasi deck bawaan (*seed decks*), kebijakan retensi/arsip `review_logs` jangka panjang, perilaku timpa eksplisit pada `importScheduleBackup`, serta kebutuhan Realtime/WebSocket.
