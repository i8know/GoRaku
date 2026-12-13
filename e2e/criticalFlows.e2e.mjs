/**
 * Suite uji regresi E2E (Playwright Chromium) terhadap build produksi (`vite preview`)
 * dengan layanan Supabase di-mock di lapisan jaringan (tanpa rahasia di CI).
 *
 * Cara pakai:
 *   npm run test:e2e
 *   node e2e/criticalFlows.e2e.mjs --skip-build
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

const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ARTIFACTS_DIR = path.resolve(process.cwd(), "e2e-artifacts");
const MAX_RETRIES = 1;
const skipBuild = process.argv.includes("--skip-build");

async function waitForServer(url, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // tunggu preview siap
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`vite preview tidak merespons di ${url} dalam ${timeoutMs} ms`);
}

async function attachGuards(page) {
  const cspViolations = [];
  const consoleErrors = [];
  const pageErrors = [];

  await page.addInitScript(() => {
    window.__e2eCspViolations = [];
    window.addEventListener("securitypolicyviolation", (e) => {
      window.__e2eCspViolations.push({
        directive: e.violatedDirective,
        effectiveDirective: e.effectiveDirective,
        blockedURI: e.blockedURI,
      });
    });
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });

  const collectCsp = async () => {
    try {
      const items = await page.evaluate(() => window.__e2eCspViolations ?? []);
      if (items.length > 0) {
        cspViolations.push(...items);
      }
    } catch {
      // Abaikan jika halaman sedang navigasi
    }
    return cspViolations;
  };

  return { cspViolations, consoleErrors, pageErrors, collectCsp };
}

async function signInViaUi(page) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(MOCK_USER_EMAIL);
  await page.locator('input[type="password"]').fill(MOCK_USER_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => u.pathname.startsWith("/beranda"), { timeout: 15_000 });
}

// 1. Build produksi dengan URL & publishable key mock (tanpa rahasia)
const viteBin = path.resolve(process.cwd(), "node_modules/vite/bin/vite.js");
if (!skipBuild) {
  console.log("[E2E] Membangun dist produksi dengan endpoint mock Supabase…");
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

// 2. Jalankan `vite preview`
const previewProc = spawn(
  process.execPath,
  [viteBin, "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: process.cwd(), stdio: "ignore", env: { ...process.env } },
);

const suiteStart = performance.now();
let browser;

const tests = [
  {
    name: "1) Landing dimuat bersih, deep link /deck & /library mengarah ke /login saat keluar, dan 0 CSP violation",
    fn: async (context) => {
      const page = await context.newPage();
      const guards = await attachGuards(page);

      await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
      await page.locator("h1").first().waitFor({ state: "visible" });
      const bodyText = await page.locator("body").innerText();
      assert.ok(bodyText.includes("GoRaku") || bodyText.includes("語楽"), "Landing wajib menampilkan GoRaku");
      assert.equal((await guards.collectCsp()).length, 0, "Landing harus bebas pelanggaran CSP");

      // Deep link & refresh saat keluar -> redirect ke /login tanpa 404
      for (const p of ["/deck", "/library"]) {
        await page.goto(`${BASE_URL}${p}`, { waitUntil: "domcontentloaded" });
        await page.waitForURL((u) => u.pathname === "/login", { timeout: 15_000 });
        await page.locator('input[type="email"]').waitFor({ state: "visible", timeout: 15_000 });
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.locator('input[type="email"]').waitFor({ state: "visible", timeout: 15_000 });
        assert.equal(new URL(page.url()).pathname, "/login");
        assert.equal((await guards.collectCsp()).length, 0, `Rute ${p} bebas pelanggaran CSP`);
      }

      assert.equal(guards.consoleErrors.length, 0, `Console errors: ${guards.consoleErrors.join("; ")}`);
      assert.equal(guards.pageErrors.length, 0, `Page errors: ${guards.pageErrors.join("; ")}`);
    },
  },
  {
    name: "2) Validasi formulir login & pesan galat generik anti-enumerasi",
    fn: async (context) => {
      const page = await context.newPage();
      const guards = await attachGuards(page);

      await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
      await page.locator('input[type="email"]').fill("bukan-email");
      await page.locator('input[type="password"]').fill("abc");
      await page.locator('button[type="submit"]').click();
      await page.locator('[role="alert"]').filter({ hasText: "alamat email yang valid" }).waitFor({ state: "visible" });

      await page.locator('input[type="email"]').fill(MOCK_USER_EMAIL);
      await page.locator('input[type="password"]').fill("SandiSalah999!");
      await page.locator('button[type="submit"]').click();
      const badCredAlert = page
        .locator('[role="alert"]')
        .filter({ hasText: "Email atau kata sandi tidak cocok" })
        .first();
      await badCredAlert.waitFor({ state: "visible", timeout: 15_000 });
      const alertText = await badCredAlert.innerText();
      assert.ok(alertText.includes("Email atau kata sandi tidak cocok"), `Alert tak terduga: ${alertText}`);
      assert.ok(!/not found/i.test(alertText), "Tidak boleh membocorkan email tidak ditemukan");
      assert.equal((await guards.collectCsp()).length, 0);
    },
  },
  {
    name: "3) Masuk dengan sesi mock -> Beranda, deep link + refresh pada /deck dan /library",
    fn: async (context) => {
      const page = await context.newPage();
      const guards = await attachGuards(page);

      await signInViaUi(page);
      await page.locator("main").waitFor({ state: "visible" });

      // Pengguna yang sudah masuk dan membuka "/" harus langsung diarahkan ke /beranda tanpa mampir ke landing
      await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
      await page.waitForURL((u) => u.pathname === "/beranda", { timeout: 15_000 });

      // Deep link & refresh pada /deck
      await page.goto(`${BASE_URL}/deck`, { waitUntil: "domcontentloaded" });
      await page.getByText("Philia Space").first().waitFor({ state: "visible", timeout: 15_000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByText("Philia Space").first().waitFor({ state: "visible", timeout: 15_000 });

      // Deep link & refresh pada /library
      await page.goto(`${BASE_URL}/library`, { waitUntil: "domcontentloaded" });
      await page.locator("h1").first().waitFor({ state: "visible", timeout: 15_000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("h1").first().waitFor({ state: "visible", timeout: 15_000 });

      assert.equal((await guards.collectCsp()).length, 0);
      assert.equal(guards.pageErrors.length, 0);
    },
  },
  {
    name: "4) Sesi review offline: media hilang tenang, khusus keyboard (Spasi/3/Ctrl+Z), selesai, Pelajari lebih, & keluar dengan peringatan tertunda",
    fn: async (context) => {
      const page = await context.newPage();
      const guards = await attachGuards(page);

      await signInViaUi(page);
      // Buka /deck dulu agar seed decks & seluruh kartu ps-n1 pasti selesai ditulis ke IndexedDB
      await page.goto(`${BASE_URL}/deck`, { waitUntil: "domcontentloaded" });
      await page.getByText("Philia Space").first().waitFor({ state: "visible", timeout: 15_000 });

      // Tunggu deterministik sampai localStorage pengaturan & kartu ps-n1::sps-n1-01 benar-benar tersimpan
      await page.waitForFunction(
        async (uid) => {
          if (!localStorage.getItem(`japanese-learning-storage::${uid}`)) return false;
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

      // Atur batas kartu baru = 2 pada pengaturan agar sesi cepat selesai & tombol "Pelajari lebih" muncul,
      // serta sisipkan referensi media hilang pada kartu pertama ps-n1 di IndexedDB untuk uji missing-media hint
      await page.evaluate(async (uid) => {
        const lsKey = `japanese-learning-storage::${uid}`;
        const raw = localStorage.getItem(lsKey);
        if (!raw) {
          throw new Error(`localStorage ${lsKey} tidak ditemukan sebelum mutasi E2E`);
        }
        const parsed = JSON.parse(raw);
        if (!parsed?.state?.settings) {
          throw new Error("Objek settings tidak ditemukan di localStorage");
        }
        parsed.state.settings.newCards = 2;
        parsed.state.settings.audio = false;
        localStorage.setItem(lsKey, JSON.stringify(parsed));

        const dbName = `goraku-${uid}-decks`;
        await new Promise((resolve, reject) => {
          const req = indexedDB.open(dbName);
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            try {
              const db = req.result;
              const tx = db.transaction("cards", "readwrite");
              const store = tx.objectStore("cards");
              const cardKey = "ps-n1::sps-n1-01";
              const getReq = store.get(cardKey);
              getReq.onerror = () => reject(getReq.error);
              getReq.onsuccess = () => {
                try {
                  const card = getReq.result;
                  if (!card) {
                    reject(new Error(`Kartu ${cardKey} belum ada di IndexedDB`));
                    return;
                  }
                  card.audio = "missing-e2e.mp3";
                  card.image = "missing-e2e.png";
                  store.put(card, cardKey);
                } catch (e) {
                  reject(e);
                }
              };
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
              tx.onerror = () => reject(tx.error);
            } catch (e) {
              reject(e);
            }
          };
        });
      }, MOCK_USER_ID);

      // Muat ulang agar newCards=2 terbaca dari localStorage, lalu masuk mode OFFLINE
      await page.goto(`${BASE_URL}/deck/ps-n1/review`, { waitUntil: "domcontentloaded" });
      await page.locator(".review-word").waitFor({ state: "visible", timeout: 15_000 });

      // Masuk mode offline penuh
      await context.setOffline(true);

      // Pastikan review-header tidak lagi dirender, dan missing-media hint tampil tenang untuk audio & gambar
      assert.equal(await page.locator(".review-header").count(), 0, "review-header harus dihapus dari layar review");
      await page.locator(".rv-missing-media").first().waitFor({ state: "visible", timeout: 15_000 });
      assert.equal(await page.locator(".review-stage").getAttribute("data-review-step"), "1");
      assert.equal(await page.locator(".review-stage").getAttribute("data-review-total"), "2");

      // Jalur khusus keyboard: Spasi -> tampilkan jawaban (termasuk hint gambar hilang)
      await page.keyboard.press("Space");
      await page.locator(".review-answer").waitFor({ state: "visible" });
      assert.equal(await page.locator("img.rv-image").count(), 0, "Tidak boleh ada <img> rusak saat blob hilang");

      // Nilai kartu 1 lewat tombol keyboard '3' (Baik) -> maju ke langkah 2 / 2
      await page.keyboard.press("3");
      await page.locator('.review-stage[data-review-step="2"][data-review-total="2"]').waitFor({ state: "visible" });

      // Undo lewat keyboard Ctrl+Z -> kembali ke langkah 1 / 2 dengan jawaban terbuka
      await page.keyboard.press("Control+z");
      await page.locator('.review-stage[data-review-step="1"][data-review-total="2"]').waitFor({ state: "visible" });
      await page.locator(".review-answer").waitFor({ state: "visible" });

      // Selesaikan kedua kartu lewat keyboard
      await page.keyboard.press("3");
      await page.locator('.review-stage[data-review-step="2"][data-review-total="2"]').waitFor({ state: "visible" });
      await page.keyboard.press("Space");
      await page.locator(".review-answer").waitFor({ state: "visible" });
      await page.keyboard.press("3");

      // Layar selesai muncul + tombol "Pelajari lebih +5 kartu baru" berfungsi offline!
      await page.getByText("Sesi selesai!").waitFor({ state: "visible", timeout: 15_000 });
      await page.getByRole("button", { name: /Pelajari lebih \+5 kartu baru/i }).click();
      await page.locator(".review-word").waitFor({ state: "visible", timeout: 15_000 });

      // Pastikan antrean syncOutbox di IndexedDB sudah mencatat perubahan offline sebelum keluar
      await page.waitForFunction(
        async (uid) => {
          const dbName = `goraku-${uid}-decks`;
          return await new Promise((resolve) => {
            const req = indexedDB.open(dbName);
            req.onerror = () => resolve(false);
            req.onsuccess = () => {
              const db = req.result;
              try {
                if (!db.objectStoreNames.contains("syncOutbox")) {
                  db.close();
                  resolve(false);
                  return;
                }
                const tx = db.transaction("syncOutbox", "readonly");
                const countReq = tx.objectStore("syncOutbox").count();
                countReq.onerror = () => {
                  db.close();
                  resolve(false);
                };
                countReq.onsuccess = () => {
                  const ok = (countReq.result || 0) > 0;
                  db.close();
                  resolve(ok);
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

      // Keluar akun saat offline dengan perubahan tertunda -> toast peringatan & redirect ke /login
      await page.locator(".signout-btn, .signout-icon-btn").first().click();
      await page.getByText(/perubahan belum tersinkron/i).waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForURL((u) => u.pathname === "/login", { timeout: 15_000 });

      await context.setOffline(false);
      await page.locator('input[type="email"]').waitFor({ state: "visible", timeout: 15_000 });
      assert.equal((await guards.collectCsp()).length, 0);
      assert.equal(guards.pageErrors.length, 0);
    },
  },
  {
    name: "5) ErrorBoundary menangkap galat pemuatan chunk lazy & menampilkan layar pemulihan tenang (maks 1 tombol --shu)",
    fn: async (context) => {
      const page = await context.newPage();
      const guards = await attachGuards(page);

      await signInViaUi(page);

      // Gagalkan chunk Progress-*.js agar React.lazy melempar galat chunk-load yang ditangkap ErrorBoundary
      await context.route("**/assets/Progress-*.js", (route) =>
        route.abort("failed"),
      );

      await page.goto(`${BASE_URL}/progress`, { waitUntil: "domcontentloaded" });
      await page.locator("#eb-heading").waitFor({ state: "visible", timeout: 15_000 });
      const heading = await page.locator("#eb-heading").innerText();
      assert.ok(
        heading.includes("Pembaruan aplikasi") || heading.includes("gangguan tak terduga"),
        `Heading ErrorBoundary tak terduga: ${heading}`,
      );
      await page.getByRole("button", { name: /Muat ulang/i }).first().waitFor({ state: "visible" });
      await page.getByRole("button", { name: /Kembali ke beranda/i }).first().waitFor({ state: "visible" });
      await page.getByRole("button", { name: /Salin info diagnostik/i }).first().waitFor({ state: "visible" });
      assert.equal(
        await page.locator(".eb-card .pg-primary").count(),
        1,
        "ErrorBoundary hanya boleh memiliki 1 tombol aksi utama (--shu)",
      );
      assert.equal((await guards.collectCsp()).length, 0);
    },
  },
];

