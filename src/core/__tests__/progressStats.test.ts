import { describe, expect, it } from "vitest";
import {
  buildDailyReviewCounts,
  computeCumulativeLearnedSeries,
  computeCurrentWeekDays,
  computeHeatmap16Weeks,
  computeJlptProgress,
  computeRangeMetrics,
  computeSourceMix,
  computeStreaks,
} from "../progressStats";

const DAY = 24 * 60 * 60 * 1000;

describe("progressStats (real SRS analytics)", () => {
  const fixedNow = new Date(2026, 11, 23, 12, 0, 0).getTime(); // Wed Dec 23 2026 12:00 local

  it("returns zero streaks and empty history when there are no logs or activity", () => {
    const counts = buildDailyReviewCounts([], {}, 4);
    expect(computeStreaks(counts, fixedNow, 4)).toEqual({ current: 0, longest: 0 });
    const week = computeCurrentWeekDays(counts, fixedNow, 4);
    expect(week).toHaveLength(7);
    expect(week.every((d) => !d.completed)).toBe(true);
    expect(computeCumulativeLearnedSeries([], 7, fixedNow, 4)).toEqual([]);
  });

  it("computes consecutive streaks and weekly completed days from actual review logs", () => {
    const logs = [
      { reviewedAt: fixedNow - 2 * DAY },
      { reviewedAt: fixedNow - 1 * DAY },
      { reviewedAt: fixedNow },
      { reviewedAt: fixedNow },
    ];
    const counts = buildDailyReviewCounts(logs, {}, 4);
    expect(computeStreaks(counts, fixedNow, 4)).toEqual({ current: 3, longest: 3 });

    const week = computeCurrentWeekDays(counts, fixedNow, 4);
    const completedDays = week.filter((d) => d.completed).map((d) => d.dayName);
    expect(completedDays).toEqual(["Sen", "Sel", "Rab"]);
  });

  it("keeps current streak alive when yesterday was studied even if today has 0 reviews", () => {
    const logs = [
      { reviewedAt: fixedNow - 2 * DAY },
      { reviewedAt: fixedNow - 1 * DAY },
    ];
    const counts = buildDailyReviewCounts(logs, {}, 4);
    expect(computeStreaks(counts, fixedNow, 4)).toEqual({ current: 2, longest: 2 });
  });

  it("computes range retention, new cards, active days, and 16-week heatmap from logs", () => {
    const logs = [
      { deckId: "d1", cardId: "c1", reviewedAt: fixedNow - 1 * DAY, rating: 3, state: 0 },
      { deckId: "d1", cardId: "c2", reviewedAt: fixedNow - 1 * DAY, rating: 1, state: 0 },
      { deckId: "d1", cardId: "c1", reviewedAt: fixedNow, rating: 4, state: 2 },
      { deckId: "d1", cardId: "c3", reviewedAt: fixedNow, rating: 3, state: 0 },
    ];
    const metrics = computeRangeMetrics(logs, 7, fixedNow, 4);
    expect(metrics.cardsReviewed).toBe(4);
    expect(metrics.retentionPct).toBe(75);
    expect(metrics.newCards).toBe(3);
    expect(metrics.activeDays).toBe(2);

    const series = computeCumulativeLearnedSeries(logs, 7, fixedNow, 4);
    expect(series.length).toBeGreaterThan(0);
    expect(series[series.length - 1]?.value).toBe(3);

    const heat = computeHeatmap16Weeks(buildDailyReviewCounts(logs, {}, 4), fixedNow, 4);
    expect(heat).toHaveLength(112);
    expect(heat.filter((c) => c.count > 0)).toHaveLength(2);
  });

  it("computes real JLPT level mastery and source mix from leaf decks", () => {
    const decks = [
      { id: "root", title: "Philia", level: "N5-N1", kind: "Core", total: 20 },
      { id: "n5", parentId: "root", title: "Kotoba N5", subdeckName: "N5", level: "N5", kind: "Core", total: 10 },
      { id: "n4", parentId: "root", title: "Kotoba N4", subdeckName: "N4", level: "N4", kind: "Novel", total: 10 },
    ];
    const srsCards = {
      n5: {
        a: { id: "a", interval: 30, easeFactor: 2.5, repetitions: 4, nextReview: fixedNow + DAY, scheduler: "fsrs" as const, stability: 25 },
        b: { id: "b", interval: 2, easeFactor: 2.5, repetitions: 1, nextReview: fixedNow + DAY, scheduler: "fsrs" as const, stability: 3 },
      },
    };
    const jlpt = computeJlptProgress(decks, srsCards);
    expect(jlpt.find((x) => x.lv === "N5")).toEqual({ lv: "N5", mastered: 1, studied: 2, total: 10, pct: 10 });
    expect(jlpt.find((x) => x.lv === "N4")).toEqual({ lv: "N4", mastered: 0, studied: 0, total: 10, pct: 0 });

    const mix = computeSourceMix(decks, srsCards);
    expect(mix.basis).toBe("studied");
    expect(mix.items).toHaveLength(1);
    expect(mix.items[0]?.name).toBe("Core");
  });
});
