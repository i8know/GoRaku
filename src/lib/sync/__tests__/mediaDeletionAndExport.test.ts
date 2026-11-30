import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  CARD_MEDIA_BUCKET,
  purgeUserStoragePrefix,
  type StorageBucketLike,
} from "../../../../supabase/functions/delete-account/storagePurge.ts";
import { buildUserAccountExportJson, deleteCurrentUserAccount } from "../../accountData";
import { flushReviewLogs, flushSyncOutboxWrites, putCards, putMedia } from "../../deckDb";
import { CURRENT_CONSENT_VERSION } from "../../supabase";
import { resetScopeCoordinatorForTest, switchUserStorageScope } from "../../userScopeCoordinator";
import {
  clearScopedLocalDataForUser,
  getScopedKey,
  MEDIA_SYNC_ENABLED_KEY_PREFIX,
  resetUserStorageScopeForTest,
} from "../../userStorageScope";
import { useAppStore } from "../../../store/useAppStore";
import { useAuthStore } from "../../../store/useAuthStore";
import { useMediaSyncStore } from "../../../store/useMediaSyncStore";
import { useSyncStore } from "../../../store/useSyncStore";
import { runSyncCycle } from "../engine";
import {
  enqueueAllLocalMediaForUpload,
  processMediaUploadQueue,
  resetInFlightDownloadsForTest,
} from "../mediaSync";
import { stopSyncController } from "../syncController";
import {
  refreshCaptureSnapshots,
  startSyncStoreCapture,
  stopSyncStoreCaptureForTest,
} from "../storeCapture";
import { MockSyncServer } from "./mockSyncServer";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => {
      map.delete(k);
    },
    setItem: (k, v) => {
      map.set(k, String(v));
    },
  };
}

function makeFakeUser(id: string, email: string): User {
  return {
    id,
    aud: "authenticated",
    role: "authenticated",
    email,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: "Ren" },
    identities: [{ id: `${id}-id`, user_id: id, provider: "email" }],
    created_at: "2026-11-30T00:00:00.000Z",
    updated_at: "2026-11-30T00:00:00.000Z",
  } as unknown as User;
}

function makeValidMp3Blob(seed: number): Blob {
  const bytes = new Uint8Array(64);
  bytes[0] = 0x49;
  bytes[1] = 0x44;
  bytes[2] = 0x33;
  bytes[3] = 0x03;
  bytes[12] = seed & 0xff;
  bytes[13] = (seed >> 8) & 0xff;
  return new Blob([bytes], { type: "audio/mpeg" });
}

