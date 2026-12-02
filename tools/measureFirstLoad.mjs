/**
 * Mengukur ukuran bundel (`dist/assets`) dan waktu menuju interaktif (throttled Slow 4G + 4x CPU)
 * serta memverifikasi bahwa aset besar (`/tesseract/*`, data JLPT) tidak dimuat pada rute `/` dan `/login`.
 * Tanpa dependensi baru (memakai Playwright devDependency & Node built-in `zlib`).
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { chromium } from "playwright";

const PORT = 4183;
const BASE_URL = `http://127.0.0.1:${PORT}`;

function measureDistChunks() {
  const dir = path.resolve(process.cwd(), "dist/assets");
  const files = fs
    .readdirSync(dir)
    .map((name) => {
      const buf = fs.readFileSync(path.join(dir, name));
      const gz = zlib.gzipSync(buf);
      return {
        name,
        kb: Number((buf.length / 1000).toFixed(2)),
        gzKb: Number((gz.length / 1000).toFixed(2)),
      };
    })
    .sort((a, b) => b.kb - a.kb);

  const indexJs = files.find((f) => /^index-.*\.js$/.test(f.name)) ?? null;
  const indexCss = files.find((f) => /^index-.*\.css$/.test(f.name)) ?? null;
  const over500Js = files.filter((f) => f.name.endsWith(".js") && f.kb > 500);
  return { files, indexJs, indexCss, over500Js };
}

async function waitForServer(url, timeoutMs = 15_000) {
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
  throw new Error(`Preview server tidak merespons di ${url}`);
}

const stats = measureDistChunks();
console.log("=== Ukuran Bundel Produksi ===");
if (stats.indexJs) {
  console.log(`Entry utama JS : ${stats.indexJs.name} = ${stats.indexJs.kb} kB (gzip ${stats.indexJs.gzKb} kB)`);
}
if (stats.indexCss) {
  console.log(`CSS utama      : ${stats.indexCss.name} = ${stats.indexCss.kb} kB (gzip ${stats.indexCss.gzKb} kB)`);
}
console.log(`Chunk JS >500kB: ${stats.over500Js.length}`);
console.log("10 aset terbesar:");
for (const f of stats.files.slice(0, 10)) {
  console.log(`  - ${f.name.padEnd(40)} ${String(f.kb).padStart(7)} kB (gzip ${String(f.gzKb).padStart(6)} kB)`);
}

const viteBin = path.resolve(process.cwd(), "node_modules/vite/bin/vite.js");
const preview = spawn(
  process.execPath,
  [viteBin, "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: process.cwd(), stdio: "ignore", env: { ...process.env } },
);

let browser;
try {
  await waitForServer(BASE_URL);
  browser = await chromium.launch({ headless: true });

  console.log("\n=== Profil Throttled (Slow 4G 1.6 Mbps / 150 ms RTT + CPU 4x) ===");
  for (const target of [
    { route: "/", readySelector: "h1" },
    { route: "/login", readySelector: 'input[type="email"]' },
  ]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    // Stub Google Fonts agar latensi jaringan luar tidak mengganggu pengukuran lokal
    await context.route("https://fonts.googleapis.com/**", (r) =>
      r.fulfill({ status: 200, contentType: "text/css", body: "" }),
    );
    await context.route("https://fonts.gstatic.com/**", (r) =>
      r.fulfill({ status: 200, contentType: "font/woff2", body: "" }),
    );
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

    const requestedUrls = [];
    const jsBytesTransferred = [];
    page.on("response", async (res) => {
      const url = res.url();
      requestedUrls.push(url);
      if (url.startsWith(BASE_URL) && url.endsWith(".js")) {
        try {
          const buf = await res.body();
          jsBytesTransferred.push({
            file: path.basename(new URL(url).pathname),
            kb: Number((buf.length / 1000).toFixed(2)),
            gzKb: Number((zlib.gzipSync(buf).length / 1000).toFixed(2)),
          });
        } catch {
          // abaikan jika body sudah dilepas
        }
      }
    });

    const t0 = performance.now();
    await page.goto(`${BASE_URL}${target.route}`, { waitUntil: "domcontentloaded" });
    await page.locator(target.readySelector).first().waitFor({ state: "visible", timeout: 30_000 });
    const interactiveMs = Math.round(performance.now() - t0);

    const navTiming = await page.evaluate(() => {
      const e = performance.getEntriesByType("navigation")[0];
      if (!e) return null;
      return {
        dclMs: Math.round(e.domContentLoadedEventEnd),
        loadMs: Math.round(e.loadEventEnd),
      };
    });

    const forbidden = requestedUrls.filter(
      (u) =>
        u.includes("/tesseract/") ||
        /jlpt\d+N\dData/i.test(u) ||
        /seedQuestionPack/i.test(u) ||
        /sql-wasm/i.test(u),
    );
    assert.equal(
      forbidden.length,
      0,
      `Aset besar terlarang ikut dimuat pada ${target.route}: ${forbidden.join(", ")}`,
    );

    const totalJsKb = jsBytesTransferred.reduce((s, x) => s + x.kb, 0).toFixed(2);
    const totalJsGzKb = jsBytesTransferred.reduce((s, x) => s + x.gzKb, 0).toFixed(2);
    console.log(
      `  ${target.route.padEnd(7)} -> interaktif: ${String(interactiveMs).padStart(5)} ms | DCL: ${navTiming?.dclMs ?? "-"} ms | JS awal: ${jsBytesTransferred.length} berkas (${totalJsKb} kB raw / ${totalJsGzKb} kB gzip) | tesseract/JLPT fetched: 0`,
    );
    await context.close();
  }
} finally {
  if (browser) await browser.close();
  preview.kill("SIGTERM");
}
