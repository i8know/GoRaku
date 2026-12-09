import { useMemo } from "react";
import type { IconName } from "../../ui";

export interface NavItemDef {
  label: string;
  shortLabel: string;
  kanji: string;
  jp: string;
  path: string;
  icon: IconName;
}

export interface NavBadge {
  text: string;
  cls?: string;
}

export interface NavBadgeStats {
  totalDue: number;
  rootDecksCount: number;
  minedQueueCount: number;
  booksCount: number;
  todayReviewedCount: number;
}

export const DESKTOP_NAV_ITEMS: readonly NavItemDef[] = [
  { label: "Beranda", shortLabel: "Beranda", kanji: "家", jp: "学習・概要", path: "/beranda", icon: "home" },
  { label: "Deck Saya", shortLabel: "Deck", kanji: "札", jp: "階層・単語帳", path: "/deck", icon: "cards" },
  { label: "Sentence Mining", shortLabel: "Mining", kanji: "採", jp: "文脈・採掘", path: "/mining", icon: "mine" },
  { label: "Perpustakaan", shortLabel: "Pustaka", kanji: "本", jp: "小説・漫画", path: "/library", icon: "book" },
  { label: "Ujian JLPT", shortLabel: "JLPT", kanji: "試", jp: "模擬試験", path: "/exam", icon: "target" },
  { label: "Progres", shortLabel: "Progres", kanji: "進", jp: "統計・分析", path: "/progress", icon: "chart" },
];

/**
 * Primary mobile bottom tabs (4 direct routes + 1 "Lainnya" drawer trigger = max 5 tabs).
 */
export const MOBILE_PRIMARY_TABS: readonly NavItemDef[] = [
  DESKTOP_NAV_ITEMS[0], // Beranda
  DESKTOP_NAV_ITEMS[1], // Deck
  DESKTOP_NAV_ITEMS[3], // Pustaka
  DESKTOP_NAV_ITEMS[4], // JLPT
];

export const MOBILE_DRAWER_ITEMS: readonly NavItemDef[] = [
  DESKTOP_NAV_ITEMS[2], // Sentence Mining
  DESKTOP_NAV_ITEMS[5], // Progres
  { label: "Pengaturan", shortLabel: "Atur", kanji: "設", jp: "設定・辞書", path: "/settings", icon: "settings" },
  { label: "Profil", shortLabel: "Profil", kanji: "人", jp: "アカウント", path: "/profile", icon: "user" },
];

export const DAILY_QUOTES = [
  {
    kanji: "継続",
    jp: "継続は力なり",
    reading: "けいぞくはちからなり",
    idText: "“Konsistensi adalah kekuatan.”",
    sub: "今日も頑張ろう",
  },
  {
    kanji: "一歩",
    jp: "千里の道も一歩から",
    reading: "せんりのみちもいっぽから",
    idText: "“Perjalanan seribu mil dimulai dari satu langkah.”",
    sub: "少しずつ進もう",
  },
  {
    kanji: "七転",
    jp: "七転び八起き",
    reading: "ななころびやおき",
    idText: "“Jatuh tujuh kali, bangkit delapan kali.”",
    sub: "あきらめないで",
  },
  {
    kanji: "一期",
    jp: "一期一会",
    reading: "いちごいちえ",
    idText: "“Satu pertemuan, satu kesempatan seumur hidup.”",
    sub: "今を大切にしよう",
  },
  {
    kanji: "塵積",
    jp: "塵も積もれば山となる",
    reading: "ちりもつもればやまとなる",
    idText: "“Debu yang menumpuk pun akan menjadi gunung.”",
    sub: "毎日の積み重ね",
  },
] as const;

export function resolveActiveNavLabel(pathname: string): string {
  if (pathname.startsWith("/settings")) return "Pengaturan";
  if (pathname.startsWith("/profile")) return "Profil";
  return (
    DESKTOP_NAV_ITEMS.find((n) => pathname.startsWith(n.path))?.label ?? "Beranda"
  );
}

export function isMobileDrawerRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/mining") ||
    pathname.startsWith("/progress") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/profile") ||
    pathname.startsWith("/license")
  );
}

export function useNavItems(pathname: string, stats: NavBadgeStats) {
  const activeLabel = useMemo(() => resolveActiveNavLabel(pathname), [pathname]);
  const drawerRouteActive = useMemo(() => isMobileDrawerRoute(pathname), [pathname]);

  const getNavBadge = useMemo(() => {
    return (label: string): NavBadge | null => {
      if (label === "Beranda" && stats.totalDue > 0) {
        return { text: `${stats.totalDue}` };
      }
      if (label === "Deck Saya") {
        return { text: `${stats.rootDecksCount}`, cls: "badge-muted" };
      }
      if (label === "Sentence Mining" && stats.minedQueueCount > 0) {
        return { text: `${stats.minedQueueCount}` };
      }
      if (label === "Perpustakaan" && stats.booksCount > 0) {
        return { text: `${stats.booksCount}`, cls: "badge-muted" };
      }
      if (label === "Ujian JLPT") {
        return { text: "N5-1", cls: "badge-muted" };
      }
      if (label === "Progres" && stats.todayReviewedCount > 0) {
        return { text: `+${stats.todayReviewedCount}`, cls: "badge-sage" };
      }
      return null;
    };
  }, [
    stats.booksCount,
    stats.minedQueueCount,
    stats.rootDecksCount,
    stats.todayReviewedCount,
    stats.totalDue,
  ]);

  return {
    desktopItems: DESKTOP_NAV_ITEMS,
    mobilePrimaryTabs: MOBILE_PRIMARY_TABS,
    mobileDrawerItems: MOBILE_DRAWER_ITEMS,
    activeLabel,
    drawerRouteActive,
    getNavBadge,
  };
}
