/**
 * Skrip pencadangan lokal terenkripsi untuk dijalankan PEMILIK di mesin pribadinya.
 * JANGAN PERNAH dijalankan di GitHub Actions atau disimpan di repositori publik.
 *
 * Cara pakai:
 *   SUPABASE_DB_URL="postgresql://postgres:...@db.<ref>.supabase.co:5432/postgres" \
 *   GORAKU_BACKUP_PASSPHRASE="frasa-sandi-kuat-minimal-12-karakter" \
 *   node tools/backupDb.mjs [--out /path/aman/di/luar/repo]
 *
 * Alur:
 * 1. Memanggil `npx supabase db dump --db-url <env>` langsung ke stdout (tanpa berkas plaintext di disk).
 * 2. Mengenkripsi dump memakai AES-256-GCM dengan kunci turunan `crypto.scrypt` (salt 16B, IV 12B, authTag 16B).
 * 3. Menulis `goraku-backup-YYYYMMDDTHHMMSSZ.sql.enc` secara eksklusif (`wx`, izin 0o600) di luar repo Git.
 * 4. Menimpa buffer plaintext & kunci di memori dengan nol pada blok `finally`.
 */

import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BACKUP_MAGIC = Buffer.from("GRKBK01\0", "utf8"); // 8 byte
export const SALT_LEN = 16;
export const IV_LEN = 12;
export const TAG_LEN = 16;
export const MIN_PASSPHRASE_LENGTH = 12;
const MAX_DUMP_BUFFER_BYTES = 256 * 1024 * 1024; // 256 MiB

export function encryptBackupBuffer(plaintextBuf, passphrase) {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(
      `Passphrase cadangan wajib minimal ${MIN_PASSPHRASE_LENGTH} karakter.`,
    );
  }
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
  try {
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(BACKUP_MAGIC);
    const encrypted = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([BACKUP_MAGIC, salt, iv, tag, encrypted]);
  } finally {
    key.fill(0);
  }
}

export function decryptBackupBuffer(encryptedBuf, passphrase) {
  if (typeof passphrase !== "string" || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(
      `Passphrase cadangan wajib minimal ${MIN_PASSPHRASE_LENGTH} karakter.`,
    );
  }
  const headerLen = BACKUP_MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN;
  if (!Buffer.isBuffer(encryptedBuf) || encryptedBuf.length < headerLen) {
    throw new Error("Berkas cadangan terenkripsi rusak atau terlalu pendek.");
  }
  const magic = encryptedBuf.subarray(0, BACKUP_MAGIC.length);
  if (!magic.equals(BACKUP_MAGIC)) {
    throw new Error("Format berkas cadangan tidak dikenali (magic header tidak cocok).");
  }
  let offset = BACKUP_MAGIC.length;
  const salt = encryptedBuf.subarray(offset, offset + SALT_LEN);
  offset += SALT_LEN;
  const iv = encryptedBuf.subarray(offset, offset + IV_LEN);
  offset += IV_LEN;
  const tag = encryptedBuf.subarray(offset, offset + TAG_LEN);
  offset += TAG_LEN;
  const ciphertext = encryptedBuf.subarray(offset);

  const key = crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(BACKUP_MAGIC);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error(
      "Dekripsi gagal: passphrase salah atau berkas cadangan telah rusak/dimodifikasi.",
    );
  } finally {
    key.fill(0);
  }
}

function utcStamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const dbUrl = (process.env.SUPABASE_DB_URL ?? "").trim();
  const passphrase = process.env.GORAKU_BACKUP_PASSPHRASE ?? "";

  if (!dbUrl) {
    console.error("Error: setel variabel lingkungan SUPABASE_DB_URL (jangan pernah simpan di repo).");
    process.exit(1);
  }
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    console.error(
      `Error: setel GORAKU_BACKUP_PASSPHRASE minimal ${MIN_PASSPHRASE_LENGTH} karakter.`,
    );
    process.exit(1);
  }

  const outFlagIdx = process.argv.indexOf("--out");
  const outDir =
    outFlagIdx !== -1 && process.argv[outFlagIdx + 1]
      ? path.resolve(process.argv[outFlagIdx + 1])
      : path.join(os.homedir(), "goraku-backups");

  const repoRoot = path.resolve(process.cwd());
  if (outDir === repoRoot || outDir.startsWith(`${repoRoot}${path.sep}`)) {
    console.error(
      "TOLAK: direktori tujuan cadangan tidak boleh berada di dalam repositori Git publik! Gunakan --out ke folder pribadi di luar repo.",
    );
    process.exit(1);
  }

  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const stamp = utcStamp();
  const nonce = crypto.randomBytes(4).toString("hex");
  const encPath = path.join(outDir, `goraku-backup-${stamp}-${nonce}.sql.enc`);

  let plainBuf = null;
  try {
    console.log("Menjalankan supabase db dump langsung ke memori (tanpa berkas plaintext sementara)…");
    const npxBin = process.platform === "win32" ? "npx.cmd" : "npx";
    const dumpRes = spawnSync(
      npxBin,
      ["supabase", "db", "dump", "--db-url", dbUrl],
      {
        stdio: ["inherit", "pipe", "inherit"],
        maxBuffer: MAX_DUMP_BUFFER_BYTES,
      },
    );
    if (dumpRes.error) {
      console.error("Gagal menjalankan supabase db dump:", dumpRes.error.message);
      process.exit(1);
    }
    if (dumpRes.status !== 0) {
      console.error("Gagal menjalankan supabase db dump. Periksa koneksi & kredensial DB.");
      process.exit(dumpRes.status ?? 1);
    }

    plainBuf = Buffer.isBuffer(dumpRes.stdout)
      ? dumpRes.stdout
      : Buffer.from(dumpRes.stdout ?? "");
    const encBuf = encryptBackupBuffer(plainBuf, passphrase);
    fs.writeFileSync(encPath, encBuf, { flag: "wx", mode: 0o600 });
    console.log(`Cadangan terenkripsi selesai: ${encPath} (${encBuf.length} byte).`);
    console.log("Simpan berkas ini di penyimpanan privat terenkripsi (di luar repositori Git).");
  } finally {
    if (Buffer.isBuffer(plainBuf)) {
      plainBuf.fill(0);
    }
  }
}
