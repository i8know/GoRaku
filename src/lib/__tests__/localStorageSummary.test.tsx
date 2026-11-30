import "fake-indexeddb/auto";
import React from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { zipSync, strToU8 } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "../../pages/Settings";
import { putMedia } from "../deckDb";
import { lexiconDb } from "../lexiconDb";
import { getLocalDeviceStorageSummary } from "../localStorageSummary";
import { resetScopeCoordinatorForTest, switchUserStorageScope } from "../userScopeCoordinator";
import { clearScopedLocalDataForUser, resetUserStorageScopeForTest } from "../userStorageScope";
// @ts-expect-error -- tools/measureMedia.mjs adalah utilitas CLI Node ESM murni tanpa file deklarasi .d.ts
import { measureApkgBuffer } from "../../../tools/measureMedia.mjs";

describe("Task 1 — Pengukur Media .apkg & Ringkasan Penyimpanan Perangkat", () => {
  const USER_ID = "u-b3-t1";

  beforeEach(async () => {
    resetScopeCoordinatorForTest();
    resetUserStorageScopeForTest();
    await clearScopedLocalDataForUser(USER_ID);
    await switchUserStorageScope(USER_ID);
  });

  afterEach(async () => {
    await switchUserStorageScope(null);
    await clearScopedLocalDataForUser(USER_ID);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("1) tools/measureMedia.mjs menghitung jumlah media, total byte, p50/p90/max, dan rincian tipe dari paket .apkg", async () => {
    const manifest = JSON.stringify({
      "0": "word1.mp3",
      "1": "word2.oga",
      "2": "scene.jpg",
      "3": "icon.svg",
    });
    const zipBytes = zipSync(
      {
        media: strToU8(manifest),
        "0": new Uint8Array(1000),
        "1": new Uint8Array(2500),
        "2": new Uint8Array(12000),
        "3": new Uint8Array(400),
      },
      { level: 0 },
    );

    const report = await measureApkgBuffer(Buffer.from(zipBytes), "sample.apkg");
    expect(report.file).toBe("sample.apkg");
    expect(report.mediaCount).toBe(4);
    expect(report.totalBytes).toBe(15900);
    expect(report.p50Bytes).toBe(1000);
    expect(report.p90Bytes).toBe(12000);
    expect(report.maxBytes).toBe(12000);
    expect(report.byType["audio/mpeg"]).toEqual({ count: 1, bytes: 1000 });
    expect(report.byType["audio/ogg"]).toEqual({ count: 1, bytes: 2500 });
    expect(report.byType["image/jpeg"]).toEqual({ count: 1, bytes: 12000 });
    expect(report.byType["image/svg+xml (ditolak)"]).toEqual({ count: 1, bytes: 400 });
  });

  it("2) getLocalDeviceStorageSummary membaca pemakaian media kartu, novel, halaman manga, kamus, dan storage.estimate()", async () => {
    vi.stubGlobal("navigator", {
      storage: {
        estimate: vi.fn(async () => ({ usage: 15_000_000, quota: 500_000_000 })),
      },
    });

    await putMedia("deck-a", [
      ["a.mp3", new Blob([new Uint8Array(4096)], { type: "audio/mpeg" })],
      ["b.jpg", new Blob([new Uint8Array(8192)], { type: "image/jpeg" })],
    ]);

    await lexiconDb.open();
    await lexiconDb.books.put({
      id: "novel-1",
      type: "novel",
      title: "Kokoro",
      author: "Soseki",
      format: "epub",
      fileSize: 2048,
      progress: 0,
      minedCount: 0,
      addedAt: new Date().toISOString(),
    });
    await lexiconDb.bookFiles.put({
      bookId: "novel-1",
      blob: new Blob([new Uint8Array(3000)], { type: "application/epub+zip" }),
    });
    await lexiconDb.books.put({
      id: "manga-1",
      type: "manga",
      title: "Yotsuba",
      author: "Azuma",
      format: "cbz",
      fileSize: 5000,
      pageCount: 2,
      progress: 0,
      minedCount: 0,
      addedAt: new Date().toISOString(),
    });
    await lexiconDb.mangaPages.bulkPut([
      { bookId: "manga-1", pageName: "001.jpg", blob: new Blob([new Uint8Array(2000)]) },
      { bookId: "manga-1", pageName: "002.jpg", blob: new Blob([new Uint8Array(3000)]) },
    ]);
    const dictId = await lexiconDb.dictionaries.add({
      title: "JMdict",
      revision: "1",
      format: 3,
      attribution: "CC",
      enabled: true,
      priority: 1,
      termCount: 1,
      importedAt: new Date().toISOString(),
    });
    await lexiconDb.terms.add({
      dictId: dictId as number,
      expression: "猫",
      reading: "ねこ",
      rawReading: "ねこ",
      tags: "n",
      rules: "",
      score: 0,
      glossary: ["kucing"],
      sequence: 1,
      termTags: "",
    });

    const summary = await getLocalDeviceStorageSummary();
    expect(summary.estimate).toEqual({ usage: 15_000_000, quota: 500_000_000 });
    expect(summary.cardMedia).toEqual({ count: 2, bytes: 12288 });
    expect(summary.novels).toEqual({ count: 1, bytes: 3000 });
    expect(summary.manga).toEqual({ booksCount: 1, pagesCount: 2, bytes: 5000 });
    expect(summary.dictionaries.count).toBe(1);
    expect(summary.dictionaries.termCount).toBe(1);
    expect(summary.dictionaries.bytes).toBeGreaterThan(20);
  });

  it("3) Settings merender blok 'Penyimpanan di perangkat ini' beserta panduan impor ulang dan tetap maksimal 1 tombol primer", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/settings"]}>
        <SettingsPage notify={() => {}} />
      </MemoryRouter>,
    );
    expect(html).toContain('id="penyimpanan-lokal"');
    expect(html).toContain("Penyimpanan di perangkat ini");
    expect(html).toContain("Media kartu");
    expect(html).toContain("Halaman manga");
    expect(html).toContain("Kamus Yomitan");
    expect(html).toContain("impor ulang berkasnya jika kamu berpindah ke perangkat baru");
    expect((html.match(/class="[^"]*pg-primary[^"]*"/g) ?? []).length).toBe(1);
  });
});
