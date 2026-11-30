import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { addCards, moveCardsBetweenDecks, removeCards } from "../../deckCards";
import {
  deckDexie,
  deleteDeckData,
  getAllMediaTransferQueueRows,
  getDeckMediaEntry,
  getMedia,
  putMedia,
} from "../../deckDb";
import { useAppStore } from "../../../store/useAppStore";
import { useMediaSyncStore } from "../../../store/useMediaSyncStore";
import {
  computeResizedDimensions,
  computeSha256Hex,
  sniffMediaMime,
} from "../mediaValidation";
import {
  downloadDeckMedia,
  enqueueAllLocalMediaForUpload,
  ensureMediaAvailable,
  processMediaUploadQueue,
  resetInFlightDownloadsForTest,
  retryMediaUploadQueue,
  runMediaGc,
} from "../mediaSync";
import { MockSyncServer } from "./mockSyncServer";
import { MultiDeviceHarness } from "./twoDeviceHarness";

const MP3_BYTES = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xaa, 0xbb, 0xcc, 0xdd]);
const MP3_BYTES_2 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55]);
const OGG_BYTES = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const POLYGLOT_BYTES = new Uint8Array([
  ...JPEG_BYTES,
  ...new TextEncoder().encode("<script>alert('xss')</script>"),
]);

