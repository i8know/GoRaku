import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describeMissingMediaSlot } from "../../../pages/Review";
import CardEditorModal from "../../../components/CardEditorModal";
import DeckDetailPage from "../../../pages/DeckDetail";
import { useAppStore } from "../../../store/useAppStore";
import { useMediaSyncStore } from "../../../store/useMediaSyncStore";
import type { StoredCard } from "../../deckDb";

const SAMPLE_CARD_WITH_MEDIA: StoredCard = {
  id: "card-media-1",
  deckId: "deck-1",
  subdeck: "",
  tags: [],
  word: "食べる",
  reading: "たべる",
  meaning: "makan",
  sentence: "毎日りんごを食べる。",
  translation: "Makan apel setiap hari.",
  audio: "word.mp3",
  sentenceAudio: "sent.mp3",
  image: "crop.webp",
};

const SAMPLE_CARD_TEXT_ONLY: StoredCard = {
  id: "card-text-1",
  deckId: "deck-1",
  subdeck: "",
  tags: [],
  word: "水",
  reading: "みず",
  meaning: "air",
  sentence: "",
  translation: "",
};

describe("Task 4 — fallback media hilang, lambat, offline, kuota penuh, dan gagal", () => {
  it("describeMissingMediaSlot memberi pesan tenang & tombol coba lagi tepat per status", () => {
    expect(describeMissingMediaSlot("audio", undefined)).toBeNull();
    expect(describeMissingMediaSlot("audio", "ready")).toBeNull();
    expect(describeMissingMediaSlot("image", "ready")).toBeNull();

    const loadingAudio = describeMissingMediaSlot("audio", "loading");
    expect(loadingAudio?.text).toContain("Mengunduh audio asli");
    expect(loadingAudio?.canRetry).toBe(false);

    const loadingImg = describeMissingMediaSlot("image", "loading");
    expect(loadingImg?.text).toContain("Mengunduh gambar");
    expect(loadingImg?.canRetry).toBe(false);

    const offlineAudio = describeMissingMediaSlot("audio", "offline");
    expect(offlineAudio?.text).toContain("Offline");
    expect(offlineAudio?.text).toContain("suara sistem");
    expect(offlineAudio?.canRetry).toBe(true);

    const failedImg = describeMissingMediaSlot("image", "failed");
    expect(failedImg?.text).toContain("Gagal mengunduh gambar");
    expect(failedImg?.canRetry).toBe(true);

    const overQuotaImg = describeMissingMediaSlot("image", "over_quota");
    expect(overQuotaImg?.text).toContain("kuota");
    expect(overQuotaImg?.canRetry).toBe(false);

    const missingAudio = describeMissingMediaSlot("audio", "missing");
    expect(missingAudio?.text).toContain("perangkat sumber");
    expect(missingAudio?.text).toContain("suara sistem");
    expect(missingAudio?.canRetry).toBe(false);

    const missingSent = describeMissingMediaSlot("sentenceAudio", "missing");
    expect(missingSent?.text).toContain("Audio kalimat asli");
  });

  it("CardEditorModal menampilkan strip Lampiran media tanpa <img> rusak saat blob belum ada", () => {
    const htmlWithMedia = renderToString(
      <CardEditorModal
        deckTitle="Deck Uji"
        card={SAMPLE_CARD_WITH_MEDIA}
        onClose={() => {}}
        onSave={async () => {}}
      />,
    );
    expect(htmlWithMedia).toContain("Lampiran media");
    expect(htmlWithMedia).toContain("Audio kata");
    expect(htmlWithMedia).toContain("Audio kalimat");
    expect(htmlWithMedia).toContain("Gambar hanya di perangkat sumber");
    expect(htmlWithMedia).toContain("Hanya di perangkat sumber (suara sistem)");
    // Tidak boleh merender tag <img> rusak sebelum blob valid siap
    expect(htmlWithMedia).not.toContain("<img");

    const htmlTextOnly = renderToString(
      <CardEditorModal
        deckTitle="Deck Uji"
        card={SAMPLE_CARD_TEXT_ONLY}
        onClose={() => {}}
        onSave={async () => {}}
      />,
    );
    expect(htmlTextOnly).not.toContain("Lampiran media");
  });

  it("DeckDetailPage menyembunyikan tombol 'Unduh media deck ini' saat opt-in sinkronisasi media mati", () => {
    const appInit = useAppStore.getInitialState();
    const mediaInit = useMediaSyncStore.getInitialState();
    const prevDecks = appInit.decks;
    const prevEnabled = mediaInit.enabled;

    try {
      appInit.decks = [
        {
          id: "deck-1",
          title: "Deck Media",
          level: "N5",
          kind: "Kosakata",
          kanji: "語",
          color: "ai",
          total: 2,
          due: 2,
          progress: 0,
          updated: "Baru saja",
          source: "apkg",
          meta: {
            fileName: "test.apkg",
            fileSize: 1024,
            format: "anki21",
            importedAt: Date.now(),
            mediaCount: 3,
            noteTypes: ["Basic"],
            subdecks: [],
            skipped: 0,
          },
        },
      ];
      mediaInit.enabled = false;

      const html = renderToString(
        <MemoryRouter initialEntries={["/deck/deck-1"]}>
          <Routes>
            <Route path="/deck/:deckId" element={<DeckDetailPage notify={() => {}} />} />
          </Routes>
        </MemoryRouter>,
      );

      expect(html).toContain("Deck Media");
      expect(html).not.toContain("Unduh media deck ini");
      expect(html).not.toContain("<img");
    } finally {
      appInit.decks = prevDecks;
      mediaInit.enabled = prevEnabled;
    }
  });
});
