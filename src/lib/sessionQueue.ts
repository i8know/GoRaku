import type { StoredCard } from "./deckDb";
import type { SRSCard } from "../core/srs";
import type { DeckLimitOverride, NewIntroducedEntry } from "../core/dailyLimits";
import {
  buildSessionQueue as buildPureSessionQueue,
  selectLearnMoreBatch as selectPureLearnMoreBatch,
  type BuildSessionQueueParams as PureBuildSessionQueueParams,
  type LearnMoreBatchResult as PureLearnMoreBatchResult,
  type SelectLearnMoreBatchParams as PureSelectLearnMoreBatchParams,
  type SessionQueueSettings,
} from "../core/sessionQueue";

export type { SessionQueueSettings };
export type BuildSessionQueueParams = PureBuildSessionQueueParams<StoredCard>;
export type SelectLearnMoreBatchParams = PureSelectLearnMoreBatchParams<StoredCard>;
export type LearnMoreBatchResult = PureLearnMoreBatchResult<StoredCard>;

export function buildSessionQueue(params: BuildSessionQueueParams): StoredCard[] {
  return buildPureSessionQueue(params);
}

export function selectLearnMoreBatch(
  params: SelectLearnMoreBatchParams,
): LearnMoreBatchResult {
  return selectPureLearnMoreBatch(params);
}

export interface LoadHydratedSessionQueueParams {
  deckId: string;
  waitForHydration: () => Promise<void>;
  loadCards: (deckId: string) => Promise<StoredCard[]>;
  getReviewState: () => {
    srsCards: Record<string, Record<string, SRSCard> | undefined>;
    newIntroduced: Record<string, NewIntroducedEntry | undefined>;
  };
  settings: SessionQueueSettings;
  deckLimits?: Record<string, DeckLimitOverride>;
  now?: Date | number;
}

/**
 * Waits for review store hydration before loading cards and building the session queue.
 */
export async function loadHydratedSessionQueue(
  params: LoadHydratedSessionQueueParams,
): Promise<{ cards: StoredCard[]; queue: StoredCard[] }> {
  await params.waitForHydration();
  const cards = await params.loadCards(params.deckId);
  const { srsCards, newIntroduced } = params.getReviewState();
  const queue = buildPureSessionQueue({
    cards,
    srsCards,
    newIntroduced,
    settings: params.settings,
    deckLimits: params.deckLimits,
    rootDeckId: params.deckId,
    now: params.now,
  });
  return { cards, queue };
}