describe("Task 3 — Mesin Sinkronisasi Media Kartu (Validasi Magic Bytes, Kuota, On-Demand, GC & Pindah Kartu)", () => {
  let harness: MultiDeviceHarness | null = null;

  afterEach(async () => {
    resetInFlightDownloadsForTest();
    useMediaSyncStore.getState().resetMediaSyncState();
    if (harness) {
      await harness.cleanup();
      harness = null;
    }
  });

  it("1) Magic-byte sniffing menolak PNG dinamai .mp3, SVG, polyglot, dan menerima audio/gambar raster sah; batas resize presisi", () => {
    expect(sniffMediaMime(MP3_BYTES, "voice.mp3")).toEqual({ ok: true, mime: "audio/mpeg" });
    expect(sniffMediaMime(OGG_BYTES, "nhk.oga")).toEqual({ ok: true, mime: "audio/ogg" });
    expect(sniffMediaMime(PNG_BYTES, "bubble.png")).toEqual({ ok: true, mime: "image/png" });
    expect(sniffMediaMime(JPEG_BYTES, "frame.jpg")).toEqual({ ok: true, mime: "image/jpeg" });

    // PNG diganti nama menjadi .mp3 -> ditolak!
    const spoofed = sniffMediaMime(PNG_BYTES, "fake.mp3");
    expect(spoofed.ok).toBe(false);
    expect(spoofed.reason).toContain("image/png");

    // SVG & XML -> ditolak!
    expect(sniffMediaMime(SVG_BYTES, "icon.svg").ok).toBe(false);
    expect(sniffMediaMime(SVG_BYTES, "disguised.png").ok).toBe(false);

    // Polyglot JPEG + <script> -> ditolak!
    expect(sniffMediaMime(POLYGLOT_BYTES, "poly.jpg").ok).toBe(false);

    // Resize bounds: <= 1024 dipertahankan, > 1024 diskalakan proporsional
    expect(computeResizedDimensions(800, 600, 1024)).toEqual({ width: 800, height: 600, resized: false });
    expect(computeResizedDimensions(2048, 1024, 1024)).toEqual({ width: 1024, height: 512, resized: true });
    expect(computeResizedDimensions(900, 1800, 1024)).toEqual({ width: 512, height: 1024, resized: true });
  });

  it("2) Default nonaktif (off): 0 antrean & 0 request Storage/deck_media saat switch mati; upgrade Dexie v4->v5 aman", async () => {
    // Uji upgrade Dexie v4 -> v5 tidak menghapus kartu/media yang sudah ada
    const upgradeDbName = `goraku-upgrade-v4v5-${Date.now()}`;
    const v4 = new Dexie(upgradeDbName);
    v4.version(4).stores({
      cards: "",
      media: "",
      reviewLogs: "++id, deckId, cardId, reviewedAt, [deckId+cardId]",
      kv: "key",
      syncOutbox: "++id, [entity+key], entity, status, clientTs",
      syncMeta: "key",
    });
    await v4.open();
    await v4.table("kv").put({ key: "keep", value: "ok", updatedAt: 1 });
    v4.close();

    const { DeckDatabase } = await import("../../deckDb");
    const v5 = new DeckDatabase(upgradeDbName);
    await v5.open();
    expect((await v5.kv.get("keep"))?.value).toBe("ok");
    expect(await v5.deckMediaMap.count()).toBe(0);
    expect(await v5.mediaTransferQueue.count()).toBe(0);
    v5.close();
    await Dexie.delete(upgradeDbName);

    // Default off -> 0 transfer Storage
    const server = new MockSyncServer();
    harness = new MultiDeviceHarness(server, "u-b3-off");
    const devA = harness.createDevice("A");

    await harness.onDevice(devA, async () => {
      expect(useMediaSyncStore.getState().enabled).toBe(false);
      await putMedia("deck-off", [["a.mp3", new Blob([MP3_BYTES], { type: "audio/mpeg" })]]);
      expect(await getAllMediaTransferQueueRows()).toHaveLength(0);
    });

    const syncRes = await harness.sync(devA, { includeDeckMedia: false });
    expect(syncRes.ok).toBe(true);
    expect(server.storageUploadCount).toBe(0);
    expect(server.storageDownloadCount).toBe(0);
    expect(server.mediaObjects.size).toBe(0);
  });

  it("3) Upload dedup, kuota keras (berhenti rapi over_quota + resume pasca reload/GC), unduh on-demand, verifikasi SHA-256 tamper, dedup in-flight & offline cache", async () => {
    const server = new MockSyncServer();
    // Batasi kuota server sangat kecil untuk menguji penolakan kuota secara deterministik
    server.mediaQuotaBytes = MP3_BYTES.byteLength + OGG_BYTES.byteLength + 2; // muat MP3_BYTES + OGG_BYTES, TIDAK muat MP3_BYTES_2
    harness = new MultiDeviceHarness(server, "u-b3-flow");
    const devA = harness.createDevice("A");
    const devB = harness.createDevice("B");
    const clientA = server.createClientForUser("u-b3-flow");
    const clientB = server.createClientForUser("u-b3-flow");

    const deckId = await harness.onDevice(devA, async () => {
      useMediaSyncStore.getState().setEnabledPreference(true, "u-b3-flow");
      const id = useAppStore.getState().addDeck({
        title: "Deck Media Uji",
        level: "N4 • Core",
        kind: "Core",
        due: 0,
        total: 0,
        kanji: "音",
        color: "indigo",
      });
      await addCards(id, [
        { word: "音", reading: "おと", meaning: "suara", sentence: "", translation: "", tags: [] },
      ]);
      // Dua berkas identik (dedupe!), 1 ogg, 1 berkas ketiga yang menabrak kuota
      await putMedia(id, [
        ["a1.mp3", new Blob([MP3_BYTES], { type: "audio/mpeg" })],
        ["a1-dup.mp3", new Blob([MP3_BYTES], { type: "audio/mpeg" })],
        ["b.oga", new Blob([OGG_BYTES], { type: "audio/ogg" })],
        ["c-over.mp3", new Blob([MP3_BYTES_2], { type: "audio/mpeg" })],
      ]);
      return id;
    });

    // Jalankan antrean unggah di A
    const upRes = await harness.onDevice(devA, () =>
      processMediaUploadQueue({ client: clientA, userId: "u-b3-flow" }),
    );
    expect(upRes.uploaded).toBe(2); // MP3_BYTES + OGG_BYTES saja (a1-dup dideduplikasi!)
    expect(upRes.deduped).toBe(1);
    expect(upRes.overQuota).toBe(1);
    expect(server.storageUploadCount).toBe(2);

    // Reload perangkat A -> item `over_quota` tetap tersimpan di IndexedDB (tidak hilang diam-diam!)
    await harness.reload(devA);
    await harness.onDevice(devA, async () => {
      const q = await getAllMediaTransferQueueRows();
      expect(q.some((r) => r.name === "c-over.mp3" && r.status === "over_quota")).toBe(true);
    });

    // Sinkronkan metadata deck_media A -> server -> B
    expect((await harness.sync(devA, { includeDeckMedia: true })).ok).toBe(true);
    expect((await harness.sync(devB, { includeDeckMedia: true })).ok).toBe(true);

    // Perangkat B: belum punya blob lokal -> unduh on-demand + dedup 3 panggilan paralel -> tepat 1 request Storage!
    const dlSummary = await harness.onDevice(devB, async () => {
      useMediaSyncStore.getState().setEnabledPreference(true, "u-b3-flow");
      expect(await getMedia(deckId, "a1.mp3")).toBeUndefined();
      const [r1, r2, r3] = await Promise.all([
        ensureMediaAvailable(deckId, "a1.mp3", { client: clientB, userId: "u-b3-flow" }),
        ensureMediaAvailable(deckId, "a1.mp3", { client: clientB, userId: "u-b3-flow" }),
        ensureMediaAvailable(deckId, "a1-dup.mp3", { client: clientB, userId: "u-b3-flow" }),
      ]);
      expect(r1.status).toBe("ready");
      expect(r2.status).toBe("ready");
      expect(r3.status).toBe("ready");
      // Setelah ter-cache lokal, panggilan berikutnya offline/allowNetwork=false tetap "ready" (0 request!)
      const cached = await ensureMediaAvailable(deckId, "a1.mp3", { allowNetwork: false });
      expect(cached.status).toBe("ready");
      expect(cached.fromNetwork).toBe(false);
      return server.storageDownloadCount;
    });
    expect(dlSummary).toBe(1);

    // Uji deteksi tamper SHA-256 pada unduhan b.oga di B: rusak bytes di server -> unduhan DITOLAK & tidak di-cache!
    const oggHash = await computeSha256Hex(OGG_BYTES);
    server.storageObjects.set(`u-b3-flow/${oggHash}`, {
      bytes: new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0xff, 0xff]),
      mime: "audio/ogg",
    });
    await harness.onDevice(devB, async () => {
      const tampered = await ensureMediaAvailable(deckId, "b.oga", {
        client: clientB,
        userId: "u-b3-flow",
      });
      expect(tampered.status).toBe("failed");
      expect(tampered.error).toContain("SHA-256");
      expect(await getMedia(deckId, "b.oga")).toBeUndefined();
    });

    // Pulihkan bytes b.oga, naikkan kuota di server -> retry c-over.mp3 di A sukses!
    server.storageObjects.set(`u-b3-flow/${oggHash}`, { bytes: OGG_BYTES, mime: "audio/ogg" });
    server.mediaQuotaBytes = 50 * 1024 * 1024;
    await harness.onDevice(devA, async () => {
      useMediaSyncStore.getState().setEnabledPreference(true, "u-b3-flow");
      await retryMediaUploadQueue();
      const res2 = await processMediaUploadQueue({ client: clientA, userId: "u-b3-flow" });
      expect(res2.uploaded).toBe(1);
    });
  });

  it("4) Pindah kartu mere-key deck_media tanpa unggah ulang, hapus kartu/deck + GC ref-counting aman, dan downloadDeckMedia bekerja", async () => {
    const server = new MockSyncServer();
    harness = new MultiDeviceHarness(server, "u-b3-gc");
    const devA = harness.createDevice("A");
    const devB = harness.createDevice("B");
    const clientA = server.createClientForUser("u-b3-gc");
    const clientB = server.createClientForUser("u-b3-gc");

    const { deck1, deck2, cardId1 } = await harness.onDevice(devA, async () => {
      useMediaSyncStore.getState().setEnabledPreference(true, "u-b3-gc");
      const d1 = useAppStore.getState().addDeck({
        title: "Deck Sumber",
        level: "N5 • Core",
        kind: "Core",
        due: 0,
        total: 0,
        kanji: "元",
        color: "slate",
      });
      const d2 = useAppStore.getState().addDeck({
        title: "Deck Tujuan",
        level: "N5 • Core",
        kind: "Core",
        due: 0,
        total: 0,
        kanji: "先",
        color: "indigo",
      });
      const [c1] = await addCards(d1, [
        { word: "移動", reading: "いどう", meaning: "pindah", sentence: "", translation: "", tags: [] },
      ]);
      // Kaitkan audio pada c1
      await deckDexie.open();
      await import("../../deckDb").then((m) => m.putCards([{ ...c1, audio: "shared.mp3" }]));
      await putMedia(d1, [["shared.mp3", new Blob([MP3_BYTES], { type: "audio/mpeg" })]]);
      await enqueueAllLocalMediaForUpload();
      return { deck1: d1, deck2: d2, cardId1: c1.id };
    });

    await harness.onDevice(devA, () => processMediaUploadQueue({ client: clientA, userId: "u-b3-gc" }));
    expect((await harness.sync(devA, { includeDeckMedia: true })).ok).toBe(true);
    const uploadsBeforeMove = server.storageUploadCount;

    // Pindahkan c1 dari deck1 ke deck2 -> deck_media berpindah kunci TANPA unggah ulang!
    await harness.onDevice(devA, async () => {
      await moveCardsBetweenDecks(deck1, deck2, [cardId1]);
    });
    expect((await harness.sync(devA, { includeDeckMedia: true })).ok).toBe(true);
    expect(server.storageUploadCount).toBe(uploadsBeforeMove);

    // GC sekarang TIDAK boleh menghapus objek karena masih direferensikan di deck2!
    const gcKeep = await harness.onDevice(devA, () =>
      runMediaGc({ client: clientA, userId: "u-b3-gc", force: true, graceSeconds: 0 }),
    );
    expect(gcKeep.deletedCount).toBe(0);
    expect(server.storageObjects.size).toBe(1);

    // Perangkat B sinkron & jalankan "Unduh media deck ini" pada deck2 -> unduh sukses
    expect((await harness.sync(devB, { includeDeckMedia: true })).ok).toBe(true);
    await harness.onDevice(devB, async () => {
      useMediaSyncStore.getState().setEnabledPreference(true, "u-b3-gc");
      expect(await getDeckMediaEntry(deck1, "shared.mp3")).toBeUndefined();
      expect(await getDeckMediaEntry(deck2, "shared.mp3")).toBeDefined();
      const bulk = await downloadDeckMedia(deck2, { client: clientB, userId: "u-b3-gc" });
      expect(bulk.downloaded).toBe(1);
      expect(bulk.requests).toBe(1);
      expect(await getMedia(deck2, "shared.mp3")).toBeDefined();
    });

    // Hapus kartu di deck2 (dan deck2) di A -> tombstone deck_media -> GC kini menghapus objek fisik di Storage!
    await harness.onDevice(devA, async () => {
      await removeCards(deck2, [cardId1]);
      useAppStore.getState().removeDeck(deck2);
      await deleteDeckData(deck2);
    });
    expect((await harness.sync(devA, { includeDeckMedia: true })).ok).toBe(true);
    const gcFree = await harness.onDevice(devA, () =>
      runMediaGc({ client: clientA, userId: "u-b3-gc", force: true, graceSeconds: 0 }),
    );
    expect(gcFree.deletedCount).toBe(1);
    expect(server.storageObjects.size).toBe(0);
    expect(server.storageRemoveCount).toBe(1);
  });
});
