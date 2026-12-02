import "fake-indexeddb/auto";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { needsConsentUpdate } from "../../../components/ConsentUpdateModal";
import SettingsPage, { PURGE_SERVER_MEDIA_CONFIRMATION_WORD } from "../../../pages/Settings";
import PrivacyPolicyPage from "../../../pages/PrivacyPolicy";
import { getMedia, putMedia } from "../../deckDb";
import { CURRENT_CONSENT_VERSION } from "../../supabase";
import { resetScopeCoordinatorForTest, switchUserStorageScope } from "../../userScopeCoordinator";
import { clearScopedLocalDataForUser, resetUserStorageScopeForTest } from "../../userStorageScope";
import { useAppStore } from "../../../store/useAppStore";
import { useAuthStore } from "../../../store/useAuthStore";
import { useMediaSyncStore } from "../../../store/useMediaSyncStore";
import { useSyncStore } from "../../../store/useSyncStore";
import {
  enqueueAllLocalMediaForUpload,
  processMediaUploadQueue,
  purgeAllServerMedia,
  resetInFlightDownloadsForTest,
} from "../mediaSync";
import { stopSyncController } from "../syncController";
import { stopSyncStoreCaptureForTest } from "../storeCapture";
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
    user_metadata: { full_name: "Sora" },
    identities: [{ id: `${id}-id`, user_id: id, provider: "email" }],
    created_at: "2026-11-30T00:00:00.000Z",
    updated_at: "2026-11-30T00:00:00.000Z",
  } as unknown as User;
}

function makeValidMp3Blob(extraByte = 1): Blob {
  // Header ID3v2 valid ("ID3" + version + flags + size + payload)
  const bytes = new Uint8Array(64);
  bytes[0] = 0x49;
  bytes[1] = 0x44;
  bytes[2] = 0x33;
  bytes[3] = 0x03;
  bytes[10] = extraByte;
  return new Blob([bytes], { type: "audio/mpeg" });
}

