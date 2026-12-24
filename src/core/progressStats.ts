import type { ReviewLogEntry } from "./fsrsScheduler";
import type { SRSCard } from "./srs";
import {
  DEFAULT_DAY_START_HOUR,
  normalizeStudyDayKey,
  startOfStudyDay,
  studyDayKey,
} from "./studyDay";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_SHORT = ["S", "S", "R", "K", "J", "S", "M"] as const;
const WEEKDAY_FULL = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"] as const;

export interface DeckActivityLike {
  date?: string;
  count?: number;
}

export interface DeckSummaryLike {
  id: string;
  parentId?: string;
  title: string;
  subdeckName?: string;
  level: string;
  kind?: string;
  total: number;
}

export interface StreakSummary {
  current: number;
  longest: number;
}

export interface WeekDayHabit {
  label: string;
  dayName: string;
  dateKey: string;
  count: number;
  isToday: boolean;
  isFuture: boolean;
  completed: boolean;
}

export interface RangeMetrics {
  cardsReviewed: number;
  prevCardsReviewed: number;
  retentionPct: number | null;
  prevRetentionPct: number | null;
  activeDays: number;
  prevActiveDays: number;
  newCards: number;
  prevNewCards: number;
}

export interface HeatmapCell {
  dateKey: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  weekIndex: number;
  dayName: string;
  isFuture: boolean;
}

export interface JlptLevelProgress {
  lv: "N5" | "N4" | "N3" | "N2" | "N1";
  mastered: number;
  studied: number;
  total: number;
  pct: number;
}

export interface SourceMixItem {
  name: string;
  count: number;
  pct: number;
  color: string;
}

export interface SeriesPoint {
  dateKey: string;
  label: string;
  value: number;
}

