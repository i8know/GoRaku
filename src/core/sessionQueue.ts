/**
 * Pure review session queue builder and "learn more" batch selector.
 * Free of IndexedDB, zustand, React, and browser globals.
 */

import {
  computeNewCardsLeftToday,
  orderNewCardsPure,
  resolveEffectiveDeckLimits,
  type DeckLimitOverride,
  type NewCardOrder,
  type NewIntroducedEntry,
} from "./dailyLimits";
import { isDue, type SRSCard } from "./srs";
import { DEFAULT_DAY_START_HOUR } from "./studyDay";

export interface QueueCardLike {
  id: string;
  deckId: string;
}

export interface SessionQueueSettings {
  newCards: number;
  maxReview: number;
  dayStartHour?: number;
  newOrder?: NewCardOrder;
}

export interface BuildSessionQueueParams<TCard extends QueueCardLike = QueueCardLike> {
  cards: readonly TCard[];
  srsCards: Record<string, Record<string, SRSCard> | undefined>;
  newIntroduced: Record<string, NewIntroducedEntry | undefined>;
  settings: SessionQueueSettings;
  deckLimits?: Record<string, DeckLimitOverride>;
  rootDeckId: string;
  now?: Date | number;
}

export interface SelectLearnMoreBatchParams<TCard extends QueueCardLike = QueueCardLike> {
  remainingUnlearned: readonly TCard[];
  amount: number;
  rootDeckId: string;
  settings: Pick<SessionQueueSettings, "dayStartHour" | "newOrder">;
  now?: Date | number;
}

export interface LearnMoreBatchResult<TCard extends QueueCardLike = QueueCardLike> {
  batch: TCard[];
  extraByGroup: Record<string, number>;
}

function groupCardsByDeckId<TCard extends QueueCardLike>(
  cards: readonly TCard[],
  rootDeckId: string,
): Map<string, TCard[]> {
  const groups = new Map<string, TCard[]>();
  for (const card of cards) {
    const groupId = card.deckId || rootDeckId;
    const list = groups.get(groupId);
    if (list) list.push(card);
    else groups.set(groupId, [card]);
  }
  return groups;
}

/**
 * Builds the study session queue purely: due review cards first (capped by rootDeckId maxReview,
 * sorted by oldest nextReview), followed by remaining daily new cards per sub-deck.
 */
export function buildSessionQueue<TCard extends QueueCardLike>({
  cards,
  srsCards,
  newIntroduced,
  settings,
  deckLimits = {},
  rootDeckId,
  now = Date.now(),
}: BuildSessionQueueParams<TCard>): TCard[] {
  const dayStartHour = settings.dayStartHour ?? DEFAULT_DAY_START_HOUR;
  const newOrder = settings.newOrder ?? "urutan";
  const getCardSrs = (c: TCard): SRSCard | undefined => {
    const targetDeckId = c.deckId || rootDeckId;
    return targetDeckId ? srsCards[targetDeckId]?.[c.id] : undefined;
  };

  const rootLimits = resolveEffectiveDeckLimits(rootDeckId, settings, deckLimits);
  const due = cards
    .filter((c) => {
      const sc = getCardSrs(c);
      return sc !== undefined && isDue(sc, now);
    })
    .sort((a, b) => (getCardSrs(a)?.nextReview ?? 0) - (getCardSrs(b)?.nextReview ?? 0))
    .slice(0, rootLimits.maxReview);

  const unlearned = cards.filter((c) => !getCardSrs(c));
  const groupedUnlearned = groupCardsByDeckId(unlearned, rootDeckId);
  const fresh: TCard[] = [];

  for (const [groupId, groupCards] of groupedUnlearned) {
    const groupLimits = resolveEffectiveDeckLimits(groupId, settings, deckLimits);
    const left = computeNewCardsLeftToday(
      newIntroduced[groupId],
      groupLimits.newCards,
      now,
      dayStartHour,
    );
    if (left <= 0) continue;
    const ordered = orderNewCardsPure(
      groupCards,
      groupId,
      newOrder,
      now,
      dayStartHour,
    );
    fresh.push(...ordered.slice(0, left));
  }

  return [...due, ...fresh];
}

/**
 * Selects an extra batch of unlearned cards ("Learn more +N") matching `buildSessionQueue`
 * ordering and returns per-subdeck counts for `addExtraNewToday`.
 */
export function selectLearnMoreBatch<TCard extends QueueCardLike>({
  remainingUnlearned,
  amount,
  rootDeckId,
  settings,
  now = Date.now(),
}: SelectLearnMoreBatchParams<TCard>): LearnMoreBatchResult<TCard> {
  const safeAmount = Math.max(0, Math.round(amount));
  if (safeAmount <= 0 || remainingUnlearned.length === 0) {
    return { batch: [], extraByGroup: {} };
  }

  const dayStartHour = settings.dayStartHour ?? DEFAULT_DAY_START_HOUR;
  const newOrder = settings.newOrder ?? "urutan";
  const grouped = groupCardsByDeckId(remainingUnlearned, rootDeckId);
  const orderedAll: TCard[] = [];

  for (const [groupId, groupCards] of grouped) {
    orderedAll.push(
      ...orderNewCardsPure(groupCards, groupId, newOrder, now, dayStartHour),
    );
  }

  const batch = orderedAll.slice(0, safeAmount);
  const extraByGroup: Record<string, number> = {};
  for (const card of batch) {
    const groupId = card.deckId || rootDeckId;
    extraByGroup[groupId] = (extraByGroup[groupId] ?? 0) + 1;
  }

  return { batch, extraByGroup };
}
