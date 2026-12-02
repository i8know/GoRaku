import fs from "node:fs";
import path from "node:path";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import CaptchaWidget from "../../components/CaptchaWidget";
import PrivacyPolicyPage from "../../pages/PrivacyPolicy";
import { useAuthStore } from "../../store/useAuthStore";
import { getCaptchaSiteKey, isCaptchaEnabled } from "../captcha";
import { CLOUDFLARE_TURNSTILE_ORIGIN, injectSupabaseConnectSrc } from "../csp";
import { CURRENT_CONSENT_VERSION } from "../supabase";

function getDirectiveTokens(html: string, directive: string): string[] {
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  const cspTag = metaTags.find((t) =>
    /\bhttp-equiv\s*=\s*(?:"Content-Security-Policy"|'Content-Security-Policy')/i.test(t),
  );
  const m = cspTag?.match(/\bcontent\s*=\s*"([^"]+)"/i);
  const csp = m?.[1] ?? "";
  const dir = csp.match(new RegExp(`(?:^|;)\\s*${directive}\\s+([^;]+)`, "i"));
  return dir ? dir[1].trim().split(/\s+/) : [];
}

describe("B4 Task 3 — Perlindungan Anti-Bot CAPTCHA (Feature Flag), CSP Ketat & Kebijakan Privasi", () => {
  it("1) Flag OFF secara bawaan: tidak ada widget/request pihak ketiga dan CSP tetap identik byte-per-byte", () => {
    expect(isCaptchaEnabled("")).toBe(false);
    expect(isCaptchaEnabled("   ")).toBe(false);
    expect(getCaptchaSiteKey("sb_secret_salah_tempel")).toBe("");
    expect(isCaptchaEnabled("0x4AAAAAA_validSiteKey")).toBe(true);

    const htmlOff = renderToString(
      <CaptchaWidget siteKeyOverride="" onTokenChange={() => {}} />,
    );
    expect(htmlOff).toBe("");

    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    const injectedOff = injectSupabaseConnectSrc(indexHtml, "", { enableTurnstileCsp: false });
    expect(injectedOff).toBe(indexHtml);
    expect(injectedOff).not.toContain(CLOUDFLARE_TURNSTILE_ORIGIN);
  });

  it("2) Flag ON menyuntikkan tepat origin Cloudflare Turnstile ke script-src, frame-src, connect-src tanpa wildcard/unsafe-inline", () => {
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    const injectedOn = injectSupabaseConnectSrc(indexHtml, "https://demo.supabase.co", {
      enableTurnstileCsp: true,
    });

    const scriptTokens = getDirectiveTokens(injectedOn, "script-src");
    const frameTokens = getDirectiveTokens(injectedOn, "frame-src");
    const connectTokens = getDirectiveTokens(injectedOn, "connect-src");

    expect(scriptTokens).toContain(CLOUDFLARE_TURNSTILE_ORIGIN);
    expect(scriptTokens).not.toContain("'unsafe-inline'");
    expect(scriptTokens.some((t) => t.includes("*"))).toBe(false);

    expect(frameTokens).toContain(CLOUDFLARE_TURNSTILE_ORIGIN);
    expect(connectTokens).toContain(CLOUDFLARE_TURNSTILE_ORIGIN);
    expect(connectTokens).toContain("https://demo.supabase.co");

    // Idempoten
    expect(
      injectSupabaseConnectSrc(injectedOn, "https://demo.supabase.co", {
        enableTurnstileCsp: true,
      }),
    ).toBe(injectedOn);
  });

  it("3) captchaToken diteruskan ke signInWithPassword, signUp, dan resetPasswordForEmail", async () => {
    const mockClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        signInWithPassword: vi.fn(async () => ({ data: { session: null, user: null }, error: null })),
        signUp: vi.fn(async () => ({ data: { session: null, user: { id: "u1" } }, error: null })),
        resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
      },
    } as unknown as SupabaseClient;

    const cleanup = useAuthStore.getState().init(mockClient);
    try {
      await useAuthStore.getState().signIn("uji@goraku.id", "Password123!", "tok-signin");
      expect(mockClient.auth.signInWithPassword).toHaveBeenCalledWith({
        email: "uji@goraku.id",
        password: "Password123!",
        options: { captchaToken: "tok-signin" },
      });

      await useAuthStore.getState().signUp({
        email: "uji@goraku.id",
        password: "Password123!",
        name: "Uji",
        captchaToken: "tok-signup",
      });
      expect(mockClient.auth.signUp).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "uji@goraku.id",
          options: expect.objectContaining({ captchaToken: "tok-signup" }),
        }),
      );

      await useAuthStore.getState().sendPasswordReset("uji@goraku.id", "tok-reset");
      expect(mockClient.auth.resetPasswordForEmail).toHaveBeenCalledWith(
        "uji@goraku.id",
        expect.objectContaining({ captchaToken: "tok-reset" }),
      );
    } finally {
      cleanup();
      useAuthStore.getState().resetForTest();
    }
  });

  it("4) Widget yang gagal/diblokir menampilkan pesan jelas + tombol pemulihan, dan PrivacyPolicy mengungkapkan Cloudflare Turnstile + versi B4", () => {
    const errHtml = renderToString(
      <CaptchaWidget
        siteKeyOverride="1x00000000000000000000AA"
        initialStateForTest="error"
        onTokenChange={() => {}}
      />,
    );
    expect(errHtml).toContain("Cloudflare Turnstile");
    expect(errHtml).toContain("challenges.cloudflare.com");
    expect(errHtml).toContain("Muat ulang verifikasi");
    expect(errHtml).toContain('aria-live="polite"');

    const privHtml = renderToString(
      <MemoryRouter initialEntries={["/privasi"]}>
        <PrivacyPolicyPage />
      </MemoryRouter>,
    );
    expect(CURRENT_CONSENT_VERSION).toBe("2026-12-02-b4");
    expect(privHtml).toContain("Draf — perlu ditinjau.");
    expect(privHtml).toContain("2026-12-02-b4");
    expect(privHtml).toContain("Cloudflare Turnstile");
    expect(privHtml).toContain("challenges.cloudflare.com");
  });
});