function parseDateKeyToUtcMs(key: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function dateKeyOffsetFromToday(
  offsetDays: number,
  now: Date | number,
  dayStartHour: number,
): string {
  const todayStart = startOfStudyDay(now, dayStartHour);
  return studyDayKey(todayStart + offsetDays * DAY_MS, dayStartHour);
}

export function isMatureCard(c: SRSCard): boolean {
  return c.scheduler === "fsrs"
    ? (c.stability ?? 0) >= 21
    : c.repetitions >= 3 || c.interval >= 21;
}

/**
 * Menggabungkan hitungan review harian nyata dari `reviewLogs` (Dexie) dan
 * ringkasan `activity` per deck dari store.
 */
export function buildDailyReviewCounts(
  logs: readonly Pick<ReviewLogEntry, "reviewedAt">[],
  activity: Record<string, DeckActivityLike | undefined>,
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): Map<string, number> {
  const fromLogs = new Map<string, number>();
  for (const log of logs) {
    if (!Number.isFinite(log.reviewedAt)) continue;
    const key = studyDayKey(log.reviewedAt, dayStartHour);
    fromLogs.set(key, (fromLogs.get(key) ?? 0) + 1);
  }

  const fromActivity = new Map<string, number>();
  for (const act of Object.values(activity)) {
    if (!act || !act.date || !act.count || act.count <= 0) continue;
    const key = normalizeStudyDayKey(act.date);
    if (!key) continue;
    fromActivity.set(key, (fromActivity.get(key) ?? 0) + act.count);
  }

  const merged = new Map<string, number>(fromLogs);
  for (const [key, count] of fromActivity.entries()) {
    const prev = merged.get(key) ?? 0;
    if (count > prev) {
      merged.set(key, count);
    }
  }
  return merged;
}

/**
 * Menghitung streak aktif dan streak terpanjang dari peta review harian nyata.
 * Streak aktif tetap hidup bila hari ini sudah belajar, atau kemarin sudah belajar
 * (menunggu sesi hari ini). Mengembalikan 0 jika belum ada riwayat.
 */
export function computeStreaks(
  dailyCounts: ReadonlyMap<string, number>,
  now: Date | number = Date.now(),
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): StreakSummary {
  const activeKeys: string[] = [];
  for (const [k, count] of dailyCounts.entries()) {
    if (count > 0 && parseDateKeyToUtcMs(k) !== null) {
      activeKeys.push(k);
    }
  }
  if (activeKeys.length === 0) {
    return { current: 0, longest: 0 };
  }

  const activeSet = new Set(activeKeys);
  const todayKey = studyDayKey(now, dayStartHour);
  const yesterdayKey = dateKeyOffsetFromToday(-1, now, dayStartHour);

  let current = 0;
  let cursorOffset = activeSet.has(todayKey) ? 0 : activeSet.has(yesterdayKey) ? -1 : null;
  if (cursorOffset !== null) {
    while (activeSet.has(dateKeyOffsetFromToday(cursorOffset, now, dayStartHour))) {
      current++;
      cursorOffset--;
    }
  }

  const sortedMs = activeKeys
    .map((k) => parseDateKeyToUtcMs(k)!)
    .sort((a, b) => a - b);

  let longest = 1;
  let run = 1;
  for (let i = 1; i < sortedMs.length; i++) {
    const diffDays = Math.round((sortedMs[i] - sortedMs[i - 1]) / DAY_MS);
    if (diffDays === 1) {
      run++;
      if (run > longest) longest = run;
    } else if (diffDays > 1) {
      run = 1;
    }
  }

  return { current, longest: Math.max(longest, current) };
}

/**
 * Status ritme belajar Senin sampai Minggu pada minggu berjalan berdasarkan data nyata.
 */
export function computeCurrentWeekDays(
  dailyCounts: ReadonlyMap<string, number>,
  now: Date | number = Date.now(),
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): WeekDayHabit[] {
  const todayStart = startOfStudyDay(now, dayStartHour);
  const todayDow = (new Date(todayStart).getDay() + 6) % 7; // 0 = Senin .. 6 = Minggu

  return WEEKDAY_SHORT.map((label, idx) => {
    const offset = idx - todayDow;
    const dateKey = dateKeyOffsetFromToday(offset, now, dayStartHour);
    const count = dailyCounts.get(dateKey) ?? 0;
    return {
      label,
      dayName: WEEKDAY_FULL[idx],
      dateKey,
      count,
      isToday: offset === 0,
      isFuture: offset > 0,
      completed: count > 0,
    };
  });
}

/**
 * Metrik nyata untuk rentang 7, 30, atau 90 hari dibanding jendela periode sebelumnya.
 */
export function computeRangeMetrics(
  logs: readonly Pick<ReviewLogEntry, "reviewedAt" | "rating" | "state">[],
  rangeDays: number,
  now: Date | number = Date.now(),
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): RangeMetrics {
  const todayStart = startOfStudyDay(now, dayStartHour);
  const curStart = todayStart - (rangeDays - 1) * DAY_MS;
  const curEnd = todayStart + DAY_MS;
  const prevStart = curStart - rangeDays * DAY_MS;

  let cardsReviewed = 0;
  let curPassed = 0;
  let newCards = 0;
  const curDays = new Set<string>();

  let prevCardsReviewed = 0;
  let prevPassed = 0;
  let prevNewCards = 0;
  const prevDays = new Set<string>();

  for (const log of logs) {
    const ts = log.reviewedAt;
    if (!Number.isFinite(ts)) continue;
    if (ts >= curStart && ts < curEnd) {
      cardsReviewed++;
      if (log.rating >= 2) curPassed++;
      if (log.state === 0) newCards++;
      curDays.add(studyDayKey(ts, dayStartHour));
    } else if (ts >= prevStart && ts < curStart) {
      prevCardsReviewed++;
      if (log.rating >= 2) prevPassed++;
      if (log.state === 0) prevNewCards++;
      prevDays.add(studyDayKey(ts, dayStartHour));
    }
  }

  return {
    cardsReviewed,
    prevCardsReviewed,
    retentionPct: cardsReviewed > 0 ? Math.round((curPassed / cardsReviewed) * 100) : null,
    prevRetentionPct:
      prevCardsReviewed > 0 ? Math.round((prevPassed / prevCardsReviewed) * 100) : null,
    activeDays: curDays.size,
    prevActiveDays: prevDays.size,
    newCards,
    prevNewCards,
  };
}

/**
 * Seri kumulatif kartu unik yang pernah dipelajari selama rentang `rangeDays` hari terakhir.
 */
export function computeCumulativeLearnedSeries(
  logs: readonly Pick<ReviewLogEntry, "deckId" | "cardId" | "reviewedAt">[],
  rangeDays: number,
  now: Date | number = Date.now(),
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): SeriesPoint[] {
  if (logs.length === 0) return [];

  const firstSeenByCard = new Map<string, string>();
  for (const log of logs) {
    if (!Number.isFinite(log.reviewedAt)) continue;
    const cardKey = `${log.deckId}::${log.cardId}`;
    const day = studyDayKey(log.reviewedAt, dayStartHour);
    const existing = firstSeenByCard.get(cardKey);
    if (!existing || day < existing) {
      firstSeenByCard.set(cardKey, day);
    }
  }

  const startKey = dateKeyOffsetFromToday(-(rangeDays - 1), now, dayStartHour);
  let baseline = 0;
  const newlySeenByDay = new Map<string, number>();

  for (const firstDay of firstSeenByCard.values()) {
    if (firstDay < startKey) {
      baseline++;
    } else {
      newlySeenByDay.set(firstDay, (newlySeenByDay.get(firstDay) ?? 0) + 1);
    }
  }

  const step = rangeDays <= 7 ? 1 : rangeDays <= 30 ? 3 : 9;
  const points: SeriesPoint[] = [];
  let running = baseline;

  for (let offset = -(rangeDays - 1); offset <= 0; offset++) {
    const key = dateKeyOffsetFromToday(offset, now, dayStartHour);
    running += newlySeenByDay.get(key) ?? 0;
    const idxFromStart = offset + (rangeDays - 1);
    const isLast = offset === 0;
    if (idxFromStart % step === 0 || isLast) {
      points.push({
        dateKey: key,
        label: isLast ? "Hari ini" : key.slice(5),
        value: running,
      });
    }
  }

  return points;
}

function heatLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count < 10) return 1;
  if (count < 25) return 2;
  if (count < 50) return 3;
  return 4;
}