let failedCount = 0;

try {
  await waitForServer(BASE_URL);
  browser = await chromium.launch({ headless: true });

  for (let i = 0; i < tests.length; i++) {
    const t = tests[i];
    let passed = false;
    let lastError = null;
    const testStart = performance.now();

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      context.setDefaultTimeout(15_000);
      await installSupabaseNetworkMock(context);
      await context.tracing.start({ screenshots: true, snapshots: true });

      try {
        await t.fn(context);
        await context.tracing.stop();
        await context.close();
        passed = true;
        break;
      } catch (err) {
        lastError = err;
        if (attempt === MAX_RETRIES) {
          fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
          const slug = `fail-test-${i + 1}`;
          await context.tracing.stop({ path: path.join(ARTIFACTS_DIR, `${slug}-trace.zip`) });
          const pages = context.pages();
          if (pages.length > 0) {
            await pages[0]
              .screenshot({ path: path.join(ARTIFACTS_DIR, `${slug}.png`), fullPage: true })
              .catch(() => {});
          }
        } else {
          await context.tracing.stop().catch(() => {});
        }
        await context.close();
      }
    }

    const elapsedMs = (performance.now() - testStart).toFixed(0);
    if (passed) {
      console.log(`  ✓ ${t.name} (${elapsedMs} ms)`);
    } else {
      failedCount += 1;
      console.error(`  ✗ ${t.name} (${elapsedMs} ms)`);
      console.error("   ", lastError);
      if (process.env.GITHUB_ACTIONS) {
        const msg = String(lastError instanceof Error ? lastError.message : lastError)
          .replace(/\r?\n/g, " | ")
          .slice(0, 400);
        console.log(`::error title=E2E gagal::${t.name} — ${msg}`);
      }
    }
  }
} finally {
  if (browser) await browser.close();
  previewProc.kill("SIGTERM");
}

const totalSec = ((performance.now() - suiteStart) / 1000).toFixed(2);
if (failedCount > 0) {
  console.error(`\n[E2E] GAGAL: ${failedCount}/${tests.length} skenario gagal (${totalSec} dtk).`);
  process.exit(1);
}
console.log(`\n[E2E] LULUS: ${tests.length}/${tests.length} skenario lulus dalam ${totalSec} detik (0 pelanggaran CSP).`);
