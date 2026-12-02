import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error Modul ESM JS polos pada tools/checkSecretsInDist.mjs
import { detectSecretPatterns, scanDistForSecrets } from "../../../tools/checkSecretsInDist.mjs";

function encodeBase64Url(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "vendor") continue;
      walkSourceFiles(full, out);
    } else if (entry.isFile() && /\.(?:ts|tsx|js|mjs)$/.test(entry.name)) {
      if (entry.name.includes(".test.")) continue;
      out.push(full);
    }
  }
  return out;
}

describe("B4 Task 4 — Secret Guard dist/, Header Keamanan Vercel & Audit Logging Klien", () => {
  it("1) checkSecretsInDist gagal tegas pada semua fixture berbahaya (termasuk JWT base64 service_role) dan lulus pada fixture bersih", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "goraku-secret-guard-"));
    try {
      // Fixture bersih -> lulus
      const cleanDir = path.join(tmpDir, "clean");
      fs.mkdirSync(cleanDir, { recursive: true });
      fs.writeFileSync(
        path.join(cleanDir, "index.js"),
        'console.info("ok"); const pub = "sb_publishable_demo_public_123";',
        "utf8",
      );
      const cleanRes = scanDistForSecrets({ distDir: cleanDir, env: {} });
      expect(cleanRes.ok).toBe(true);
      expect(cleanRes.findings).toEqual([]);

      // Fixture sb_secret_ -> gagal
      const secretDir = path.join(tmpDir, "secret");
      fs.mkdirSync(secretDir, { recursive: true });
      fs.writeFileSync(
        path.join(secretDir, "leak.js"),
        `const bad = "${["sb", "secret", "abc123"].join("_")}";`,
        "utf8",
      );
      const secretRes = scanDistForSecrets({ distDir: secretDir, env: {} });
      expect(secretRes.ok).toBe(false);
      expect(secretRes.findings.some((f: { rule: string }) => f.rule === "sb_secret_")).toBe(true);

      // Fixture JWT base64url dengan role = service_role (tanpa teks literal) -> gagal
      const adminRole = ["service", "role"].join("_");
      const jwt = `${encodeBase64Url({ alg: "HS256", typ: "JWT" })}.${encodeBase64Url({
        iss: "supabase",
        role: adminRole,
      })}.signature123456`;
      const jwtDir = path.join(tmpDir, "jwt");
      fs.mkdirSync(jwtDir, { recursive: true });
      fs.writeFileSync(path.join(jwtDir, "jwt.js"), `const k = "${jwt}";`, "utf8");
      const jwtRes = scanDistForSecrets({ distDir: jwtDir, env: {} });
      expect(jwtRes.ok).toBe(false);
      expect(jwtRes.findings.some((f: { rule: string }) => f.rule === "jwt_service_role")).toBe(true);

      // Fixture PEM private key header -> gagal
      const pemDir = path.join(tmpDir, "pem");
      fs.mkdirSync(pemDir, { recursive: true });
      fs.writeFileSync(
        path.join(pemDir, "key.txt"),
        "-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----",
        "utf8",
      );
      const pemRes = scanDistForSecrets({ distDir: pemDir, env: {} });
      expect(pemRes.ok).toBe(false);
      expect(pemRes.findings.some((f: { rule: string }) => f.rule === "private_key_header")).toBe(true);

      // Fixture env VITE_ berbahaya -> gagal
      const envRes = scanDistForSecrets({
        distDir: cleanDir,
        env: { VITE_SUPABASE_PUBLISHABLE_KEY: jwt },
      });
      expect(envRes.ok).toBe(false);
      expect(envRes.findings.some((f: { target: string }) => f.target === "env:VITE_SUPABASE_PUBLISHABLE_KEY")).toBe(
        true,
      );

      // Token JWT role anon tetap aman
      const anonJwt = `${encodeBase64Url({ alg: "HS256", typ: "JWT" })}.${encodeBase64Url({
        iss: "supabase",
        role: "anon",
      })}.sig987654`;
      expect(detectSecretPatterns(anonJwt)).toEqual([]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("2) Header keamanan vercel.json ketat, tidak menduplikasi HSTS, aman bagi Google OAuth, dan cache aset terjaga", () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8");
    const cfg = JSON.parse(raw) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const globalRule = cfg.headers.find((h) => h.source === "/(.*)");
    expect(globalRule).toBeDefined();
    const map = new Map(globalRule!.headers.map((h) => [h.key.toLowerCase(), h.value]));

    expect(map.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(map.get("x-frame-options")).toBe("DENY");
    expect(map.get("x-content-type-options")).toBe("nosniff");
    expect(map.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(map.get("permissions-policy")).toContain("camera=()");
    expect(map.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
    expect(map.get("x-permitted-cross-domain-policies")).toBe("none");
    // Jangan menduplikasi HSTS karena Vercel sudah mengirimnya otomatis
    expect(map.has("strict-transport-security")).toBe(false);

    const tesseractRule = cfg.headers.find((h) => h.source === "/tesseract/(.*)");
    expect(tesseractRule?.headers[0]?.value).toContain("immutable");
  });

  it("3) Audit logging klien: nol console.log dan nol cetakan token/email/snapshot store di jalur produksi src/", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const files = walkSourceFiles(srcDir);
    expect(files.length).toBeGreaterThan(20);

    const violations: string[] = [];
    for (const filePath of files) {
      const rel = path.relative(process.cwd(), filePath).replace(/\\/g, "/");
      const content = fs.readFileSync(filePath, "utf8");
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
        if (/\bconsole\.log\s*\(/.test(trimmed)) {
          violations.push(`${rel}:${idx + 1} melarang console.log di jalur produksi`);
        }
        if (
          /\bconsole\.(?:warn|error|info|debug)\s*\([^)]*(?:access_token|refresh_token|getState\(\)|password|email)/i.test(
            trimmed,
          )
        ) {
          violations.push(`${rel}:${idx + 1} berpotensi mencetak data sensitif/snapshot ke console`);
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
