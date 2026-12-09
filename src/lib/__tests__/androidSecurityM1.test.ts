import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { injectSupabaseConnectSrc } from "../csp";
import { verifyOcrRuntimeAssets } from "../ocr/tesseractProvider";
import { APP_ID, DEEP_LINK_SCHEME } from "../../core/mobileConfig";
// @ts-expect-error modul ESM alat build
import { inspectLfsAndBinaryAssets, REQUIRED_OCR_ASSETS } from "../../../tools/checkLfsAssets.mjs";

const ROOT = process.cwd();

describe("M1 Android security, CSP at https://localhost, manifest, and OCR asset guards", () => {
  it("keeps index.html CSP compatible with Capacitor https://localhost without adding unsafe-inline to script-src", () => {
    const rawHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    const builtHtml = injectSupabaseConnectSrc(rawHtml, "https://proj-test.supabase.co");

    const metaMatch = builtHtml.match(
      /<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i,
    );
    expect(metaMatch).not.toBeNull();
    const csp = metaMatch![1];

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("connect-src 'self' blob: data: https://proj-test.supabase.co");
    expect(csp).not.toContain("*");
  });

  it("enforces AndroidManifest security flags, minimal permissions, and custom scheme deep link", () => {
    const manifestRaw = fs.readFileSync(
      path.join(ROOT, "android/app/src/main/AndroidManifest.xml"),
      "utf8",
    );
    const manifest = manifestRaw.replace(/<!--[\s\S]*?-->/g, "");
    const strings = fs.readFileSync(
      path.join(ROOT, "android/app/src/main/res/values/strings.xml"),
      "utf8",
    );

    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).toContain("android.permission.INTERNET");
    expect(manifest).toContain("android.permission.POST_NOTIFICATIONS");

    // Must NOT declare storage or exact alarm permissions
    expect(manifest).not.toContain("READ_EXTERNAL_STORAGE");
    expect(manifest).not.toContain("WRITE_EXTERNAL_STORAGE");
    expect(manifest).not.toContain("READ_MEDIA_");
    expect(manifest).not.toContain("SCHEDULE_EXACT_ALARM");
    expect(manifest).not.toContain("USE_EXACT_ALARM");

    // Must allow both portrait and landscape (no forced screenOrientation)
    expect(manifest).not.toContain("android:screenOrientation");

    // Custom scheme deep link + Open With / Share intent filters
    expect(manifest).toContain('android:scheme="@string/custom_url_scheme"');
    expect(manifest).toContain('android:host="auth"');
    expect(manifest).toContain('android:pathPrefix="/callback"');
    expect(manifest).toContain("android.intent.action.SEND");
    expect(strings).toContain(`<string name="custom_url_scheme">${DEEP_LINK_SCHEME}</string>`);
    expect(strings).toContain(`<string name="package_name">${APP_ID}</string>`);
  });

  it("disables WebView debugging in release builds and keeps capacitor.config local-only", () => {
    const mainActivity = fs.readFileSync(
      path.join(ROOT, "android/app/src/main/java/app/goraku/mobile/MainActivity.java"),
      "utf8",
    );
    const capConfig = fs.readFileSync(path.join(ROOT, "capacitor.config.ts"), "utf8");

    expect(mainActivity).toContain("ApplicationInfo.FLAG_DEBUGGABLE");
    expect(mainActivity).toContain("WebView.setWebContentsDebuggingEnabled(isDebuggable)");
    expect(mainActivity).toContain("Intent.ACTION_SEND");

    expect(capConfig).toContain('webDir: "dist"');
    expect(capConfig).toContain('androidScheme: "https"');
    expect(capConfig).toContain("cleartext: false");
    expect(capConfig).toContain("webContentsDebuggingEnabled: false");
    expect(capConfig).not.toMatch(/^\s*url\s*:/m);
  });

  it("checkLfsAssets fails loudly when required OCR assets are missing, LFS pointers, or /GoRaku/ base leaks", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "goraku-ocr-guard-"));
    try {
      // Missing OCR assets -> fail
      const missingRes = inspectLfsAndBinaryAssets({
        rootDir: tmpDir,
        dirs: [tmpDir],
        requireOcrAssets: true,
        checkRootBase: true,
      });
      expect(missingRes.ok).toBe(false);
      expect(missingRes.errors.length).toBe(REQUIRED_OCR_ASSETS.length);

      // Populate valid OCR assets + valid root base index.html -> pass
      fs.writeFileSync(path.join(tmpDir, "index.html"), '<script src="/assets/index.js"></script>');
      for (const rel of REQUIRED_OCR_ASSETS) {
        const dest = path.join(tmpDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        if (rel.endsWith(".wasm")) {
          fs.writeFileSync(dest, Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
        } else if (rel.endsWith(".gz")) {
          fs.writeFileSync(dest, Buffer.from([0x1f, 0x8b, 0x08, 0x00]));
        } else {
          fs.writeFileSync(dest, "/* worker ok */");
        }
      }

      const validRes = inspectLfsAndBinaryAssets({
        rootDir: tmpDir,
        dirs: [tmpDir],
        requireOcrAssets: true,
        checkRootBase: true,
      });
      expect(validRes.ok).toBe(true);

      // Leaked /GoRaku/ base -> fail
      fs.writeFileSync(
        path.join(tmpDir, "index.html"),
        '<script src="/GoRaku/assets/index.js"></script>',
      );
      const leakedBase = inspectLfsAndBinaryAssets({
        rootDir: tmpDir,
        dirs: [tmpDir],
        requireOcrAssets: true,
        checkRootBase: true,
      });
      expect(leakedBase.ok).toBe(false);
      expect(
        leakedBase.errors.some((e: { reason: string }) => e.reason.includes("/GoRaku/")),
      ).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("verifyOcrRuntimeAssets falls back to uncompressed .traineddata (gzip: false) when Android aapt2 strips .gz", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("tesseract-core-lstm.wasm")) {
        return new Response(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]), {
          status: 200,
        });
      }
      if (url.endsWith(".traineddata.gz")) {
        return new Response("Not Found", { status: 404 });
      }
      if (url.endsWith(".traineddata")) {
        return new Response(new Uint8Array(64).fill(0x42), { status: 200 });
      }
      return new Response("Unexpected", { status: 500 });
    });

    try {
      const res = await verifyOcrRuntimeAssets(
        {
          corePath: "https://localhost/tesseract",
          langPath: "https://localhost/tesseract/lang-data/fast",
        },
        "jpn_vert",
      );
      expect(res).toEqual({ gzip: false });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
