import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import DecksPage from "../Decks";
import SubdeckDrawerPanel from "../../components/SubdeckDrawerPanel";
import { useAppStore } from "../../store/useAppStore";
import { getSortedDisplaySubdecks } from "../../lib/deckSubdecks";
import { liveDeckStats } from "../../lib/deckStats";

describe("Deck page sub-deck alignment & layout parity with Beranda", () => {
  it("resolves Philia Space leaf sub-decks in JLPT N5 -> N1 order", () => {
    const decks = useAppStore.getState().decks;
    const philia = decks.find((d) => d.title === "Philia Space");
    expect(philia).toBeDefined();

    const sorted = getSortedDisplaySubdecks(philia!.id, decks);
    expect(sorted.length).toBeGreaterThanOrEqual(5);
    expect(sorted.slice(0, 5).map((d) => d.subdeckName || d.title)).toEqual([
      "N5",
      "N4",
      "N3",
      "N2",
      "N1",
    ]);
  });

  it("renders Deck page list view without left chevron/pill and places Sub-deck (N) toggle in the action column", () => {
    const decks = useAppStore.getState().decks;
    const philia = decks.find((d) => d.title === "Philia Space")!;
    const subCount = getSortedDisplaySubdecks(philia.id, decks).length;

    const html = renderToString(
      <MemoryRouter initialEntries={["/deck"]}>
        <DecksPage notify={() => {}} />
      </MemoryRouter>,
    );

    // Parent tile must align cleanly with non-parent decks: no left chevron or inline '1 Sub-deck' pill
    expect(html).not.toContain("dk-expand-btn");
    expect(html).not.toContain("1 Sub-deck");
    expect(html).not.toContain("Belajar Semua");

    // Matches Beranda right-side toggle label with leaf sub-deck count
    expect(html).toContain(`Sub-deck (${subCount})`);
    expect(html).toContain("dk-col-deck");
    expect(html).toContain("dk-col-actions");
    expect(html).toContain("dk-list-primary-btn");
  });

  it("renders SubdeckDrawerPanel with quick level chips and sorted sub-deck items", () => {
    const { decks, settings } = useAppStore.getState();
    const philia = decks.find((d) => d.title === "Philia Space")!;
    const sorted = getSortedDisplaySubdecks(philia.id, decks);

    const html = renderToString(
      <SubdeckDrawerPanel
        subdecks={sorted}
        getStats={(d) => liveDeckStats(d, undefined, undefined, settings)}
        onOpenDeck={() => {}}
        onStudyDeck={() => {}}
      />,
    );
    const plainText = html.split("<!-- -->").join("");

    expect(plainText).toContain("Pilih Level Belajar:");
    expect(plainText).toContain(`${sorted.length} sub-deck`);
    expect(plainText).toContain("dk-quick-levels-chips");
    expect(plainText).toContain("dk-card-subdecks-drawer");
    expect(plainText.indexOf(">N5<")).toBeLessThan(plainText.indexOf(">N1<"));
  });
});
