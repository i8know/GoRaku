import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { BrandMark, Icon } from "../../ui";
import { platform } from "../../platform";
import type { WeekDayHabit } from "../../core/progressStats";
import SignOutButton from "../SignOutButton";
import SyncStatusBadge from "../SyncStatusBadge";
import type { DAILY_QUOTES, NavBadge, NavItemDef } from "./useNavItems";

export interface PriorityDeckSummary {
  id: string;
  title: string;
  kanji: string;
  due: number;
  color: string;
}

export interface RecentBookSummary {
  id: string;
  title: string;
  type: "novel" | "manga";
  format?: string;
  progress: number;
}

export interface DesktopSidebarProps {
  navItems: readonly NavItemDef[];
  active: string;
  effectiveCollapsed: boolean;
  streakDays: number;
  todayDayOfWeek: number;
  weekDays?: readonly WeekDayHabit[];
  todayReviewedCount: number;
  dailyGoalTarget: number;
  dailyGoalPct: number;
  totalDue: number;
  rootDecksCount: number;
  subdecksCount: number;
  minedQueueCount: number;
  booksCount: number;
  activeDictCount: number;
  priorityDecks: readonly PriorityDeckSummary[];
  recentBook: RecentBookSummary | null;
  quote?: (typeof DAILY_QUOTES)[number];
  showTranslation?: boolean;
  isSpeakingQuote?: boolean;
  quoteCopied?: boolean;
  userName: string;
  userLevel: string;
  getNavBadge: (label: string) => NavBadge | null;
  onToggleCollapse: () => void;
  onOpenDictModal: () => void;
  onOpenPalette: () => void;
  onQuickStartReview: () => void;
  onSpeakQuote?: (text: string) => void;
  onCopyQuote?: (text: string) => void;
  onRevealTranslation?: () => void;
  onNextQuote?: () => void;
}

/**
 * Desktop 96px rail navigation sidebar.
 * Renders only active rail controls (no hidden expanded-drawer DOM) and strictly gates
 * hover flyout previews to fine hover-capable pointers.
 */
