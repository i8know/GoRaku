import { describe, expect, it } from "vitest";
import {
  buildStudyReminderPlan,
  formatReminderBody,
  parseReminderTime,
} from "../studyReminder";
import { REMINDER_CHANNEL_ID, REMINDER_NOTIFICATION_ID } from "../mobileConfig";

describe("Pure study reminder scheduling (src/core/studyReminder.ts)", () => {
  it("parses valid HH:MM times and falls back to 19:00 for invalid input", () => {
    expect(parseReminderTime("19:00")).toEqual({ hour: 19, minute: 0 });
    expect(parseReminderTime("07:45")).toEqual({ hour: 7, minute: 45 });
    expect(parseReminderTime("23:59")).toEqual({ hour: 23, minute: 59 });
    expect(parseReminderTime("25:00")).toEqual({ hour: 19, minute: 0 });
    expect(parseReminderTime("invalid")).toEqual({ hour: 19, minute: 0 });
    expect(parseReminderTime(undefined)).toEqual({ hour: 19, minute: 0 });
  });

  it("formats due-card count copy and falls back cleanly for 0 or unknown counts", () => {
    expect(formatReminderBody(23)).toBe("Ada 23 kartu menunggu. Mulai sesi singkat?");
    expect(formatReminderBody(1)).toBe("Ada 1 kartu menunggu. Mulai sesi singkat?");
    expect(formatReminderBody(0)).toBe(
      "Waktunya menjaga ritme belajar bahasa Jepang hari ini. Mulai sesi singkat?",
    );
    expect(formatReminderBody(null)).toBe(
      "Waktunya menjaga ritme belajar bahasa Jepang hari ini. Mulai sesi singkat?",
    );
    expect(formatReminderBody(undefined)).toBe(
      "Waktunya menjaga ritme belajar bahasa Jepang hari ini. Mulai sesi singkat?",
    );
  });

  it("returns cancel plan when reminders are disabled", () => {
    const plan = buildStudyReminderPlan({
      now: new Date(2026, 11, 9, 10, 0, 0),
      enabled: false,
      time: "19:00",
      dueCount: 15,
    });
    expect(plan).toEqual({
      action: "cancel",
      id: REMINDER_NOTIFICATION_ID,
    });
  });

  it("schedules today when target time is in the future, and tomorrow when already passed", () => {
    const morningPlan = buildStudyReminderPlan({
      now: new Date(2026, 11, 9, 10, 30, 0),
      enabled: true,
      time: "19:00",
      dueCount: 23,
    });
    expect(morningPlan.action).toBe("schedule");
    if (morningPlan.action === "schedule") {
      expect(morningPlan.id).toBe(REMINDER_NOTIFICATION_ID);
      expect(morningPlan.channelId).toBe(REMINDER_CHANNEL_ID);
      expect(morningPlan.hour).toBe(19);
      expect(morningPlan.minute).toBe(0);
      expect(morningPlan.body).toBe("Ada 23 kartu menunggu. Mulai sesi singkat?");
      expect(morningPlan.nextFireAt.getDate()).toBe(9);
      expect(morningPlan.nextFireAt.getHours()).toBe(19);
      expect(morningPlan.nextFireAt.getMinutes()).toBe(0);
    }

    const latePlan = buildStudyReminderPlan({
      now: new Date(2026, 11, 9, 20, 15, 0),
      enabled: true,
      time: "19:00",
      dueCount: 0,
    });
    expect(latePlan.action).toBe("schedule");
    if (latePlan.action === "schedule") {
      expect(latePlan.nextFireAt.getDate()).toBe(10);
      expect(latePlan.nextFireAt.getHours()).toBe(19);
      expect(latePlan.body).toContain("Waktunya menjaga ritme belajar");
    }
  });
});
