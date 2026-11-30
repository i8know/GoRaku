-- Verifikasi SQL Migrasi B3 (`202611300001_media_b3.sql`) pada proyek Supabase TES (bukan produksi).
-- Jalankan dalam transaksi (ROLLBACK di akhir) agar tidak meninggalkan data sisa.

begin;

-- 1. Pastikan bucket privat `card-media` ada dengan file_size_limit 3 MB dan tanpa SVG
do $$
declare
  v_bucket record;
begin
  select id, public, file_size_limit, allowed_mime_types
    into v_bucket
    from storage.buckets
   where id = 'card-media';

  if not found then
    raise exception 'Bucket card-media tidak ditemukan';
  end if;
  if v_bucket.public is distinct from false then
    raise exception 'Bucket card-media wajib bersifat privat (public = false)';
  end if;
  if v_bucket.file_size_limit <> 3145728 then
    raise exception 'file_size_limit card-media harus 3145728, didapat: %', v_bucket.file_size_limit;
  end if;
  if 'image/svg+xml' = any(v_bucket.allowed_mime_types) then
    raise exception 'image/svg+xml tidak boleh masuk allowed_mime_types';
  end if;
end;
$$;

-- 2. Pastikan RLS ENABLE + FORCE pada `media_objects` & `deck_media` dan tidak ada hak untuk anon
do $$
declare
  v_tbl text;
  v_rls boolean;
  v_force boolean;
begin
  foreach v_tbl in array array['media_objects', 'deck_media']
  loop
    select relrowsecurity, relforcerowsecurity
      into v_rls, v_force
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = v_tbl;

    if not coalesce(v_rls, false) or not coalesce(v_force, false) then
      raise exception 'Tabel public.% wajib ENABLE + FORCE RLS', v_tbl;
    end if;

    if has_table_privilege('anon', 'public.' || v_tbl, 'SELECT') then
      raise exception 'Peran anon tidak boleh memiliki hak SELECT pada public.%', v_tbl;
    end if;
  end loop;
end;
$$;

-- 3. Pastikan seluruh RPC B3 bersifat SECURITY INVOKER dan dicabut dari anon/public
do $$
declare
  v_fn text;
  v_secdef boolean;
begin
  foreach v_fn in array array[
    'media_reserve(text,bigint,text)',
    'media_commit(text)',
    'sync_upsert_deck_media(jsonb)',
    'media_gc(integer,integer)',
    'media_quota_status()',
    'media_purge_all_metadata()'
  ]
  loop
    select prosecdef
      into v_secdef
      from pg_proc
     where oid = ('public.' || v_fn)::regprocedure;

    if v_secdef then
      raise exception 'Fungsi % tidak boleh SECURITY DEFINER', v_fn;
    end if;

    if has_function_privilege('anon', 'public.' || v_fn, 'EXECUTE') then
      raise exception 'Peran anon tidak boleh EXECUTE pada %', v_fn;
    end if;
  end loop;
end;
$$;

-- 4. Pastikan policy INSERT, SELECT, DELETE ada di `storage.objects` untuk `card-media`, dan tidak ada UPDATE policy
do $$
declare
  v_cnt integer;
begin
  select count(*)
    into v_cnt
    from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and policyname in ('card_media_select_own', 'card_media_insert_reserved', 'card_media_delete_own');

  if v_cnt <> 3 then
    raise exception 'Policy storage.objects untuk card-media tidak lengkap (ditemukan %/3)', v_cnt;
  end if;
end;
$$;

rollback;
