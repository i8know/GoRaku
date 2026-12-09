/**
 * Lightweight active-review guard used by Android hardware Back button handling
 * so pressing Back mid-review prompts for confirmation instead of abruptly leaving.
 */

interface ActiveReviewState {
  active: boolean;
  deckId: string | null;
}

let state: ActiveReviewState = { active: false, deckId: null };

export function setActiveReviewGuard(active: boolean, deckId: string | null = null): void {
  state = { active, deckId: active ? deckId : null };
}

export function getActiveReviewGuard(): Readonly<ActiveReviewState> {
  return state;
}
