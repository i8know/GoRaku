/**
 * Skrip dekripsi cadangan lokal untuk dijalankan PEMILIK di mesin pribadinya.
 * Hanya mendekripsi `.sql.enc` menjadi berkas `.sql` privat dan MENCETAK perintah `psql`
 * yang tepat — TIDAK PERNAH mengeksekusi pemulihan secara otomatis ke basis data mana pun.
 *
 * Cara pakai:
 *   GORAKU_BACKUP_PASSPHRASE="frasa-sandi-anda" \
 *   node tools/restoreDb.mjs /path/ke/goraku-backup-YYYYMMDDTHHMMSSZ.sql.enc [--out /path/privat/restore.sql]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decryptBackupBuffer, MIN_PASSPHRASE_LENGTH } from "./backupDb.mjs";

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const inputArg = process.argv[2];
  const passphrase = process.env.GORAKU_BACKUP_PASSPHRASE ?? "";

  if (!inputArg) {
    console.error("Cara pakai: node tools/restoreDb.mjs <berkas.sql.enc> [--out <berkas.sql>]");
    process.exit(1);
  }
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    console.error(
      `Error: setel GORAKU_BACKUP_PASSPHRASE minimal ${MIN_PASSPHRASE_LENGTH} karakter.`,
    );
    process.exit(1);
  }

  const encPath = path.resolve(inputArg);
  let encBuf;
  try {
    encBuf = fs.readFileSync(encPath);
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? err.code : "";
    console.error(
      code === "ENOENT"
        ? `Berkas tidak ditemukan: ${encPath}`
        : `Gagal membaca berkas cadangan: ${encPath}`,
    );
    process.exit(1);
  }

  const outIdx = process.argv.indexOf("--out");
  let outSqlPath;
  if (outIdx !== -1 && process.argv[outIdx + 1]) {
    outSqlPath = path.resolve(process.argv[outIdx + 1]);
  } else {
    const privateDir = fs.mkdtempSync(path.join(os.homedir(), ".goraku-restore-"));
    try {
      fs.chmodSync(privateDir, 0o700);
    } catch {
      // Abaikan pada sistem berkas yang tidak mendukung chmod POSIX (Windows)
    }
    outSqlPath = path.join(privateDir, "restore.sql");
  }

  const repoRoot = path.resolve(process.cwd());
  if (outSqlPath === repoRoot || outSqlPath.startsWith(`${repoRoot}${path.sep}`)) {
    console.error(
      "TOLAK: jangan tulis hasil dekripsi plaintext SQL ke dalam repositori Git publik!",
    );
    process.exit(1);
  }

  const plainBuf = decryptBackupBuffer(encBuf, passphrase);
  try {
    fs.writeFileSync(outSqlPath, plainBuf, { flag: "wx", mode: 0o600 });
    console.log(`Dekripsi berhasil (${plainBuf.length} byte): ${outSqlPath}`);
  } finally {
    plainBuf.fill(0);
  }

  console.log("\nJalankan perintah berikut secara manual (selalu uji di proyek TES lebih dulu):");
  console.log(`  psql "$SUPABASE_RESTORE_DB_URL" -v ON_ERROR_STOP=1 -f "${outSqlPath}"`);
  console.log("\nLangkah wajib segera setelah pemulihan:");
  console.log(`  1. Hapus berkas plaintext sementara: rm -f "${outSqlPath}"`);
  console.log(
    "  2. Terapkan ulang daftar penghapusan akun yang terjadi setelah tanggal cadangan (lihat docs/pencadangan.md).",
  );
  console.log("  3. Jalankan uji verifikasi pada proyek TES: node supabase/tests/rls_smoke_test.mjs");
}
