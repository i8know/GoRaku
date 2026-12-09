import { describe, expect, it } from "vitest";
import type { PlatformAdapter } from "../ports";
import { createWebPlatformAdapter } from "../web";
import { createNativePlatformAdapter, NotImplementedError } from "../native";

/**
 * Reusable contract test suite for any `PlatformAdapter` implementation.
 * M1 native Capacitor adapters can import and run `runPlatformContractSuite(...)`
 * against their concrete adapter to guarantee parity with the web adapter.
 */
export function runPlatformContractSuite(
  name: string,
  createAdapter: () => PlatformAdapter,
): void {
  describe(`PlatformAdapter contract: ${name}`, () => {
    it("supports storage get/set/keys/remove round-trip", () => {
      const adapter = createAdapter();
      const key = "__goraku_contract_test_key__";
      adapter.storage.removeItem(key);
      expect(adapter.storage.getItem(key)).toBeNull();

      adapter.storage.setItem(key, "ok-value");
      expect(adapter.storage.getItem(key)).toBe("ok-value");
      expect(adapter.storage.keys()).toContain(key);

      adapter.storage.removeItem(key);
      expect(adapter.storage.getItem(key)).toBeNull();
    });

    it("supports secureStorage get/set/remove round-trip", async () => {
      const adapter = createAdapter();
      const key = "__goraku_contract_secure_key__";
      await adapter.secureStorage.removeItem(key);
      expect(await adapter.secureStorage.getItem(key)).toBeNull();

      await adapter.secureStorage.setItem(key, "session-token-placeholder");
      expect(await adapter.secureStorage.getItem(key)).toBe("session-token-placeholder");

      await adapter.secureStorage.removeItem(key);
      expect(await adapter.secureStorage.getItem(key)).toBeNull();
    });

    it("returns a valid auth redirect URL ending with the target path", () => {
      const adapter = createAdapter();
      const url = adapter.authRedirect.redirectTo("/beranda");
      expect(url.endsWith("/beranda")).toBe(true);
      const resetUrl = adapter.authRedirect.redirectTo("/atur-ulang-sandi");
      expect(resetUrl.endsWith("/atur-ulang-sandi")).toBe(true);
    });

    it("exposes lifecycle online/visible state, subscribe cleanup, and matchMedia handle", () => {
      const adapter = createAdapter();
      expect(typeof adapter.lifecycle.isOnline()).toBe("boolean");
      expect(typeof adapter.lifecycle.isVisible()).toBe("boolean");

      const unsubscribe = adapter.lifecycle.subscribe(() => {});
      expect(typeof unsubscribe).toBe("function");
      unsubscribe();

      const mq = adapter.lifecycle.matchMedia("(max-width: 720px)");
      expect(typeof mq.matches).toBe("boolean");
      const unsubMq = mq.subscribe(() => {});
      expect(typeof unsubMq).toBe("function");
      unsubMq();
    });

    it("exposes notification permission contract without throwing", async () => {
      const adapter = createAdapter();
      const perm = await adapter.notifications.getPermission();
      expect(["granted", "denied", "prompt", "unsupported"]).toContain(perm);
      await adapter.notifications.cancel(1);
    });
  });
}

// Run the shared contract suite against the default web adapter
runPlatformContractSuite("web", createWebPlatformAdapter);

describe("Native M0 stub contract", () => {
  it("throws NotImplementedError on every native port stub", () => {
    const native = createNativePlatformAdapter();
    expect(native.kind).toBe("native");
    expect(() => native.storage.getItem("k")).toThrow(NotImplementedError);
    expect(() => native.secureStorage.getItem("k")).toThrow(NotImplementedError);
    expect(() => native.files.pickFiles()).toThrow(NotImplementedError);
    expect(() => native.clipboard.writeText("x")).toThrow(NotImplementedError);
    expect(() => native.notifications.getPermission()).toThrow(NotImplementedError);
    expect(() => native.authRedirect.redirectTo("/beranda")).toThrow(NotImplementedError);
    expect(() => native.ocr.isAvailable()).toThrow(NotImplementedError);
    expect(() => native.lifecycle.isOnline()).toThrow(NotImplementedError);
  });
});