/**
 * Peta aktivitas 16 minggu (112 sel) berbasis review harian nyata.
 */
export function computeHeatmap16Weeks(
  dailyCounts: ReadonlyMap<string, number>,
  now: Date | number = Date.now(),
  dayStartHour: number = DEFAULT_DAY_START_HOUR,
): HeatmapCell[] {
  const todayStart = startOfStudyDay(now, dayStartHour);
  const todayDow = (new Date(todayStart).getDay() + 6) % 7; // 0=Sen .. 6=Min
  const startOffset = -(15 * 7 + todayDow);
  const cells: HeatmapCell[] = [];

  for (let i = 0; i < 16 * 7; i++) {
    const offset = startOffset + i;
    const dateKey = dateKeyOffsetFromToday(offset, now, dayStartHour);
    const isFuture = offset > 0;
    const count = isFuture ? 0 : (dailyCounts.get(dateKey) ?? 0);
    cells.push({
      dateKey,
      count,
      level: heatLevel(count),
      weekIndex: Math.floor(i / 7) + 1,
      dayName: WEEKDAY_FULL[i % 7],
      isFuture,
    });
  }

  return cells;
}

const JLPT_LEVELS: readonly ("N5" | "N4" | "N3" | "N2" | "N1")[] = [
  "N5",
  "N4",
  "N3",
  "N2",
  "N1",
];

