/**
 * Skrip uji keamanan, kuota keras, bucket privat, RLS & GC Fase B3 terhadap proyek Supabase TES.
 * Memakai variabel lingkungan yang sama dengan `supabase/tests/rls_smoke_test.mjs`:
 *   SUPABASE_TEST_URL, SUPABASE_TEST_PUBLISHABLE_KEY,
 *   SUPABASE_TEST_USER_A_EMAIL, SUPABASE_TEST_USER_A_PASSWORD,
 *   SUPABASE_TEST_USER_B_EMAIL, SUPABASE_TEST_USER_B_PASSWORD
 *
 * Jangan pernah jalankan terhadap proyek produksi!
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

if (!url || !key || !emailA || !passA || !emailB || !passB) {
  console.error(
    "Setel SUPABASE_TEST_URL, SUPABASE_TEST_PUBLISHABLE_KEY, SUPABASE_TEST_USER_A_EMAIL/PASSWORD, dan SUPABASE_TEST_USER_B_EMAIL/PASSWORD sebelum menjalankan uji media B3.",
  );
  process.exit(1);
}

if (key.startsWith("sb_secret_")) {
  console.error("TOLAK: jangan pernah gunakan sb_secret_ key pada skrip uji klien!");
  process.exit(1);
}

const makeClient = () =>
  createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const sha256Hex = (buf) => createHash("sha256").update(buf).digest("hex");

// Header MP3 ID3 valid minimal
const SAMPLE_MP3 = Buffer.concat([Buffer.from("ID3\x03\x00\x00\x00\x00\x00\x00"), Buffer.alloc(128, 0xaa)]);
const SAMPLE_MP3_2 = Buffer.concat([Buffer.from("ID3\x03\x00\x00\x00\x00\x00\x00"), Buffer.alloc(160, 0xbb)]);
const SAMPLE_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const anon = makeClient();
const clientA = makeClient();
const clientB = makeClient();

const { data: authA, error: errA } = await clientA.auth.signInWithPassword({ email: emailA, password: passA });
assert.ifError(errA);
const uidA = authA.user.id;

const { data: authB, error: errB } = await clientB.auth.signInWithPassword({ email: emailB, password: passB });
assert.ifError(errB);
const uidB = authB.user.id;
assert.notEqual(uidA, uidB, "User A dan User B harus berbeda");

const hash1 = sha256Hex(SAMPLE_MP3);
const hash2 = sha256Hex(SAMPLE_MP3_2);
const hashSvg = sha256Hex(SAMPLE_SVG);
const pathA1 = `${uidA}/${hash1}`;
const pathA2 = `${uidA}/${hash2}`;
const deckId = `b3-rls-deck-${Date.now()}`;

try {
  // 1. Anon wajib ditolak untuk seluruh RPC & Storage
  for (const fn of ["media_quota_status", "media_gc"]) {
    const r = await anon.rpc(fn);
    assert.ok(r.error, `Anon wajib ditolak pada ${fn}`);
  }
  const anonDl = await anon.storage.from("card-media").download(pathA1);
  assert.ok(anonDl.error, "Anon tidak boleh mengunduh dari card-media");

  // 2. Upload langsung TANPA reservasi wajib ditolak oleh RLS `storage.objects`
  const noResUpload = await clientA.storage
    .from("card-media")
    .upload(pathA1, SAMPLE_MP3, { contentType: "audio/mpeg", upsert: false });
  assert.ok(noResUpload.error, "Upload tanpa media_reserve wajib ditolak");

  // 3. MIME terlarang (SVG) & file terlalu besar wajib ditolak oleh media_reserve
  const svgRes = await clientA.rpc("media_reserve", {
    p_hash: hashSvg,
    p_size: SAMPLE_SVG.length,
    p_mime: "image/svg+xml",
  });
  assert.ifError(svgRes.error);
  assert.equal(svgRes.data.ok, false);
  assert.equal(svgRes.data.code, "UNSUPPORTED_MIME");

  const hugeRes = await clientA.rpc("media_reserve", {
    p_hash: hash2,
    p_size: 4 * 1024 * 1024,
    p_mime: "audio/mpeg",
  });
  assert.ifError(hugeRes.error);
  assert.equal(hugeRes.data.ok, false);
  assert.equal(hugeRes.data.code, "FILE_TOO_LARGE");

  // 4. media_reserve idempoten (dipanggil 2x), lalu upload sukses & media_commit sukses
  const r1 = await clientA.rpc("media_reserve", {
    p_hash: hash1,
    p_size: SAMPLE_MP3.length,
    p_mime: "audio/mpeg",
  });
  assert.ifError(r1.error);
  assert.equal(r1.data.ok, true);
  assert.equal(r1.data.needs_upload, true);

  const r1Again = await clientA.rpc("media_reserve", {
    p_hash: hash1,
    p_size: SAMPLE_MP3.length,
    p_mime: "audio/mpeg",
  });
  assert.ifError(r1Again.error);
  assert.equal(r1Again.data.ok, true);

  // User A mencoba upload ke folder User B -> wajib ditolak
  const wrongOwnerUpload = await clientA.storage
    .from("card-media")
    .upload(`${uidB}/${hash1}`, SAMPLE_MP3, { contentType: "audio/mpeg" });
  assert.ok(wrongOwnerUpload.error, "Upload ke prefix user lain wajib ditolak");

  // Upload sah ke path milik A
  const okUp = await clientA.storage
    .from("card-media")
    .upload(pathA1, SAMPLE_MP3, { contentType: "audio/mpeg", upsert: false });
  assert.ifError(okUp.error);

  const commitRes = await clientA.rpc("media_commit", { p_hash: hash1 });
  assert.ifError(commitRes.error);
  assert.equal(commitRes.data.ok, true);
  assert.equal(commitRes.data.status, "stored");

  // Dedupe: media_reserve ulang setelah stored -> needs_upload = false
  const dedupRes = await clientA.rpc("media_reserve", {
    p_hash: hash1,
    p_size: SAMPLE_MP3.length,
    p_mime: "audio/mpeg",
  });
  assert.ifError(dedupRes.error);
  assert.equal(dedupRes.data.deduped, true);
  assert.equal(dedupRes.data.needs_upload, false);

  // 5. User B tidak boleh baca, list, timpa, atau hapus objek User A
  const bDownload = await clientB.storage.from("card-media").download(pathA1);
  assert.ok(bDownload.error, "User B tidak boleh mengunduh objek User A");

  const bList = await clientB.storage.from("card-media").list(uidA);
  assert.equal(bList.data?.length ?? 0, 0, "User B tidak boleh melihat daftar objek User A");

  const bOverwrite = await clientB.storage
    .from("card-media")
    .upload(pathA1, SAMPLE_MP3_2, { contentType: "audio/mpeg", upsert: true });
  assert.ok(bOverwrite.error, "User B tidak boleh menimpa objek User A");

  const bDelete = await clientB.storage.from("card-media").remove([pathA1]);
  // Storage remove mengembalikan array kosong ketika RLS menyembunyikan objek
  assert.equal(bDelete.data?.length ?? 0, 0, "User B tidak boleh menghapus objek User A");

  // Pastikan objek A masih bisa diunduh oleh A
  const aDownload = await clientA.storage.from("card-media").download(pathA1);
  assert.ifError(aDownload.error);
  assert.equal((await aDownload.data.arrayBuffer()).byteLength, SAMPLE_MP3.length);

  // 6. Reference-counting GC: saat deck_media aktif mereferensikan hash1, media_gc(0, 0) TIDAK menghapus hash1
  const nowMs = Date.now();
  const dmUp = await clientA.rpc("sync_upsert_deck_media", {
    p_rows: [
      {
        deck_id: deckId,
        name: "sample.mp3",
        hash: hash1,
        size: SAMPLE_MP3.length,
        mime: "audio/mpeg",
        client_updated_at: nowMs,
        deleted_at: null,
      },
    ],
  });
  assert.ifError(dmUp.error);
  assert.equal(dmUp.data.applied, 1);

  const gcReferenced = await clientA.rpc("media_gc", { p_grace_seconds: 0, p_stale_reserve_seconds: 0 });
  assert.ifError(gcReferenced.error);
  assert.ok(!gcReferenced.data.paths.includes(pathA1), "GC tidak boleh menghapus objek yang masih direferensikan");

  // Tombstone deck_media -> GC kini menghapus baris media_objects & mengembalikan pathA1
  const dmDel = await clientA.rpc("sync_upsert_deck_media", {
    p_rows: [
      {
        deck_id: deckId,
        name: "sample.mp3",
        hash: "",
        size: 0,
        mime: "",
        client_updated_at: nowMs + 1000,
        deleted_at: nowMs + 1000,
      },
    ],
  });
  assert.ifError(dmDel.error);
  assert.equal(dmDel.data.applied, 1);

  const gcUnref = await clientA.rpc("media_gc", { p_grace_seconds: 0, p_stale_reserve_seconds: 0 });
  assert.ifError(gcUnref.error);
  assert.ok(gcUnref.data.paths.includes(pathA1), "GC harus mengembalikan objek tanpa referensi");

  const rmRes = await clientA.storage.from("card-media").remove(gcUnref.data.paths);
  assert.ifError(rmRes.error);

  console.log("LULUS: Seluruh uji bucket privat, RLS, reservasi kuota, isolasi lintas akun, dan GC B3 berhasil.");
} finally {
  await clientA.storage.from("card-media").remove([pathA1, pathA2]).catch(() => {});
  await clientA.from("deck_media").delete().eq("user_id", uidA).eq("deck_id", deckId);
  await clientA.from("media_objects").delete().eq("user_id", uidA).in("hash", [hash1, hash2]);
  await clientA.auth.signOut();
  await clientB.auth.signOut();
}
