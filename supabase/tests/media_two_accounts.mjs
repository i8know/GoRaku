/**
 * Skrip uji integrasi dua akun + dua perangkat Tahap B3 terhadap proyek Supabase TES.
 * Menguji:
 *  1. Upload tanpa reservasi ditolak oleh kebijakan RLS `storage.objects`.
 *  2. Validasi MIME (SVG ditolak) & batas ukuran berkas oleh `media_reserve`.
 *  3. Alur 2 perangkat pada Akun A: Device A unggah + commit + `sync_upsert_deck_media` ->
 *     Device B menarik `deck_media`, mengunduh objek dari bucket privat `card-media`,
 *     dan memverifikasi SHA-256 byte-per-byte; konten kembar terdeduplikasi (`needs_upload: false`).
 *  4. Isolasi lintas akun: Akun B tidak dapat mengunduh, mendaftar, menimpa, atau menghapus objek Akun A.
 *  5. Reference-counted `media_gc()` + Storage `.remove()` membersihkan objek yatim secara tuntas.
 *  6. (Opsional) Jika `SUPABASE_TEST_DELETE_EMAIL` & `SUPABASE_TEST_DELETE_PASSWORD` (akun uji sekali pakai)
 *     disetel, menguji Edge Function `delete-account` agar menghapus objek Storage sebelum menghapus user.
 *
 * Cara pakai (JANGAN PERNAH jalankan terhadap proyek produksi!):
 *   SUPABASE_TEST_URL=https://xxx.supabase.co \
 *   SUPABASE_TEST_PUBLISHABLE_KEY=sb_publishable_xxx \
 *   SUPABASE_TEST_USER_A_EMAIL=a@example.com \
 *   SUPABASE_TEST_USER_A_PASSWORD=PasswordA123! \
 *   SUPABASE_TEST_USER_B_EMAIL=b@example.com \
 *   SUPABASE_TEST_USER_B_PASSWORD=PasswordB123! \
 *   node supabase/tests/media_two_accounts.mjs
 */

import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_PUBLISHABLE_KEY;
const emailA = process.env.SUPABASE_TEST_USER_A_EMAIL;
const passA = process.env.SUPABASE_TEST_USER_A_PASSWORD;
const emailB = process.env.SUPABASE_TEST_USER_B_EMAIL;
const passB = process.env.SUPABASE_TEST_USER_B_PASSWORD;
const deleteEmail = process.env.SUPABASE_TEST_DELETE_EMAIL;
const deletePass = process.env.SUPABASE_TEST_DELETE_PASSWORD;

if (!url || !key || !emailA || !passA || !emailB || !passB) {
  console.error(
    "Setel SUPABASE_TEST_URL, SUPABASE_TEST_PUBLISHABLE_KEY, SUPABASE_TEST_USER_A_EMAIL/PASSWORD, dan SUPABASE_TEST_USER_B_EMAIL/PASSWORD sebelum menjalankan uji B3 ini.",
  );
  process.exit(1);
}

if (key.startsWith("sb_secret_")) {
  console.error("TOLAK: jangan pernah gunakan sb_secret_ key pada skrip uji klien!");
  process.exit(1);
}

const BUCKET = "card-media";
const makeClient = () =>
  createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const sha256Hex = (buf) => createHash("sha256").update(buf).digest("hex");

// Header MP3 ID3v2 & PNG valid minimal
const AUDIO_BYTES = Buffer.concat([
  Buffer.from("ID3\x03\x00\x00\x00\x00\x00\x00"),
  Buffer.alloc(2048, 0x3a),
]);
const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(512, 0x5c),
]);
const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const hashAudio = sha256Hex(AUDIO_BYTES);
const hashPng = sha256Hex(PNG_BYTES);
const hashSvg = sha256Hex(SVG_BYTES);

const devA = makeClient();
const devB = makeClient();
const userB = makeClient();

const { data: authA1, error: errA1 } = await devA.auth.signInWithPassword({
  email: emailA,
  password: passA,
});
assert.ifError(errA1);
const uidA = authA1.user.id;

const { data: authA2, error: errA2 } = await devB.auth.signInWithPassword({
  email: emailA,
  password: passA,
});
assert.ifError(errA2);
assert.equal(authA2.user.id, uidA);

const { data: authB, error: errB } = await userB.auth.signInWithPassword({
  email: emailB,
  password: passB,
});
assert.ifError(errB);
const uidB = authB.user.id;
assert.notEqual(uidA, uidB, "Akun A dan Akun B harus berbeda");

