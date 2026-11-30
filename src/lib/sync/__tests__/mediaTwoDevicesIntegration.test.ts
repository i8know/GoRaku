import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import type { User } from "@supabase/supabase-js";
import { deleteDeckData, getMedia, putCards, putMedia } from "../../deckDb";
import { CURRENT_CONSENT_VERSION } from "../../supabase";
import { useAppStore } from "../../../store/useAppStore";
import { useAuthStore } from "../../../store/useAuthStore";
import { useMediaSyncStore } from "../../../store/useMediaSyncStore";
import {
  downloadDeckMedia,
  enqueueAllLocalMediaForUpload,
  ensureMediaAvailable,
  processMediaUploadQueue,
  resetInFlightDownloadsForTest,
  runMediaGc,
} from "../mediaSync";
import { MockSyncServer } from "./mockSyncServer";
import { MultiDeviceHarness } from "./twoDeviceHarness";

function makeFakeUser(id: string): User {
  return {
    id,
    aud: "authenticated",
    role: "authenticated",
    email: "b3-test@goraku.id",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Yuki" },
    identities: [{ id: `${id}-id`, user_id: id, provider: "email" }],
    created_at: "2026-11-30T00:00:00.000Z",
    updated_at: "2026-11-30T00:00:00.000Z",
  } as unknown as User;
}

function makeSyntheticMp3(sizeBytes: number, seed: number): Blob {
  const buf = new Uint8Array(sizeBytes);
  // Header ID3v2 valid
  buf[0] = 0x49;
  buf[1] = 0x44;
  buf[2] = 0x33;
  buf[3] = 0x03;
  buf[10] = seed & 0xff;
  buf[11] = (seed >> 8) & 0xff;
  for (let i = 16; i < sizeBytes; i += 257) {
    buf[i] = (seed + i) & 0xff;
  }
  return new Blob([buf], { type: "audio/mpeg" });
}

function makeSyntheticPng(sizeBytes: number, seed: number): Blob {
  const buf = new Uint8Array(sizeBytes);
  // Signature PNG 8-byte valid
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf[12] = seed & 0xff;
  buf[13] = (seed >> 8) & 0xff;
  return new Blob([buf], { type: "image/png" });
}

