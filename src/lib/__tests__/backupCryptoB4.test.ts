import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error Modul ESM JS polos pada tools/backupDb.mjs
import { decryptBackupBuffer, encryptBackupBuffer } from "../../../tools/backupDb.mjs";

describe("B4 Task 6 — Enkripsi Cadangan AES-256-GCM/scrypt & Keamanan Workflow Keep-Alive", () => {
  it("1) Round-trip enkripsi & dekripsi AES-256-GCM sukses, menolak passphrase salah/pendek, dan mendeteksi korupsi bit", () => {
    const sampleSql = Buffer.from(
      "-- GoRaku dump\nCREATE TABLE demo(id int);\nINSERT INTO demo VALUES (42);\n",
      "utf8",
    );
    const pass = "FrasaSandiCadanganGoRaku2026!";

    expect(() => encryptBackupBuffer(sampleSql, "pendek")).toThrow(/minimal 12/);

    const enc1 = encryptBackupBuffer(sampleSql, pass);
    const enc2 = encryptBackupBuffer(sampleSql, pass);
    // Salt & IV acak -> ciphertext berbeda walau plaintext & passphrase sama
    expect(enc1.equals(enc2)).toBe(false);
    // Plaintext SQL tidak boleh terbaca di ciphertext
    expect(enc1.toString("utf8")).not.toContain("CREATE TABLE demo");

    const dec = decryptBackupBuffer(enc1, pass);
    expect(dec.equals(sampleSql)).toBe(true);

    // Passphrase salah -> gagal
    expect(() => decryptBackupBuffer(enc1, "FrasaSandiSalah12345!")).toThrow(/Dekripsi gagal/);

    // Modifikasi 1 byte pada ciphertext/tag -> gagal (autentikasi GCM)
    const tampered = Buffer.from(enc1);
    tampered[tampered.length - 1] ^= 0xff;
    expect(() => decryptBackupBuffer(tampered, pass)).toThrow(/Dekripsi gagal/);
  });

  it("2) Workflow keepalive.yml aman untuk repositori publik (permissions kosong, tanpa secret/dump/artefak)", () => {
    const wf = fs.readFileSync(
      path.resolve(process.cwd(), ".github/workflows/keepalive.yml"),
      "utf8",
    );
    expect(wf).toContain("permissions: {}");
    expect(wf).toContain("vars.VITE_SUPABASE_URL");
    expect(wf).toContain("vars.VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(wf).not.toContain("secrets.");
    expect(wf).not.toContain("db dump");
    expect(wf).not.toContain("upload-artifact");
  });
});
