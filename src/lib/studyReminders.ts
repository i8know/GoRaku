import { REMINDER_NOTIFICATION_ID } from "../core/mobileConfig";
import { buildStudyReminderPlan } from "../core/studyReminder";
import { liveDeckStats } from "./deckStats";
import { platform, type NotificationPermissionState } from "../platform";
import { useAppStore } from "../store/useAppStore";
import { useReviewStore } from "../store/useReviewStore";

export interface StudyReminderRefreshResult {
  scheduled: boolean;
  permission: NotificationPermissionState;
  dueCount: number;
}

/**
 * Computes total due cards across all leaf decks using existing FSRS & daily-limit logic.
 */
export function computeCurrentDueCount(now = Date.now()): number {
  const { decks, settings, deckLimits } = useAppStore.getState();
  const { srsCards, newIntroduced } = useReviewStore.getState();
  const parentIds = new Set(decks.filter((d) => d.parentId).map((d) => d.parentId!));
  let totalDue = 0;
  for (const deck of decks) {
    if (parentIds.has(deck.id)) continue;
    const stats = liveDeckStats(
      deck,
      srsCards[deck.id],
      newIntroduced[deck.id],
      settings,
      now,
      deckLimits,
    );
    totalDue += stats.due;
  }
  return totalDue;
}

/**
 * Cancels the active daily study reminder notification (used on toggle-off, sign-out, and account deletion).
 */
export async function cancelStudyReminder(): Promise<void> {
  await platform.notifications.cancel(REMINDER_NOTIFICATION_ID);
}

/**
 * Refreshes (schedules or cancels) the user's daily inexact study reminder.
 *
 * Only requests Android 13+ `POST_NOTIFICATIONS` permission when `requestPermissionIfPrompt`
 * is explicitly `true` (triggered directly by the user toggling reminders on in Settings).
 * Background refreshes (foreground, review completion, sync pull) never nag the user.
 */
export async function refreshStudyReminder(options?: {
  requestPermissionIfPrompt?: boolean;
  overrideEnabled?: boolean;
  overrideTime?: string;
  now?: Date;
}): Promise<StudyReminderRefreshResult> {
  const appState = useAppStore.getState();
  const now = options?.now ?? new Date();
  const dueCount = computeCurrentDueCount(now.getTime());

  // Never keep a scheduled reminder active while signed out
  if (!appState.user && options?.overrideEnabled !== true) {
    await cancelStudyReminder();
    return {
      scheduled: false,
      permission: await platform.notifications.getPermission(),
      dueCount: 0,
    };
  }

  const enabled = options?.overrideEnabled ?? appState.settings.remind;
  const time = options?.overrideTime ?? appState.settings.time;
  const plan = buildStudyReminderPlan({ now, enabled, time, dueCount });

  if (plan.action === "cancel") {
    await platform.notifications.cancel(plan.id);
    return {
      scheduled: false,
      permission: await platform.notifications.getPermission(),
      dueCount,
    };
  }

  let permission = await platform.notifications.getPermission();
  if (permission === "prompt" && options?.requestPermissionIfPrompt) {
    permission = await platform.notifications.requestPermission();
  }

  if (permission !== "granted") {
    return {
      scheduled: false,
      permission,
      dueCount,
    };
  }

  const scheduled = await platform.notifications.schedule({
    id: plan.id,
    title: plan.title,
    body: plan.body,
    at: plan.nextFireAt,
    repeatingDaily: { hour: plan.hour, minute: plan.minute },
    channelId: plan.channelId,
    extra: plan.extra,
  });

  return { scheduled, permission, dueCount };
}