describe("Task 6 — Penghapusan Akun & Ekspor Data Mencakup Storage Media B3", () => {
  const USER_A = "u-b3t6-aaaa-1111";
  const USER_B = "u-b3t6-bbbb-2222";

  beforeEach(async () => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    stopSyncController();
    stopSyncStoreCaptureForTest();
    resetInFlightDownloadsForTest();
    resetScopeCoordinatorForTest();
    resetUserStorageScopeForTest();
    useSyncStore.getState().resetSyncState();
    useMediaSyncStore.getState().resetMediaSyncState();
    useAuthStore.getState().resetForTest();
    await clearScopedLocalDataForUser(USER_A);
    await clearScopedLocalDataForUser(USER_B);
    await switchUserStorageScope(USER_A);
    startSyncStoreCapture();
    refreshCaptureSnapshots();
  });

  afterEach(async () => {
    stopSyncController();
    stopSyncStoreCaptureForTest();
    resetInFlightDownloadsForTest();
    useSyncStore.getState().resetSyncState();
    useMediaSyncStore.getState().resetMediaSyncState();
    useAuthStore.getState().resetForTest();
    await switchUserStorageScope(null);
    await clearScopedLocalDataForUser(USER_A);
    await clearScopedLocalDataForUser(USER_B);
    vi.unstubAllGlobals();
  });

  it("1) purgeUserStoragePrefix menghapus berhalaman dengan offset 0 dan gagal aman jika list/remove galat", async () => {
    const store = new Map<string, number>([
      [`${USER_A}/h1`, 1],
      [`${USER_A}/h2`, 1],
      [`${USER_A}/h3`, 1],
      [`${USER_A}/h4`, 1],
      [`${USER_A}/h5`, 1],
      [`${USER_B}/keep`, 1],
    ]);

    const bucket: StorageBucketLike = {
      list: async (prefix = "", opts) => {
        const items = [...store.keys()]
          .filter((k) => k.startsWith(`${prefix}/`))
          .map((k) => ({ name: k.slice(prefix.length + 1) }));
        const offset = opts?.offset ?? 0;
        const limit = opts?.limit ?? 100;
        return { data: items.slice(offset, offset + limit), error: null };
      },
      remove: async (paths) => {
        for (const p of paths) store.delete(p);
        return { data: paths, error: null };
      },
    };

    const okRes = await purgeUserStoragePrefix(bucket, USER_A, { batchSize: 2 });
    expect(okRes).toEqual({ ok: true, removedCount: 5, batches: 3 });
    expect([...store.keys()]).toEqual([`${USER_B}/keep`]);

    // Jika remove gagal -> mengembalikan ok: false agar Edge Function TIDAK memanggil deleteUser
    const failingBucket: StorageBucketLike = {
      list: async () => ({ data: [{ name: "stuck-hash" }], error: null }),
      remove: async () => ({ data: null, error: { message: "S3 transient 503" } }),
    };
    const failRes = await purgeUserStoragePrefix(failingBucket, USER_A);
    expect(failRes.ok).toBe(false);
    expect(failRes.error).toContain("S3 transient 503");
  });

  it("2) Ekspor akun menyertakan mediaMapping + mediaNote (tanpa blob biner/token), dan hapus akun menghapus 0 objek Storage + 0 baris di 8 tabel + 0 data lokal tanpa menyentuh User B", async () => {
    const server = new MockSyncServer();
    const clientA = server.createClientForUser(USER_A);
    const clientB = server.createClientForUser(USER_B);

    // Tanamkan data & media milik User B yang HARUS tetap utuh
    await clientB.rpc("sync_upsert_decks", {
      p_rows: [
        {
          id: "deck-b-untouched",
          parent_id: null,
          title: "Deck Aman B",
          kanji: "守",
          category: "N5",
          meta: { kind: "Core", color: "indigo", source: "manual" },
          deleted_at: null,
          client_updated_at: Date.now(),
        },
      ],
    });
    const hashB = "b".repeat(64);
    await clientB.rpc("media_reserve", { p_hash: hashB, p_size: 64, p_mime: "audio/mpeg" });
    await clientB.storage
      .from(CARD_MEDIA_BUCKET)
      .upload(`${USER_B}/${hashB}`, makeValidMp3Blob(99), { contentType: "audio/mpeg" });
    await clientB.rpc("media_commit", { p_hash: hashB });

    // Siapkan akun User A dengan deck, kartu, dan 2 berkas media tersinkron
    const userA = makeFakeUser(USER_A, "ren@goraku.id");
    const profileA = {
      user_id: USER_A,
      display_name: "Ren",
      jlpt_level: "N3",
      consented_at: "2026-11-30T00:00:00.000Z",
      consent_version: CURRENT_CONSENT_VERSION,
    };

    const deleteCalls: string[] = [];
    let simulateStorageFailure = true;

    const fullClientA = {
      ...clientA,
      auth: {
        ...clientA.auth,
        signOut: vi.fn(async () => ({ error: null })),
      },
      functions: {
        invoke: vi.fn(async (name: string) => {
          if (name !== "delete-account") return { data: null, error: { message: "unknown" } };
          if (simulateStorageFailure) {
            return {
              data: {
                error:
                  "Gagal membersihkan berkas media akun dari penyimpanan. Akun tidak dihapus — silakan coba lagi.",
              },
              error: { message: "Edge Function returned status 500" },
            };
          }
          // Jalankan algoritma produksi persis seperti supabase/functions/delete-account/index.ts
          const purge = await purgeUserStoragePrefix(
            clientA.storage.from(CARD_MEDIA_BUCKET) as unknown as StorageBucketLike,
            USER_A,
          );
          if (!purge.ok) {
            return { data: { error: purge.error }, error: { message: "500" } };
          }
          deleteCalls.push(USER_A);
          server.deleteAllUserData(USER_A);
          return {
            data: { deleted: true, userId: USER_A, removedMediaObjects: purge.removedCount },
            error: null,
          };
        }),
      },
    } as unknown as SupabaseClient;

    useAuthStore.setState({
      isConfigured: true,
      status: "signedIn",
      user: userA,
      profile: profileA,
      profileLoadState: "loaded",
      _client: fullClientA,
    });
    useMediaSyncStore.getState().setEnabledPreference(true, USER_A);

    const deckId = useAppStore.getState().addDeck({
      title: "Deck Audio Ren",
      level: "N4",
      kind: "Core",
      due: 0,
      total: 0,
      kanji: "音",
      color: "indigo",
      source: "apkg",
    });
    await putCards([
      {
        id: "card-ame-1",
        deckId,
        subdeck: "",
        word: "雨",
        reading: "あめ",
        meaning: "hujan",
        sentence: "雨が降る。",
        translation: "Turun hujan.",
        tags: [],
        audio: "ame.mp3",
      },
    ]);
    await putMedia(deckId, [
      ["ame.mp3", makeValidMp3Blob(1)],
      ["sent.mp3", makeValidMp3Blob(2)],
    ]);
    await enqueueAllLocalMediaForUpload();
    const up = await processMediaUploadQueue();
    expect(up.uploaded).toBe(2);

    await Promise.all([flushSyncOutboxWrites(), flushReviewLogs()]);
    await runSyncCycle({
      client: fullClientA,
      userId: USER_A,
      deviceId: "dev-a",
      includeDeckMedia: true,
    });

    expect(server.countStorageObjectsForUser(USER_A)).toBe(2);
    expect(server.countAllRowsForUser(USER_A)).toBeGreaterThan(0);

    // A. Verifikasi ekspor JSON mencakup mediaMapping + mediaNote, tanpa token / biner
    const exported = await buildUserAccountExportJson(userA, profileA);
    expect(exported.mediaMapping.length).toBe(2);
    expect(exported.mediaMapping.map((m) => m.name).sort()).toEqual(["ame.mp3", "sent.mp3"]);
    expect(exported.mediaMapping[0].hash).toMatch(/^[a-f0-9]{64}$/);
    expect(exported.mediaMapping[0].mime).toBe("audio/mpeg");
    expect(exported.mediaMapping[0].size).toBe(64);
    expect(exported.mediaNote).toContain("mediaMapping");
    const serialized = JSON.stringify(exported);
    expect(serialized).not.toContain("access_token");
    expect(serialized).not.toContain("refresh_token");

    // B. Jika pembersihan Storage gagal di Edge Function -> akun TIDAK terhapus, data tetap aman
    const failDel = await deleteCurrentUserAccount({ client: fullClientA, userId: USER_A });
    expect(failDel.error).toContain("Gagal membersihkan berkas media");
    expect(deleteCalls.length).toBe(0);
    expect(server.countStorageObjectsForUser(USER_A)).toBe(2);
    expect(server.countAllRowsForUser(USER_A)).toBeGreaterThan(0);

    // C. Saat Storage purge sukses -> 0 objek Storage, 0 baris di 8 tabel, 0 data lokal User A; User B utuh!
    simulateStorageFailure = false;
    const okDel = await deleteCurrentUserAccount({ client: fullClientA, userId: USER_A });
    expect(okDel.error).toBeNull();
    expect(deleteCalls).toEqual([USER_A]);
    expect(server.countStorageObjectsForUser(USER_A)).toBe(0);
    expect(server.countAllRowsForUser(USER_A)).toBe(0);
    expect(localStorage.getItem(getScopedKey(MEDIA_SYNC_ENABLED_KEY_PREFIX, USER_A))).toBeNull();
    expect(useMediaSyncStore.getState().enabled).toBe(false);

    // User B tidak tersentuh sama sekali
    expect(server.countStorageObjectsForUser(USER_B)).toBe(1);
    expect(server.countAllRowsForUser(USER_B)).toBeGreaterThan(0);
  });
});