export default function DesktopSidebar({
  navItems,
  active,
  effectiveCollapsed,
  streakDays,
  todayDayOfWeek,
  weekDays,
  todayReviewedCount,
  dailyGoalTarget,
  dailyGoalPct,
  totalDue,
  rootDecksCount,
  subdecksCount,
  minedQueueCount,
  booksCount,
  activeDictCount,
  priorityDecks,
  recentBook,
  userName,
  userLevel,
  getNavBadge,
  onToggleCollapse,
  onOpenDictModal,
  onOpenPalette,
  onQuickStartReview,
}: DesktopSidebarProps) {
  const navigate = useNavigate();
  const [streakCalendarOpen, setStreakCalendarOpen] = useState(false);
  const streakRailBtnRef = useRef<HTMLButtonElement | null>(null);
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const [supportsFineHover, setSupportsFineHover] = useState<boolean>(
    () => platform.lifecycle.matchMedia("(hover: hover) and (pointer: fine)").matches,
  );

  useEffect(() => {
    if (!streakCalendarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setStreakCalendarOpen(false);
        streakRailBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [streakCalendarOpen]);

  useEffect(() => {
    const mq = platform.lifecycle.matchMedia("(hover: hover) and (pointer: fine)");
    setSupportsFineHover(mq.matches);
    return mq.subscribe((matches) => {
      setSupportsFineHover(matches);
      if (!matches) setHoveredNav(null);
    });
  }, []);

  const habitDays: readonly WeekDayHabit[] =
    weekDays && weekDays.length === 7
      ? weekDays
      : (["S", "S", "R", "K", "J", "S", "M"] as const).map((label, idx) => {
          const isToday = idx === todayDayOfWeek;
          const count = isToday ? todayReviewedCount : 0;
          return {
            label,
            dayName: ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"][idx],
            dateKey: "",
            count,
            isToday,
            isFuture: idx > todayDayOfWeek,
            completed: count > 0,
          };
        });

  return (
    <aside className="sidebar" aria-label="Sidebar Utama 語楽">
      {/* Brand & Collapse toggle */}
      <div className="brand">
        <Link
          to="/beranda"
          className="flex items-center gap-2.5 text-inherit no-underline min-w-0 group"
          aria-label="GoRaku Beranda"
        >
          <BrandMark size={38} className="group-hover:scale-105 transition-transform" />
        </Link>

        <button
          type="button"
          onClick={onToggleCollapse}
          className="sidebar-collapse-btn hover:scale-105 active:scale-95"
          title={effectiveCollapsed ? "Perluas Sidebar (Ctrl+B)" : "Lipat Sidebar (Ctrl+B)"}
          aria-label={effectiveCollapsed ? "Perluas Sidebar" : "Lipat Sidebar"}
          aria-expanded={!effectiveCollapsed}
        >
          <span className="text-xs font-bold leading-none">
            {effectiveCollapsed ? "»" : "«"}
          </span>
        </button>
      </div>

      {/* Status Dock (Rail Mode) */}
      <div className="sb-status-rail relative mb-2.5 pb-2 border-b border-white/10 grid grid-cols-2 gap-1">
        <button
          ref={streakRailBtnRef}
          type="button"
          onClick={() => setStreakCalendarOpen((v) => !v)}
          aria-expanded={streakCalendarOpen}
          aria-controls="sidebar-streak-calendar"
          title={`Streak ${streakDays} hari: klik untuk lihat ritme 7 hari`}
          className="rounded-lg border border-white/15 bg-white/5 hover:border-[var(--mizu)] py-1.5 flex flex-col items-center justify-center gap-0.5 text-[var(--mizu)] transition-colors"
        >
          <Icon name="flame" size={13} />
          <span className="text-[9px] font-bold leading-none">{streakDays}h</span>
        </button>
        <button
          type="button"
          onClick={onOpenDictModal}
          title={
            activeDictCount > 0
              ? `${activeDictCount} kamus Yomitan aktif: klik untuk kelola`
              : "Kamus Yomitan kosong: klik untuk impor ZIP"
          }
          className={`rounded-lg border py-1.5 flex flex-col items-center justify-center gap-0.5 transition-colors relative ${
            activeDictCount > 0
              ? "border-[var(--ok)]/60 bg-[var(--ok)]/25 text-[#b7e4d6] hover:border-[var(--mizu)]"
              : "border-white/15 bg-white/5 text-[var(--mizu)] hover:border-[var(--mizu)]"
          }`}
        >
          <span
            className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
              activeDictCount > 0 ? "bg-[#52d1a2]" : "bg-[var(--ai)]"
            }`}
          />
          <span lang="ja" className="text-[11px] font-serif font-bold leading-none">
            辞
          </span>
          <span className="text-[9px] font-bold leading-none">
            {activeDictCount > 0 ? `${activeDictCount}` : "0"}
          </span>
        </button>
      </div>

      {/* Mini 7-Day Habit Tracker Popover */}
      {streakCalendarOpen && (
        <div
          id="sidebar-streak-calendar"
          role="region"
          aria-label="Ritme Belajar Mingguan"
          className="fixed left-[92px] top-[76px] z-50 w-[236px] shadow-2xl rounded-xl border border-white/15 bg-[#0D1B30] p-2.5 text-xs animate-[modal-in_0.14s_ease]"
        >
          <div className="flex items-center justify-between text-[10px] text-[var(--mizu)] mb-1.5 font-medium">
            <span>Ritme Belajar Mingguan</span>
            <span className="font-bold text-white">{todayReviewedCount} kartu hari ini</span>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {habitDays.map((day, idx) => (
              <div key={day.dateKey || idx} className="flex flex-col items-center gap-1">
                <span className="text-[9px] text-white/80">{day.label}</span>
                <span
                  className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold ${
                    day.isToday
                      ? day.completed
                        ? "bg-[var(--ai)] text-white shadow-sm"
                        : "border border-[var(--mizu)] text-[var(--mizu)]"
                      : day.completed
                      ? "bg-[var(--ok)]/30 text-[#9FE6C8]"
                      : "bg-white/10 text-white/75"
                  }`}
                  title={`${day.dayName}: ${
                    day.completed
                      ? `${day.count} kartu diulas`
                      : day.isFuture
                      ? "Mendatang"
                      : "Belum ada ulasan"
                  }`}
                >
                  {day.completed ? "✓" : "·"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Primary Desktop Navigation */}
      <nav className="nav-list" aria-label="Navigasi utama">
        {navItems.map((item) => {
          const isActive = active === item.label;
          const badge = getNavBadge(item.label);
          return (
            <div
              key={item.label}
              className="relative group flex items-center gap-1"
              onMouseEnter={() => {
                if (supportsFineHover) setHoveredNav(item.label);
              }}
              onMouseLeave={() => {
                if (supportsFineHover) setHoveredNav(null);
              }}
            >
              <Link
                to={item.path}
                className={`nav-item flex-1 min-w-0 ${isActive ? "active" : ""}`}
                aria-label={item.label}
                aria-current={isActive ? "page" : undefined}
              >
                {isActive && (
                  <motion.div
                    layoutId="sidebar-active-pill"
                    className="absolute left-0 top-1.5 bottom-1.5 w-[3.5px] rounded-r-full bg-[var(--mizu)]"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  />
                )}
                <div className="nav-item-icon">
                  <span className="nav-rail-kanji" lang="ja" aria-hidden="true">
                    {item.kanji}
                  </span>
                  {badge && (
                    <b className={`nav-collapsed-badge ${badge.cls ?? ""}`}>
                      {badge.text}
                    </b>
                  )}
                </div>
                <span className="nav-collapsed-caption">{item.shortLabel}</span>
              </Link>

              {/* Hover Flyout Preview (fine hover pointer only) */}
              {supportsFineHover && hoveredNav === item.label && (
                <div className="sidebar-hover-flyout absolute left-full top-1/2 -translate-y-1/2 pl-2.5 z-50 pointer-events-auto">
                  <div className="w-[238px] rounded-xl border border-white/15 bg-[#0D1B30] p-3 text-xs text-white shadow-2xl animate-[modal-in_0.14s_ease]">
                    <div className="flex items-center justify-between gap-2 mb-1.5 pb-1.5 border-b border-white/10">
                      <div className="flex items-center gap-2 font-bold text-[var(--mizu)]">
                        <Icon name={item.icon} size={15} />
                        <div>
                          <span className="block leading-tight">{item.label}</span>
                          <small lang="ja" className="text-[9.5px] font-normal text-white/75">
                            {item.jp}
                          </small>
                        </div>
                      </div>
                      {badge && (
                        <span className="rounded-full bg-[var(--ai)] px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                          {badge.text}
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-white/85 mb-2.5 leading-relaxed">
                      {item.label === "Beranda" && (
                        <div className="space-y-1.5">
                          <p className="m-0">
                            {totalDue > 0
                              ? `${totalDue} kartu jatuh tempo siap diulas hari ini.`
                              : "Semua kartu harian telah selesai diulas."}
                          </p>
                          <div className="flex items-center justify-between text-[10px] text-white/90">
                            <span>Target Harian</span>
                            <span className="font-mono font-bold text-[var(--mizu)]">
                              {todayReviewedCount}/{dailyGoalTarget} ({dailyGoalPct}%)
                            </span>
                          </div>
                        </div>
                      )}

                      {item.label === "Deck Saya" && (
                        <div className="space-y-1.5">
                          <p className="m-0">
                            <strong>{rootDecksCount}</strong> deck induk •{" "}
                            <strong>{subdecksCount}</strong> sub-deck (N5-N1).
                          </p>
                          {priorityDecks.length > 0 && (
                            <div className="space-y-1 pt-1">
                              {priorityDecks.map((d) => (
                                <button
                                  key={d.id}
                                  type="button"
                                  onClick={() =>
                                    navigate(d.due > 0 ? `/deck/${d.id}/review` : `/deck/${d.id}`)
                                  }
                                  className="w-full flex items-center justify-between rounded-md bg-white/10 hover:bg-white/15 px-2 py-1 text-[10.5px] text-left text-white/90"
                                >
                                  <span className="truncate">{d.title}</span>
                                  <span className="text-[var(--mizu)] font-bold shrink-0 ml-1">
                                    {d.due > 0 ? `${d.due}` : "✓"}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {item.label === "Sentence Mining" && (
                        <p className="m-0">
                          {minedQueueCount > 0
                            ? `${minedQueueCount} kartu di antrean tambang siap disimpan.`
                            : "Ekstrak kalimat dari novel, manga, atau teks bebas."}
                        </p>
                      )}

                      {item.label === "Perpustakaan" && (
                        <div className="space-y-1.5">
                          {recentBook ? (
                            <>
                              <p className="m-0 truncate text-white font-semibold" lang="ja">
                                {recentBook.title}
                              </p>
                              <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                                <div
                                  className="h-full bg-[var(--mizu)]"
                                  style={{ width: `${recentBook.progress}%` }}
                                />
                              </div>
                              <span className="text-[10px] text-white/75 block">
                                Progres baca: {recentBook.progress}% ({booksCount} koleksi)
                              </span>
                            </>
                          ) : (
                            <p className="m-0">
                              {booksCount} novel EPUB/TXT &amp; manga CBZ di perpustakaan lokal.
                            </p>
                          )}
                        </div>
                      )}

                      {item.label === "Ujian JLPT" && (
                        <div className="space-y-1.5">
                          <p className="m-0">
                            Simulasi 3 bagian (文字・語彙, 文法・読解, 聴解):
                          </p>
                          <div className="grid grid-cols-5 gap-1 pt-0.5">
                            {(["N5", "N4", "N3", "N2", "N1"] as const).map((lvl) => (
                              <button
                                key={lvl}
                                type="button"
                                onClick={() => navigate(`/exam?level=${lvl}`)}
                                className="rounded bg-white/10 hover:bg-[var(--ai)] hover:text-white py-1 text-[10px] font-bold text-white/90 transition-colors"
                              >
                                {lvl}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {item.label === "Progres" && (
                        <p className="m-0">
                          +{todayReviewedCount} kartu diulas hari ini • Streak {streakDays} hari.
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate(item.path)}
                      className="w-full rounded-lg bg-[var(--ai-tua)] hover:bg-[var(--ai)] text-white py-1.5 px-2.5 text-[10.5px] font-bold transition-colors flex items-center justify-center gap-1"
                    >
                      <span>Buka {item.label}</span>
                      <Icon name="arrow" size={12} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Quick Dock (Focus Collapsed Mode) */}
      {effectiveCollapsed && (
        <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenPalette}
            title="Pencarian Cepat & Kamus Global (Ctrl+K)"
            className="w-full rounded-xl border border-white/15 bg-white/5 hover:border-[var(--mizu)] hover:text-white py-2 flex flex-col items-center justify-center gap-0.5 text-white/80 transition-colors"
          >
            <Icon name="search" size={16} />
            <span className="text-[8.5px] font-bold">⌘K Cari</span>
          </button>

          {recentBook && (
            <button
              type="button"
              onClick={() =>
                navigate(
                  recentBook.type === "manga"
                    ? `/manga/${recentBook.id}`
                    : `/library/${recentBook.id}`,
                )
              }
              title={`Lanjutkan Membaca: ${recentBook.title} (${recentBook.progress}%)`}
              className="w-full rounded-xl border border-white/15 bg-white/5 hover:border-[var(--mizu)] py-2 flex flex-col items-center justify-center gap-0.5 text-[var(--mizu)] transition-colors"
            >
              <Icon name="book" size={15} />
              <span className="text-[8.5px] font-bold">{recentBook.progress}%</span>
            </button>
          )}

          {totalDue > 0 && (
            <button
              type="button"
              onClick={onQuickStartReview}
              title={`Review Kilat Sekarang (${totalDue} kartu jatuh tempo)`}
              className="w-full rounded-xl border border-[var(--shu)]/40 bg-[var(--shu)]/15 hover:bg-[var(--shu)] hover:text-white py-2 flex flex-col items-center justify-center gap-0.5 text-[#FCE2DC] transition-colors"
            >
              <Icon name="bolt" size={15} />
              <span className="text-[8.5px] font-bold">{totalDue} Ulas</span>
            </button>
          )}
        </div>
      )}

      {/* Sidebar Footer */}
      <div className="sidebar-footer">
        <button
          type="button"
          onClick={onQuickStartReview}
          title={`Target harian: ${todayReviewedCount}/${dailyGoalTarget} kartu (${dailyGoalPct}%). Klik untuk review.`}
          className="sb-goal-mini mb-2 w-full rounded-xl border border-white/15 bg-white/5 py-2 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-[var(--mizu)] hover:border-[var(--mizu)]"
        >
          <Icon name="flame" size={15} />
          <span>{dailyGoalPct}%</span>
        </button>

        <Link
          to="/settings"
          className={`nav-item ${active === "Pengaturan" ? "active" : ""}`}
          aria-label="Pengaturan"
          aria-current={active === "Pengaturan" ? "page" : undefined}
          title="Pengaturan & Kamus Yomitan"
        >
          <div className="nav-item-icon">
            <span className="nav-rail-kanji" lang="ja" aria-hidden="true">
              設
            </span>
          </div>
          <span className="nav-collapsed-caption">Atur</span>
        </Link>

        <div className="mt-2 flex justify-center">
          <SyncStatusBadge variant="sidebar" collapsed />
        </div>

        <div className="user-profile mt-2 flex items-center justify-between gap-2 pt-2 border-t border-white/10">
          <Link
            to="/profile"
            title={`Profil ${userName} (${userLevel})`}
            aria-label={`Profil ${userName} (${userLevel})`}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "9px",
              flex: 1,
              textDecoration: "none",
              color: "inherit",
              minWidth: 0,
            }}
          >
            <div className="avatar shrink-0">{userName.charAt(0)}</div>
          </Link>
          <SignOutButton variant="icon" className="sidebar-signout-btn" />
        </div>
      </div>
    </aside>
  );
}
