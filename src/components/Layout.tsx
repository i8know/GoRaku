import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, Link, useNavigate } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import PageTransition, { FrozenOutlet } from "./PageTransition";
import { BrandMark, Icon, Button } from "../ui";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { useToastStore } from "../store/useToastStore";
import { platform } from "../platform";
import { reviewedToday, useReviewStore, useReviewStoreHydrated } from "../store/useReviewStore";
import { liveDeckStats } from "../lib/deckStats";
import { deckDexie, type ReviewLogEntry } from "../lib/deckDb";
import {
  buildDailyReviewCounts,
  computeCurrentWeekDays,
  computeStreaks,
} from "../core/progressStats";
import { listDictionaries, type DictionaryRecord } from "../lib/lexiconDb";
import { useAppTheme } from "../lib/theme";
import { listNovels } from "../lib/bookStorage";
import { isMangaBook } from "../lib/bookUtils";
import { speakJapanese } from "../lib/tts";
import ConsentUpdateModal, { needsConsentUpdate } from "./ConsentUpdateModal";
import LegacyAdoptionModal from "./LegacyAdoptionModal";
import { markIntentionalSignOut, scheduleIntentionalSignOutReset } from "../lib/signOutState";
import SyncStatusBadge from "./SyncStatusBadge";
import {
  shouldPromptLegacyAdoption,
  type LegacyDataSummary,
} from "../lib/legacyAdoption";
import {
  getScopedStorageItem,
  LEGACY_SIDEBAR_COLLAPSED_KEY,
  setScopedStorageItem,
} from "../lib/userStorageScope";
import DesktopSidebar, { type RecentBookSummary } from "./layout/DesktopSidebar";
import MobileDrawer from "./layout/MobileDrawer";
import MobileTabBar from "./layout/MobileTabBar";
import OfflineBanner from "./layout/OfflineBanner";
import { DAILY_QUOTES, useNavItems } from "./layout/useNavItems";

const CommandPaletteModal = lazy(() => import("./CommandPaletteModal"));
const DictionaryManagerModal = lazy(() => import("./DictionaryManagerModal"));

const SIDEBAR_COLLAPSED_KEY = LEGACY_SIDEBAR_COLLAPSED_KEY;

