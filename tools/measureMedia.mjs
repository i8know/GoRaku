#!/usr/bin/env node
/**
 * Alat pengembang untuk mengukur ukuran media di dalam satu atau lebih berkas `.apkg`.
 * Tanpa dependensi baru: memakai Node bawaan (`node:fs`, `node:path`, `node:zlib`) untuk ZIP,
 * serta modul `fzstd` yang sudah ada di proyek bila paket memakai format Anki 2.1b (zstd).
 *
 * Cara pakai:
 *   node tools/measureMedia.mjs path/ke/deck1.apkg [path/ke/deck2.apkg ...]
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];

function isZstd(buf) {
  return (
    buf.length >= 4 &&
    buf[0] === ZSTD_MAGIC[0] &&
    buf[1] === ZSTD_MAGIC[1] &&
    buf[2] === ZSTD_MAGIC[2] &&
    buf[3] === ZSTD_MAGIC[3]
  );
}

/** Pembaca direktori pusat ZIP ringan (store method 0 & deflate method 8) tanpa dependensi luar. */
export function readZipEntries(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const minEocd = 22;
  const maxComment = Math.min(65535, Math.max(0, buf.length - minEocd));
  let eocdOffset = -1;
  for (let i = buf.length - minEocd; i >= buf.length - minEocd - maxComment; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Berkas bukan arsip ZIP/.apkg yang valid (EOCD tidak ditemukan).");
  }

  const cdEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  /** @type {Map<string, { name: string, method: number, compSize: number, uncompSize: number, localOffset: number }>} */
  const entries = new Map();
  let pos = cdOffset;

  for (let i = 0; i < cdEntries; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8").replace(/\\/g, "/").replace(/^\.\//, "");
    entries.set(name, { name, method, compSize, uncompSize, localOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }

  const extract = (entry) => {
    const lh = entry.localOffset;
    if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) {
      throw new Error(`Header lokal ZIP rusak untuk entri "${entry.name}".`);
    }
    const lhNameLen = buf.readUInt16LE(lh + 26);
    const lhExtraLen = buf.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + lhNameLen + lhExtraLen;
    const raw = buf.subarray(dataStart, dataStart + entry.compSize);
    if (entry.method === 0) return raw;
    if (entry.method === 8) return zlib.inflateRawSync(raw);
    throw new Error(`Metode kompresi ZIP ${entry.method} tidak didukung untuk "${entry.name}".`);
  };

  return { entries, extract };
}

function decodeVarint(buf, state, limit) {
  let out = 0;
  let shift = 0;
  while (state.i < limit) {
    const b = buf[state.i++];
    out += (b & 0x7f) * 2 ** shift;
    if ((b & 0x80) === 0) return out;
    shift += 7;
  }
  throw new Error("Varint terpotong.");
}

function skipWire(buf, state, wire, limit) {
  if (wire === 0) decodeVarint(buf, state, limit);
  else if (wire === 1) state.i += 8;
  else if (wire === 2) state.i += decodeVarint(buf, state, limit);
  else if (wire === 5) state.i += 4;
  else throw new Error(`Wire type protobuf tidak didukung: ${wire}`);
}

/** Membaca manifest protobuf media Anki 2.1b -> array `{ index, name, size }`. */
function decodeMediaProtobuf(buf) {
  const out = [];
  const state = { i: 0 };
  let idx = 0;
  while (state.i < buf.length) {
    const tag = decodeVarint(buf, state, buf.length);
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 1 && wire === 2) {
      const len = decodeVarint(buf, state, buf.length);
      const end = Math.min(buf.length, state.i + len);
      const q = { i: state.i };
      let name = "";
      let size = 0;
      let legacy;
      while (q.i < end) {
        const t = decodeVarint(buf, q, end);
        const f = Math.floor(t / 8);
        const w = t & 7;
        if (f === 1 && w === 2) {
          const l = decodeVarint(buf, q, end);
          name = Buffer.from(buf.subarray(q.i, q.i + l)).toString("utf8");
          q.i += l;
        } else if (f === 2 && w === 0) {
          size = decodeVarint(buf, q, end);
        } else if (f === 255 && w === 0) {
          legacy = decodeVarint(buf, q, end);
        } else {
          skipWire(buf, q, w, end);
        }
      }
      if (name) {
        out.push({ index: String(legacy ?? idx), name, size });
      }
      idx += 1;
      state.i = end;
    } else {
      skipWire(buf, state, wire, buf.length);
    }
  }
  return out;
}

