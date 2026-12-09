import {
  REMINDER_CHANNEL_ID,
  REMINDER_DEFAULT_TIME,
  REMINDER_NOTIFICATION_ID,
} from "./mobileConfig";

export interface ParsedReminderTime {
  hour: number;
  minute: number;
}

export interface StudyReminderInput {
  now: Date;
  enabled: boolean;
  time: string;
  dueCount: number | null | undefined;
}

export type StudyReminderPlan =
  | {
      action: "cancel";
      id: number;
    }
  | {
      action: "schedule";
      id: number;
      channelId: string;
      title: string;
      body: string;
      hour: number;
      minute: number;
      nextFireAt: Date;
      extra: { route: "/review" };
    };

/**
 * Parses an `"HH:MM"` 24-hour time string safely, falling back to `19:00` if invalid.
 */
export function parseReminderTime(raw: string | undefined): ParsedReminderTime {
  const value = (raw ?? REMINDER_DEFAULT_TIME).trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return { hour: 19, minute: 0 };

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return { hour: 19, minute: 0 };
  }
  return { hour, minute };
}

/**
 * Formats the Indonesian study reminder notification body from the due-card count.
 * Falls back to a calm generic prompt when the count is 0 or unknown.
 */
export function formatReminderBody(dueCount: number | null | undefined): string {
  if (typeof dueCount === "number" && Number.isFinite(dueCount) && dueCount >= 1) {
    const count = Math.floor(dueCount);
    return `Ada ${count} kartu menunggu. Mulai sesi singkat?`;
  }
  return "Waktunya menjaga ritme belajar bahasa Jepang hari ini. Mulai sesi singkat?";
}

/**
 * Pure study reminder schedule planner.
 * Computes whether to cancel or schedule an inexact repeating daily notification,
 * including the next local trigger time and due-aware body copy.
 */
export function buildStudyReminderPlan(input: StudyReminderInput): StudyReminderPlan {
  if (!input.enabled) {
    return {
      action: "cancel",
      id: REMINDER_NOTIFICATION_ID,
    };
  }

  const { hour, minute } = parseReminderTime(input.time);
  const nextFireAt = new Date(input.now.getTime());
  nextFireAt.setHours(hour, minute, 0, 0);
  if (nextFireAt.getTime() <= input.now.getTime()) {
    nextFireAt.setDate(nextFireAt.getDate() + 1);
  }

  return {
    action: "schedule",
    id: REMINDER_NOTIFICATION_ID,
    channelId: REMINDER_CHANNEL_ID,
    title: "Pengingat belajar GoRaku",
    body: formatReminderBody(input.dueCount),
    hour,
    minute,
    nextFireAt,
    extra: { route: "/review" },
  };
}