export default function ProtectedLayout() {
  const user = useAppStore((s) => s.user);
  const decks = useAppStore((s) => s.decks);
  const minedQueue = useAppStore((s) => s.minedQueue);
  const settings = useAppStore((s) => s.settings);
  const deckLimits = useAppStore((s) => s.deckLimits);
  const srsCards = useReviewStore((s) => s.srsCards);
  const newIntroduced = useReviewStore((s) => s.newIntroduced);
  const activity = useReviewStore((s) => s.activity);
  const reviewHydrated = useReviewStoreHydrated();
  const location = useLocation();
  const navigate = useNavigate();
  const signOut = useAuthStore((s) => s.signOut);
  const authUser = useAuthStore((s) => s.user);
  const authProfile = useAuthStore((s) => s.profile);
  const authProfileLoadState = useAuthStore((s) => s.profileLoadState);
  const updateAuthProfile = useAuthStore((s) => s.updateProfile);

  const consentRequired = needsConsentUpdate(authProfile, {
    profileLoadState: authProfileLoadState,
    userMetadataConsentVersion: authUser?.user_metadata?.consent_version,
  });
  const [legacyPromptSummary, setLegacyPromptSummary] = useState<LegacyDataSummary | null>(null);
  const [adoptedDataRefreshKey, setAdoptedDataRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (!authUser?.id) {
      setLegacyPromptSummary(null);
      return;
    }
    void shouldPromptLegacyAdoption(authUser.id)
      .then((summary) => {
        if (!cancelled) setLegacyPromptSummary(summary);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authUser?.id]);

  const handleLogout = async () => {
    markIntentionalSignOut();
    try {
      const res = await signOut();
      if (res?.error) {
        useToastStore.getState().notify(res.error);
      }
      navigate("/login", { replace: true, state: null });
    } finally {
      scheduleIntentionalSignOutReset();
    }
  };

  const [userCollapsed, setUserCollapsed] = useState<boolean>(
    () => getScopedStorageItem(SIDEBAR_COLLAPSED_KEY) === "1",
  );
  const [focusOverrideExpanded, setFocusOverrideExpanded] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dictModalOpen, setDictModalOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [appTheme, , toggleTheme] = useAppTheme();
  const [notifRead, setNotifRead] = useState(false);
  const [quoteIdx, setQuoteIdx] = useState(0);
  const [showTranslation, setShowTranslation] = useState(false);
  const [isSpeakingQuote, setIsSpeakingQuote] = useState(false);
  const [quoteCopied, setQuoteCopied] = useState(false);
  const [dictionaries, setDictionaries] = useState<DictionaryRecord[]>([]);
  const [booksCount, setBooksCount] = useState(0);
  const [recentBook, setRecentBook] = useState<RecentBookSummary | null>(null);
  const [reviewLogs, setReviewLogs] = useState<Pick<ReviewLogEntry, "reviewedAt">[]>([]);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const notifBtnRef = useRef<HTMLButtonElement | null>(null);

  const isFocusRoute = useMemo(() => {
    return (
      /^\/library\/[^/]+$/.test(location.pathname) ||
      /^\/deck\/[^/]+\/review$/.test(location.pathname)
    );
  }, [location.pathname]);

  useEffect(() => {
    setFocusOverrideExpanded(false);
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  const effectiveCollapsed = isFocusRoute ? !focusOverrideExpanded : userCollapsed;

  const toggleSidebarCollapse = () => {
    if (isFocusRoute) {
      setFocusOverrideExpanded((prev) => !prev);
      return;
    }
    setUserCollapsed((prev) => {
      const next = !prev;
      setScopedStorageItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      return next;
    });
  };

  const { totalDue, priorityDecks, rootDecksCount, subdecksCount } = useMemo(() => {
    let sumDue = 0;
    const parentIds = new Set(decks.filter((d) => d.parentId).map((d) => d.parentId!));
    const roots = decks.filter((d) => !d.parentId);
    const leafSubdecks = decks.filter((d) => d.parentId && !parentIds.has(d.id));
    const withDue: { id: string; title: string; kanji: string; due: number; color: string }[] = [];
    for (const d of decks) {
      if (parentIds.has(d.id)) continue;
      const st = liveDeckStats(d, srsCards[d.id], newIntroduced[d.id], settings, Date.now(), deckLimits);
      sumDue += st.due;
      withDue.push({
        id: d.id,
        title: d.subdeckName ? `${d.subdeckName} (${d.level.split("•")[0].trim()})` : d.title,
        kanji: d.kanji,
        due: st.due,
        color: d.color,
      });
    }
    withDue.sort((a, b) => b.due - a.due);
    return {
      totalDue: sumDue,
      priorityDecks: withDue.slice(0, 2),
      rootDecksCount: roots.length,
      subdecksCount: leafSubdecks.length,
    };
  }, [decks, deckLimits, srsCards, newIntroduced, settings]);

  const todayReviewedCount = useMemo(() => {
    return Object.values(activity).reduce((sum, act) => sum + reviewedToday(act), 0);
  }, [activity]);

  const dailyGoalTarget = Math.max(1, todayReviewedCount + totalDue);
  const dailyGoalPct = Math.min(100, Math.round((todayReviewedCount / dailyGoalTarget) * 100));
  const todayDayOfWeek = (new Date().getDay() + 6) % 7;
  const dailyReviewCounts = useMemo(
    () => buildDailyReviewCounts(reviewLogs, activity, settings.dayStartHour),
    [reviewLogs, activity, settings.dayStartHour],
  );
  const streakSummary = useMemo(
    () => computeStreaks(dailyReviewCounts, Date.now(), settings.dayStartHour),
    [dailyReviewCounts, settings.dayStartHour],
  );
  const weekDays = useMemo(
    () => computeCurrentWeekDays(dailyReviewCounts, Date.now(), settings.dayStartHour),
    [dailyReviewCounts, settings.dayStartHour],
  );
  const streakDays = streakSummary.current;

  const handleSpeakQuote = (text: string) => {
    setIsSpeakingQuote(true);
    speakJapanese(text);
    setTimeout(() => setIsSpeakingQuote(false), 2400);
  };

  const handleCopyQuote = async (text: string) => {
    const copied = await platform.clipboard.writeText(text);
    if (copied) {
      setQuoteCopied(true);
      setTimeout(() => setQuoteCopied(false), 1800);
    }
  };

  const handleNextQuote = () => {
    setShowTranslation(false);
    setQuoteIdx((i) => (i + 1) % DAILY_QUOTES.length);
  };

  useEffect(() => {
    void listDictionaries().then(setDictionaries).catch(() => {});
    void listNovels()
      .then((books) => {
        setBooksCount(books.length);
        if (books.length > 0) {
          const active = books.find((b) => (b.progress ?? 0) > 0) ?? books[0];
          setRecentBook({
            id: active.id,
            title: active.title,
            type: isMangaBook(active) ? "manga" : "novel",
            format: active.format?.toUpperCase() ?? "EPUB",
            progress: Math.round(active.progress ?? 0),
          });
        } else {
          setRecentBook(null);
        }
      })
      .catch(() => {});
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebarCollapse();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  useEffect(() => {
    let alive = true;
    const refreshLogs = () => {
      void deckDexie.reviewLogs
        .toArray()
        .then((rows) => {
          if (alive) setReviewLogs(rows.map((r) => ({ reviewedAt: r.reviewedAt })));
        })
        .catch(() => {
          if (alive) setReviewLogs([]);
        });
    };
    refreshLogs();
    const unsubLifecycle = platform.lifecycle.subscribe((event) => {
      if (event.type === "foreground") refreshLogs();
    });
    return () => {
      alive = false;
      unsubLifecycle();
    };
  }, [activity, location.pathname]);

  useEffect(() => {
    if (!notifOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setNotifOpen(false);
        notifBtnRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [notifOpen]);

  const {
    desktopItems,
    mobilePrimaryTabs,
    mobileDrawerItems,
    activeLabel,
    drawerRouteActive,
    getNavBadge,
  } = useNavItems(location.pathname, {
    totalDue,
    rootDecksCount,
    minedQueueCount: minedQueue.length,
    booksCount,
    todayReviewedCount,
  });

  if (!reviewHydrated) {
    return (
      <div
        className="app-shell grid place-items-center min-h-dvh px-4 text-sm text-[var(--tinta-2)]"
        role="status"
        aria-live="polite"
      >
        Memuat progres belajar…
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  const quote = DAILY_QUOTES[quoteIdx % DAILY_QUOTES.length];
  const activeDictCount = dictionaries.filter((d) => d.enabled).length;
  const hasUnreadNotif = !notifRead && (totalDue > 0 || activeDictCount === 0);

  const handleQuickStartReview = () => {
    const parentIds = new Set(decks.filter((d) => d.parentId).map((d) => d.parentId!));
    const firstDue =
      decks.find(
        (d) =>
          !parentIds.has(d.id) &&
          liveDeckStats(d, srsCards[d.id], newIntroduced[d.id], settings, Date.now(), deckLimits).due > 0,
      ) ?? decks[0];
    if (firstDue) {
      navigate(`/deck/${firstDue.id}/review`);
    } else {
      navigate("/deck");
    }
  };

  return (
    <div className={`app-shell is-rail ${effectiveCollapsed ? "is-collapsed" : ""}`}>
      <a href="#main-content" className="skip-link">
        Lewati ke konten utama
      </a>
      <DesktopSidebar
        navItems={desktopItems}
        active={activeLabel}
        effectiveCollapsed={effectiveCollapsed}
        streakDays={streakDays}
        todayDayOfWeek={todayDayOfWeek}
        weekDays={weekDays}
        todayReviewedCount={todayReviewedCount}
        dailyGoalTarget={dailyGoalTarget}
        dailyGoalPct={dailyGoalPct}
        totalDue={totalDue}
        rootDecksCount={rootDecksCount}
        subdecksCount={subdecksCount}
        minedQueueCount={minedQueue.length}
        booksCount={booksCount}
        activeDictCount={activeDictCount}
        priorityDecks={priorityDecks}
        recentBook={recentBook}
        quote={quote}
        showTranslation={showTranslation}
        isSpeakingQuote={isSpeakingQuote}
        quoteCopied={quoteCopied}
        userName={user.name}
        userLevel={user.level}
        getNavBadge={getNavBadge}
        onToggleCollapse={toggleSidebarCollapse}
        onOpenDictModal={() => setDictModalOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onQuickStartReview={handleQuickStartReview}
        onSpeakQuote={handleSpeakQuote}
        onCopyQuote={(text) => void handleCopyQuote(text)}
        onRevealTranslation={() => setShowTranslation(true)}
        onNextQuote={handleNextQuote}
      />

      <main id="main-content" className="main">
        <header className="topbar">
          <div className="mobile-brand">
            <Link to="/beranda" className="flex items-center gap-2 text-inherit no-underline">
              <BrandMark size={30} />
              <strong className="whitespace-nowrap">語楽</strong>
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="searchbox text-left cursor-pointer hover:border-[var(--ai)] transition-colors"
            aria-label="Buka pencarian cepat (Ctrl+K)"
          >
            <Icon name="search" size={18} />
            <span className="flex-1 text-xs text-[var(--tinta-2)] truncate">
              Cari kosakata kamus, deck, atau novel...
            </span>
            <kbd>⌘ K</kbd>
          </button>

          <div className="top-actions">
            <SyncStatusBadge variant="topbar" />
            <button
              type="button"
              className="icon-button"
              onClick={() => toggleTheme()}
              aria-label={appTheme === "dark" ? "Ganti ke tema terang (Washi)" : "Ganti ke tema gelap (Sumi-Ai)"}
              aria-pressed={appTheme === "dark"}
              title={appTheme === "dark" ? "Tema terang (Washi)" : "Tema gelap (Sumi-Ai)"}
            >
              <Icon name={appTheme === "dark" ? "sun" : "moon"} size={18} />
            </button>
            {totalDue > 0 && (
              <button
                type="button"
                onClick={handleQuickStartReview}
                className="streak hover:opacity-80 transition-opacity"
                title="Klik untuk langsung memulai sesi review jatuh tempo"
              >
                <Icon name="flame" size={16} />
                <strong>{totalDue}</strong>
                <span>jatuh tempo</span>
              </button>
            )}

            <div className="relative" ref={notifRef}>
              <button
                ref={notifBtnRef}
                type="button"
                className="icon-button"
                aria-label="Notifikasi"
                aria-expanded={notifOpen}
                aria-controls="topbar-notif-popover"
                onClick={() => setNotifOpen((v) => !v)}
              >
                <Icon name="bell" size={19} />
                {hasUnreadNotif && <i />}
              </button>

              {notifOpen && (
                <div
                  id="topbar-notif-popover"
                  role="region"
                  aria-label="Notifikasi Belajar"
                  className="notif-popover absolute right-0 mt-2 w-80 max-w-[calc(100vw-24px)] rounded-2xl border border-[var(--garis)] bg-[var(--panel)] shadow-xl p-4 z-50 animate-[modal-in_0.16s_ease]"
                >
                  <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-[var(--garis)]">
                    <strong className="text-xs font-bold text-[var(--tinta)]">
                      Notifikasi Belajar
                    </strong>
                    <button
                      type="button"
                      onClick={() => setNotifRead(true)}
                      className="text-[10px] font-semibold text-[var(--ai)] hover:underline"
                    >
                      Tandai dibaca
                    </button>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="rounded-xl bg-[var(--tsuki)] p-3 border border-[var(--garis)]">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-[var(--kon)]">
                          Target Review Harian
                        </span>
                        <span className="rounded-full bg-[var(--mizu-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--ai)]">
                          {totalDue} kartu
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--tinta-2)] mb-2">
                        {totalDue > 0
                          ? `Ada ${totalDue} kartu menunggu untuk diulas hari ini.`
                          : "Semua kartu jatuh tempo hari ini sudah selesai!"}
                      </p>
                      {totalDue > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            handleQuickStartReview();
                          }}
                          className="text-[11px] font-bold text-[var(--kon)] hover:underline"
                        >
                          Mulai review sekarang →
                        </button>
                      )}
                    </div>

                    {recentBook && (
                      <div className="rounded-xl bg-[var(--tsuki)] p-3 border border-[var(--garis)]">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-[var(--tinta)] truncate">
                            Lanjutkan Membaca
                          </span>
                          <span className="text-[10px] font-semibold text-[var(--tinta-2)]">
                            {recentBook.progress}%
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--tinta-2)] truncate mb-1.5" lang="ja">
                          {recentBook.title}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(
                              recentBook.type === "manga"
                                ? `/manga/${recentBook.id}`
                                : `/library/${recentBook.id}`,
                            );
                          }}
                          className="text-[11px] font-bold text-[var(--kon)] hover:underline"
                        >
                          Buka pembaca →
                        </button>
                      </div>
                    )}

                    <div className="rounded-xl bg-[var(--tsuki)] p-3 border border-[var(--garis)]">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-[var(--tinta)]">
                          Status Kamus Yomitan
                        </span>
                        <span className="text-[10px] font-bold text-[var(--ok)]">
                          {activeDictCount} aktif
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--tinta-2)] mb-1.5">
                        {activeDictCount > 0
                          ? "Kamus siap digunakan untuk klik kata di novel & Sentence Mining."
                          : "Belum ada kamus Yomitan aktif. Impor ZIP kamus untuk mulai mencari arti kata."}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate("/settings");
                        }}
                        className="text-[11px] font-bold text-[var(--ai)] hover:underline"
                      >
                        Kelola kamus →
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <Link
              to="/profile"
              className="topbar-profile-link"
              aria-label={`Profil ${user.name}`}
              style={{ textDecoration: "none" }}
            >
              <div className="profile">
                <div className="avatar">{user.name.charAt(0)}</div>
                <div>
                  <strong>{user.name}</strong>
                  <small>{user.level}</small>
                </div>
              </div>
            </Link>
          </div>
        </header>

        <OfflineBanner />

        <div className="content">
          <AnimatePresence mode="wait" initial={false}>
            <PageTransition
              key={`${location.pathname}:${adoptedDataRefreshKey}`}
              routeKey={location.pathname}
            >
              <FrozenOutlet />
            </PageTransition>
          </AnimatePresence>
        </div>
      </main>

      <MobileTabBar
        tabs={mobilePrimaryTabs}
        activeLabel={activeLabel}
        drawerOpen={mobileDrawerOpen}
        drawerRouteActive={drawerRouteActive}
        totalDue={totalDue}
        getNavBadge={getNavBadge}
        onToggleDrawer={() => setMobileDrawerOpen((v) => !v)}
      />

      <MobileDrawer
        open={mobileDrawerOpen}
        items={mobileDrawerItems}
        activeLabel={activeLabel}
        userName={user.name}
        userLevel={user.level}
        activeDictCount={activeDictCount}
        getNavBadge={getNavBadge}
        onClose={() => setMobileDrawerOpen(false)}
        onOpenDictManager={() => setDictModalOpen(true)}
      />

      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </Suspense>
      )}
      {dictModalOpen && (
        <Suspense fallback={null}>
          <DictionaryManagerModal
            open={dictModalOpen}
            onClose={() => setDictModalOpen(false)}
            onDictionariesChanged={setDictionaries}
          />
        </Suspense>
      )}
      <ConsentUpdateModal
        open={Boolean(authUser && consentRequired)}
        onAccept={(patch) =>
          updateAuthProfile({
            display_name: authProfile?.display_name || user.name || "Pelajar GoRaku",
            jlpt_level: authProfile?.jlpt_level || user.level || "N4",
            ...patch,
          })
        }
        onSignOut={handleLogout}
      />
      {authUser && !consentRequired && legacyPromptSummary && (
        <LegacyAdoptionModal
          open={Boolean(legacyPromptSummary)}
          userId={authUser.id}
          userEmail={authUser.email ?? ""}
          summary={legacyPromptSummary}
          onClose={() => setLegacyPromptSummary(null)}
          onAdopted={() => {
            setLegacyPromptSummary(null);
            setAdoptedDataRefreshKey((n) => n + 1);
            void listDictionaries().then(setDictionaries).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
