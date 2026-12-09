/**
 * Pure daily-limit and new-card ordering calculations shared by stores and session queue.
 * Contains no browser globals, storage, React, or zustand dependencies.
 */

import { DEFAULT_DAY_START_HOUR, normalizeStudyDayKey, studyDayKey } from "./studyDay";

export type NewCardOrder = "urutan" | "acak";

export interface DeckLimitOverride {
  newCards?: number;
  maxReview?: number;
}

export interface NewIntroducedEntry {
  date: string;
  count: number;
  extraNew?: number;
}

export interface DeckActivityEntry {
  date: string;
  count: number;
  lastStudied?: number;
}

/**
 * Resolves effective daily new-card and review limits for a deck given global settings and per-deck overrides.
 */
export function resolveEffectiveDeckLimits(
  deckId: string,
  settings: { newCards: number; maxReview: number },
  deckLimits: Record<string, DeckLimitOverride> = {},
): { newCards: number; maxReview: number } {
  const override = Object.prototype.hasOwnProperty.call(deckLimits, deckId)
    ? deckLimits[deckId]
    : undefined;
  return {
    newCards:
      typeof override?.newCards === "number" && Number.isFinite(override.newCards)
        ? Math.max(1, Math.min(50, Math.round(override.newCards)))
        : settings.newCards,
    maxReview:
      typeof override?.maxReview === "number" && Number.isFinite(override.maxReview)
        ? Math.max(1, Math.round(override.maxReview))
        : settings.maxReview,
  };
}

function fnv1a32(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Orders new cards deterministically for a given study day (`"urutan"` keeps deck order;
 * `"acak"` hashes `(studyDayKey, deckId, cardId)` so order is stable within a study day).
 */
export function orderNewCardsPure<T extends { id?: string }>(
  cards: readonly T[],
  deckId: string,
  newOrder: NewCardOrder = "urutan",
  now: Date | number = Date.now(),
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): T[] {
  const copy = [...cards];
  if (newOrder !== "acak" || copy.length <= 1) return copy;

  const daySeed = `${studyDayKey(now, dayStartHour)}::${deckId}`;
  return copy
    .map((item, idx) => ({
      item,
      idx,
      key: fnv1a32(`${daySeed}::${item.id ?? idx}`),
    }))
    .sort((a, b) => (a.key !== b.key ? a.key - b.key : a.idx - b.idx))
    .map((entry) => entry.item);
}

/** Remaining new-card quota today for a deck (including any extraNew bonus added today). */
export function computeNewCardsLeftToday(
  intro: NewIntroducedEntry | undefined,
  limit: number,
  now: Date | number = Date.now(),
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): number {
  const dayKey = studyDayKey(now, dayStartHour);
  const sameDay = normalizeStudyDayKey(intro?.date) === dayKey;
  const used = sameDay ? intro!.count : 0;
  const extra = sameDay ? (intro?.extraNew ?? 0) : 0;
  return Math.max(0, limit + extra - used);
}

/** Cards graded today for a deck (0 if last activity belongs to an earlier study day). */
export function computeReviewedToday(
  act: DeckActivityEntry | undefined,
  now: Date | number = Date.now(),
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): number {
  const dayKey = studyDayKey(now, dayStartHour);
  return normalizeStudyDayKey(act?.date) === dayKey ? act!.count : 0;
}
