/**
 * Builds the production web bundle with root base (`/`) guaranteed, syncs into
 * Capacitor Android, and strictly verifies OCR WASM/traineddata assets and base path
 * inside both `dist/` and `android/app/src/main/assets/public/`.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { inspectLfsAndBinaryAssets } from "./checkLfsAssets.mjs";

const rootDir = process.cwd();

if (process.env.APP_BASE_PATH || process.env.FIGMA_PUBLIC_URL) {
  console.error(
    "[capSync] GAGAL: APP_BASE_PATH dan FIGMA_PUBLIC_URL tidak boleh disetel saat build Android (wajib base '/').",
  );
  process.exit(1);
}

const viteBin = path.join(rootDir, "node_modules/vite/bin/vite.js");
const capBin = path.join(rootDir, "node_modules/@capacitor/cli/bin/capacitor");

function runNodeBin(binPath, args, label) {
  console.log(`[capSync] ${label}…`);
  const res = spawnSync(process.execPath, [binPath, ...args], {
    cwd: rootDir,
    stdio: "inherit",
    env: { ...process.env, APP_BASE_PATH: "", FIGMA_PUBLIC_URL: "" },
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runNodeBin(viteBin, ["build"], "Membangun dist produksi (base '/')");
runNodeBin(capBin, ["sync", "android"], "Menyinkronkan aset & plugin ke android/");

// Remove accidental local Windows shortcut files from copied Android assets if present
const strayShortcut = path.join(
  rootDir,
  "android/app/src/main/assets/public/tesseract/lang-data - Shortcut.lnk",
);
if (fs.existsSync(strayShortcut)) {
  fs.rmSync(strayShortcut, { force: true });
}

const assetCheck = inspectLfsAndBinaryAssets({
  rootDir,
  dirs: [
    path.join(rootDir, "dist"),
    path.join(rootDir, "android/app/src/main/assets/public"),
  ],
  requireOcrAssets: true,
  checkRootBase: true,
});

if (!assetCheck.ok) {
  console.error("[capSync] GAGAL verifikasi aset OCR / base path Android:");
  for (const err of assetCheck.errors) {
    console.error(`  - ${err.file}: ${err.reason}`);
  }
  process.exit(1);
}

console.log(
  `[capSync] OK — ${assetCheck.scannedCount} berkas aset dist & android/ terverifikasi (base '/', OCR WASM & GZIP asli, 0 pointer LFS).`,
);
