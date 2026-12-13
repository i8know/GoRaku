import React from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { User } from "@supabase/supabase-js";
import LandingPage, { resolveLandingRouteAction } from "../Landing";
import LoginPage, { resolveAuthModeFromSearch } from "../LoginPage";
import { useAuthStore } from "../../store/useAuthStore";
import {
  getPlatform,
  resetPlatformAdapter,
  setPlatformAdapter,
  type PlatformAdapter,
} from "../../platform";

const SAMPLE_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  role: "authenticated",
  email: "pelajar@example.com",
} as unknown as User;

function makeMockPlatform(opts: { kind: "web" | "native"; mobileViewport: boolean }): PlatformAdapter {
  const base = getPlatform();
  return {
    ...base,
    kind: opts.kind,
    lifecycle: {
      ...base.lifecycle,
      matchMedia: (query: string) => ({
        matches: opts.mobileViewport && query.includes("max-width: 720px"),
        subscribe: () => () => {},
      }),
    },
  };
}

function withSsrAuthState<T>(
  patch: Partial<{
    status: "loading" | "signedOut" | "signedIn";
    user: User | null;
    recoveryMode: boolean;
    isConfigured: boolean;
    configError: string | null;
  }>,
  fn: () => T,
): T {
  const init = useAuthStore.getInitialState();
  const prev = {
    status: init.status,
    user: init.user,
    recoveryMode: init.recoveryMode,
    isConfigured: init.isConfigured,
    configError: init.configError,
  };
  Object.assign(init, patch);
  useAuthStore.setState(patch);
  try {
    return fn();
  } finally {
    Object.assign(init, prev);
  }
}

describe("Landing routing, MobileLanding, dan LoginPage mode", () => {
  beforeEach(() => {
    resetPlatformAdapter();
    useAuthStore.getState().resetForTest();
  });

  afterEach(() => {
    resetPlatformAdapter();
    useAuthStore.getState().resetForTest();
  });

  it("resolveLandingRouteAction mengarahkan user signedIn langsung ke /beranda dan menahan render saat loading", () => {
    expect(resolveLandingRouteAction("loading", null, false)).toEqual({ action: "loading" });
    expect(resolveLandingRouteAction("signedIn", SAMPLE_USER, false)).toEqual({
      action: "redirect",
      to: "/beranda",
    });
    expect(resolveLandingRouteAction("signedOut", null, true)).toEqual({
      action: "redirect",
      to: "/atur-ulang-sandi",
    });
    expect(resolveLandingRouteAction("signedOut", null, false)).toEqual({ action: "render" });
  });

  it("resolveAuthModeFromSearch membaca query ?mode=register, ?mode=signup, ?mode=forgot, dan default login", () => {
    expect(resolveAuthModeFromSearch("?mode=register")).toBe("register");
    expect(resolveAuthModeFromSearch("?mode=signup")).toBe("register");
    expect(resolveAuthModeFromSearch("?mode=forgot")).toBe("forgot");
    expect(resolveAuthModeFromSearch("?error_description=Akses+ditolak")).toBe("login");
    expect(resolveAuthModeFromSearch("")).toBe("login");
  });

  it("merender MobileLanding ringkas saat layar <=720px atau native Android, dan desktop Landing lengkap saat layar lebar", () => {
    withSsrAuthState({ status: "signedOut", user: null, recoveryMode: false }, () => {
      // 1. Mobile web (<=720px)
      setPlatformAdapter(makeMockPlatform({ kind: "web", mobileViewport: true }));
      const mobileHtml = renderToString(
        <MemoryRouter initialEntries={["/"]}>
          <LandingPage />
        </MemoryRouter>,
      );
      expect(mobileHtml).toContain("mobile-landing");
      expect(mobileHtml).toContain("Baca karya asli Jepang, simpan kosakata langsung ke ingatan");
      expect(mobileHtml).toContain("Mulai Belajar Gratis");
      expect(mobileHtml).toContain('href="/login?mode=register"');
      expect(mobileHtml).toContain("Masuk ke Akun");
      expect(mobileHtml).toContain('href="/login"');
      expect(mobileHtml).toContain("Tambang ke Sub-deck N5");
      expect(mobileHtml).not.toContain("landing-nav");
      expect(mobileHtml).not.toContain('id="eksplorer"');

      // 2. Native Android (bahkan jika viewport >720px seperti landscape/tablet)
      setPlatformAdapter(makeMockPlatform({ kind: "native", mobileViewport: false }));
      const nativeHtml = renderToString(
        <MemoryRouter initialEntries={["/"]}>
          <LandingPage />
        </MemoryRouter>,
      );
      expect(nativeHtml).toContain("mobile-landing");
      expect(nativeHtml).toContain('href="/login?mode=register"');

      // 3. Desktop web (>720px) tetap menampilkan Landing lengkap
      setPlatformAdapter(makeMockPlatform({ kind: "web", mobileViewport: false }));
      const desktopHtml = renderToString(
        <MemoryRouter initialEntries={["/"]}>
          <LandingPage />
        </MemoryRouter>,
      );
      expect(desktopHtml).toContain("landing-nav");
      expect(desktopHtml).toContain('id="eksplorer"');
      expect(desktopHtml).toContain('href="/privasi"');
      expect(desktopHtml).toContain('href="/syarat"');
    });
  });

  it("tidak merender Landing sama sekali saat pengguna sudah signedIn (langsung mengarah ke /beranda)", () => {
    setPlatformAdapter(makeMockPlatform({ kind: "web", mobileViewport: true }));
    withSsrAuthState({ status: "signedIn", user: SAMPLE_USER, recoveryMode: false }, () => {
      const html = renderToString(
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/beranda" element={<div>DASHBOARD_BERANDA</div>} />
          </Routes>
        </MemoryRouter>,
      );
      expect(html).not.toContain("mobile-landing");
      expect(html).not.toContain("Mulai Belajar Gratis");
    });
  });

  it("LoginPage membuka form Buat akun langsung saat dibuka lewat /login?mode=register", () => {
    withSsrAuthState(
      {
        status: "signedOut",
        user: null,
        recoveryMode: false,
        isConfigured: true,
        configError: null,
      },
      () => {
        const registerHtml = renderToString(
          <MemoryRouter initialEntries={["/login?mode=register"]}>
            <LoginPage />
          </MemoryRouter>,
        );
        expect(registerHtml).toContain("Buat akun");
        expect(registerHtml).toContain("Nama lengkap");
        expect(registerHtml).toContain("Konfirmasi kata sandi");

        const loginHtml = renderToString(
          <MemoryRouter initialEntries={["/login"]}>
            <LoginPage />
          </MemoryRouter>,
        );
        expect(loginHtml).toContain(">Masuk<");
        expect(loginHtml).not.toContain("Konfirmasi kata sandi");
      },
    );
  });
});
