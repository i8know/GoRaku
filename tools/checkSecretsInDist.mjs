// Pemeriksa kebocoran rahasia pasca-build (`dist/` & env `VITE_*`).
// Menggagalkan build secara tegas bila mendeteksi:
// 1. Kunci `sb_secret_`
// 2. String literal `service_role`
// 3. Token JWT base64url dengan payload `{ role: "service_role" }`
// 4. Header kunci privat PEM (`-----BEGIN ... PRIVATE KEY-----`)
// 5. Variabel lingkungan berawalan `VITE_` yang nilainya cocok dengan pola di atas.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEXT_EXTENSIONS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".html",
  ".css",
  ".json",
  ".svg",
  ".txt",
  ".map",
  ".webmanifest",
]);

const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*\b/g;
const PRIVATE_KEY_RE =
  /-----BEGIN\s+(?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/;

function collectTextFiles(dirPath, out = []) {
  if (!fs.existsSync(dirPath)) return out;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectTextFiles(fullPath, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext)) {
        out.push(fullPath);
      }
    }
  }
  return out;
}

function decodeJwtRole(jwt) {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    const decoded = Buffer.from(parts[1], "base64url").toString("utf8");
    const parsed = JSON.parse(decoded);
    return typeof parsed?.role === "string" ? parsed.role : null;
  } catch {
    return null;
  }
}

export function detectSecretPatterns(content, { strictBarePrefix = false } = {}) {
  const hits = [];
  if (!content || typeof content !== "string") return hits;

  // `@supabase/supabase-js` v2.x sendiri memuat literal prefix telanjang `startsWith("sb_secret_")`
  // untuk validasi internal; pada bundel dist/ kita wajib menangkap setiap nilai kunci `sb_secret_<token>`
  // (>= 4 karakter sesudah underscore), sedangkan pada env `VITE_*` prefix telanjang pun ditolak.
  if (strictBarePrefix ? /sb_secret_/i.test(content) : /\bsb_secret_[A-Za-z0-9_-]{4,}/i.test(content)) {
    hits.push("sb_secret_");
  }
  if (/service_role/i.test(content)) {
    hits.push("service_role");
  }
  if (PRIVATE_KEY_RE.test(content)) {
    hits.push("private_key_header");
  }

  JWT_RE.lastIndex = 0;
  let match;
  while ((match = JWT_RE.exec(content)) !== null) {
    const role = decodeJwtRole(match[0]);
    if (role && role.toLowerCase() === "service_role") {
      hits.push("jwt_service_role");
      break;
    }
  }

  return hits;
}

/**
 * Memindai direktori build (`dist/`) dan env `VITE_*` untuk memastikan nol kebocoran kunci rahasia.
 *
 * @param {{ distDir?: string, rootDir?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {{ ok: boolean, scannedCount: number, findings: Array<{ target: string, rule: string }> }}
 */
export function scanDistForSecrets(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const distDir = options.distDir ?? path.join(rootDir, "dist");
  const env = options.env ?? process.env;
  const findings = [];

  // 1. Periksa seluruh variabel `VITE_*` pada environment build
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith("VITE_")) continue;
    if (/service_role|secret_key|private_key/i.test(key) && String(value ?? "").trim()) {
      findings.push({ target: `env:${key}`, rule: "forbidden_vite_env_name" });
    }
    const valHits = detectSecretPatterns(String(value ?? ""), { strictBarePrefix: true });
    for (const rule of valHits) {
      findings.push({ target: `env:${key}`, rule });
    }
  }

  // 2. Periksa seluruh berkas teks hasil build di `dist/`
  const files = collectTextFiles(distDir);
  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, "/");
    const text = fs.readFileSync(filePath, "utf8");
    const hits = detectSecretPatterns(text);
    for (const rule of hits) {
      findings.push({ target: rel, rule });
    }
  }

  return {
    ok: findings.length === 0,
    scannedCount: files.length,
    findings,
  };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const targetDir = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(process.cwd(), "dist");
  const result = scanDistForSecrets({ distDir: targetDir });

  if (!result.ok) {
    console.error("[checkSecretsInDist] GAGAL — Pola rahasia terdeteksi pada hasil build/env:");
    for (const f of result.findings) {
      console.error(`  - ${f.target} [${f.rule}]`);
    }
    console.error(
      "Build dibatalkan untuk mencegah kebocoran kunci rahasia ke klien/publik.",
    );
    process.exit(1);
  }

  console.log(
    `[checkSecretsInDist] OK — ${result.scannedCount} berkas teks di dist/ diperiksa; 0 pola rahasia terdeteksi.`,
  );
}
