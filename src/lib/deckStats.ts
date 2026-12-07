import {
  limitsFor,
  orderNewCards,
  useAppStore,
  type DeckItem,
  type DeckLimitOverride,
} from "../store/useAppStore";
import { newCardsLeftToday } from "../store/useReviewStore";
import { isDue, type SRSCard } from "../core/srs";
import { DEFAULT_DAY_START_HOUR, startOfStudyDay } from "../core/studyDay";

export { limitsFor, orderNewCards };

export interface LiveDeckStats {
  due: number;
  reviewDue: number;
  newToday: number;
  newTotal: number;
  /** Cards seen at least once but not yet mature. */
  learning: number;
  learned: number;
  progress: number;
}

const DAY = 24 * 60 * 60 * 1000;

function resolveDayStartHour(dayStartHour?: number): number {
  if (dayStartHour !== undefined) return dayStartHour;
  try {
    return useAppStore.getState()?.settings?.dayStartHour ?? DEFAULT_DAY_START_HOUR;
  } catch {
    return DEFAULT_DAY_START_HOUR;
  }
}

export const isMature = (c: SRSCard) =>
  c.scheduler === "fsrs"
    ? (c.stability ?? 0) >= 21
    : c.repetitions >= 3 || c.interval >= 21;

/** Due / progress figures for a deck, computed live from its SRS state. */
export function liveDeckStats(
  deck: DeckItem,
  srsDeck: Record<string, SRSCard> | undefined,
  intro: { date: string; count: number; extraNew?: number } | undefined,
  settings: { newCards: number; maxReview: number; dayStartHour?: number },
  now: Date | number = Date.now(),
  deckLimits?: Record<string, DeckLimitOverride>,
): LiveDeckStats {
  const cards = srsDeck ? Object.values(srsDeck) : [];
  const dayStartHour = resolveDayStartHour(settings.dayStartHour);
  const limits = limitsFor(deck.id, settings, deckLimits);
  const reviewDue = Math.min(
    limits.maxReview,
    cards.filter((c) => isDue(c, now)).length,
  );
  const newTotal = Math.max(0, deck.total - cards.length);
  const newToday = Math.min(
    newTotal,
    newCardsLeftToday(intro, limits.newCards, now, dayStartHour),
  );
  const learned = cards.filter(isMature).length;
  return {
    due: reviewDue + newToday,
    reviewDue,
    newToday,
    newTotal,
    learning: Math.max(0, cards.length - learned),
    learned,
    progress: deck.total ? Math.min(100, Math.round((learned / deck.total) * 100)) : 0,
  };
}

export type CardStateKey = "new" | "due" | "learn" | "known";

export function cardState(
  c: SRSCard | undefined,
  now: Date | number = Date.now(),
): { key: CardStateKey; label: string } {
  if (!c) return { key: "new", label: "Baru" };
  if (isDue(c, now)) return { key: "due", label: "Jatuh tempo" };
  if (isMature(c)) return { key: "known", label: "Dikuasai" };
  return { key: "learn", label: formatInterval(c.interval) };
}

/** Reviews scheduled for each of the next `days` days (index 0 = today, including overdue). */
export function forecast(
  srsDecks: (Record<string, SRSCard> | undefined)[],
  days = 7,
  now: Date | number = Date.now(),
  dayStartHour?: number,
): number[] {
  const out = new Array<number>(days).fill(0);
  const h = resolveDayStartHour(dayStartHour);
  const today = startOfStudyDay(now, h);
  for (const deck of srsDecks) {
    if (!deck) continue;
    for (const c of Object.values(deck)) {
      const offset = Math.max(0, Math.round((startOfStudyDay(c.nextReview, h) - today) / DAY));
      if (offset < days) out[offset]++;
    }
  }
  return out;
}

/**
 * Proyeksi jumlah kartu baru yang akan dipelajari untuk `days` hari ke depan
 * (indeks 0 = hari ini, indeks 1 = besok, dst.) berdasarkan sisa kartu belum
 * dipelajari di tiap deck daun dan kuota kartu baru harian (`limitsFor`).
 * Nilai balik `forecast()` tidak diubah agar pemanggil lama tetap kompatibel.
 */