describe("Task 5 — Pengaturan Penyimpanan Media, Kebijakan Privasi, Persetujuan B3 & Hapus Media Server", () => {
  const USER_A = "u-b3t5-aaaa-1111";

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
    await switchUserStorageScope(USER_A);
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
    vi.unstubAllGlobals();
  });

  it("1) Gerbang persetujuan B3 memblokir unggahan media sampai persetujuan terbaru disetujui & sakelar opt-in ON", async () => {
    expect(CURRENT_CONSENT_VERSION).toBe("2026-12-02-b4");
    const server = new MockSyncServer();
    const client = server.createClientForUser(USER_A);

    const b2Profile = {
      user_id: USER_A,
      display_name: "Sora",
      jlpt_level: "N4",
      consented_at: "2026-11-27T00:00:00.000Z",
      consent_version: "2026-11-27-b2",
    };
    expect(needsConsentUpdate(b2Profile)).toBe(true);

    useAuthStore.setState({
      isConfigured: true,
      status: "signedIn",
      user: makeFakeUser(USER_A, "sora@goraku.id"),
      profile: b2Profile,
      profileLoadState: "loaded",
      _client: client,
    });

    const countUserObjects = (uid: string) =>
      [...server.storageObjects.keys()].filter((k) => k.startsWith(`${uid}/`)).length;

    const deckId = useAppStore.getState().addDeck({
      title: "Deck Media Uji",
      level: "N5",
      kind: "Core",
      due: 0,
      total: 1,
      kanji: "音",
      color: "indigo",
      source: "apkg",
    });
    await putMedia(deckId, [["sample.mp3", makeValidMp3Blob(7)]]);

    // Default opt-in mati -> 0 upload
    expect(useMediaSyncStore.getState().enabled).toBe(false);
    await enqueueAllLocalMediaForUpload();
    const blockedOff = await processMediaUploadQueue();
    expect(blockedOff.ok).toBe(false);
    expect(blockedOff.skippedReason).toBe("consent_pending");
    expect(countUserObjects(USER_A)).toBe(0);

    // Meski sakelar dinyalakan paksa, persetujuan B2 lama tetap memblokir unggahan
    useMediaSyncStore.getState().setEnabledPreference(true, USER_A);
    const blockedConsent = await processMediaUploadQueue();
    expect(blockedConsent.ok).toBe(false);
    expect(blockedConsent.skippedReason).toBe("consent_pending");
    expect(countUserObjects(USER_A)).toBe(0);

    // Setelah persetujuan B3 diterima -> unggahan berjalan
    useAuthStore.setState({
      profile: {
        ...b2Profile,
        consented_at: "2026-11-30T00:00:00.000Z",
        consent_version: CURRENT_CONSENT_VERSION,
      },
    });
    expect(needsConsentUpdate(useAuthStore.getState().profile)).toBe(false);

    const okRes = await processMediaUploadQueue();
    expect(okRes.ok).toBe(true);
    expect(okRes.uploaded).toBe(1);
    expect(countUserObjects(USER_A)).toBe(1);
  });

  it("2) Hapus media saya dari server mengosongkan server Storage + kuota 0 sambil membiarkan berkas lokal utuh", async () => {
    const server = new MockSyncServer();
    const client = server.createClientForUser(USER_A);
    const countUserObjects = (uid: string) =>
      [...server.storageObjects.keys()].filter((k) => k.startsWith(`${uid}/`)).length;

    useAuthStore.setState({
      isConfigured: true,
      status: "signedIn",
      user: makeFakeUser(USER_A, "sora@goraku.id"),
      profile: {
        user_id: USER_A,
        display_name: "Sora",
        jlpt_level: "N4",
        consented_at: "2026-11-30T00:00:00.000Z",
        consent_version: CURRENT_CONSENT_VERSION,
      },
      profileLoadState: "loaded",
      _client: client,
    });
    useMediaSyncStore.getState().setEnabledPreference(true, USER_A);

    await putMedia("deck-purge", [["keep-local.mp3", makeValidMp3Blob(42)]]);
    await enqueueAllLocalMediaForUpload();
    const up = await processMediaUploadQueue();
    expect(up.uploaded).toBe(1);
    expect(countUserObjects(USER_A)).toBe(1);

    const purge = await purgeAllServerMedia();
    expect(purge.ok).toBe(true);
    expect(purge.deletedCount).toBe(1);
    expect(countUserObjects(USER_A)).toBe(0);
    expect(useMediaSyncStore.getState().usedBytes).toBe(0);
    expect(useMediaSyncStore.getState().storedCount).toBe(0);

    // Berkas lokal di IndexedDB tetap utuh!
    const localBlob = await getMedia("deck-purge", "keep-local.mp3");
    expect(localBlob).toBeDefined();
    expect(localBlob?.size).toBe(64);
  });

  it("3) Settings #penyimpanan-media & PrivacyPolicy B3 merender aksesibel, lengkap, dan maks 1 aksi utama (--shu)", () => {
    const authInit = useAuthStore.getInitialState();
    const mediaInit = useMediaSyncStore.getInitialState();
    const prevAuthInit = { ...authInit };
    const prevMediaInit = { ...mediaInit };

    try {
      Object.assign(authInit, {
        isConfigured: true,
        status: "signedIn",
        user: makeFakeUser(USER_A, "sora@goraku.id"),
        profile: {
          user_id: USER_A,
          display_name: "Sora",
          jlpt_level: "N3",
          consented_at: "2026-11-30T00:00:00.000Z",
          consent_version: CURRENT_CONSENT_VERSION,
        },
        profileLoadState: "loaded",
      });
      Object.assign(mediaInit, {
        enabled: false,
        usedBytes: 12 * 1024 * 1024,
        quotaBytes: 50 * 1024 * 1024,
        storedCount: 42,
        queueCounts: { pending: 2, uploading: 0, failed: 1, overQuota: 1, rejected: 1 },
        lastQuotaMessage: "Kuota penyimpanan media penuh.",
      });

      const settingsHtml = renderToString(
        <MemoryRouter initialEntries={["/settings#penyimpanan-media"]}>
          <SettingsPage notify={() => {}} />
        </MemoryRouter>,
      );
      const settingsTextHtml = settingsHtml.replace(/<!-- -->/g, "");

      expect(settingsTextHtml).toContain('id="penyimpanan-media"');
      expect(settingsTextHtml).toContain("Penyimpanan media");
      expect(settingsTextHtml).toContain("Sinkronkan media kartu");
      expect(settingsTextHtml).toContain('role="progressbar"');
      expect(settingsTextHtml).toContain("24%");
      expect(settingsTextHtml).toContain("42 objek tersimpan di server");
      expect(settingsTextHtml).toContain("2 menunggu");
      expect(settingsTextHtml).toContain("1 gagal");
      expect(settingsTextHtml).toContain("1 tertahan (kuota penuh)");
      expect(settingsTextHtml).toContain("1 ditolak");
      expect(settingsTextHtml).toContain("Coba lagi antrean");
      expect(settingsTextHtml).toContain("Bersihkan penyimpanan");
      expect(settingsTextHtml).toContain("Hapus media saya dari server");
      expect(settingsTextHtml).toContain("Buku/novel, halaman manga, dan kamus Yomitan");
      expect(PURGE_SERVER_MEDIA_CONFIRMATION_WORD).toBe("HAPUS MEDIA");
      // Maksimal 1 tombol utama (--shu / pg-primary) pada seluruh halaman Settings
      expect((settingsHtml.match(/class="[^"]*pg-primary[^"]*"/g) ?? []).length).toBe(1);

      const privacyHtml = renderToString(
        <MemoryRouter initialEntries={["/privasi"]}>
          <PrivacyPolicyPage />
        </MemoryRouter>,
      );
      expect(privacyHtml).toContain("Draf — perlu ditinjau.");
      expect(privacyHtml).toContain("2026-12-02-b4");
      expect(privacyHtml).toContain("card-media");
      expect(privacyHtml).toContain("50 MB");
      expect(privacyHtml).toContain("magic bytes");
      expect(privacyHtml).toContain("Hapus media saya dari server");
      expect(privacyHtml).toContain("Royharto Bonifasius Manullang");
      expect(privacyHtml).toContain("agnesmanalu123@gmail.com");
    } finally {
      Object.assign(authInit, prevAuthInit);
      Object.assign(mediaInit, prevMediaInit);
    }
  });
});
