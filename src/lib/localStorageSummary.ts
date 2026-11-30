// Ringkasan penyimpanan lokal pada perangkat ini (hanya baca / read-only).
// Menggabungkan `navigator.storage.estimate()` dengan jumlah & ukuran media kartu,
// buku/novel, halaman manga, serta kamus Yomitan milik pengguna aktif.

import { deckDexie, ensureDeckDbOpen, storageEstimate } from "./deckDb";
import { lexiconDb } from "./lexiconDb";

export interface LocalStorageCategoryStat {
  count: number;
  bytes: number;
  /** True bila ukuran diestimasi dari sampel (mis. tabel kamus besar). */
  estimated?: boolean;
}

export interface LocalDeviceStorageSummary {
  estimate: { usage: number; quota: number } | null;
  cardMedia: LocalStorageCategoryStat;
  novels: LocalStorageCategoryStat;
  manga: { booksCount: number; pagesCount: number; bytes: number };
  dictionaries: { count: number; termCount: number; bytes: number; estimated: boolean };
}

async function measureCardMediaStore(): Promise<LocalStorageCategoryStat> {
  try {
    await ensureDeckDbOpen();
    const db = deckDexie.backendDB();
    if (!db || !db.objectStoreNames.contains("media")) {
      return { count: 0, bytes: 0 };
    }
    return await new Promise<LocalStorageCategoryStat>((resolve) => {
      let count = 0;
      let bytes = 0;
      const tx = db.transaction("media", "readonly");
      const req = tx.objectStore("media").openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve({ count, bytes });
          return;
        }
        count += 1;
        const val = cursor.value as Blob | ArrayBuffer | Uint8Array | undefined;
        if (val && typeof (val as Blob).size === "number") {
          bytes += (val as Blob).size;
        } else if (val && typeof (val as ArrayBuffer).byteLength === "number") {
          bytes += (val as ArrayBuffer).byteLength;
        }
        cursor.continue();
      };
      req.onerror = () => resolve({ count, bytes });
    });
  } catch {
    return { count: 0, bytes: 0 };
  }
}

async function measureLexiconStores(): Promise<{
  novels: LocalStorageCategoryStat;
  manga: { booksCount: number; pagesCount: number; bytes: number };
  dictionaries: { count: number; termCount: number; bytes: number; estimated: boolean };
}> {
  const empty = {
    novels: { count: 0, bytes: 0 },
    manga: { booksCount: 0, pagesCount: 0, bytes: 0 },
    dictionaries: { count: 0, termCount: 0, bytes: 0, estimated: false },
  };
  try {
    await lexiconDb.open();
    const [books, dicts] = await Promise.all([
      lexiconDb.books.toArray().catch(() => []),
      lexiconDb.dictionaries.toArray().catch(() => []),
    ]);

    const novelBooks = books.filter(
      (b) => b.type !== "manga" && b.format !== "cbz" && b.format !== "zip" && b.format !== "images",
    );
    const mangaBooks = books.filter(
      (b) => b.type === "manga" || b.format === "cbz" || b.format === "zip" || b.format === "images",
    );

    // Hitung ukuran berkas novel dari `bookFiles` (fallback ke `book.fileSize`)
    const novelIdSet = new Set(novelBooks.map((b) => b.id));
    let novelBytes = 0;
    const seenNovelFiles = new Set<string>();
    try {
      await lexiconDb.bookFiles.each((rec) => {
        if (!novelIdSet.has(rec.bookId)) return;
        seenNovelFiles.add(rec.bookId);
        const sz =
          typeof rec.blob?.size === "number"
            ? rec.blob.size
            : typeof (rec as unknown as { size?: number }).size === "number"
              ? (rec as unknown as { size: number }).size
              : 0;
        novelBytes += sz;
      });
    } catch {
      // Fallback ke metadata fileSize
    }
    for (const nb of novelBooks) {
      if (!seenNovelFiles.has(nb.id) && typeof nb.fileSize === "number" && nb.fileSize > 0) {
        novelBytes += nb.fileSize;
      }
      if (typeof nb.coverBlob?.size === "number") {
        novelBytes += nb.coverBlob.size;
      }
    }

    // Hitung jumlah & ukuran halaman manga (dan berkas arsip CBZ bila tersimpan di `bookFiles`)
    let mangaPagesCount = 0;
    let mangaBytes = 0;
    const mangaIdSet = new Set(mangaBooks.map((b) => b.id));
    try {
      await lexiconDb.mangaPages.each((page) => {
        mangaPagesCount += 1;
        if (typeof page.blob?.size === "number") {
          mangaBytes += page.blob.size;
        }
      });
    } catch {
      // Abaikan jika tabel belum tersedia
    }
    try {
      await lexiconDb.bookFiles.each((rec) => {
        if (mangaIdSet.has(rec.bookId) && typeof rec.blob?.size === "number") {
          mangaBytes += rec.blob.size;
        }
      });
    } catch {
      // Abaikan
    }
    for (const mb of mangaBooks) {
      if (typeof mb.coverBlob?.size === "number") {
        mangaBytes += mb.coverBlob.size;
      }
    }

    // Hitung entri & estimasi ukuran kamus (sampling cepat <= 200 baris bila kamus besar)
    const termCount = await lexiconDb.terms.count().catch(() => 0);
    let dictBytes = 0;
    let dictEstimated = false;
    if (termCount > 0) {
      const SAMPLE_LIMIT = 200;
      const sample = await lexiconDb.terms.limit(SAMPLE_LIMIT).toArray().catch(() => []);
      const sampleBytes = sample.reduce((sum, r) => sum + JSON.stringify(r).length, 0);
      if (sample.length > 0) {
        if (termCount <= sample.length) {
          dictBytes = sampleBytes;
        } else {
          dictBytes = Math.round((sampleBytes / sample.length) * termCount);
          dictEstimated = true;
        }
      }
    }

    return {
      novels: { count: novelBooks.length, bytes: novelBytes },
      manga: { booksCount: mangaBooks.length, pagesCount: mangaPagesCount, bytes: mangaBytes },
      dictionaries: {
        count: dicts.length,
        termCount,
        bytes: dictBytes,
        estimated: dictEstimated,
      },
    };
  } catch {
    return empty;
  }
}

/**
 * Mengumpulkan ringkasan pemakaian penyimpanan lokal peramban secara read-only.
 */
export async function getLocalDeviceStorageSummary(): Promise<LocalDeviceStorageSummary> {
  const [estimate, cardMedia, lex] = await Promise.all([
    storageEstimate().catch(() => null),
    measureCardMediaStore(),
    measureLexiconStores(),
  ]);
  return {
    estimate,
    cardMedia,
    novels: lex.novels,
    manga: lex.manga,
    dictionaries: lex.dictionaries,
  };
}
