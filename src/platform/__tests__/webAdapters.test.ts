import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebPlatformAdapter } from "../web";
import { resolveWebInputAccept } from "../web/files";
import { platform, resetPlatformAdapter, setPlatformAdapter } from "../index";

function createMemoryStorageMock(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  };
}

describe("Web platform adapters (mocked browser globals)", () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origNavigator = globalThis.navigator;

  afterEach(() => {
    resetPlatformAdapter();
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "window", { value: origWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, "document", { value: origDocument, configurable: true, writable: true });
    Object.defineProperty(globalThis, "navigator", { value: origNavigator, configurable: true, writable: true });
  });

  it("reads, writes, enumerates, and removes storage entries via window.localStorage", () => {
    const mockStorage = createMemoryStorageMock();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: mockStorage },
      configurable: true,
      writable: true,
    });

    const web = createWebPlatformAdapter();
    web.storage.setItem("m0-a", "1");
    web.storage.setItem("m0-b", "2");
    expect(mockStorage.getItem("m0-a")).toBe("1");
    expect(web.storage.getItem("m0-a")).toBe("1");
    expect(web.storage.keys()).toEqual(["m0-a", "m0-b"]);
    web.storage.removeItem("m0-a");
    expect(web.storage.getItem("m0-a")).toBeNull();
  });

  it("picks files via hidden input and saves files via anchor download + blob URL", async () => {
    const fakeFile = new File(["hello"], "sample.txt", { type: "text/plain" });
    const listeners = new Map<string, Array<() => void>>();
    let downloadedName = "";
    let downloadedHref = "";

    const fakeInput = {
      type: "",
      accept: "",
      multiple: false,
      style: {} as Record<string, string>,
      files: [fakeFile],
      setAttribute: vi.fn(),
      addEventListener: (ev: string, fn: () => void) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      click: () => {
        for (const fn of listeners.get("change") ?? []) fn();
      },
      remove: vi.fn(),
    };

    const fakeAnchor = {
      set href(v: string) {
        downloadedHref = v;
      },
      set download(v: string) {
        downloadedName = v;
      },
      style: {} as Record<string, string>,
      click: vi.fn(),
      remove: vi.fn(),
    };

    Object.defineProperty(globalThis, "window", {
      value: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: {
        createElement: (tag: string) => (tag === "input" ? fakeInput : fakeAnchor),
        body: { appendChild: vi.fn() },
      },
      configurable: true,
      writable: true,
    });

    const createSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-1");
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const web = createWebPlatformAdapter();
    const picked = await web.files.pickFiles({ accept: ".txt", multiple: false });
    expect(fakeInput.type).toBe("file");
    expect(fakeInput.accept).toBe(".txt");
    expect(picked).toHaveLength(1);
    expect(picked[0]?.name).toBe("sample.txt");

    await web.files.saveFile(new Blob(["abc"]), "export.json");
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(downloadedHref).toBe("blob:mock-1");
    expect(downloadedName).toBe("export.json");
    expect(fakeAnchor.click).toHaveBeenCalledTimes(1);

    const blobUrl = web.files.createBlobUrl(new Blob(["img"]));
    expect(blobUrl).toBe("blob:mock-1");
    web.files.revokeBlobUrl(blobUrl);
    expect(revokeSpy).toHaveBeenCalledWith("blob:mock-1");
  });

  it("omits custom extensions (.apkg/.colpkg/.cbz/.epub) from accept on mobile browsers and never drops delayed change events", async () => {
    const desktopUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0";
    const androidUa = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile";
    const iosUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

    expect(resolveWebInputAccept(".apkg,.colpkg,.zip,.csv", desktopUa)).toBe(".apkg,.colpkg,.zip,.csv");
    expect(resolveWebInputAccept(".apkg,.colpkg,.zip,.csv", androidUa)).toBeUndefined();
    expect(resolveWebInputAccept(".apkg,.colpkg,.zip,.csv", iosUa)).toBeUndefined();
    expect(resolveWebInputAccept(".epub,.cbz,.zip", androidUa)).toBeUndefined();
    expect(resolveWebInputAccept("image/*", androidUa)).toBe("image/*");

    // Delayed `change` (e.g. >300ms after returning from Android file picker) must still deliver the selected `.apkg`
    const fakeApkg = new File(["PK\x03\x04deck"], "core2k.apkg", { type: "application/octet-stream" });
    const listeners = new Map<string, Array<() => void>>();
    const fakeInput = {
      type: "",
      accept: "",
      multiple: false,
      style: {} as Record<string, string>,
      files: [] as File[],
      setAttribute: vi.fn(),
      addEventListener: (ev: string, fn: () => void) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      click: () => {
        setTimeout(() => {
          fakeInput.files = [fakeApkg];
          for (const fn of listeners.get("change") ?? []) fn();
        }, 450);
      },
      remove: vi.fn(),
    };
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent: androidUa },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: {
        createElement: () => fakeInput,
        body: { appendChild: vi.fn() },
      },
      configurable: true,
      writable: true,
    });

    const web = createWebPlatformAdapter();
    const picked = await web.files.pickFiles({ accept: ".apkg,.colpkg,.zip", multiple: false });
    expect(fakeInput.accept).toBe("");
    expect(picked).toHaveLength(1);
    expect(picked[0]?.name).toBe("core2k.apkg");
  });

  it("writes to clipboard via navigator.clipboard", async () => {
    const writeMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, "navigator", {
      value: { clipboard: { writeText: writeMock } },
      configurable: true,
      writable: true,
    });
    const web = createWebPlatformAdapter();
    expect(await web.clipboard.writeText("日本語")).toBe(true);
    expect(writeMock).toHaveBeenCalledWith("日本語");
  });

  it("builds byte-identical auth redirect URLs and opens external links safely", async () => {
    const openSpy = vi.fn();
    Object.defineProperty(globalThis, "window", {
      value: {
        location: { origin: "https://goraku-beta.vercel.app", pathname: "/deck", href: "https://goraku-beta.vercel.app/deck" },
        open: openSpy,
      },
      configurable: true,
      writable: true,
    });

    const web = createWebPlatformAdapter();
    expect(web.authRedirect.redirectTo("/beranda")).toBe(
      "https://goraku-beta.vercel.app/beranda",
    );
    expect(web.authRedirect.redirectTo("atur-ulang-sandi")).toBe(
      "https://goraku-beta.vercel.app/atur-ulang-sandi",
    );

    await web.authRedirect.openExternal("https://example.com");
    expect(openSpy).toHaveBeenCalledWith(
      "https://example.com",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("publishes online/offline and visibility lifecycle events and removes listeners on unsubscribe", () => {
    const winListeners = new Map<string, Set<() => void>>();
    const docListeners = new Map<string, Set<() => void>>();
    let visibilityState = "visible";

    Object.defineProperty(globalThis, "window", {
      value: {
        addEventListener: (ev: string, fn: () => void) => {
          if (!winListeners.has(ev)) winListeners.set(ev, new Set());
          winListeners.get(ev)!.add(fn);
        },
        removeEventListener: (ev: string, fn: () => void) => {
          winListeners.get(ev)?.delete(fn);
        },
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: {
        get visibilityState() {
          return visibilityState;
        },
        addEventListener: (ev: string, fn: () => void) => {
          if (!docListeners.has(ev)) docListeners.set(ev, new Set());
          docListeners.get(ev)!.add(fn);
        },
        removeEventListener: (ev: string, fn: () => void) => {
          docListeners.get(ev)?.delete(fn);
        },
      },
      configurable: true,
      writable: true,
    });

    const web = createWebPlatformAdapter();
    const events: string[] = [];
    const unsub = web.lifecycle.subscribe((ev) => events.push(ev.type));

    for (const fn of winListeners.get("offline") ?? []) fn();
    for (const fn of winListeners.get("online") ?? []) fn();
    visibilityState = "hidden";
    for (const fn of docListeners.get("visibilitychange") ?? []) fn();
    visibilityState = "visible";
    for (const fn of docListeners.get("visibilitychange") ?? []) fn();

    expect(events).toEqual(["offline", "online", "background", "foreground"]);
    unsub();

    for (const fn of winListeners.get("offline") ?? []) fn();
    expect(events).toHaveLength(4);
  });

  it("allows swapping active platform adapter via setPlatformAdapter", () => {
    const base = createWebPlatformAdapter();
    setPlatformAdapter({
      ...base,
      authRedirect: {
        ...base.authRedirect,
        redirectTo: () => "id.goraku.app://auth-callback",
      },
    });
    expect(platform.authRedirect.redirectTo("/beranda")).toBe(
      "id.goraku.app://auth-callback",
    );
    resetPlatformAdapter();
    expect(platform.authRedirect.redirectTo("/beranda")).toContain("/beranda");
  });
});
