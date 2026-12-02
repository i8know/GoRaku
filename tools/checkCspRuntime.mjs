// Uji regresi CSP runtime (B4 Task 4):
// Menyajikan build produksi `dist/` melalui `vite preview`, mengunjungi rute-rute utama
// di headless Chromium (Playwright), dan memastikan 0 pelanggaran CSP & 0 console error.

import { spawn } from "node:child_process";
import path from "node:path";
import { chromium } from "playwright";

const PORT = 4179;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ROUTES = ["/", "/login", "/privasi", "/syarat", "/deck", "/library"];

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // tunggu server siap
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`vite preview tidak siap pada ${url} dalam ${timeoutMs} ms`);
}

const viteBin = path.resolve(process.cwd(), "node_modules/vite/bin/vite.js");
const server = spawn(
  process.execPath,
  [viteBin, "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  {
    cwd: process.cwd(),
    stdio: "ignore",
    env: { ...process.env },
  },
);

try {
  await waitForServer(BASE_URL);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const cspViolations = [];
  const consoleErrors = [];
  const pageErrors = [];

  await page.addInitScript(() => {
    window.__gorakuCspViolations = [];
    window.addEventListener("securitypolicyviolation", (e) => {
      window.__gorakuCspViolations.push({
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

  // Blokir Google Fonts eksternal agar uji deterministik & offline-safe tanpa error jaringan palsu
  await page.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/css", body: "" }),
  );
  await page.route("https://fonts.gstatic.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "font/woff2", body: "" }),
  );

  for (const routePath of ROUTES) {
    await page.goto(`${BASE_URL}${routePath}`, { waitUntil: "networkidle" });
    const found = await page.evaluate(() => window.__gorakuCspViolations ?? []);
    for (const v of found) {
      cspViolations.push({ route: routePath, ...v });
    }
  }

  await browser.close();

  if (cspViolations.length > 0 || consoleErrors.length > 0 || pageErrors.length > 0) {
    console.error("[checkCspRuntime] GAGAL:", { cspViolations, consoleErrors, pageErrors });
    process.exit(1);
  }

  console.log(
    `[checkCspRuntime] OK — ${ROUTES.length} rute (${ROUTES.join(", ")}) lulus dengan 0 pelanggaran CSP & 0 console error.`,
  );
} finally {
  server.kill("SIGTERM");
}
