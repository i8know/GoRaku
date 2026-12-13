/**
 * Mobile Playwright smoke & multi-viewport audit suite for GoRaku M0.
 *
 * Usage:
 *   npm run test:e2e:mobile
 *   node e2e/mobileSmoke.e2e.mjs --skip-build --capture-audit
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import {
  installSupabaseNetworkMock,
  MOCK_SUPABASE_PUBLISHABLE_KEY,
  MOCK_SUPABASE_URL,
  MOCK_USER_EMAIL,
  MOCK_USER_ID,
  MOCK_USER_PASSWORD,
} from "./supabaseMock.mjs";

const PORT = 4182;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const AUDIT_DIR = path.resolve(process.cwd(), "docs/mobile/audit");
const skipBuild = process.argv.includes("--skip-build");
const captureAudit = process.argv.includes("--capture-audit");

async function waitForServer(url, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for preview server
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`vite preview did not respond at ${url} within ${timeoutMs} ms`);
}

async function attachGuards(page) {
  const cspViolations = [];
  const pageErrors = [];

  await page.addInitScript(() => {
    window.__m0CspViolations = [];
    window.addEventListener("securitypolicyviolation", (e) => {
      window.__m0CspViolations.push({
        directive: e.violatedDirective,
        blockedURI: e.blockedURI,
      });
    });
  });

  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });

  const collectCsp = async () => {
    try {
      const items = await page.evaluate(() => window.__m0CspViolations ?? []);
      if (items.length > 0) cspViolations.push(...items);
    } catch {
      // Ignore during navigation
    }
    return cspViolations;
  };

  return { cspViolations, pageErrors, collectCsp };
}

async function signInViaUi(page) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(MOCK_USER_EMAIL);
  await page.locator('input[type="password"]').fill(MOCK_USER_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => u.pathname.startsWith("/beranda"), { timeout: 15_000 });
}

async function waitForPresetDeckSeed(page) {
  await page.waitForFunction(
    async (uid) => {
      const dbName = `goraku-${uid}-decks`;
      return await new Promise((resolve) => {
        const req = indexedDB.open(dbName);
        req.onerror = () => resolve(false);
        req.onsuccess = () => {
          const db = req.result;
          try {
            if (!db.objectStoreNames.contains("cards")) {
              db.close();
              resolve(false);
              return;
            }
            const tx = db.transaction("cards", "readonly");
            const getReq = tx.objectStore("cards").get("ps-n1::sps-n1-01");
            getReq.onerror = () => {
              db.close();
              resolve(false);
            };
            getReq.onsuccess = () => {
              const found = Boolean(getReq.result);
              db.close();
              resolve(found);
            };
          } catch {
            db.close();
            resolve(false);
          }
        };
      });
    },
    MOCK_USER_ID,
    { timeout: 15_000 },
  );
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  );
}

async function assertNotCoveredByBottomBar(page, selector, label) {
  const result = await page.evaluate((sel) => {
    const tabbar = document.querySelector(".mobile-tabbar");
    const target = document.querySelector(sel);
    if (!tabbar || !target) return { skipped: true };
    const tabRect = tabbar.getBoundingClientRect();
    if (tabRect.height === 0) return { skipped: true };
    target.scrollIntoView({ block: "center" });
    const rect = target.getBoundingClientRect();
    return {
      skipped: false,
      targetBottom: rect.bottom,
      tabTop: tabRect.top,
      tabHeight: tabRect.height,
    };
  }, selector);

  if (result.skipped) return;
  assert.ok(
    result.targetBottom <= result.tabTop + 2,
    `${label} (${selector}) overlaps .mobile-tabbar: targetBottom=${result.targetBottom.toFixed(1)} > tabTop=${result.tabTop.toFixed(1)}`,
  );
}

async function maybeShot(page, name) {
  if (!captureAudit) return;
  fs.mkdirSync(AUDIT_DIR, { recursive: true });
  const filePath = path.join(AUDIT_DIR, `${name}.png`);
  await page.screenshot({ path: filePath, fullPage: false });
  capturedFiles.push(`docs/mobile/audit/${name}.png`);
}

const capturedFiles = [];

// 1. Build production bundle with mock Supabase endpoint unless --skip-build
const viteBin = path.resolve(process.cwd(), "node_modules/vite/bin/vite.js");
if (!skipBuild) {
  console.log("[Mobile E2E] Membangun dist produksi dengan endpoint mock Supabase…");
  const buildRes = spawnSync(process.execPath, [viteBin, "build"], {
    cwd: process.cwd(),
    stdio: "inherit",
    env: {
      ...process.env,
      VITE_SUPABASE_URL: MOCK_SUPABASE_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: MOCK_SUPABASE_PUBLISHABLE_KEY,
      VITE_CAPTCHA_SITE_KEY: "",
    },
  });
  if (buildRes.status !== 0) {
    process.exit(buildRes.status ?? 1);
  }
}

// 2. Launch vite preview
const previewProc = spawn(
  process.execPath,
  [viteBin, "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: process.cwd(), stdio: "ignore", env: { ...process.env } },
);

const suiteStart = performance.now();
let browser;

try {
  await waitForServer(BASE_URL);
  browser = await chromium.launch({ headless: true });

  // -------------------------------------------------------------------------
  // Test A: Responsive Nav Split — Desktop (1280x800) vs Mobile (390x844)
  // -------------------------------------------------------------------------
  {
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: "id-ID",
    });
    await installSupabaseNetworkMock(desktopCtx);
    const desktopPage = await desktopCtx.newPage();
    const dGuards = await attachGuards(desktopPage);
    await signInViaUi(desktopPage);

    await desktopPage.locator(".sidebar").waitFor({ state: "visible" });
    assert.equal(await desktopPage.locator(".sidebar").isVisible(), true);
    assert.equal(await desktopPage.locator(".mobile-tabbar").isVisible(), false);
    assert.equal(dGuards.pageErrors.length, 0, `Desktop page errors: ${dGuards.pageErrors.join("; ")}`);
    assert.equal((await dGuards.collectCsp()).length, 0, "Unexpected CSP violations on desktop");
    await desktopCtx.close();
    console.log("✓ A) Nav split desktop (1280×800): DesktopSidebar terlihat, MobileTabBar tersembunyi");
  }

  // -------------------------------------------------------------------------
  // Test B: Mobile 390×844 Core Smoke Flow
  // -------------------------------------------------------------------------
  {
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: "id-ID",
    });
    await installSupabaseNetworkMock(mobileCtx);
    const page = await mobileCtx.newPage();
    const guards = await attachGuards(page);

    // 0. Compact mobile landing screen at 390x844 (signed out)
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await page.locator(".mobile-landing").waitFor({ state: "visible" });
    assert.equal(await page.locator(".landing-nav").count(), 0, "Desktop .landing-nav must not render on mobile");
    await assertNoHorizontalOverflow(page, "390x844 / (mobile landing)");
    await maybeShot(page, "390x844-landing");

    // Primary CTA -> Sign up mode (/login?mode=register)
    await page.locator(".mobile-landing-btn-primary").click();
    await page.waitForURL((u) => u.pathname === "/login" && u.searchParams.get("mode") === "register", { timeout: 10_000 });
    await page.getByRole("heading", { name: "Buat akun" }).waitFor({ state: "visible" });

    // Back to landing -> Secondary CTA -> Login mode (/login)
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.locator(".mobile-landing-btn-secondary").click();
    await page.waitForURL((u) => u.pathname === "/login" && !u.searchParams.has("mode"), { timeout: 10_000 });
    await page.getByRole("heading", { name: "Masuk" }).waitFor({ state: "visible" });

    // 1. Sign-in screen at 390x844
    await page.locator('input[type="email"]').waitFor({ state: "visible" });
    await assertNoHorizontalOverflow(page, "390x844 /login");

    const emailFontSize = await page
      .locator('input[type="email"]')
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(
      emailFontSize >= 16,
      `Email input font-size on mobile must be >= 16px to prevent iOS zoom (got ${emailFontSize}px)`,
    );
    await maybeShot(page, "390x844-login");

    await page.locator('input[type="email"]').fill(MOCK_USER_EMAIL);
    await page.locator('input[type="password"]').fill(MOCK_USER_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((u) => u.pathname.startsWith("/beranda"), { timeout: 15_000 });
    await waitForPresetDeckSeed(page);

    // Signed-in user visiting "/" on mobile goes directly to Dashboard (/beranda)
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.waitForURL((u) => u.pathname === "/beranda", { timeout: 15_000 });
    assert.equal(await page.locator(".mobile-landing").count(), 0, "Signed-in user must not see mobile landing");

    // Verify MobileTabBar (5 items) visible & DesktopSidebar hidden
    await page.locator(".mobile-tabbar").waitFor({ state: "visible" });
    assert.equal(await page.locator(".sidebar").isVisible(), false);
    assert.equal(await page.locator(".mobile-tabbar-item").count(), 5);
    await assertNoHorizontalOverflow(page, "390x844 /beranda");

    // Verify touch targets >= 44px on MobileTabBar items
    const minTabHeight = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll(".mobile-tabbar-item"));
      return Math.min(...items.map((el) => el.getBoundingClientRect().height));
    });
    assert.ok(minTabHeight >= 44, `MobileTabBar item height < 44px: ${minTabHeight}`);
    await maybeShot(page, "390x844-beranda");

    // Open "Lainnya" drawer and verify secondary destinations
    await page.locator('button[aria-label="Lainnya"]').click();
    await page.locator("#mobile-more-drawer").waitFor({ state: "visible" });
    await page.waitForTimeout(220);
    await maybeShot(page, "390x844-drawer-open");
    await page.locator('button[aria-label="Tutup menu lainnya"]').click();
    await page.locator("#mobile-more-drawer").waitFor({ state: "hidden" });

    // 2. Library at 390x844
    await page.locator('.mobile-tabbar a[href="/library"]').click();
    await page.waitForURL((u) => u.pathname.startsWith("/library"), { timeout: 10_000 });
    await page.getByRole("heading", { name: /Perpustakaan/i }).first().waitFor({ state: "visible", timeout: 10_000 });
    await assertNoHorizontalOverflow(page, "390x844 /library");
    await maybeShot(page, "390x844-library");

    // 3. Decks + Import Deck modal open at 390x844
    await page.locator('.mobile-tabbar a[href="/deck"]').click();
    await page.waitForURL((u) => u.pathname === "/deck", { timeout: 10_000 });
    await page.getByRole("heading", { name: /Deck/i }).first().waitFor({ state: "visible", timeout: 10_000 });
    await assertNoHorizontalOverflow(page, "390x844 /deck");
    await maybeShot(page, "390x844-decks");

    const overflowBtn = page.locator('button[aria-label="Menu aksi deck"]');
    await overflowBtn.waitFor({ state: "visible", timeout: 10_000 });
    await overflowBtn.click();
    const importMenuItem = page.getByRole("menuitem", { name: /Impor/i }).first();
    await importMenuItem.waitFor({ state: "visible", timeout: 10_000 });
    await importMenuItem.click();
    await page.locator(".imp-modal").waitFor({ state: "visible" });
    await page.waitForTimeout(220);
    await assertNoHorizontalOverflow(page, "390x844 import modal");
    const closeBox = await page.locator(".imp-modal .modal-close").boundingBox();
    assert.ok(closeBox && closeBox.height >= 44 && closeBox.width >= 44, `Import modal close target too small: ${JSON.stringify(closeBox)}`);
    // Verify close button does not overlap step indicator circles
    const stepsOverlap = await page.evaluate(() => {
      const closeEl = document.querySelector(".imp-modal .modal-close");
      const stepsEl = document.querySelector(".imp-modal .imp-steps");
      if (!closeEl || !stepsEl) return false;
      const a = closeEl.getBoundingClientRect();
      const b = stepsEl.getBoundingClientRect();
      return !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    });
    assert.equal(stepsOverlap, false, "Import modal close button must not overlap step indicators");
    await maybeShot(page, "390x844-decks-import-modal");
    await page.locator(".imp-modal .modal-close").click();
    await page.locator(".imp-modal").waitFor({ state: "hidden" });

    // 4. Review start + tap-to-flip + rate at 390x844
    await page.goto(`${BASE_URL}/deck/ps-n1/review`, { waitUntil: "domcontentloaded" });
    await page.locator(".review-card-front").waitFor({ state: "visible", timeout: 15_000 });
    await assertNoHorizontalOverflow(page, "390x844 /deck/ps-n1/review (front)");
    await assertNotCoveredByBottomBar(page, ".review-show", "Review show button");
    await maybeShot(page, "390x844-review-front");

    // Tap card face (avoiding audio button) to flip
    await page.locator(".review-word").click();
    await page.locator(".review-answer").waitFor({ state: "visible" });
    await page.locator(".review-buttons").waitFor({ state: "visible" });
    await assertNoHorizontalOverflow(page, "390x844 /deck/ps-n1/review (back)");
    await assertNotCoveredByBottomBar(page, ".review-btn-good", "Review rating button");
    await maybeShot(page, "390x844-review-back");

    // Rate card "Baik"
    await page.locator(".review-btn-good").click();
    await page.locator(".review-show").waitFor({ state: "visible" });

    // 5. Settings + offline UX at 390x844
    await page.goto(`${BASE_URL}/settings`, { waitUntil: "domcontentloaded" });
    await page.locator("#settings-account-heading").waitFor({ state: "visible" });
    await assertNoHorizontalOverflow(page, "390x844 /settings");
    await assertNotCoveredByBottomBar(page, ".pg-primary", "Settings save button");
    await maybeShot(page, "390x844-settings");

    // Simulate offline -> calm OfflineBanner appears & sync button disabled
    await mobileCtx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.locator(".offline-banner").waitFor({ state: "visible" });
    const syncBtn = page.getByRole("button", { name: /Sinkronkan sekarang/i });
    if (await syncBtn.count()) {
      assert.equal(await syncBtn.first().isDisabled(), true, "Sync button must be disabled while offline");
    }
    await maybeShot(page, "390x844-settings-offline");
    await mobileCtx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.locator(".offline-banner").waitFor({ state: "hidden" });

    assert.equal(guards.pageErrors.length, 0, `Mobile page errors: ${guards.pageErrors.join("; ")}`);
    assert.equal((await guards.collectCsp()).length, 0, "Unexpected CSP violations on mobile");
    await mobileCtx.close();
    console.log("✓ B) Mobile smoke 390×844 (login, nav 5-tab + drawer, library, decks + import modal, review tap-flip, settings + offline)");
  }

  // -------------------------------------------------------------------------
  // Test C: Multi-viewport zero-overflow check (+ audit screenshots if enabled)
  // -------------------------------------------------------------------------
  const matrix = [
    { name: "360x640", width: 360, height: 640, isMobile: true, hasTouch: true, routes: ["/", "/login", "/beranda", "/deck", "/deck/ps-n1/review", "/library", "/settings"] },
    { name: "412x915", width: 412, height: 915, isMobile: true, hasTouch: true, routes: ["/beranda", "/deck", "/deck/ps-n1/review", "/settings"] },
    { name: "768x1024", width: 768, height: 1024, isMobile: false, hasTouch: true, routes: ["/beranda", "/deck", "/library", "/settings"] },
    { name: "844x390", width: 844, height: 390, isMobile: true, hasTouch: true, routes: ["/beranda", "/deck", "/deck/ps-n1/review"] },
  ];

  for (const vp of matrix) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
      locale: "id-ID",
    });
    await installSupabaseNetworkMock(ctx);
    const page = await ctx.newPage();
    const guards = await attachGuards(page);

    if (vp.routes.includes("/")) {
      await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
      await page.locator(".mobile-landing").waitFor({ state: "visible" });
      await assertNoHorizontalOverflow(page, `${vp.name} /`);
      await maybeShot(page, `${vp.name}-landing`);
    }

    if (vp.routes.includes("/login")) {
      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.locator('input[type="email"]').waitFor({ state: "visible" });
      await assertNoHorizontalOverflow(page, `${vp.name} /login`);
      await maybeShot(page, `${vp.name}-login`);
    }

    await signInViaUi(page);
    await waitForPresetDeckSeed(page);

    for (const route of vp.routes.filter((r) => r !== "/" && r !== "/login")) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded" });
      if (route.endsWith("/review")) {
        await page.locator(".review-card-front").waitFor({ state: "visible", timeout: 15_000 });
      } else {
        await page.locator("h1").first().waitFor({ state: "visible", timeout: 15_000 });
      }
      await assertNoHorizontalOverflow(page, `${vp.name} ${route}`);
      const slug = route.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-");
      await maybeShot(page, `${vp.name}-${slug}`);
    }

    assert.equal(guards.pageErrors.length, 0, `${vp.name} page errors: ${guards.pageErrors.join("; ")}`);
    assert.equal((await guards.collectCsp()).length, 0, `${vp.name} CSP violations`);
    await ctx.close();
    console.log(`✓ C) Viewport ${vp.name}: 0 horizontal overflow across ${vp.routes.length} routes`);
  }

  const elapsedSec = ((performance.now() - suiteStart) / 1000).toFixed(2);
  console.log(`\n[Mobile E2E] SEMUA UJI LULUS (${elapsedSec} dtk).`);
  if (capturedFiles.length > 0) {
    console.log(`[Mobile E2E] ${capturedFiles.length} tangkapan layar audit disimpan di docs/mobile/audit/:`);
    for (const f of capturedFiles) console.log(`  - ${f}`);
  }
} finally {
  if (browser) await browser.close();
  previewProc.kill("SIGTERM");
}
