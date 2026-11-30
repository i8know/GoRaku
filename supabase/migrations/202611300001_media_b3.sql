-- GoRaku Phase B3: Bucket Privat Media Kartu, Tabel Referensi, Kuota Keras & GC
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor maupun `supabase db push`.
-- Seluruh RPC bersifat SECURITY INVOKER + fixed search_path = public sehingga RLS berlaku penuh.
-- Catatan resmi Supabase Storage: penghapusan objek fisik WAJIB melalui Storage API (.remove()),
-- bukan DELETE SQL langsung pada `storage.objects`.

-- ============================================================================
-- 1. Konstanta Kuota & Validasi Server-Side (satu tempat untuk mengubah kuota)
-- ============================================================================

create or replace function public._media_quota_bytes()
returns bigint
language sql
immutable
set search_path = public
as $$
  select 52428800::bigint; -- 50 MB default konservatif per akun
$$;

create or replace function public._media_max_bytes_for_mime(p_mime text)
returns bigint
language sql
immutable
set search_path = public
as $$
  select case
    when p_mime in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
      then 1572864::bigint -- 1,5 MB sesudah resize
    when p_mime in ('audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/webm')
      then 3145728::bigint -- 3 MB audio
    else 0::bigint
  end;
$$;

revoke all on function public._media_quota_bytes() from public, anon;
grant execute on function public._media_quota_bytes() to authenticated;

revoke all on function public._media_max_bytes_for_mime(text) from public, anon;
grant execute on function public._media_max_bytes_for_mime(text) to authenticated;

-- ============================================================================
-- 2. Bucket Privat `card-media` (Audio & Gambar Raster saja, tanpa SVG)
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'card-media',
  'card-media',
  false,
  3145728,
  array[
    'audio/mpeg',
    'audio/ogg',
    'audio/wav',
    'audio/mp4',
    'audio/webm',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ============================================================================
-- 3. Tabel `public.media_objects` & `public.deck_media`
-- ============================================================================

create table if not exists public.media_objects (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  hash text not null,
  size bigint not null,
  mime text not null,
  status text not null default 'reserved',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, hash),
  constraint media_objects_hash_sha256_chk check (hash ~ '^[0-9a-f]{64}$'),
  constraint media_objects_mime_allowlist_chk check (
    mime in (
      'audio/mpeg',
      'audio/ogg',
      'audio/wav',
      'audio/mp4',
      'audio/webm',
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif'
    )
  ),
  constraint media_objects_size_range_chk check (
    size >= 1
    and (
      (mime like 'image/%' and size <= 1572864)
      or (mime like 'audio/%' and size <= 3145728)
    )
  ),
  constraint media_objects_status_chk check (status in ('reserved', 'stored'))
);

create table if not exists public.deck_media (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  deck_id text not null,
  name text not null,
  hash text not null default '',
  size bigint not null default 0,
  mime text not null default '',
  client_updated_at bigint not null default 0,
  deleted_at bigint null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, deck_id, name),
  constraint deck_media_deck_id_len_chk check (char_length(deck_id) between 1 and 128),
  constraint deck_media_name_len_chk check (char_length(name) between 1 and 255),
  constraint deck_media_hash_chk check (
    (deleted_at is not null and (hash = '' or hash ~ '^[0-9a-f]{64}$'))
    or (deleted_at is null and hash ~ '^[0-9a-f]{64}$')
  ),
  constraint deck_media_mime_chk check (
    (deleted_at is not null and mime = '')
    or mime in (
      'audio/mpeg',
      'audio/ogg',
      'audio/wav',
      'audio/mp4',
      'audio/webm',
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif'
    )
  ),
  constraint deck_media_size_chk check (
    (deleted_at is not null and size >= 0 and size <= 3145728)
    or (
      deleted_at is null
      and size >= 1
      and (
        (mime like 'image/%' and size <= 1572864)
        or (mime like 'audio/%' and size <= 3145728)
      )
    )
  ),
  constraint deck_media_client_updated_nonneg_chk check (client_updated_at >= 0),
  constraint deck_media_deleted_at_nonneg_chk check (deleted_at is null or deleted_at >= 0)
);

-- Trigger `updated_at` memakai fungsi B1 `public.set_updated_at()`
drop trigger if exists set_media_objects_updated_at on public.media_objects;
create trigger set_media_objects_updated_at
  before update on public.media_objects
  for each row execute function public.set_updated_at();