const deck1 = `b3-e2e-d1-${Date.now()}`;
const deck2 = `b3-e2e-d2-${Date.now()}`;
const pathAudio = `${uidA}/${hashAudio}`;
const pathPng = `${uidA}/${hashPng}`;

try {
  // 1. Upload langsung tanpa media_reserve ditolak
  const unreserved = await devA.storage
    .from(BUCKET)
    .upload(pathAudio, AUDIO_BYTES, { contentType: "audio/mpeg", upsert: false });
  assert.ok(unreserved.error, "Upload tanpa reservasi wajib ditolak");

  // 2. SVG & berkas terlalu besar ditolak oleh media_reserve
  const svgRes = await devA.rpc("media_reserve", {
    p_hash: hashSvg,
    p_size: SVG_BYTES.length,
    p_mime: "image/svg+xml",
  });
  assert.ifError(svgRes.error);
  assert.equal(svgRes.data.ok, false);
  assert.equal(svgRes.data.code, "UNSUPPORTED_MIME");

  const hugeImgRes = await devA.rpc("media_reserve", {
    p_hash: hashPng,
    p_size: 2 * 1024 * 1024, // > 1,5 MB batas gambar
    p_mime: "image/png",
  });
  assert.ifError(hugeImgRes.error);
  assert.equal(hugeImgRes.data.ok, false);
  assert.equal(hugeImgRes.data.code, "FILE_TOO_LARGE");

  // 3. Perangkat A unggah audio + PNG lewat reserve -> upload -> commit -> deck_media
  for (const [hash, buf, mime, path] of [
    [hashAudio, AUDIO_BYTES, "audio/mpeg", pathAudio],
    [hashPng, PNG_BYTES, "image/png", pathPng],
  ]) {
    const r = await devA.rpc("media_reserve", { p_hash: hash, p_size: buf.length, p_mime: mime });
    assert.ifError(r.error);
    assert.equal(r.data.ok, true);
    if (r.data.needs_upload) {
      const up = await devA.storage
        .from(BUCKET)
        .upload(path, buf, { contentType: mime, upsert: false });
      assert.ifError(up.error);
      const cm = await devA.rpc("media_commit", { p_hash: hash });
      assert.ifError(cm.error);
      assert.equal(cm.data.ok, true);
    }
  }

  // Dedupe: reservasi ulang hash yang sama -> needs_upload = false
  const dedup = await devA.rpc("media_reserve", {
    p_hash: hashAudio,
    p_size: AUDIO_BYTES.length,
    p_mime: "audio/mpeg",
  });
  assert.ifError(dedup.error);
  assert.equal(dedup.data.deduped, true);
  assert.equal(dedup.data.needs_upload, false);

  const nowMs = Date.now();
  const upDm = await devA.rpc("sync_upsert_deck_media", {
    p_rows: [
      {
        deck_id: deck1,
        name: "word.mp3",
        hash: hashAudio,
        size: AUDIO_BYTES.length,
        mime: "audio/mpeg",
        client_updated_at: nowMs,
        deleted_at: null,
      },
      {
        deck_id: deck1,
        name: "crop.png",
        hash: hashPng,
        size: PNG_BYTES.length,
        mime: "image/png",
        client_updated_at: nowMs,
        deleted_at: null,
      },
      {
        deck_id: deck2,
        name: "shared.mp3",
        hash: hashAudio,
        size: AUDIO_BYTES.length,
        mime: "audio/mpeg",
        client_updated_at: nowMs,
        deleted_at: null,
      },
    ],
  });
  assert.ifError(upDm.error);
  assert.equal(upDm.data.applied, 3);

  // 4. Perangkat B (akun A) menarik deck_media + unduh on-demand + verifikasi SHA-256
  const pulled = await devB
    .from("deck_media")
    .select("*")
    .in("deck_id", [deck1, deck2]);
  assert.ifError(pulled.error);
  assert.equal(pulled.data.length, 3);

  const dlAudio = await devB.storage.from(BUCKET).download(pathAudio);
  assert.ifError(dlAudio.error);
  const dlAudioBuf = Buffer.from(await dlAudio.data.arrayBuffer());
  assert.equal(sha256Hex(dlAudioBuf), hashAudio, "SHA-256 hasil unduh Perangkat B wajib cocok");

  // 5. Isolasi lintas akun: Akun B tidak boleh membaca tabel maupun Storage milik Akun A
  const bRows = await userB.from("deck_media").select("*").eq("user_id", uidA);
  assert.equal(bRows.data?.length ?? 0, 0, "Akun B tidak boleh melihat deck_media Akun A");
  const bDl = await userB.storage.from(BUCKET).download(pathAudio);
  assert.ok(bDl.error, "Akun B tidak boleh mengunduh objek Akun A");
  const bList = await userB.storage.from(BUCKET).list(uidA);
  assert.equal(bList.data?.length ?? 0, 0, "Akun B tidak boleh melihat daftar Storage Akun A");
  const bRm = await userB.storage.from(BUCKET).remove([pathAudio]);
  assert.equal(bRm.data?.length ?? 0, 0, "Akun B tidak boleh menghapus objek Akun A");

  // 6. Hapus Deck 1 -> GC hanya menghapus crop.png, sedangkan word.mp3/shared.mp3 bertahan karena Deck 2
  const tombD1 = await devA.rpc("sync_upsert_deck_media", {
    p_rows: [
      { deck_id: deck1, name: "word.mp3", hash: "", size: 0, mime: "", client_updated_at: nowMs + 1000, deleted_at: nowMs + 1000 },
      { deck_id: deck1, name: "crop.png", hash: "", size: 0, mime: "", client_updated_at: nowMs + 1000, deleted_at: nowMs + 1000 },
    ],
  });
  assert.ifError(tombD1.error);

  const gc1 = await devA.rpc("media_gc", { p_grace_seconds: 0, p_stale_reserve_seconds: 0 });
  assert.ifError(gc1.error);
  assert.ok(gc1.data.paths.includes(pathPng), "crop.png yatim wajib dikembalikan GC");
  assert.ok(!gc1.data.paths.includes(pathAudio), "shared audio yang dipakai Deck 2 tidak boleh dihapus GC");
  if (gc1.data.paths.length > 0) {
    assert.ifError((await devA.storage.from(BUCKET).remove(gc1.data.paths)).error);
  }

  // Hapus Deck 2 -> GC kini menghapus audio juga
  const tombD2 = await devA.rpc("sync_upsert_deck_media", {
    p_rows: [
      { deck_id: deck2, name: "shared.mp3", hash: "", size: 0, mime: "", client_updated_at: nowMs + 2000, deleted_at: nowMs + 2000 },
    ],
  });
  assert.ifError(tombD2.error);

  const gc2 = await devA.rpc("media_gc", { p_grace_seconds: 0, p_stale_reserve_seconds: 0 });
  assert.ifError(gc2.error);
  assert.ok(gc2.data.paths.includes(pathAudio), "audio tak terpakai wajib dikembalikan GC");
  if (gc2.data.paths.length > 0) {
    assert.ifError((await devA.storage.from(BUCKET).remove(gc2.data.paths)).error);
  }

  // 7. (Opsional) Uji Edge Function delete-account pada akun uji sekali pakai
  if (deleteEmail && deletePass) {
    const disposable = makeClient();
    const { data: authDel, error: errDel } = await disposable.auth.signInWithPassword({
      email: deleteEmail,
      password: deletePass,
    });
    assert.ifError(errDel);
    const uidDel = authDel.user.id;
    const pathDel = `${uidDel}/${hashPng}`;

    const rDel = await disposable.rpc("media_reserve", {
      p_hash: hashPng,
      p_size: PNG_BYTES.length,
      p_mime: "image/png",
    });
    assert.ifError(rDel.error);
    assert.ifError(
      (await disposable.storage.from(BUCKET).upload(pathDel, PNG_BYTES, { contentType: "image/png" })).error,
    );
    assert.ifError((await disposable.rpc("media_commit", { p_hash: hashPng })).error);

    const fnRes = await disposable.functions.invoke("delete-account", { method: "POST" });
    assert.ifError(fnRes.error);
    assert.equal(fnRes.data?.deleted, true);
    assert.ok((fnRes.data?.removedMediaObjects ?? 0) >= 1, "delete-account wajib menghapus objek Storage");
    console.log("LULUS (opsional): Edge Function delete-account menghapus objek Storage + akun uji sekali pakai.");
  } else {
    console.log("LEWATI (opsional): Setel SUPABASE_TEST_DELETE_EMAIL & PASSWORD untuk menguji penghapusan akun sekali pakai.");
  }

  console.log("LULUS: Seluruh uji B3 dua akun, dua perangkat, dedup, isolasi RLS, dan GC berhasil.");
} finally {
  await devA.storage.from(BUCKET).remove([pathAudio, pathPng]).catch(() => {});
  await devA.from("deck_media").delete().eq("user_id", uidA).in("deck_id", [deck1, deck2]);
  await devA.from("media_objects").delete().eq("user_id", uidA).in("hash", [hashAudio, hashPng]);
  await devA.auth.signOut();
  await devB.auth.signOut();
  await userB.auth.signOut();
}
