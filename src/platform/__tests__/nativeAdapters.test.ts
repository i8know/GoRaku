import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { parseAuthCallbackUrl, parseIncomingImportUrl } from "../../core/authDeepLink";
import { AUTH_CALLBACK_URL } from "../../core/mobileConfig";
import { ArchiveLimitError } from "../../lib/archiveLimits";
import { resetTtsWarningForTest, speakJapanese } from "../../lib/tts";
import { resetPlatformAdapter, setPlatformAdapter } from "../index";
import {
  createNativeAuthRedirectPort,
  createNativeFilePort,
  createNativeLifecyclePort,
  createNativePlatformAdapter,
} from "../native";
import { resolveNativeInputAccept } from "../native/files";
import { useAuthStore } from "../../store/useAuthStore";
import { useToastStore } from "../../store/useToastStore";

afterEach(() => {
  resetPlatformAdapter();
  useAuthStore.getState().resetForTest();
  useToastStore.setState({ toasts: [] });
  resetTtsWarningForTest();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("parseAuthCallbackUrl & parseIncomingImportUrl (allow-list)", () => {
  it("accepts valid PKCE, implicit, token_hash, and error callbacks on goraku://auth/callback", () => {
    const pkce = parseAuthCallbackUrl(`${AUTH_CALLBACK_URL}?code=abc123&next=%2Fsettings`);
    expect(pkce).toEqual({
      ok: true,
      kind: "pkce",
      code: "abc123",
      nextPath: "/settings",
      isRecovery: false,
    });

    const recovery = parseAuthCallbackUrl(
      `${AUTH_CALLBACK_URL}#access_token=at1&refresh_token=rt1&type=recovery`,
    );
    expect(recovery).toEqual({
      ok: true,
      kind: "implicit",
      accessToken: "at1",
      refreshToken: "rt1",
      nextPath: "/atur-ulang-sandi",
      isRecovery: true,
    });

    const otp = parseAuthCallbackUrl(`${AUTH_CALLBACK_URL}?token_hash=th99&type=signup`);
    expect(otp).toEqual({
      ok: true,
      kind: "token_hash",
      tokenHash: "th99",
      otpType: "signup",
      nextPath: "/beranda",
      isRecovery: false,
    });

    const err = parseAuthCallbackUrl(`${AUTH_CALLBACK_URL}?error=access_denied`);
    expect(err.ok).toBe(true);
    if (err.ok) expect(err.kind).toBe("error");
  });

  it("rejects unexpected schemes, hosts, paths, and open-redirect next targets", () => {
    expect(parseAuthCallbackUrl("https://evil.example/auth/callback?code=1")).toEqual({
      ok: false,
      reason: "unexpected-scheme",
    });
    expect(parseAuthCallbackUrl("goraku://other/callback?code=1")).toEqual({
      ok: false,
      reason: "unexpected-host",
    });
    expect(parseAuthCallbackUrl("goraku://auth/other?code=1")).toEqual({
      ok: false,
      reason: "unexpected-path",
    });
    expect(parseAuthCallbackUrl("goraku://auth/callback")).toEqual({
      ok: false,
      reason: "missing-payload",
    });

    // Open redirect inside `next` is sanitized back to /beranda
    const sanitized = parseAuthCallbackUrl(
      `${AUTH_CALLBACK_URL}?code=ok&next=%2F%2Fevil.example`,
    );
    expect(sanitized.ok).toBe(true);
    if (sanitized.ok && sanitized.kind === "pkce") {
      expect(sanitized.nextPath).toBe("/beranda");
    }
  });

  it("validates incoming content:// and file:// URIs for .apkg/.colpkg/.zip imports", () => {
    expect(parseIncomingImportUrl("file:///storage/emulated/0/Download/core2k.apkg")).toEqual({
      ok: true,
      uri: "file:///storage/emulated/0/Download/core2k.apkg",
      scheme: "file",
      suggestedName: "core2k.apkg",
    });
    expect(parseIncomingImportUrl("content://com.whatsapp.provider.media/item/42")).toEqual({
      ok: true,
      uri: "content://com.whatsapp.provider.media/item/42",
      scheme: "content",
      suggestedName: "imported-deck.apkg",
    });
    expect(parseIncomingImportUrl("file:///sdcard/photo.jpg").ok).toBe(false);
    expect(parseIncomingImportUrl("content://docs/file.pdf").ok).toBe(false);
    expect(parseIncomingImportUrl("https://example.com/deck.apkg").ok).toBe(false);
  });
});

describe("Native Capacitor adapters (mocked plugins)", () => {
  it("AuthRedirectPort uses Custom Tabs, handles cold/warm start URLs, and closes browser", async () => {
    const urlListeners: Array<(ev: { url: string }) => void> = [];
    const removeSpy = vi.fn(async () => {});
    const appMock = {
      addListener: vi.fn(async (_ev: "appUrlOpen", cb: (ev: { url: string }) => void) => {
        urlListeners.push(cb);
        return { remove: removeSpy };
      }),
      getLaunchUrl: vi.fn(async () => ({ url: `${AUTH_CALLBACK_URL}?code=cold-1` })),
    };
    const browserMock = {
      open: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };

    const port = createNativeAuthRedirectPort(appMock, browserMock);
    expect(port.redirectTo("/beranda")).toBe(AUTH_CALLBACK_URL);
    expect(port.redirectTo("/atur-ulang-sandi")).toBe(
      `${AUTH_CALLBACK_URL}?next=%2Fatur-ulang-sandi`,
    );

    await port.openExternal("https://accounts.google.com/o/oauth2/auth");
    expect(browserMock.open).toHaveBeenCalledWith(
      expect.objectContaining({ url: "https://accounts.google.com/o/oauth2/auth" }),
    );
    await port.closeExternal?.();
    expect(browserMock.close).toHaveBeenCalledTimes(1);

    expect(await port.getInitialReturnUrl?.()).toBe(`${AUTH_CALLBACK_URL}?code=cold-1`);

    const received: string[] = [];
    const unsub = port.onReturnUrl((u) => received.push(u));
    await Promise.resolve();
    urlListeners.forEach((cb) => cb({ url: `${AUTH_CALLBACK_URL}?code=warm-2` }));
    expect(received).toEqual([`${AUTH_CALLBACK_URL}?code=warm-2`]);
    unsub();
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  it("LifecyclePort forwards Capacitor appStateChange, backButton, and minimizeApp", async () => {
    const handlers: Record<string, (payload: unknown) => void> = {};
    const appMock = {
      addListener: vi.fn(async (eventName: string, cb: (payload: unknown) => void) => {
        handlers[eventName] = cb;
        return { remove: vi.fn(async () => {}) };
      }),
      minimizeApp: vi.fn(async () => {}),
    };

    const port = createNativeLifecyclePort(appMock as never);
    const events: string[] = [];
    const unsub = port.subscribe((e) => events.push(e.type));
    await new Promise((r) => setTimeout(r, 0));

    handlers.appStateChange?.({ isActive: false });
    expect(port.isVisible()).toBe(false);
    handlers.appStateChange?.({ isActive: true });
    expect(port.isVisible()).toBe(true);
    handlers.backButton?.({ canGoBack: true });
    expect(events).toEqual(["background", "foreground", "back-button"]);

    await port.minimizeApp?.();
    expect(appMock.minimizeApp).toHaveBeenCalledTimes(1);
    unsub();
  });

  it("FilePort saves via Cache Filesystem + Share and validates incoming file sizes", async () => {
    const writeFile = vi.fn(async () => ({ uri: "file:///cache/exports/backup.json" }));
    const appendFile = vi.fn(async () => {});
    const readFile = vi.fn(async () => ({
      data: Buffer.from("PK\x03\x04hello").toString("base64"),
    }));
    const stat = vi.fn(async ({ path }: { path: string }) => ({
      size: path.includes("huge") ? 700 * 1024 * 1024 : 16,
    }));
    const getUri = vi.fn(async () => ({ uri: "file:///cache/exports/backup.json" }));
    const share = vi.fn(async () => ({ activityType: "android.intent.action.SEND" }));

    const port = createNativeFilePort(
      { writeFile, appendFile, readFile, stat, getUri },
      { share },
    );

    const blob = new Blob([JSON.stringify({ ok: true })], { type: "application/json" });
    await port.saveFile(blob, "cadangan.json");
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "file:///cache/exports/backup.json",
        files: ["file:///cache/exports/backup.json"],
      }),
    );

    const loaded = await port.readIncomingFile?.("content://files/small.apkg", "small.apkg");
    expect(loaded?.name).toBe("small.apkg");
    expect(loaded?.size).toBe(9);

    await expect(
      port.readIncomingFile?.("content://files/huge.apkg", "huge.apkg"),
    ).rejects.toThrow(ArchiveLimitError);

    // Native accept helper strips custom extensions so Capacitor Android does not grey out `.apkg`
    expect(resolveNativeInputAccept(".apkg,.colpkg,.zip,.csv,.tsv,.txt,.json")).toBeUndefined();
    expect(resolveNativeInputAccept(".epub,.cbz,.zip")).toBeUndefined();
    expect(resolveNativeInputAccept("image/*")).toBe("image/*");

    // Streaming fetcher path avoids base64 readFile when WebView content streaming succeeds
    const readFileSkipped = vi.fn(async () => ({ data: "" }));
    const streamedPort = createNativeFilePort(
      { writeFile, appendFile, readFile: readFileSkipped, stat, getUri },
      { share },
      async () => new Blob(["PK\x03\x04streamed"], { type: "application/octet-stream" }),
    );
    const streamed = await streamedPort.readIncomingFile?.("content://files/streamed.apkg", "streamed.apkg");
    expect(streamed?.name).toBe("streamed.apkg");
    expect(streamed?.size).toBe(12);
    expect(readFileSkipped).not.toHaveBeenCalled();
  });

  it("useAuthStore opens Google OAuth in Custom Tab on native and exchanges PKCE callback code", async () => {
    const openExternal = vi.fn(async () => {});
    const closeExternal = vi.fn(async () => {});
    const baseNative = createNativePlatformAdapter();
    setPlatformAdapter({
      ...baseNative,
      authRedirect: {
        ...baseNative.authRedirect,
        openExternal,
        closeExternal,
      },
    });

    const fakeUser = {
      id: "user-native-1",
      email: "hana@goraku.invalid",
      user_metadata: { full_name: "Hana" },
    } as unknown as User;
    const fakeSession = {
      access_token: "tok",
      refresh_token: "ref",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: fakeUser,
    } as Session;

    const mockClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: vi.fn(() => ({
          data: { subscription: { unsubscribe: vi.fn() } },
        })),
        signInWithOAuth: vi.fn(async () => ({
          data: { url: "https://supabase.invalid/auth/v1/authorize?provider=google" },
          error: null,
        })),
        exchangeCodeForSession: vi.fn(async () => ({
          data: { session: fakeSession, user: fakeUser },
          error: null,
        })),
      },
    } as unknown as SupabaseClient;

    useAuthStore.getState().init(mockClient);

    const oauthRes = await useAuthStore.getState().signInWithGoogle("/beranda");
    expect(oauthRes.error).toBeNull();
    expect(mockClient.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: AUTH_CALLBACK_URL,
        skipBrowserRedirect: true,
      },
    });
    expect(openExternal).toHaveBeenCalledWith(
      "https://supabase.invalid/auth/v1/authorize?provider=google",
    );

    // Reject forged deep link host
    const rejected = await useAuthStore
      .getState()
      .completeAuthCallbackUrl("goraku://evil/callback?code=bad");
    expect(rejected.handled).toBe(false);
    expect(mockClient.auth.exchangeCodeForSession).not.toHaveBeenCalled();

    // Valid PKCE callback completes session & closes Custom Tab
    const cbRes = await useAuthStore
      .getState()
      .completeAuthCallbackUrl(`${AUTH_CALLBACK_URL}?code=pkce-xyz`);
    expect(cbRes).toEqual({
      handled: true,
      redirectPath: "/beranda",
      isRecovery: false,
      error: null,
    });
    expect(closeExternal).toHaveBeenCalledTimes(1);
    expect(mockClient.auth.exchangeCodeForSession).toHaveBeenCalledWith("pkce-xyz");
    expect(useAuthStore.getState().status).toBe("signedIn");
  });

  it("speakJapanese notifies calmly once per session when no Japanese TTS voice is installed", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      text: string;
      lang = "";
      rate = 1;
      voice: unknown = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    });
    vi.stubGlobal("window", {
      speechSynthesis: {
        cancel,
        speak,
        getVoices: () => [{ lang: "en-US", name: "English" }],
      },
    });

    expect(speakJapanese("こんにちは")).toBe(true);
    expect(speakJapanese("ありがとう")).toBe(true);
    const messages = useToastStore.getState().toasts.map((t) => t.message);
    expect(messages.length).toBe(1);
    expect(messages[0]).toContain("Suara TTS bahasa Jepang belum terpasang");
  });
});