drop trigger if exists set_deck_media_updated_at on public.deck_media;
create trigger set_deck_media_updated_at
  before update on public.deck_media
  for each row execute function public.set_updated_at();

-- Indeks performa: keyset pagination pull, kuota/GC, dan reference counting parsial
create index if not exists media_objects_user_status_updated_idx
  on public.media_objects (user_id, status, updated_at asc);

create index if not exists deck_media_user_updated_at_pk_idx
  on public.deck_media (user_id, updated_at asc, deck_id asc, name asc);

create index if not exists deck_media_user_hash_live_idx
  on public.deck_media (user_id, hash)
  where deleted_at is null;

-- ============================================================================
-- 4. Row Level Security (ENABLE + FORCE) pada Tabel Media
-- ============================================================================

do $$
declare
  tbl text;
begin
  foreach tbl in array array['media_objects', 'deck_media']
  loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('alter table public.%I force row level security;', tbl);

    execute format('revoke all on table public.%I from public, anon;', tbl);
    execute format('grant select, insert, update, delete on table public.%I to authenticated;', tbl);

    execute format('drop policy if exists %I on public.%I;', tbl || '_select_own', tbl);
    execute format(
      'create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()));',
      tbl || '_select_own',
      tbl
    );

    execute format('drop policy if exists %I on public.%I;', tbl || '_insert_own', tbl);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()));',
      tbl || '_insert_own',
      tbl
    );

    execute format('drop policy if exists %I on public.%I;', tbl || '_update_own', tbl);
    execute format(
      'create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));',
      tbl || '_update_own',
      tbl
    );

    execute format('drop policy if exists %I on public.%I;', tbl || '_delete_own', tbl);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()));',
      tbl || '_delete_own',
      tbl
    );
  end loop;
end;
$$;

-- ============================================================================
-- 5. Kebijakan RLS pada `storage.objects` untuk Bucket Privat `card-media`
--    - SELECT: hanya pemilik pada path `<uid>/<sha256-hex>`
--    - INSERT: hanya pemilik pada path `<uid>/<sha256-hex>` DAN harus ada baris `reserved`
--              di `public.media_objects` (dengan ukuran upload <= ukuran reservasi)
--    - DELETE: hanya pemilik pada path `<uid>/<sha256-hex>`
--    - UPDATE: tidak diberi policy (overwrite objek content-addressed ditolak)
--    - anon: tidak ada policy (ditolak total)
-- ============================================================================

drop policy if exists "card_media_select_own" on storage.objects;
create policy "card_media_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'card-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f]{64}$')
  );

drop policy if exists "card_media_insert_reserved" on storage.objects;
create policy "card_media_insert_reserved"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'card-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f]{64}$')
    and exists (
      select 1
      from public.media_objects m
      where m.user_id = (select auth.uid())
        and m.hash = substring(name from length((select auth.uid())::text) + 2)
        and m.status = 'reserved'
        and (
          (metadata ->> 'size') is null
          or (metadata ->> 'size')::bigint <= m.size
        )
    )
  );

drop policy if exists "card_media_delete_own" on storage.objects;
create policy "card_media_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'card-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f]{64}$')
  );

-- ============================================================================
-- 6. RPC: media_reserve(p_hash, p_size, p_mime)
--    Reservasi kuota atomik & idempoten dengan advisory lock per pengguna.
-- ============================================================================

