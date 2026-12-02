import "fake-indexeddb/auto";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import SettingsPage from "../../pages/Settings";
import { createSignOutFlowHandler } from "../../components/SignOutButton";
import { useAppStore } from "../../store/useAppStore";
import { useAuthStore } from "../../store/useAuthStore";
import { useSyncStore } from "../../store/useSyncStore";
import { useMediaSyncStore } from "../../store/useMediaSyncStore";
import { useToastStore } from "../../store/useToastStore";
import { CURRENT_CONSENT_VERSION } from "../supabase";
import { flushSyncOutboxWrites, getCards, putCards } from "../deckDb";
import {
  clearScopedLocalDataForUser,
  resetUserStorageScopeForTest,
} from "../userStorageScope";
import {
  initUserStorageScopeSync,
  resetScopeCoordinatorForTest,
  switchUserStorageScope,
} from "../userScopeCoordinator";
import {
  initSyncController,
  stopSyncController,
  syncNow,
} from "../sync/syncController";
import {
  refreshCaptureSnapshots,
  startSyncStoreCapture,
  stopSyncStoreCaptureForTest,
} from "../sync/storeCapture";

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
    user_metadata: { full_name: "Akira" },
    identities: [{ id: `${id}-id`, user_id: id, provider: "email" }],
    created_at: "2026-12-02T00:00:00.000Z",
    updated_at: "2026-12-02T00:00:00.000Z",
  } as unknown as User;
}

function makeSession(user: User, token = "tok-device"): Session {
  return {
    access_token: token,
    refresh_token: `ref-${token}`,
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user,
  } as Session;
}