function classifyMediaType(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".ogg" || ext === ".oga" || ext === ".opus") return "audio/ogg";
  if (ext === ".wav") return "audio/wav";
  if (ext === ".m4a" || ext === ".mp4") return "audio/mp4";
  if (ext === ".weba" || ext === ".webm") return "audio/webm";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".svg") return "image/svg+xml (ditolak)";
  return `lainnya (${ext || "tanpa-ekstensi"})`;
}

function percentile(sortedAsc, p) {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1));
  return sortedAsc[idx];
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let u = 0;
  while (val >= 1024 && u < units.length - 1) {
    val /= 1024;
    u += 1;
  }
  return `${val >= 10 || u === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[u]}`;
}

async function maybeDecompressZstd(raw) {
  if (!isZstd(raw)) return raw;
  const fzstd = await import("fzstd");
  return Buffer.from(fzstd.decompress(new Uint8Array(raw)));
}

async function tryCountNotesInSqlite(dbBytes) {
  try {
    const initSqlJs = (await import("sql.js")).default;
    const SQL = await initSqlJs();
    const db = new SQL.Database(new Uint8Array(dbBytes));
    try {
      const res = db.exec("SELECT COUNT(*) FROM notes");
      const val = res?.[0]?.values?.[0]?.[0];
      return typeof val === "number" ? val : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/**
 * Mengukur seluruh media di dalam buffer `.apkg`.
 */
export async function measureApkgBuffer(buffer, label = "deck.apkg") {
  const { entries, extract } = readZipEntries(buffer);

  // 1. Parse manifest media
  const mediaEntry = entries.get("media") ?? entries.get("media.json");
  /** @type {Array<{ index: string, name: string, declaredSize?: number }>} */
  let mediaItems = [];
  let zstdMedia = false;

  if (mediaEntry) {
    const rawManifest = extract(mediaEntry);
    zstdMedia = isZstd(rawManifest);
    const decoded = await maybeDecompressZstd(rawManifest);
    const firstNonWs = decoded.find((b) => b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d);
    if (firstNonWs === 0x7b) {
      const json = JSON.parse(decoded.toString("utf8"));
      mediaItems = Object.entries(json).map(([index, name]) => ({ index, name: String(name) }));
    } else if (decoded.length > 0) {
      mediaItems = decodeMediaProtobuf(decoded).map((m) => ({
        index: m.index,
        name: m.name,
        declaredSize: m.size,
      }));
    }
  }

  // 2. Hitung ukuran tiap berkas media
  const sizes = [];
  /** @type {Record<string, { count: number, bytes: number }>} */
  const byType = {};
  let totalBytes = 0;

  for (const item of mediaItems) {
    const zipEntry = entries.get(item.index);
    let byteSize = 0;
    if (zipEntry) {
      if (zstdMedia && item.declaredSize && item.declaredSize > 0) {
        byteSize = item.declaredSize;
      } else if (zstdMedia) {
        const raw = extract(zipEntry);
        byteSize = (await maybeDecompressZstd(raw)).length;
      } else {
        byteSize = zipEntry.uncompSize;
      }
    } else if (item.declaredSize) {
      byteSize = item.declaredSize;
    }

    sizes.push(byteSize);
    totalBytes += byteSize;
    const typeKey = classifyMediaType(item.name);
    if (!byType[typeKey]) byType[typeKey] = { count: 0, bytes: 0 };
    byType[typeKey].count += 1;
    byType[typeKey].bytes += byteSize;
  }

  // 3. Hitung jumlah kartu/note bila DB SQLite tersedia
  let noteCount = null;
  const dbEntry =
    entries.get("collection.anki21b") ??
    entries.get("collection.anki21") ??
    entries.get("collection.anki2");
  if (dbEntry) {
    try {
      const rawDb = extract(dbEntry);
      const dbBytes = await maybeDecompressZstd(rawDb);
      noteCount = await tryCountNotesInSqlite(dbBytes);
    } catch {
      noteCount = null;
    }
  }

  const sorted = [...sizes].sort((a, b) => a - b);
  return {
    file: label,
    mediaCount: sizes.length,
    totalBytes,
    p50Bytes: percentile(sorted, 50),
    p90Bytes: percentile(sorted, 90),
    maxBytes: sorted.length > 0 ? sorted[sorted.length - 1] : 0,
    noteCount,
    bytesPerCard: noteCount && noteCount > 0 ? Math.round(totalBytes / noteCount) : null,
    byType,
    sizes,
  };
}

function printReport(report) {
  console.log(`\n=== ${report.file} ===`);
  console.log(`Jumlah media  : ${report.mediaCount.toLocaleString("id-ID")} berkas`);
  console.log(`Total ukuran  : ${formatBytes(report.totalBytes)} (${report.totalBytes.toLocaleString("id-ID")} B)`);
  console.log(
    `p50 / p90 / max: ${formatBytes(report.p50Bytes)} / ${formatBytes(report.p90Bytes)} / ${formatBytes(report.maxBytes)}`,
  );
  console.log(
    `Kartu / byte  : ${
      report.noteCount !== null
        ? `${report.noteCount.toLocaleString("id-ID")} note · ${formatBytes(report.bytesPerCard ?? 0)}/kartu`
        : "n/a (SQLite tidak terbaca)"
    }`,
  );
  const typeEntries = Object.entries(report.byType).sort((a, b) => b[1].bytes - a[1].bytes);
  if (typeEntries.length > 0) {
    console.log("Rincian per tipe:");
    for (const [type, stat] of typeEntries) {
      console.log(`  - ${type}: ${stat.count} berkas (${formatBytes(stat.bytes)})`);
    }
  }
}

async function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  if (args.length === 0) {
    console.error("Pemakaian: node tools/measureMedia.mjs <berkas1.apkg> [berkas2.apkg ...]");
    process.exit(1);
  }

  const allSizes = [];
  const aggByType = {};
  let aggBytes = 0;
  let aggNotes = 0;
  let allHaveNotes = true;

  for (const filePath of args) {
    const abs = path.resolve(filePath);
    const buf = fs.readFileSync(abs);
    const report = await measureApkgBuffer(buf, path.basename(abs));
    printReport(report);
    allSizes.push(...report.sizes);
    aggBytes += report.totalBytes;
    if (report.noteCount !== null) aggNotes += report.noteCount;
    else allHaveNotes = false;
    for (const [k, v] of Object.entries(report.byType)) {
      if (!aggByType[k]) aggByType[k] = { count: 0, bytes: 0 };
      aggByType[k].count += v.count;
      aggByType[k].bytes += v.bytes;
    }
  }

  if (args.length > 1) {
    allSizes.sort((a, b) => a - b);
    printReport({
      file: `TOTAL (${args.length} paket)`,
      mediaCount: allSizes.length,
      totalBytes: aggBytes,
      p50Bytes: percentile(allSizes, 50),
      p90Bytes: percentile(allSizes, 90),
      maxBytes: allSizes.length > 0 ? allSizes[allSizes.length - 1] : 0,
      noteCount: allHaveNotes ? aggNotes : null,
      bytesPerCard: allHaveNotes && aggNotes > 0 ? Math.round(aggBytes / aggNotes) : null,
      byType: aggByType,
    });
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error("Gagal mengukur media .apkg:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