export function forecastNew(
  decks: readonly DeckItem[],
  srsCards: Record<string, Record<string, SRSCard> | undefined>,
  newIntroduced: Record<string, { date: string; count: number; extraNew?: number } | undefined>,
  settings: { newCards: number; maxReview: number; dayStartHour?: number },
  days = 7,
  now: Date | number = Date.now(),
  deckLimits?: Record<string, DeckLimitOverride>,
): number[] {
  const out = new Array<number>(days).fill(0);
  if (days <= 0) return out;
  const h = resolveDayStartHour(settings.dayStartHour);

  const parentIds = new Set<string>();
  for (const d of decks) {
    if (d.parentId) parentIds.add(d.parentId);
  }
  const leafDecks = decks.filter((d) => !parentIds.has(d.id));

  for (const deck of leafDecks) {
    const learnedOrSeen = Object.keys(srsCards[deck.id] ?? {}).length;
    let remainingUnlearned = Math.max(0, deck.total - learnedOrSeen);
    if (remainingUnlearned === 0) continue;

    const limits = limitsFor(deck.id, settings, deckLimits);
    const todayQuota = Math.min(
      remainingUnlearned,
      newCardsLeftToday(newIntroduced[deck.id], limits.newCards, now, h),
    );
    out[0] += todayQuota;
    remainingUnlearned -= todayQuota;

    for (let day = 1; day < days && remainingUnlearned > 0; day++) {
      const dayQuota = Math.min(remainingUnlearned, limits.newCards);
      out[day] += dayQuota;
      remainingUnlearned -= dayQuota;
    }
  }

  return out;
}

const DAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const KANJI_WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;
const KANJI_DIGITS = ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九"] as const;

export function toKanjiNumber(n: number): string {
  if (n <= 0) return KANJI_DIGITS[0];
  if (n < 10) return KANJI_DIGITS[n];
  if (n === 10) return "十";
  if (n < 20) return `十${KANJI_DIGITS[n - 10]}`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return `${KANJI_DIGITS[tens]}十${ones > 0 ? KANJI_DIGITS[ones] : ""}`;
  }
  return String(n)
    .split("")
    .map((d) => KANJI_DIGITS[Number(d)] ?? d)
    .join("");
}

/** Format tanggal ke kanji vertikal tradisional, mis. "十一月十四日・土". */
export function formatKanjiDate(now: Date | number = Date.now()): string {
  const d = typeof now === "number" ? new Date(now) : now;
  const month = toKanjiNumber(d.getMonth() + 1);
  const day = toKanjiNumber(d.getDate());
  const wday = KANJI_WEEKDAYS[d.getDay()];
  return `${month}月${day}日・${wday}`;
}

/** Label kanji hari dalam seminggu ("日", "月", "火", "水", "木", "金", "土") untuk `days` hari ke depan. */
export function forecastKanji(
  days = 7,
  now: Date | number = Date.now(),
  dayStartHour?: number,
): string[] {
  const h = resolveDayStartHour(dayStartHour);
  const todayStart = startOfStudyDay(now, h);
  return Array.from(
    { length: days },
    (_, i) => KANJI_WEEKDAYS[new Date(todayStart + i * DAY).getDay()],
  );
}

export function forecastLabels(
  days = 7,
  now: Date | number = Date.now(),
  dayStartHour?: number,
): string[] {
  const h = resolveDayStartHour(dayStartHour);
  const todayStart = startOfStudyDay(now, h);
  return Array.from({ length: days }, (_, i) => {
    if (i === 0) return "Hari ini";
    if (i === 1) return "Besok";
    return DAY_NAMES[new Date(todayStart + i * DAY).getDay()];
  });
}

export function formatInterval(days: number) {
  if (days < 30) return `${days} hari`;
  if (days < 365) return `${(days / 30).toFixed(days < 60 ? 1 : 0)} bln`;
  return `${(days / 365).toFixed(1)} thn`;
}

/** Human, Indonesian relative time ("Baru saja", "3 jam lalu", "Kemarin", …). */
export function relTime(
  ts: number,
  now: Date | number = Date.now(),
  dayStartHour?: number,
): string {
  const nowMs = typeof now === "number" ? now : now.getTime();
  const h = resolveDayStartHour(dayStartHour);
  const diff = nowMs - ts;
  if (diff < 60_000) return "Baru saja";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} menit lalu`;
  const days = Math.round((startOfStudyDay(nowMs, h) - startOfStudyDay(ts, h)) / DAY);
  if (days === 0) return `${Math.floor(diff / 3_600_000)} jam lalu`;
  if (days === 1) return "Kemarin";
  if (days < 7) return `${days} hari lalu`;
  return new Date(ts).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

export const deckUpdatedLabel = (d: DeckItem) => (d.updatedAt ? relTime(d.updatedAt) : d.updated);

/** Rough session length: ~8s per review, ~20s per new card. */
export const estimateMinutes = (reviews: number, fresh: number) =>
  Math.max(1, Math.round((reviews * 8 + fresh * 20) / 60));

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