function detectJlptLevel(deck: DeckSummaryLike): ("N5" | "N4" | "N3" | "N2" | "N1") | null {
  const haystack = `${deck.level} ${deck.subdeckName ?? ""} ${deck.title}`.toUpperCase();
  for (const lv of JLPT_LEVELS) {
    if (new RegExp(`\\b${lv}\\b`).test(haystack)) return lv;
  }
  return null;
}

/**
 * Kemajuan penguasaan kartu nyata per level JLPT (N5 sampai N1) dari deck daun pengguna.
 */
export function computeJlptProgress(
  decks: readonly DeckSummaryLike[],
  srsCards: Record<string, Record<string, SRSCard> | undefined>,
): JlptLevelProgress[] {
  const parentIds = new Set<string>();
  for (const d of decks) {
    if (d.parentId) parentIds.add(d.parentId);
  }
  const leafDecks = decks.filter((d) => !parentIds.has(d.id));

  const totals = new Map<string, { mastered: number; studied: number; total: number }>();
  for (const lv of JLPT_LEVELS) {
    totals.set(lv, { mastered: 0, studied: 0, total: 0 });
  }

  for (const deck of leafDecks) {
    const lv = detectJlptLevel(deck);
    if (!lv) continue;
    const bucket = totals.get(lv)!;
    const cardList = Object.values(srsCards[deck.id] ?? {});
    bucket.total += Math.max(0, deck.total);
    bucket.studied += cardList.length;
    bucket.mastered += cardList.filter(isMatureCard).length;
  }

  return JLPT_LEVELS.map((lv) => {
    const b = totals.get(lv)!;
    const pct = b.total > 0 ? Math.min(100, Math.round((b.mastered / b.total) * 100)) : 0;
    return { lv, mastered: b.mastered, studied: b.studied, total: b.total, pct };
  });
}

const SOURCE_COLORS = [
  "var(--kon)",
  "var(--ai)",
  "var(--celup-2)",
  "var(--celup-1)",
  "var(--ok)",
];

/**
 * Komposisi sumber belajar nyata berdasarkan jumlah kartu yang dipelajari (atau total kartu
 * bila belum ada yang dipelajari) pada deck daun pengguna.
 */
export function computeSourceMix(
  decks: readonly DeckSummaryLike[],
  srsCards: Record<string, Record<string, SRSCard> | undefined>,
): { items: SourceMixItem[]; basis: "studied" | "catalog" } {
  const parentIds = new Set<string>();
  for (const d of decks) {
    if (d.parentId) parentIds.add(d.parentId);
  }
  const leafDecks = decks.filter((d) => !parentIds.has(d.id));

  const studiedByKind = new Map<string, number>();
  const catalogByKind = new Map<string, number>();
  let totalStudied = 0;
  let totalCatalog = 0;

  for (const d of leafDecks) {
    const label = d.kind?.trim() || "Lainnya";
    const studied = Object.keys(srsCards[d.id] ?? {}).length;
    if (studied > 0) {
      studiedByKind.set(label, (studiedByKind.get(label) ?? 0) + studied);
      totalStudied += studied;
    }
    if (d.total > 0) {
      catalogByKind.set(label, (catalogByKind.get(label) ?? 0) + d.total);
      totalCatalog += d.total;
    }
  }

  const basis = totalStudied > 0 ? "studied" : "catalog";
  const map = basis === "studied" ? studiedByKind : catalogByKind;
  const denom = basis === "studied" ? totalStudied : totalCatalog;

  if (denom === 0) return { items: [], basis };

  const entries = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  const items: SourceMixItem[] = entries.map(([name, count], i) => ({
    name,
    count,
    pct: Math.max(1, Math.round((count / denom) * 100)),
    color: SOURCE_COLORS[i % SOURCE_COLORS.length],
  }));

  return { items, basis };
}
