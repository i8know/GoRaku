import { describe, expect, it } from "vitest";
import { AUTH_CALLBACK_URL } from "../../core/mobileConfig";
import type { PlatformAdapter } from "../ports";
import { createWebPlatformAdapter } from "../web";
import { createNativePlatformAdapter } from "../native";

/**
 * Reusable contract test suite for any `PlatformAdapter` implementation.
 * Runs the same assertions against both web and native Capacitor adapters.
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

    it("returns a valid auth redirect URL for default and secondary routes", () => {
      const adapter = createAdapter();
      const url = adapter.authRedirect.redirectTo("/beranda");
      const resetUrl = adapter.authRedirect.redirectTo("/atur-ulang-sandi");

      if (adapter.kind === "native") {
        expect(url).toBe(AUTH_CALLBACK_URL);
        expect(resetUrl).toBe(`${AUTH_CALLBACK_URL}?next=%2Fatur-ulang-sandi`);
      } else {
        expect(url.endsWith("/beranda")).toBe(true);
        expect(resetUrl.endsWith("/atur-ulang-sandi")).toBe(true);
      }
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

// Run the shared contract suite against both web and native Capacitor adapters
runPlatformContractSuite("web", createWebPlatformAdapter);
runPlatformContractSuite("native", createNativePlatformAdapter);