describe("Task 7 — Uji Integrasi Dua Perangkat, Benchmark Telemetri B3, GC Lintas Deck & Guard Opt-In", () => {
  let harness: MultiDeviceHarness | null = null;
  const origNavigatorOnLine = Object.getOwnPropertyDescriptor(navigator, "onLine");

  afterEach(async () => {
    if (origNavigatorOnLine) {
      Object.defineProperty(navigator, "onLine", origNavigatorOnLine);
    } else {
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    }
    resetInFlightDownloadsForTest();
    useMediaSyncStore.getState().resetMediaSyncState();
    useAuthStore.getState().resetForTest();
    if (harness) {
      await harness.cleanup();
      harness = null;
    }
  });

  function wireAuthForUser(server: MockSyncServer, userId: string) {
    const client = server.createClientForUser(userId);
    useAuthStore.setState({
      isConfigured: true,
      status: "signedIn",
      user: makeFakeUser(userId),
      profile: {
        user_id: userId,
        display_name: "Yuki",
        jlpt_level: "N3",
        consented_at: "2026-11-30T00:00:00.000Z",
        consent_version: CURRENT_CONSENT_VERSION,
      },
      profileLoadState: "loaded",
      _client: client,
    });
    return client;
  }

  it("1) Sinkronisasi 2 perangkat (dedup, tolak SVG/spoof, unduh on-demand, cache offline, unduh 1 deck + telemetri)", async () => {
    const server = new MockSyncServer();
    const USER_ID = "u-b3t7-two-dev";
    harness = new MultiDeviceHarness(server, USER_ID);
    const devA = harness.createDevice("A");
    const devB = harness.createDevice("B");

    const AUDIO_COUNT = 20;
    const IMAGE_COUNT = 10;
    const SHARED_AUDIO_CARDS = 5;
    const AUDIO_SIZE = 16 * 1024; // 16 KB
    const IMAGE_SIZE = 4 * 1024; // 4 KB

    // --- PERANGKAT A: aktifkan media sync, impor deck dengan audio, gambar, duplikat hash, & berkas berbahaya ---
    const { deckId, uploadElapsedMs, uploadRes, totalUniqueBytes } = await harness.onDevice(
      devA,
      async () => {
        const clientA = wireAuthForUser(server, USER_ID);
        useMediaSyncStore.getState().setEnabledPreference(true, USER_ID);

        const dId = useAppStore.getState().addDeck({
          title: "Deck Telemetri B3",
          level: "N4",
          kind: "Core",
          due: 0,
          total: AUDIO_COUNT + SHARED_AUDIO_CARDS,
          kanji: "音",
          color: "indigo",
          source: "apkg",
        });

        const cards = [];
        const mediaEntries: Array<[string, Blob]> = [];

        for (let i = 0; i < AUDIO_COUNT; i++) {
          const audioName = `word-${i}.mp3`;
          const imageName = i < IMAGE_COUNT ? `img-${i}.png` : undefined;
          cards.push({
            id: `c-${i}`,
            deckId: dId,
            subdeck: "",
            word: `単語${i}`,
            reading: `たんご${i}`,
            meaning: `kata ${i}`,
            sentence: `例文${i}`,
            translation: `kalimat ${i}`,
            tags: [],
            audio: audioName,
            image: imageName,
          });
          mediaEntries.push([audioName, makeSyntheticMp3(AUDIO_SIZE, i + 1)]);
          if (imageName) {
            mediaEntries.push([imageName, makeSyntheticPng(IMAGE_SIZE, i + 100)]);
          }
        }

        // 5 kartu memakai audio dengan konten identik (dedup SHA-256 -> hanya 1 upload Storage!)
        const sharedBlob = makeSyntheticMp3(AUDIO_SIZE, 999);
        for (let j = 0; j < SHARED_AUDIO_CARDS; j++) {
          const dupName = `shared-${j}.mp3`;
          cards.push({
            id: `c-shared-${j}`,
            deckId: dId,
            subdeck: "",
            word: `共有${j}`,
            reading: `きょうゆう${j}`,
            meaning: `sama ${j}`,
            sentence: "",
            translation: "",
            tags: [],
            audio: dupName,
          });
          mediaEntries.push([dupName, sharedBlob]);
        }

        // 2 berkas berbahaya/tidak sah -> wajib ditolak oleh validasi magic bytes
        mediaEntries.push([
          "evil.svg",
          new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], {
            type: "image/svg+xml",
          }),
        ]);
        mediaEntries.push([
          "spoofed.mp3",
          new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], {
            type: "audio/mpeg",
          }),
        ]);

        await putCards(cards);
        await putMedia(dId, mediaEntries);
        await enqueueAllLocalMediaForUpload();

        const t0 = performance.now();
        const res = await processMediaUploadQueue({ client: clientA, userId: USER_ID });
        const elapsed = Math.max(0.1, performance.now() - t0);

        return {
          deckId: dId,
          uploadElapsedMs: elapsed,
          uploadRes: res,
          totalUniqueBytes: (AUDIO_COUNT + 1) * AUDIO_SIZE + IMAGE_COUNT * IMAGE_SIZE,
        };
      },
    );

    // Sinkronkan metadata decks + cards + deck_media ke server
    await harness.sync(devA, { includeDeckMedia: true });

    // Verifikasi hasil unggah A: 20 audio unik + 10 PNG + 1 shared audio = 31 upload, 4 dedup, 2 ditolak
    expect(uploadRes.ok).toBe(true);
    expect(uploadRes.uploaded).toBe(31);
    expect(uploadRes.deduped).toBe(4);
    expect(uploadRes.rejected).toBe(2);
    expect(server.countStorageObjectsForUser(USER_ID)).toBe(31);
    expect(server.storageUploadCount).toBe(31);

    // --- PERANGKAT B: login baru, sync metadata -> 0 unduhan eager Storage! ---
    const dlBeforeSyncB = server.storageDownloadCount;
    await harness.onDevice(devB, async () => {
      wireAuthForUser(server, USER_ID);
      useMediaSyncStore.getState().setEnabledPreference(true, USER_ID);
    });
    await harness.sync(devB, { includeDeckMedia: true });
    expect(server.storageDownloadCount).toBe(dlBeforeSyncB);

    // --- PERANGKAT B: Sesi review 5 kartu pertama (on-demand download + SHA-256 check + IndexedDB cache) ---
    const sessionMetrics = await harness.onDevice(devB, async () => {
      const clientB = wireAuthForUser(server, USER_ID);
      useMediaSyncStore.getState().setEnabledPreference(true, USER_ID);

      let requests = 0;
      let bytes = 0;
      for (let i = 0; i < 5; i++) {
        const aRes = await ensureMediaAvailable(deckId, `word-${i}.mp3`, {
          client: clientB,
          userId: USER_ID,
        });
        expect(aRes.status).toBe("ready");
        expect(aRes.fromNetwork).toBe(true);
        requests += 1;
        bytes += aRes.bytes ?? 0;

        const imgRes = await ensureMediaAvailable(deckId, `img-${i}.png`, {
          client: clientB,
          userId: USER_ID,
        });
        expect(imgRes.status).toBe("ready");
        expect(imgRes.fromNetwork).toBe(true);
        requests += 1;
        bytes += imgRes.bytes ?? 0;
      }

      // Offline sekarang -> 5 kartu yang sudah di-cache HARUS siap dengan 0 permintaan jaringan!
      Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
      const dlBeforeOffline = server.storageDownloadCount;
      for (let i = 0; i < 5; i++) {
        const cached = await ensureMediaAvailable(deckId, `word-${i}.mp3`, {
          client: clientB,
          userId: USER_ID,
        });
        expect(cached.status).toBe("ready");
        expect(cached.fromNetwork).toBe(false);
        expect(await getMedia(deckId, `word-${i}.mp3`)).toBeDefined();
      }
      expect(server.storageDownloadCount).toBe(dlBeforeOffline);

      // Kartu ke-6 belum ter-cache saat offline -> mengembalikan status "offline" tenang
      const uncachedOffline = await ensureMediaAvailable(deckId, "word-6.mp3", {
        client: clientB,
        userId: USER_ID,
      });
      expect(uncachedOffline.status).toBe("offline");

      // Kembali online -> jalankan "Unduh media deck ini" untuk seluruh sisa deck
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
      const deckDlSummary = await downloadDeckMedia(deckId, {
        client: clientB,
        userId: USER_ID,
      });

      return { requests, bytes, deckDlSummary };
    });

    // Sesi review 5 kartu (5 audio + 5 gambar) = 10 request, 100 KB
    expect(sessionMetrics.requests).toBe(10);
    expect(sessionMetrics.bytes).toBe(5 * AUDIO_SIZE + 5 * IMAGE_SIZE);

    // Unduh 1 deck penuh: total 35 referensi (20 audio + 10 gambar + 5 shared), 10 sudah di-cache lokal,
    // 25 diunduh/diisi, namun hanya 21 objek unik yang perlu permintaan jaringan (4 shared hemat dedup)!
    expect(sessionMetrics.deckDlSummary.total).toBe(35);
    expect(sessionMetrics.deckDlSummary.skippedLocal).toBe(10);
    expect(sessionMetrics.deckDlSummary.downloaded).toBe(25);
    expect(sessionMetrics.deckDlSummary.failed).toBe(0);
    expect(sessionMetrics.deckDlSummary.aborted).toBe(false);

    const throughputKBps = (totalUniqueBytes / 1024 / (uploadElapsedMs / 1000)).toFixed(1);
    console.log(
      `[Telemetri B3] Upload 31 objek unik (${(totalUniqueBytes / 1024).toFixed(0)} KB, +4 dedup, 2 ditolak): ` +
        `${uploadElapsedMs.toFixed(1)} ms (${throughputKBps} KB/s) | ` +
        `Sesi review 5 kartu: ${sessionMetrics.requests} req / ${(sessionMetrics.bytes / 1024).toFixed(0)} KB | ` +
        `Unduh sisa 1 deck: ${sessionMetrics.deckDlSummary.requests} req jaringan / ${(sessionMetrics.deckDlSummary.bytes / 1024).toFixed(0)} KB ` +
        `(total=${sessionMetrics.deckDlSummary.total}, lokal=${sessionMetrics.deckDlSummary.skippedLocal}, unduh=${sessionMetrics.deckDlSummary.downloaded})`,
    );
  });

  it("2) Hapus deck menyebarkan tombstone deck_media ke B dan GC ref-count menjaga hash yang masih dipakai deck lain", async () => {
    const server = new MockSyncServer();
    const USER_ID = "u-b3t7-gc";
    harness = new MultiDeviceHarness(server, USER_ID);
    const devA = harness.createDevice("A");
    const devB = harness.createDevice("B");

    const sharedAudio = makeSyntheticMp3(8192, 501);
    const deck1OnlyAudio = makeSyntheticMp3(4096, 502);

    const { deck1, deck2 } = await harness.onDevice(devA, async () => {
      const clientA = wireAuthForUser(server, USER_ID);
      useMediaSyncStore.getState().setEnabledPreference(true, USER_ID);

      const d1 = useAppStore.getState().addDeck({
        title: "Deck GC 1",
        level: "N5",
        kind: "Core",
        due: 0,
        total: 1,
        kanji: "一",
        color: "indigo",
        source: "apkg",
      });
      const d2 = useAppStore.getState().addDeck({
        title: "Deck GC 2",
        level: "N5",
        kind: "Core",
        due: 0,
        total: 1,
        kanji: "二",
        color: "sage",
        source: "apkg",
      });
      await putMedia(d1, [
        ["shared.mp3", sharedAudio],
        ["only-d1.mp3", deck1OnlyAudio],
      ]);
      await putMedia(d2, [["shared.mp3", sharedAudio]]);
      await enqueueAllLocalMediaForUpload();
      const up = await processMediaUploadQueue({ client: clientA, userId: USER_ID });
      expect(up.uploaded).toBe(2); // sharedAudio + deck1OnlyAudio
      expect(up.deduped).toBe(1); // sharedAudio di deck 2
      return { deck1: d1, deck2: d2 };
    });

    await harness.sync(devA, { includeDeckMedia: true });
    expect(server.countStorageObjectsForUser(USER_ID)).toBe(2);

    // Hapus Deck 1 di Perangkat A -> tombstone deck_media Deck 1 tersinkron -> GC hanya hapus only-d1.mp3!
    await harness.onDevice(devA, async () => {
      wireAuthForUser(server, USER_ID);
      useMediaSyncStore.getState().setEnabledPreference(true, USER_ID);
      await deleteDeckData(deck1);
      useAppStore.getState().removeDeck(deck1);
    });
    await harness.sync(devA, { includeDeckMedia: true });

    const gc1 = await harness.onDevice(devA, async () => {
      const clientA = wireAuthForUser(server, USER_ID);
      return runMediaGc({
        client: clientA,
        userId: USER_ID,
        force: true,
        graceSeconds: 0,
        staleReserveSeconds: 0,
      });
    });
    expect(gc1.ran).toBe(true);
    expect(gc1.deletedCount).toBe(1);
    expect(server.countStorageObjectsForUser(USER_ID)).toBe(1); // sharedAudio tetap aman untuk Deck 2!

    // Perangkat B sync -> Deck 2 shared.mp3 tetap bisa diunduh, Deck 1 sudah tidak tersedia
    await harness.onDevice(devB, async () => {
      wireAuthForUser(server, USER_ID);
      useMediaSyncStore.getState().setEnabledPreference(true, USER_ID);
    });
    await harness.sync(devB, { includeDeckMedia: true });

    await harness.onDevice(devB, async () => {
      const clientB = wireAuthForUser(server, USER_ID);
      useMediaSyncStore.getState().setEnabledPreference(true, USER_ID);
      const okShared = await ensureMediaAvailable(deck2, "shared.mp3", {
        client: clientB,
        userId: USER_ID,
      });
      expect(okShared.status).toBe("ready");
      const goneD1 = await ensureMediaAvailable(deck1, "only-d1.mp3", {
        client: clientB,
        userId: USER_ID,
      });
      expect(goneD1.status).toBe("missing");
    });

    // Hapus Deck 2 -> GC kini membersihkan sharedAudio juga -> 0 objek di Storage!
    await harness.onDevice(devA, async () => {
      wireAuthForUser(server, USER_ID);
      useMediaSyncStore.getState().setEnabledPreference(true, USER_ID);
      await deleteDeckData(deck2);
      useAppStore.getState().removeDeck(deck2);
    });
    await harness.sync(devA, { includeDeckMedia: true });

    const gc2 = await harness.onDevice(devA, async () => {
      const clientA = wireAuthForUser(server, USER_ID);
      return runMediaGc({
        client: clientA,
        userId: USER_ID,
        force: true,
        graceSeconds: 0,
        staleReserveSeconds: 0,
      });
    });
    expect(gc2.ran).toBe(true);
    expect(gc2.deletedCount).toBe(1);
    expect(server.countStorageObjectsForUser(USER_ID)).toBe(0);
  });

  it("3) Dengan sakelar opt-in OFF (bawaan), 0 permintaan Storage & 0 sync deck_media terjadi", async () => {
    const server = new MockSyncServer();
    const USER_ID = "u-b3t7-off";
    harness = new MultiDeviceHarness(server, USER_ID);
    const devA = harness.createDevice("A");

    await harness.onDevice(devA, async () => {
      wireAuthForUser(server, USER_ID);
      expect(useMediaSyncStore.getState().enabled).toBe(false);

      const dId = useAppStore.getState().addDeck({
        title: "Deck B2 Saja",
        level: "N5",
        kind: "Core",
        due: 0,
        total: 1,
        kanji: "静",
        color: "indigo",
        source: "apkg",
      });
      await putMedia(dId, [["quiet.mp3", makeSyntheticMp3(2048, 77)]]);
    });

    await harness.sync(devA, { includeDeckMedia: false });
    expect(server.storageUploadCount).toBe(0);
    expect(server.storageDownloadCount).toBe(0);
    expect(server.storageRemoveCount).toBe(0);
    expect(server.countStorageObjectsForUser(USER_ID)).toBe(0);
    expect(server.deckMedia.size).toBe(0);
  });
});