create or replace function public.media_reserve(
  p_hash text,
  p_size bigint,
  p_mime text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_hash text := lower(trim(coalesce(p_hash, '')));
  v_mime text := lower(trim(coalesce(p_mime, '')));
  v_max_file bigint;
  v_quota bigint := public._media_quota_bytes();
  v_used bigint := 0;
  v_existing public.media_objects%rowtype;
begin
  if v_uid is null then
    raise exception 'Autentikasi diperlukan untuk reservasi media.' using errcode = '42501';
  end if;

  if v_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_HASH',
      'reason', 'Hash SHA-256 media tidak valid.'
    );
  end if;

  v_max_file := public._media_max_bytes_for_mime(v_mime);
  if v_max_file <= 0 then
    return jsonb_build_object(
      'ok', false,
      'code', 'UNSUPPORTED_MIME',
      'reason', 'Tipe berkas media tidak diizinkan.'
    );
  end if;

  if p_size is null or p_size < 1 or p_size > v_max_file then
    return jsonb_build_object(
      'ok', false,
      'code', 'FILE_TOO_LARGE',
      'reason', 'Ukuran berkas melebihi batas per berkas.',
      'max_bytes', v_max_file
    );
  end if;

  -- Kunci transaksi per pengguna agar 3 unggahan paralel tidak menembus batas kuota
  perform pg_advisory_xact_lock(hashtextextended('media_quota:' || v_uid::text, 0));

  select *
    into v_existing
    from public.media_objects
   where user_id = v_uid
     and hash = v_hash;

  select coalesce(sum(size), 0)::bigint
    into v_used
    from public.media_objects
   where user_id = v_uid;

  if found then
    if v_existing.status = 'stored' then
      return jsonb_build_object(
        'ok', true,
        'status', 'stored',
        'needs_upload', false,
        'deduped', true,
        'path', v_uid::text || '/' || v_hash,
        'used_bytes', v_used,
        'quota_bytes', v_quota
      );
    end if;

    -- Sudah berstatus reserved: izinkan pembaruan ukuran bila masih di bawah kuota (idempoten)
    if (v_used - v_existing.size) + p_size > v_quota then
      return jsonb_build_object(
        'ok', false,
        'code', 'QUOTA_EXCEEDED',
        'reason', 'Kuota penyimpanan media akun telah penuh.',
        'used_bytes', v_used,
        'quota_bytes', v_quota
      );
    end if;

    if v_existing.size <> p_size or v_existing.mime <> v_mime then
      update public.media_objects
         set size = p_size,
             mime = v_mime
       where user_id = v_uid
         and hash = v_hash;
      v_used := (v_used - v_existing.size) + p_size;
    end if;

    return jsonb_build_object(
      'ok', true,
      'status', 'reserved',
      'needs_upload', true,
      'deduped', false,
      'path', v_uid::text || '/' || v_hash,
      'used_bytes', v_used,
      'quota_bytes', v_quota
    );
  end if;

  if v_used + p_size > v_quota then
    return jsonb_build_object(
      'ok', false,
      'code', 'QUOTA_EXCEEDED',
      'reason', 'Kuota penyimpanan media akun telah penuh.',
      'used_bytes', v_used,
      'quota_bytes', v_quota
    );
  end if;

  insert into public.media_objects (user_id, hash, size, mime, status)
  values (v_uid, v_hash, p_size, v_mime, 'reserved');

  return jsonb_build_object(
    'ok', true,
    'status', 'reserved',
    'needs_upload', true,
    'deduped', false,
    'path', v_uid::text || '/' || v_hash,
    'used_bytes', v_used + p_size,
    'quota_bytes', v_quota
  );
end;
$$;

revoke all on function public.media_reserve(text, bigint, text) from public, anon;
grant execute on function public.media_reserve(text, bigint, text) to authenticated;

-- ============================================================================
-- 7. RPC: media_commit(p_hash)
--    Memverifikasi keberadaan objek di `storage.objects`, merekonsiliasi ukuran
--    aktual dari metadata Storage, dan mengubah status ke `stored`.
-- ============================================================================

create or replace function public.media_commit(p_hash text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_hash text := lower(trim(coalesce(p_hash, '')));
  v_path text;
  v_quota bigint := public._media_quota_bytes();
  v_existing public.media_objects%rowtype;
  v_obj_meta jsonb;
  v_actual_size bigint;
  v_max_file bigint;
  v_used bigint := 0;
begin
  if v_uid is null then
    raise exception 'Autentikasi diperlukan untuk commit media.' using errcode = '42501';
  end if;
  if v_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_HASH', 'reason', 'Hash SHA-256 tidak valid.');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('media_quota:' || v_uid::text, 0));

  select *
    into v_existing
    from public.media_objects
   where user_id = v_uid
     and hash = v_hash;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'NOT_RESERVED',
      'reason', 'Reservasi media tidak ditemukan.'
    );
  end if;

  v_path := v_uid::text || '/' || v_hash;
  select o.metadata
    into v_obj_meta
    from storage.objects o
   where o.bucket_id = 'card-media'
     and o.name = v_path;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'OBJECT_NOT_FOUND',
      'reason', 'Objek belum ditemukan di Storage.'
    );
  end if;

  v_actual_size := v_existing.size;
  if v_obj_meta is not null and (v_obj_meta ->> 'size') ~ '^[0-9]+$' then
    v_actual_size := (v_obj_meta ->> 'size')::bigint;
  end if;

  v_max_file := public._media_max_bytes_for_mime(v_existing.mime);
  if v_actual_size < 1 or v_actual_size > v_max_file then
    return jsonb_build_object(
      'ok', false,
      'code', 'SIZE_MISMATCH',
      'reason', 'Ukuran objek di Storage melebihi batas berkas.'
    );
  end if;

  select coalesce(sum(size), 0)::bigint
    into v_used
    from public.media_objects
   where user_id = v_uid;

  if (v_used - v_existing.size) + v_actual_size > v_quota then
    return jsonb_build_object(
      'ok', false,
      'code', 'QUOTA_EXCEEDED',
      'reason', 'Ukuran objek aktual melampaui kuota akun.',
      'used_bytes', v_used,
      'quota_bytes', v_quota
    );
  end if;

  update public.media_objects
     set status = 'stored',
         size = v_actual_size
   where user_id = v_uid
     and hash = v_hash;

  v_used := (v_used - v_existing.size) + v_actual_size;

  return jsonb_build_object(
    'ok', true,
    'status', 'stored',
    'hash', v_hash,
    'size', v_actual_size,
    'used_bytes', v_used,
    'quota_bytes', v_quota
  );
