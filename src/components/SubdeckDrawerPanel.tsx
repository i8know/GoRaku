import { DyeTile } from "../ui";
import type { DeckItem } from "../store/useAppStore";
import type { LiveDeckStats } from "../lib/deckStats";
import { extractLevelCode } from "../lib/deckSubdecks";
import { deckTileGlyph, jlptDyeStep } from "../lib/dye";

export interface SubdeckDrawerPanelProps {
  subdecks: DeckItem[];
  getStats: (deck: DeckItem) => LiveDeckStats;
  onOpenDeck: (deckId: string) => void;
  onStudyDeck: (deckId: string, due: number) => void;
  /** Compact variant used inside Grid deck cards. */
  compact?: boolean;
}

/**
 * Shared expanded sub-deck panel (quick level chips + sub-deck rows)
 * used on Beranda and Deck page across desktop and mobile layouts.
 */
export default function SubdeckDrawerPanel({
  subdecks,
  getStats,
  onOpenDeck,
  onStudyDeck,
  compact = false,
}: SubdeckDrawerPanelProps) {
  if (subdecks.length === 0) return null;

  return (
    <div className="dk-card-subdecks-wrap" onClick={(e) => e.stopPropagation()}>
      <div className="dk-quick-levels">
        <div className="dk-quick-levels-label">
          <span>Pilih Level Belajar:</span>
          <small>{subdecks.length} sub-deck</small>
        </div>
        <div className="dk-quick-levels-chips">
          {subdecks.map((c) => {
            const cs = getStats(c);
            const lvlLabel = c.subdeckName || c.level.split("•")[0].trim() || c.kanji;
            return (
              <button
                key={c.id}
                type="button"
                className="dk-quick-chip indigo"
                aria-label={`Belajar ${c.subdeckName || c.title}: ${
                  cs.due > 0 ? `${cs.due} kartu jatuh tempo` : "selesai"
                }`}
                title={`Belajar khusus ${c.subdeckName || c.title} (${
                  cs.due > 0 ? `${cs.due} tugas` : "selesai"
                })`}
                onClick={() => onStudyDeck(c.id, cs.due)}
              >
                <strong>{lvlLabel}</strong>
                <small aria-hidden="true">{cs.due > 0 ? cs.due : "✓"}</small>
              </button>
            );
          })}
        </div>
      </div>

      <div className="dk-card-subdecks-drawer">
        {subdecks.map((c) => {
          const cs = getStats(c);
          const code = extractLevelCode(c.title) ?? extractLevelCode(c.subdeckName || "") ?? "N3";
          return (
            <div key={c.id} className="dk-card-subdeck-item">
              <button
                type="button"
                className="dk-card-subdeck-item-left"
                onClick={() => onOpenDeck(c.id)}
              >
                <DyeTile
                  step={jlptDyeStep(code)}
                  glyph={deckTileGlyph(c.kanji, c.title)}
                  fallbackTitle={c.title}
                  size={compact ? 28 : 32}
                />
                <span>
                  <strong>{c.subdeckName || c.title}</strong>
                  <small className="font-mono">
                    <span aria-label={`${cs.newToday} kartu baru`}>新 {cs.newToday}</span> ·{" "}
                    <span aria-label={`${cs.reviewDue} ulasan jatuh tempo`}>復 {cs.reviewDue}</span> ·{" "}
                    <span>{c.total.toLocaleString("id-ID")} kartu</span>
                  </small>
                </span>
              </button>
              <div className="dk-card-subdeck-item-right">
                <button
                  type="button"
                  className="dk-subdeck-study-btn"
                  onClick={() => onStudyDeck(c.id, cs.due)}
                >
                  Belajar
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