describe("B4 Task 2 — Keluar Lokal vs Global, Ubah Email, Anti-Enumerasi & Anti-Loop 401", () => {
  const USER_A = "u-b4t2-aaaa-1111";

  beforeEach(async () => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    stopSyncController();
    stopSyncStoreCaptureForTest();
    resetScopeCoordinatorForTest();
    resetUserStorageScopeForTest();
    useSyncStore.getState().resetSyncState();
    useMediaSyncStore.getState().resetMediaSyncState();
    useToastStore.setState({ toasts: [] });
    useAuthStore.getState().resetForTest();
    await clearScopedLocalDataForUser(USER_A);
  });

  afterEach(async () => {
    stopSyncController();
    stopSyncStoreCaptureForTest();
    useSyncStore.getState().resetSyncState();
    useMediaSyncStore.getState().resetMediaSyncState();
    useAuthStore.getState().resetForTest();
    await switchUserStorageScope(null);
    await clearScopedLocalDataForUser(USER_A);
    vi.unstubAllGlobals();
  });

  it("1) Keluar bawaan memakai scope='local' (perangkat ke-2 tetap masuk), sedangkan global mencabut semua perangkat dan tetap aman jika server gagal", async () => {
    const userA = makeFakeUser(USER_A, "akira@goraku.id");
    // Simulasi server sesi untuk 2 perangkat (Browser 1 & Browser 2)
    const activeServerSessions = new Set<string>(["dev-1", "dev-2"]);

    const makeDeviceClient = (devKey: string, failGlobal = false) =>
      ({
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: activeServerSessions.has(devKey) ? makeSession(userA, devKey) : null },
            error: null,
          })),
          getClaims: vi.fn(async () => ({
            data: activeServerSessions.has(devKey) ? { claims: { sub: USER_A } } : null,
            error: activeServerSessions.has(devKey) ? null : { message: "invalid" },
          })),
          onAuthStateChange: vi.fn(() => ({
            data: { subscription: { unsubscribe: vi.fn() } },
          })),
          signOut: vi.fn(async (opts?: { scope?: string }) => {
            const scope = opts?.scope ?? "global";
            if (scope === "global") {
              if (failGlobal) {
                return { error: { message: "Failed to fetch" } };
              }
              activeServerSessions.clear();
              return { error: null };
            }
            activeServerSessions.delete(devKey);
            return { error: null };
          }),
        },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: {
                  user_id: USER_A,
                  display_name: "Akira",
                  jlpt_level: "N4",
                  consented_at: "2026-12-02T00:00:00.000Z",
                  consent_version: CURRENT_CONSENT_VERSION,
                },
                error: null,
              })),
            })),
          })),
        })),
      }) as unknown as SupabaseClient;

    // Browser 1 keluar dengan default (scope: "local") -> Browser 2 TETAP aktif di server!
    const dev1Client = makeDeviceClient("dev-1");
    const stop1 = useAuthStore.getState().init(dev1Client);
    await vi.waitFor(() => expect(useAuthStore.getState().status).toBe("signedIn"));

    const resLocal = await useAuthStore.getState().signOut();
    expect(resLocal.error).toBeNull();
    expect(dev1Client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(activeServerSessions.has("dev-1")).toBe(false);
    expect(activeServerSessions.has("dev-2")).toBe(true);
    stop1();

    // Browser 2 melakukan "Keluar dari semua perangkat" (scope: "global") saat server GAGAL ->
    // sesi lokal tetap dibersihkan + pesan peringatan token akses kedaluwarsa dikembalikan!
    activeServerSessions.add("dev-3");
    const dev2FailingClient = makeDeviceClient("dev-2", true);
    const stop2 = useAuthStore.getState().init(dev2FailingClient);
    await vi.waitFor(() => expect(useAuthStore.getState().status).toBe("signedIn"));

    const toasts: string[] = [];
    const runGlobal = createSignOutFlowHandler({
      signOut: () => useAuthStore.getState().signOut("global"),
      notify: (m) => toasts.push(m),
      flushBeforeSignOut: async () => ({ remainingPending: 2 }),
      navigateToLogin: () => {},
      onPendingChange: () => {},
    });
    await runGlobal();

    expect(dev2FailingClient.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(dev2FailingClient.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(useAuthStore.getState().status).toBe("signedOut");
    expect(toasts.some((m) => m.includes("2 perubahan belum tersinkron"))).toBe(true);
    expect(toasts.some((m) => m.includes("token aksesnya kedaluwarsa"))).toBe(true);
    stop2();

    // Global sign-out sukses -> mencabut seluruh sesi di server
    const dev3Client = makeDeviceClient("dev-3", false);
    const stop3 = useAuthStore.getState().init(dev3Client);
    await vi.waitFor(() => expect(useAuthStore.getState().status).toBe("signedIn"));
    const okGlobal = await useAuthStore.getState().signOut("global");
    expect(okGlobal.error).toBeNull();
    expect(activeServerSessions.size).toBe(0);
    stop3();
  });

  it("2) Ubah email, kirim ulang verifikasi, dan pesan anti-enumerasi pada daftar/masuk/reset", async () => {
    const userA = makeFakeUser(USER_A, "lama@goraku.id");
    const mockClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: makeSession(userA) }, error: null })),
        getClaims: vi.fn(async () => ({ data: { claims: { sub: USER_A } }, error: null })),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        signUp: vi.fn(async () => ({
          data: { user: null, session: null },
          error: { message: "User already registered" },
        })),
        resend: vi.fn(async () => ({
          error: { message: "User not found" },
        })),
        updateUser: vi.fn(async () => ({
          data: { user: userA },
          error: null,
        })),
      },
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: null, error: null })),
          })),
        })),
      })),
    } as unknown as SupabaseClient;

    const cleanup = useAuthStore.getState().init(mockClient);
    await vi.waitFor(() => expect(useAuthStore.getState().status).toBe("signedIn"));

    // Daftar dengan email sudah ada -> respons netral needsEmailConfirmation (anti-enumerasi!)
    const dupSignUp = await useAuthStore.getState().signUp({
      email: "sudahada@goraku.id",
      password: "PasswordKuat123!",
      name: "Akira",
    });
    expect(dupSignUp.error).toBeNull();
    expect(dupSignUp.needsEmailConfirmation).toBe(true);

    // Resend confirmation untuk email tidak ditemukan -> tidak membocorkan "not found"
    const resendRes = await useAuthStore.getState().resendConfirmation("ghost@goraku.id");
    expect(resendRes.error).toBeNull();

    // Ubah email: tolak email sama & format invalid, izinkan email baru valid
    expect((await useAuthStore.getState().updateEmail("bukan-email")).error).toContain("valid");
    expect((await useAuthStore.getState().updateEmail("lama@goraku.id")).error).toContain("sama");
    const emailOk = await useAuthStore.getState().updateEmail("baru@goraku.id");
    expect(emailOk.error).toBeNull();
    expect(mockClient.auth.updateUser).toHaveBeenCalledWith(
      { email: "baru@goraku.id" },
      { emailRedirectTo: expect.stringContaining("/settings") },
    );

    cleanup();
  });

  it("3) Sesi dicabut / akun dihapus dari perangkat lain: keluar bersih, data lokal aman di namespace user, dan 0 loop 401", async () => {
    initUserStorageScopeSync({ lockUnauthenticated: true });
    const userA = makeFakeUser(USER_A, "akira@goraku.id");

    let rpcCalls = 0;
    let refreshCalls = 0;
    const mockClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: makeSession(userA) }, error: null })),
        getClaims: vi.fn(async () => ({ data: { claims: { sub: USER_A } }, error: null })),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        refreshSession: vi.fn(async () => {
          refreshCalls += 1;
          return { data: { session: null, user: null }, error: { status: 401, message: "Invalid Refresh Token" } };
        }),
        signOut: vi.fn(async () => ({ error: null })),
      },
      rpc: vi.fn(async () => {
        rpcCalls += 1;
        return { data: null, error: { status: 401, message: "JWT expired" } };
      }),
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: {
                user_id: USER_A,
                display_name: "Akira",
                jlpt_level: "N4",
                consented_at: "2026-12-02T00:00:00.000Z",
                consent_version: CURRENT_CONSENT_VERSION,
              },
              error: null,
            })),
          })),
        })),
      })),
    } as unknown as SupabaseClient;

    const cleanupAuth = useAuthStore.getState().init(mockClient);
    await vi.waitFor(() => expect(useAuthStore.getState().status).toBe("signedIn"));

    // Simpan kartu lokal di ruang Akun A sebelum sesi dicabut
    startSyncStoreCapture();
    refreshCaptureSnapshots();
    const deckId = useAppStore.getState().addDeck({
      title: "Deck Lokal Aman",
      level: "N5",
      kind: "Core",
      due: 0,
      total: 1,
      kanji: "守",
      color: "indigo",
      source: "manual",
    });
    await putCards([
      {
        id: "card-keep-1",
        deckId,
        subdeck: "",
        word: "守る",
        reading: "まもる",
        meaning: "melindungi",
        sentence: "",
        translation: "",
        tags: [],
      },
    ]);
    await flushSyncOutboxWrites();

    // Jalankan sync -> 401 -> refreshSession gagal 1x -> handleRevokedSession keluar bersih
    initSyncController();
    await syncNow({ manual: true });

    expect(useAuthStore.getState().status).toBe("signedOut");
    expect(mockClient.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(refreshCalls).toBe(1);
    const rpcCountAfterRevoke = rpcCalls;

    // Panggilan sync berikutnya TIDAK boleh memicu permintaan 401 tambahan (anti-loop!)
    await syncNow({ manual: false });
    await syncNow({ manual: true });
    expect(rpcCalls).toBe(rpcCountAfterRevoke);

    // Data lokal tetap utuh di namespace USER_A saat masuk kembali
    await switchUserStorageScope(USER_A);
    const savedCards = await getCards(deckId);
    expect(savedCards.some((c) => c.id === "card-keep-1")).toBe(true);

    cleanupAuth();
  });

  it("4) Settings -> Akun merender 'Keluar dari semua perangkat' & 'Ubah email' dengan maks 1 tombol --shu", () => {
    const authInit = useAuthStore.getInitialState();
    const prev = { ...authInit };
    try {
      Object.assign(authInit, {
        isConfigured: true,
        status: "signedIn",
        user: makeFakeUser(USER_A, "akira@goraku.id"),
        profile: {
          user_id: USER_A,
          display_name: "Akira",
          jlpt_level: "N4",
          consented_at: "2026-12-02T00:00:00.000Z",
          consent_version: CURRENT_CONSENT_VERSION,
        },
        profileLoadState: "loaded",
      });
      const html = renderToString(
        <MemoryRouter initialEntries={["/settings"]}>
          <SettingsPage notify={() => {}} />
        </MemoryRouter>,
      );
      expect(html).toContain("Keluar dari semua perangkat");
      expect(html).toContain("Ubah email");
      expect((html.match(/class="[^"]*pg-primary[^"]*"/g) ?? []).length).toBe(1);
    } finally {
      Object.assign(authInit, prev);
    }
  });
});