end;
$$;

revoke all on function public.media_commit(text) from public, anon;
grant execute on function public.media_commit(text) to authenticated;

-- ============================================================================
-- 8. RPC: sync_upsert_deck_media(p_rows jsonb)
--    Mengikuti pola B2: LWW ketat pada `client_updated_at`, mendukung tombstone
--    `deleted_at` (epoch ms), mengembalikan `{ applied, skipped, rejected }`.
-- ============================================================================

create or replace function public.sync_upsert_deck_media(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row jsonb;
  v_deck_id text;
  v_name text;
  v_hash text;
  v_mime text;
  v_size bigint;
  v_client_ts bigint;
  v_deleted_at bigint;
  v_key text;
  v_rc integer;
  v_applied integer := 0;
  v_skipped integer := 0;
  v_rejected jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'Autentikasi diperlukan untuk sinkronisasi deck_media.' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows harus berupa array JSON' using errcode = '22023';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_deck_id := coalesce(v_row ->> 'deck_id', '');
    v_name := coalesce(v_row ->> 'name', '');
    v_key := v_deck_id || '::' || v_name;
    begin
      v_hash := lower(trim(coalesce(v_row ->> 'hash', '')));
      v_mime := lower(trim(coalesce(v_row ->> 'mime', '')));
      v_size := coalesce((v_row ->> 'size')::bigint, 0);
      v_client_ts := coalesce((v_row ->> 'client_updated_at')::bigint, 0);
      v_deleted_at := case
        when v_row -> 'deleted_at' is null or v_row -> 'deleted_at' = 'null'::jsonb then null
        else (v_row ->> 'deleted_at')::bigint
      end;

      insert into public.deck_media (
        user_id,
        deck_id,
        name,
        hash,
        size,
        mime,
        client_updated_at,
        deleted_at
      )
      values (
        v_uid,
        v_deck_id,
        v_name,
        v_hash,
        v_size,
        v_mime,
        v_client_ts,
        v_deleted_at
      )
      on conflict (user_id, deck_id, name) do update
        set hash = excluded.hash,
            size = excluded.size,
            mime = excluded.mime,
            client_updated_at = excluded.client_updated_at,
            deleted_at = excluded.deleted_at
        where excluded.client_updated_at > public.deck_media.client_updated_at;

      get diagnostics v_rc = row_count;
      if v_rc > 0 then
        v_applied := v_applied + 1;
      else
        v_skipped := v_skipped + 1;
      end if;
    exception when others then
      v_rejected := v_rejected || jsonb_build_array(
        jsonb_build_object(
          'key', v_key,
          'code', sqlstate,
          'reason', sqlerrm
        )
      );
    end;
  end loop;

  return jsonb_build_object(
    'applied', v_applied,
    'skipped', v_skipped,
    'rejected', v_rejected
  );
end;
$$;

revoke all on function public.sync_upsert_deck_media(jsonb) from public, anon;
grant execute on function public.sync_upsert_deck_media(jsonb) to authenticated;

-- ============================================================================
-- 9. RPC: media_gc(p_grace_seconds, p_stale_reserve_seconds)
--    Menghapus baris `media_objects` tanpa referensi `deck_media` aktif yang telah
--    melewati masa tenggang + reservasi basi, lalu mengembalikan path objek agar
--    klien menghapus berkas fisik lewat Storage API `.remove(paths)`.
-- ============================================================================

create or replace function public.media_gc(
  p_grace_seconds integer default 86400,
  p_stale_reserve_seconds integer default 3600
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_grace integer := greatest(0, coalesce(p_grace_seconds, 86400));
  v_stale integer := greatest(0, coalesce(p_stale_reserve_seconds, 3600));
  v_quota bigint := public._media_quota_bytes();
  v_paths text[] := array[]::text[];
  v_freed bigint := 0;
  v_deleted integer := 0;
  v_used bigint := 0;
begin
  if v_uid is null then
    raise exception 'Autentikasi diperlukan untuk pembersihan media.' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('media_quota:' || v_uid::text, 0));

  with victims as (
    delete from public.media_objects m
    where m.user_id = v_uid
      and (
        (
          m.status = 'reserved'
          and m.updated_at <= now() - make_interval(secs => v_stale)
        )
        or (
          m.status = 'stored'
          and m.updated_at <= now() - make_interval(secs => v_grace)
          and not exists (
            select 1
            from public.deck_media dm
            where dm.user_id = v_uid
              and dm.hash = m.hash
              and dm.deleted_at is null
          )
        )
      )
    returning m.hash, m.size
  )
  select
    coalesce(array_agg(v_uid::text || '/' || hash), array[]::text[]),
    coalesce(sum(size), 0)::bigint,
    count(*)::integer
  into v_paths, v_freed, v_deleted
  from victims;

  select coalesce(sum(size), 0)::bigint
    into v_used
    from public.media_objects
   where user_id = v_uid;

  return jsonb_build_object(
    'deleted_count', v_deleted,
    'freed_bytes', v_freed,
    'paths', to_jsonb(v_paths),
    'used_bytes', v_used,
    'quota_bytes', v_quota
  );
end;
$$;

revoke all on function public.media_gc(integer, integer) from public, anon;
grant execute on function public.media_gc(integer, integer) to authenticated;

-- ============================================================================
-- 10. RPC: media_quota_status() & media_purge_all_metadata()
--     Status kuota untuk UI Pengaturan & pembersihan seluruh metadata server
--     untuk aksi eksplisit "Hapus media saya dari server" (Task 5).
-- ============================================================================

create or replace function public.media_quota_status()
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_quota bigint := public._media_quota_bytes();
  v_used bigint := 0;
  v_stored_count integer := 0;
  v_reserved_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Autentikasi diperlukan untuk membaca kuota media.' using errcode = '42501';
  end if;

  select
    coalesce(sum(size), 0)::bigint,
    count(*) filter (where status = 'stored')::integer,
    count(*) filter (where status = 'reserved')::integer
  into v_used, v_stored_count, v_reserved_count
  from public.media_objects
  where user_id = v_uid;

  return jsonb_build_object(
    'used_bytes', v_used,
    'quota_bytes', v_quota,
    'stored_count', v_stored_count,
    'reserved_count', v_reserved_count
  );
end;
$$;

revoke all on function public.media_quota_status() from public, anon;
grant execute on function public.media_quota_status() to authenticated;

create or replace function public.media_purge_all_metadata()
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_paths text[] := array[]::text[];
  v_deleted integer := 0;
  v_quota bigint := public._media_quota_bytes();
begin
  if v_uid is null then
    raise exception 'Autentikasi diperlukan untuk menghapus media server.' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('media_quota:' || v_uid::text, 0));

  -- Tombstone seluruh pemetaan deck_media aktif agar perangkat lain tidak mencoba mengunduh lagi
  update public.deck_media
     set deleted_at = greatest(v_now_ms, client_updated_at + 1),
         client_updated_at = greatest(v_now_ms, client_updated_at + 1),
         hash = '',
         size = 0,
         mime = ''
   where user_id = v_uid
     and deleted_at is null;

  with removed as (
    delete from public.media_objects
    where user_id = v_uid
    returning hash
  )
  select
    coalesce(array_agg(v_uid::text || '/' || hash), array[]::text[]),
    count(*)::integer
  into v_paths, v_deleted
  from removed;

  return jsonb_build_object(
    'deleted_count', v_deleted,
    'paths', to_jsonb(v_paths),
    'used_bytes', 0,
    'quota_bytes', v_quota
  );
end;
$$;

revoke all on function public.media_purge_all_metadata() from public, anon;
grant execute on function public.media_purge_all_metadata() to authenticated;
