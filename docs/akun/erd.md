# Entity Relationship Diagram (ERD) — GoRaku Fase B1, B2 & B3

Diagram di bawah memodelkan seluruh tabel PostgreSQL pada schema `public` (dengan `ENABLE` + `FORCE ROW LEVEL SECURITY`) beserta kolom sinkronisasi Fase B2 (`client_updated_at`, `srs_cards.deleted_at`, `daily_counters.reset_at`), tabel media kartu Fase B3 (`media_objects`, `deck_media`), bucket privat `storage.buckets('card-media')`, dan relasinya terhadap `auth.users` milik Supabase Auth.

```mermaid
erDiagram
  AUTH_USERS ||--o| PROFILES : "1-to-1 (trigger on insert, cascade)"
  AUTH_USERS ||--o| USER_SETTINGS : "1-to-1 (cascade)"
  AUTH_USERS ||--o{ DECKS : "owns (cascade)"
  AUTH_USERS ||--o{ CARDS : "owns (cascade)"
  AUTH_USERS ||--o{ SRS_CARDS : "owns (cascade)"
  AUTH_USERS ||--o{ REVIEW_LOGS : "owns (cascade)"
  AUTH_USERS ||--o{ DAILY_COUNTERS : "owns (cascade)"
  AUTH_USERS ||--o{ MEDIA_OBJECTS : "owns (cascade)"
  AUTH_USERS ||--o{ DECK_MEDIA : "owns (cascade)"
  DECKS ||--o{ CARDS : "(user_id, deck_id) cascade"
  MEDIA_OBJECTS ||--o{ DECK_MEDIA : "ref-counted by (user_id, hash)"

  AUTH_USERS {
    uuid id PK
    text email
  }

  PROFILES {
    uuid user_id PK,FK
    text display_name
    text jlpt_level
    timestamptz consented_at
    text consent_version
    timestamptz created_at
    timestamptz updated_at
  }

  USER_SETTINGS {
    uuid user_id PK,FK
    jsonb data
    bigint client_updated_at
    timestamptz created_at
    timestamptz updated_at
  }

  DECKS {
    uuid user_id PK,FK
    text id PK
    text parent_id
    text title
    text kanji
    text category
    jsonb meta
    timestamptz deleted_at
    bigint client_updated_at
    timestamptz created_at
    timestamptz updated_at
  }

  CARDS {
    uuid user_id PK,FK
    text deck_id PK,FK
    text id PK
    jsonb data
    timestamptz deleted_at
    bigint client_updated_at
    timestamptz created_at
    timestamptz updated_at
  }

  SRS_CARDS {
    uuid user_id PK,FK
    text deck_id PK
    text card_id PK
    jsonb data
    bigint last_review
    int reps
    bigint deleted_at
    timestamptz created_at
    timestamptz updated_at
  }

  REVIEW_LOGS {
    bigint id PK
    uuid user_id UK,FK
    text device_id UK
    text deck_id
    text card_id UK
    int rating
    int state
    bigint due
    real stability
    real difficulty
    real elapsed_days
    int scheduled_days
    bigint reviewed_at UK
    timestamptz created_at
    timestamptz updated_at
  }

  DAILY_COUNTERS {
    uuid user_id PK,FK
    text deck_id PK
    text study_day PK
    int new_introduced
    int extra_new
    int reviewed_count
    bigint last_activity
    bigint reset_at
    timestamptz created_at
    timestamptz updated_at
  }

  MEDIA_OBJECTS {
    uuid user_id PK,FK
    text hash PK
    bigint size
    text mime
    text status
    timestamptz created_at
    timestamptz updated_at
  }

  DECK_MEDIA {
    uuid user_id PK,FK
    text deck_id PK
    text name PK
    text hash
    bigint size
    text mime
    bigint client_updated_at
    bigint deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
```

## Ringkasan RPC Merge Atomik & Kuota Media (Fase B2 & B3)

Seluruh fungsi pada migrasi `202611270001_sync_b2.sql` dan `202611300001_media_b3.sql` berjalan dengan `SECURITY INVOKER`, `SET search_path = public`, hak eksekusi hanya untuk `authenticated` (dicabut dari `public` dan `anon`), selalu memaksa `user_id = (select auth.uid())`, serta mengembalikan `{ applied, skipped, rejected[] }` untuk operasi batch sinkronisasi:

| RPC | Aturan Merge / Kuota | Indeks Pendukung |
| :--- | :--- | :--- |
| `sync_upsert_settings(jsonb)` | LWW ketat pada `client_updated_at` (`>` menang; seri pertahankan server) | `(user_id, updated_at desc)` |
| `sync_upsert_decks(jsonb)` | LWW ketat pada `client_updated_at`, termasuk tombstone `deleted_at` | `(user_id, updated_at asc, id asc)` |
| `sync_upsert_cards(jsonb)` | LWW ketat pada `client_updated_at`; pelanggaran FK deck hanya menolak baris terkait | `(user_id, updated_at asc, deck_id asc, id asc)` |
| `sync_upsert_srs(jsonb)` | `last_review` lebih besar menang, seri → `reps` lebih besar; hidup hanya bila `deleted_at IS NULL` atau `last_review > deleted_at` | `(user_id, updated_at asc, deck_id asc, card_id asc)` |
| `sync_upsert_counters(jsonb)` | `reset_at` lebih besar mereset counter ke epoch baru; `reset_at` sama → `GREATEST(...)` | `(user_id, updated_at asc, deck_id asc, study_day asc)` |
| `sync_insert_review_logs(jsonb)` | Append-only `ON CONFLICT (user_id, device_id, card_id, reviewed_at) DO NOTHING` | `(user_id, id asc)` |
| `sync_upsert_deck_media(jsonb)` | LWW ketat pada `client_updated_at`, mendukung tombstone `deleted_at` (epoch ms) | `(user_id, updated_at asc, deck_id asc, name asc)` & parsial `(user_id, hash) WHERE deleted_at IS NULL` |
| `media_reserve(hash, size, mime)` | Kunci advisory per akun, cek kuota 50 MB & batas per berkas, deduplikasi hash, sisipkan status `reserved` (syarat policy `INSERT` di `storage.objects`) | `(user_id, status, updated_at asc)` |
| `media_commit(hash)` | Verifikasi objek ada di `storage.objects`, rekonsiliasi ukuran aktual, ubah status ke `stored` | PK `(user_id, hash)` |
| `media_gc(grace_s, stale_s)` | Hapus baris `media_objects` tanpa referensi `deck_media` aktif + reservasi basi; kembalikan `paths[]` untuk dihapus lewat Storage API `.remove()` | `(user_id, status, updated_at asc)` & parsial `deck_media_user_hash_live_idx` |
| `media_quota_status()` | Kembalikan `{ used_bytes, quota_bytes, stored_count, reserved_count }` untuk UI kuota | `(user_id, status, updated_at asc)` |
| `media_purge_all_metadata()` | Tombstone seluruh `deck_media` aktif & hapus `media_objects` milik pemanggil untuk aksi "Hapus media saya dari server" | PK `(user_id, hash)` |
