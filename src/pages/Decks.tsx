import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Icon, Button, PageHead, Tabs, DyeTile, DyeProgress, Hanko } from "../ui";
import { useAppStore, type DeckItem } from "../store/useAppStore";
import { useReviewStore } from "../store/useReviewStore";
import { deckUpdatedLabel, liveDeckStats, type LiveDeckStats } from "../lib/deckStats";
import { aggregateParentStats, getSortedDisplaySubdecks } from "../lib/deckSubdecks";
import { deckTileGlyph, dyeStep } from "../lib/dye";
import SubdeckDrawerPanel from "../components/SubdeckDrawerPanel";
import { ensureSeeded } from "../lib/deckCards";
import {
  consumePendingIncomingImportFile,
  subscribeIncomingImportFile,
} from "../lib/incomingImport";
import { platform } from "../platform";

const ImportDeckModal = lazy(() => import("../components/ImportDeckModal"));
const DeckFormModal = lazy(() => import("../components/DeckFormModal"));

const kinds = ["Semua", "Core", "Anime", "Novel", "Manga", "YouTube", "Dari Anki"] as const;
const statusFilters = ["Semua", "Perlu diulas", "Selesai hari ini"] as const;
const sorts = ["Jatuh tempo", "Progres", "Ukuran", "Terbaru"] as const;

export default function DecksPage({ notify }: { onCreate?: () => void; notify: (m: string) => void }) {
  const navigate = useNavigate();
  const decks = useAppStore((s) => s.decks);
  const settings = useAppStore((s) => s.settings);
  const deckLimits = useAppStore((s) => s.deckLimits);
  const srsCards = useReviewStore((s) => s.srsCards);
  const newIntroduced = useReviewStore((s) => s.newIntroduced);

  const [kind, setKind] = useState<(typeof kinds)[number]>("Semua");
  const [statusFilter, setStatusFilter] = useState<(typeof statusFilters)[number]>("Semua");
  const [sort, setSort] = useState<(typeof sorts)[number]>("Jatuh tempo");
  const [q, setQ] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pageDrag, setPageDrag] = useState(false);
  const [expandedParents, setExpandedParents] = useState<Set<string>>(() => new Set());
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const dragDepth = useRef(0);
  const overflowWrapRef = useRef<HTMLDivElement>(null);
  const overflowBtnRef = useRef<HTMLButtonElement>(null);
  const overflowMenuRef = useRef<HTMLDivElement>(null);
  const pendingMenuFocusRef = useRef<"first" | "last" | null>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const filterCloseRef = useRef<HTMLButtonElement>(null);
  const sheetWasOpenRef = useRef(false);

  // Close mobile menus automatically when viewport expands to desktop
  useEffect(() => {
    const mq = platform.lifecycle.matchMedia("(min-width: 721px)");
    return mq.subscribe((matches) => {
      if (matches) {
        setOverflowOpen(false);
        setFilterSheetOpen(false);
      }
    });
  }, []);

  // Overflow menu keyboard & outside-click handling
  useEffect(() => {
    if (!overflowOpen) return;
    if (pendingMenuFocusRef.current && overflowMenuRef.current) {
      const items = overflowMenuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      if (items.length > 0) {
        const idx = pendingMenuFocusRef.current === "last" ? items.length - 1 : 0;
        items[idx]?.focus();
      }
      pendingMenuFocusRef.current = null;
    }
    const onPointerDown = (e: PointerEvent) => {
      if (!overflowWrapRef.current?.contains(e.target as Node)) {
        setOverflowOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOverflowOpen(false);
        overflowBtnRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [overflowOpen]);

  // Filter bottom sheet Escape & focus management
  useEffect(() => {
    if (filterSheetOpen) {
      sheetWasOpenRef.current = true;
      filterCloseRef.current?.focus();
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          setFilterSheetOpen(false);
          return;
        }
        if (e.key === "Tab") {
          const sheet = document.getElementById("dk-filter-sheet");
          if (!sheet) return;
          const focusables = Array.from(
            sheet.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          );
          if (focusables.length === 0) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };
      document.addEventListener("keydown", onKeyDown);
      return () => document.removeEventListener("keydown", onKeyDown);
    } else if (sheetWasOpenRef.current) {
      sheetWasOpenRef.current = false;
      filterBtnRef.current?.focus();
    }
  }, [filterSheetOpen]);

  // Ensure starter decks are seeded in IndexedDB on first load
  useEffect(() => {
    void ensureSeeded();
  }, []);

  const subdecksByParent = useMemo(() => {
    const map = new Map<string, DeckItem[]>();
    for (const d of decks) {
      if (d.parentId) {
        const arr = map.get(d.parentId) ?? [];
        arr.push(d);
        map.set(d.parentId, arr);
      }
    }
    return map;
  }, [decks]);

  const stats = useMemo(() => {
    const m = new Map<string, LiveDeckStats>();
    for (const d of decks) {
      const children = subdecksByParent.get(d.id) ?? [];
      if (children.length > 0) {
        m.set(
          d.id,
          aggregateParentStats(d, children, srsCards, newIntroduced, settings, decks, Date.now(), deckLimits),
        );
      } else {
        m.set(d.id, liveDeckStats(d, srsCards[d.id], newIntroduced[d.id], settings, Date.now(), deckLimits));
      }
    }
    return m;
  }, [decks, subdecksByParent, srsCards, newIntroduced, settings, deckLimits]);
  const st = (d: DeckItem) => stats.get(d.id)!;

  // Root decks are top-level decks (no parentId)
  const rootDecks = useMemo(() => decks.filter((d) => !d.parentId), [decks]);

  // Leaf sub-decks sorted in JLPT order per root deck — matches Beranda rules
  const displaySubdecksByRoot = useMemo(() => {
    const map = new Map<string, DeckItem[]>();
    for (const d of rootDecks) {
      map.set(d.id, getSortedDisplaySubdecks(d.id, decks));
    }
    return map;
  }, [rootDecks, decks]);

  const allParentIds = useMemo(() => {
    return rootDecks
      .filter((d) => (displaySubdecksByRoot.get(d.id)?.length ?? 0) > 0)
      .map((d) => d.id);
  }, [rootDecks, displaySubdecksByRoot]);

  const allExpanded = allParentIds.length > 0 && allParentIds.every((id) => expandedParents.has(id));

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedParents(new Set());
    } else {
      setExpandedParents(new Set(allParentIds));
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedParents((prev) => (prev.has(id) ? new Set() : new Set([id])));
  };

  const list = useMemo(() => {
    const s = q.toLowerCase();
    const f = rootDecks.filter((d) => {
      const children = subdecksByParent.get(d.id) ?? [];
      const subdecks = displaySubdecksByRoot.get(d.id) ?? [];
      const descendants = [...children, ...subdecks];
      const matchKind =
        kind === "Semua" ||
        (kind === "Dari Anki"
          ? d.source === "apkg" || descendants.some((c) => c.source === "apkg")
          : d.kind === kind || descendants.some((c) => c.kind === kind));

      const matchSearch =
        d.title.toLowerCase().includes(s) ||
        d.level.toLowerCase().includes(s) ||
        descendants.some(
          (c) =>
            c.title.toLowerCase().includes(s) ||
            (c.subdeckName ?? "").toLowerCase().includes(s) ||
            c.level.toLowerCase().includes(s),
        );

      if (!matchKind || !matchSearch) return false;
      const due = st(d).due;
      if (statusFilter === "Perlu diulas") return due > 0;
      if (statusFilter === "Selesai hari ini") return due === 0 && d.total > 0;
      return true;
    });

    return [...f].sort((a, b) => {
      if (sort === "Jatuh tempo") return st(b).due - st(a).due;
      if (sort === "Progres") return st(b).progress - st(a).progress;
      if (sort === "Ukuran") return b.total - a.total;
      const ts = (d: DeckItem) => d.updatedAt ?? d.meta?.importedAt ?? (Number(d.id) || 0);
      return ts(b) - ts(a);
    });
  }, [rootDecks, subdecksByParent, displaySubdecksByRoot, kind, statusFilter, sort, q, stats]);

  // If search query is active, auto-expand root decks whose sub-decks matched
  useEffect(() => {
    if (!q.trim()) return;
    const s = q.toLowerCase();
    const toExpand = new Set<string>();
    for (const root of rootDecks) {
      const subdecks = displaySubdecksByRoot.get(root.id) ?? [];
      if (
        subdecks.some(
          (c) =>
            c.title.toLowerCase().includes(s) ||
            (c.subdeckName ?? "").toLowerCase().includes(s) ||
            c.level.toLowerCase().includes(s),
        )
      ) {
        toExpand.add(root.id);
      }
    }
    if (toExpand.size > 0) {
      setExpandedParents((prev) => new Set([...prev, ...toExpand]));
    }
  }, [q, rootDecks, displaySubdecksByRoot]);

  const totalCards = rootDecks.reduce((s, d) => s + d.total, 0);
  const totalDue = rootDecks.reduce((s, d) => s + st(d).due, 0);
  const totalCompleted = rootDecks.filter((d) => d.total > 0 && st(d).due === 0).length;
  const importedCount = rootDecks.filter(
    (d) =>
      d.source === "apkg" ||
      (displaySubdecksByRoot.get(d.id)?.some((c) => c.source === "apkg") ?? false),
  ).length;
  const firstDueDeck = useMemo(
    () => rootDecks.find((d) => st(d).due > 0) ?? rootDecks[0],
    [rootDecks, stats],
  );

  const openImport = (file: File | null = null) => {
    setImportFile(file);
    setImportOpen(true);
  };

  // Pick up `.apkg`/`.zip` files delivered via Android "Open with / Share to GoRaku"
  useEffect(() => {
    const initial = consumePendingIncomingImportFile();
    if (initial) {
      openImport(initial);
    }
    return subscribeIncomingImportFile((incoming) => {
      const consumed = consumePendingIncomingImportFile() ?? incoming;
      openImport(consumed);
    });
  }, []);

  // Page-wide drag & drop: dropping an .apkg anywhere opens the wizard with that file.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e) || importOpen) return;
      dragDepth.current++;
      setPageDrag(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setPageDrag(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e) && !importOpen) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || importOpen) return;
      e.preventDefault();
      dragDepth.current = 0;
      setPageDrag(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) openImport(file);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [importOpen]);

  const handleCreated = (id: string, title: string) => {
    setCreateOpen(false);
    notify(`Deck "${title}" berhasil dibuat`);
    navigate(`/deck/${id}?add=1`);
  };

  // Combined select value for sort + statusFilter
  const combinedSelectValue =
    statusFilter === "Semua" ? `sort:${sort}` : `status:${statusFilter}`;

  const handleCombinedSelectChange = (val: string) => {
    if (val.startsWith("sort:")) {
      const nextSort = val.replace("sort:", "") as (typeof sorts)[number];
      setSort(nextSort);
      setStatusFilter("Semua");
    } else if (val.startsWith("status:")) {
      const nextStatus = val.replace("status:", "") as (typeof statusFilters)[number];
      setStatusFilter(nextStatus);
    } else if ((sorts as readonly string[]).includes(val)) {
      setSort(val as (typeof sorts)[number]);
    }
  };

  const renderDeckRow = (deck: DeckItem): ReactNode => {
    const s = st(deck);
    const imported = deck.source === "apkg";
    const sortedSubdecks = displaySubdecksByRoot.get(deck.id) ?? [];
    const hasSubdecks = sortedSubdecks.length > 0;
    const isExpanded = expandedParents.has(deck.id);

    return (
      <FragmentRow key={deck.id}>
        <tr className={`dk-deck-row${hasSubdecks && isExpanded ? " is-expanded" : ""}`}>
          {/* 1. Deck (tile flush-left, matching Beranda alignment) */}
          <td className="dk-col-deck">
            <button
              type="button"
              className="dk-deck-title-btn flex items-center gap-3 text-left bg-transparent border-0 p-0 min-w-0 max-w-full cursor-pointer hover:text-[var(--ai)]"
              aria-expanded={hasSubdecks ? isExpanded : undefined}
              title={
                hasSubdecks
                  ? isExpanded
                    ? "Tekan untuk menutup sub-deck"
                    : "Tekan untuk melihat sub-deck"
                  : `Buka ${deck.title}`
              }
              onClick={() => {
                if (hasSubdecks) {
                  toggleExpand(deck.id);
                } else {
                  navigate(s.due > 0 ? `/deck/${deck.id}/review` : `/deck/${deck.id}`);
                }
              }}
            >
              <DyeTile
                step={dyeStep(s.progress)}
                glyph={deckTileGlyph(deck.kanji, deck.title)}
                fallbackTitle={deck.title}
                size={38}
              />
              <span className="min-w-0 flex-1">
                <strong className="dk-deck-title-text block font-serif text-sm text-[var(--tinta)]">
                  {deck.title}
                </strong>
                <small className="dk-deck-sub-text block text-[length:var(--fs-12)] text-[var(--teks-redup)]">
                  {deck.total.toLocaleString("id-ID")} kartu · {deckUpdatedLabel(deck)}
                </small>
              </span>
            </button>
          </td>

          {/* 2. Level */}
          <td className="dk-col-level">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-semibold text-[var(--tinta-2)]">{deck.level}</span>
              {imported && <em className="dk-badge-inline">ANKI</em>}
            </div>
          </td>

          {/* 3. Hari ini (新 / 習 / 復 dalam nila) */}
          <td className="dk-col-today">
            <div className="inline-flex items-center gap-3 font-mono text-xs whitespace-nowrap">
              <span
                className={s.newToday > 0 ? "text-[var(--kon)] font-bold" : "text-[var(--teks-redup)]"}
                aria-label={`${s.newToday} kartu baru`}
                title={`${s.newToday} kartu baru`}
              >
                新 {s.newToday}
              </span>
              <span
                className={s.learning > 0 ? "text-[var(--kon)] font-bold" : "text-[var(--teks-redup)]"}
                aria-label={`${s.learning} sedang dipelajari`}
                title={`${s.learning} sedang dipelajari`}
              >
                習 {s.learning}
              </span>
              <span
                className={s.reviewDue > 0 ? "text-[var(--kon)] font-bold" : "text-[var(--teks-redup)]"}
                aria-label={`${s.reviewDue} ulasan`}
                title={`${s.reviewDue} ulasan`}
              >
                復 {s.reviewDue}
              </span>
            </div>
          </td>

          {/* 4. Penguasaan */}
          <td className="dk-col-mastery" style={{ minWidth: "150px" }}>
            {s.progress >= 100 ? (
              <Hanko char="済" size={40} label={`Penguasaan ${deck.title} 100%, tuntas`} />
            ) : (
              <DyeProgress percent={s.progress} label={`Penguasaan ${deck.title}`} />
            )}
          </td>

          {/* 5. Aksi (Sub-deck toggle on the right, matching Beranda) */}
          <td className="dk-col-actions">
            <div className="dk-list-actions flex items-center justify-end gap-1.5">
              {hasSubdecks ? (
                <Button
                  className="outline-button dk-list-btn dk-list-primary-btn"
                  ariaExpanded={isExpanded}
                  onClick={() => toggleExpand(deck.id)}
                  title={
                    isExpanded
                      ? `Tutup sub-deck ${deck.title}`
                      : `Lihat ${sortedSubdecks.length} sub-deck ${deck.title}`
                  }
                >
                  {isExpanded ? "Tutup" : `Sub-deck (${sortedSubdecks.length})`}
                  <Icon name={isExpanded ? "chevron-up" : "chevron-down"} size={14} />
                </Button>
              ) : (
                <Button
                  className={`${s.due > 0 ? "btn-kon" : "outline-button"} dk-list-btn dk-list-primary-btn`}
                  onClick={() => navigate(s.due > 0 ? `/deck/${deck.id}/review` : `/deck/${deck.id}`)}
                  title={`Belajar ${deck.title} (${s.due > 0 ? `${s.due} tugas` : "sudah selesai"})`}
                >
                  {s.due > 0 ? "Belajar" : "Buka"}
                </Button>
              )}
              <div className="dk-list-secondary-icons flex items-center gap-1.5">
                <button
                  type="button"
                  className="dk-action-icon"
                  aria-label={`Kelola kartu ${deck.title}`}
                  title="Kelola Kartu"
                  onClick={() => navigate(`/deck/${deck.id}?tab=kartu`)}
                >
                  <Icon name="cards" size={15} />
                </button>
                <button
                  type="button"
                  className="dk-action-icon"
                  aria-label={`Pengaturan ${deck.title}`}
                  title="Pengaturan"
                  onClick={() => navigate(`/deck/${deck.id}?tab=pengaturan`)}
                >
                  <Icon name="settings" size={15} />
                </button>
              </div>
            </div>
          </td>
        </tr>

        {hasSubdecks && isExpanded && (
          <tr className="dk-subdeck-drawer-row">
            <td colSpan={5} className="dk-subdeck-drawer-cell">
              <SubdeckDrawerPanel
                subdecks={sortedSubdecks}
                getStats={st}
                onOpenDeck={(id) => navigate(`/deck/${id}`)}
                onStudyDeck={(id, due) => navigate(due > 0 ? `/deck/${id}/review` : `/deck/${id}`)}
              />
            </td>
          </tr>
        )}
      </FragmentRow>
    );
  };

  const handleOverflowTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      pendingMenuFocusRef.current = "first";
      setOverflowOpen(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      pendingMenuFocusRef.current = "last";
      setOverflowOpen(true);
    }
  };

  const handleOverflowMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      overflowMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const cur = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(cur + 1 + items.length) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(cur - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const mobileFilterCount =
    (sort !== "Jatuh tempo" ? 1 : 0) +
    (statusFilter !== "Semua" ? 1 : 0) +
    (viewMode !== "list" ? 1 : 0);

  const summarySentence = `${decks.length} deck aktif · ${totalCards.toLocaleString("id-ID")} total kartu · ${totalDue.toLocaleString("id-ID")} jatuh tempo hari ini · ${totalCompleted} deck tuntas (${importedCount} Anki).`;

  return (
    <>
      <div className="dk-head-v2">
        <PageHead
          eyebrow="KOLEKSI PRIBADI"
          title="Deck"
          accent="Saya"
          copy={summarySentence}
        >
          <div className="dk-head-actions flex items-center gap-2 flex-wrap">
            {totalDue > 0 && firstDueDeck && (
              <Button
                className="pg-primary"
                onClick={() => navigate(`/deck/${firstDueDeck.id}/review`)}
              >
                Belajar {totalDue} kartu
              </Button>
            )}
            <div className="dk-head-desktop-btns flex items-center gap-2 flex-wrap">
              <Button className="outline-button dk-import-btn" onClick={() => openImport()}>
                <Icon name="upload" size={16} /> Impor .apkg
              </Button>
              <Button className="outline-button" onClick={() => setCreateOpen(true)}>
                <Icon name="plus" size={17} /> Buat deck baru
              </Button>
            </div>
            <div ref={overflowWrapRef} className="dk-mobile-overflow-wrap">
              <button
                ref={overflowBtnRef}
                type="button"
                className="dk-mobile-overflow-btn"
                aria-haspopup="menu"
                aria-expanded={overflowOpen}
                aria-controls="dk-mobile-overflow-menu"
                aria-label="Menu aksi deck"
                onClick={() => {
                  pendingMenuFocusRef.current = null;
                  setOverflowOpen((o) => !o);
                }}
                onKeyDown={handleOverflowTriggerKeyDown}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <circle cx="12" cy="5" r="1.8" />
                  <circle cx="12" cy="12" r="1.8" />
                  <circle cx="12" cy="19" r="1.8" />
                </svg>
              </button>
              {overflowOpen && (
                <div
                  id="dk-mobile-overflow-menu"
                  ref={overflowMenuRef}
                  className="dk-mobile-overflow-menu"
                  role="menu"
                  aria-label="Menu aksi deck"
                  onKeyDown={handleOverflowMenuKeyDown}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOverflowOpen(false);
                      openImport();
                    }}
                  >
                    <Icon name="upload" size={16} /> Impor .apkg
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOverflowOpen(false);
                      setCreateOpen(true);
                    }}
                  >
                    <Icon name="plus" size={16} /> Buat deck baru
                  </button>
                </div>
              )}
            </div>
          </div>
        </PageHead>
      </div>

      {decks.length === 0 ? (
        <section className="dk-hero" aria-labelledby="dk-hero-title">
          <div className="dk-hero-copy">
            <p className="eyebrow light">IMPOR DARI ANKI</p>
            <h2 id="dk-hero-title">Bawa deck Anki-mu ke sini.</h2>
            <p>
              Core 2k/6k, Kaishi 1.5k, atau deck buatanmu sendiri — lengkap dengan audio, gambar, dan jadwal review. Semua tersimpan aman offline di perangkatmu.
            </p>
            <ul>
              <li>
                <Icon name="check" size={14} /> Format lama &amp; baru (.anki21b)
              </li>
              <li>
                <Icon name="check" size={14} /> Deteksi field otomatis &amp; offline
              </li>
              <li>
                <Icon name="check" size={14} /> Ekspor kembali kapan saja (CSV/JSON)
              </li>
            </ul>
          </div>
          <button id="dk-hero-drop" type="button" className="dk-hero-drop" onClick={() => openImport()}>
            <span className="dk-hero-ico">
              <Icon name="upload" size={24} />
            </span>
            <strong>Tarik file .apkg ke mana saja</strong>
            <small>atau klik untuk memilih file</small>
          </button>
        </section>
      ) : (
        <section className="dk-import-compact" aria-label="Impor paket Anki .apkg">
          <div className="flex items-center gap-2.5 min-w-0">
            <Icon name="upload" size={16} className="text-[var(--ai)] shrink-0" />
            <span>
              <strong>Impor dari Anki (.apkg / .colpkg):</strong> tarik berkas ke halaman ini kapan saja, atau pilih berkas lokal beserta audio &amp; jadwalnya.
            </span>
          </div>
          <button
            id="dk-hero-drop"
            type="button"
            className="outline-button"
            style={{ padding: "var(--sp-1) var(--sp-3)", fontSize: "var(--fs-12)" }}
            onClick={() => openImport()}
          >
            Pilih file .apkg
          </button>
        </section>
      )}

      {/* SATU BARIS FILTER */}
      <section className="pg-toolbar">
        <div className="dk-toolbar-filters">
          <Tabs items={kinds} value={kind} onChange={setKind} />
        </div>

        <div className="pg-toolbar-right">
          <label className="pg-search">
            <Icon name="search" size={16} />
            <input
              id="deck-search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari deck..."
            />
          </label>
          <button
            ref={filterBtnRef}
            type="button"
            className="dk-mobile-filter-btn"
            aria-haspopup="dialog"
            aria-expanded={filterSheetOpen}
            aria-controls="dk-filter-sheet"
            onClick={() => setFilterSheetOpen(true)}
          >
            <Icon name="filter" size={15} />
            <span>Filter</span>
            {mobileFilterCount > 0 && (
              <span className="dk-mobile-filter-badge" aria-label={`${mobileFilterCount} filter aktif`}>
                {mobileFilterCount}
              </span>
            )}
          </button>
          <div className="dk-desktop-toolbar-controls">
            <label className="pg-select">
              <Icon name="filter" size={15} />
              <select
                id="deck-sort"
                value={combinedSelectValue}
                onChange={(e) => handleCombinedSelectChange(e.target.value)}
                aria-label="Urutkan dan filter status"
              >
                <optgroup label="Urutkan">
                  {sorts.map((s) => (
                    <option key={`sort:${s}`} value={`sort:${s}`}>
                      Urut: {s}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Filter Status">
                  {statusFilters.map((stOpt) => (
                    <option key={`status:${stOpt}`} value={`status:${stOpt}`}>
                      Status: {stOpt}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            {viewMode === "list" && allParentIds.length > 0 && (
              <button
                type="button"
                className="dk-tree-toggle-all"
                onClick={toggleAll}
                title={allExpanded ? "Tutup semua cabang sub-deck" : "Buka semua cabang sub-deck"}
              >
                <Icon name={allExpanded ? "chevron-up" : "chevron-down"} size={14} />
                <span>{allExpanded ? "Tutup Sub-deck" : "Buka Sub-deck"}</span>
              </button>
            )}
            <div className="dk-view-toggle" role="group" aria-label="Mode tampilan">
              <button
                type="button"
                aria-pressed={viewMode === "grid"}
                className={viewMode === "grid" ? "on" : ""}
                onClick={() => setViewMode("grid")}
                aria-label="Tampilan grid"
                title="Tampilan Grid"
              >
                <Icon name="grid" size={16} />
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "list"}
                className={viewMode === "list" ? "on" : ""}
                onClick={() => setViewMode("list")}
                aria-label="Tampilan daftar"
                title="Tampilan Daftar"
              >
                <Icon name="list" size={16} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {viewMode === "grid" ? (
        <div className="deck-grid pg-deck-grid">
          {list.map((deck) => {
            const s = st(deck);
            const imported = deck.source === "apkg";
            const sortedSubdecks = displaySubdecksByRoot.get(deck.id) ?? [];
            const hasSubdecks = sortedSubdecks.length > 0;
            const isExpanded = expandedParents.has(deck.id);

            return (
              <article className={`deck-card dk-card ${isExpanded ? "is-expanded" : ""}`} key={deck.id}>
                <div className={`deck-art dye-${dyeStep(s.progress)}`}>
                  <button
                    type="button"
                    className="dk-card-cover-btn"
                    aria-expanded={hasSubdecks ? isExpanded : undefined}
                    aria-label={
                      hasSubdecks
                        ? `${isExpanded ? "Tutup" : "Buka"} sub-deck ${deck.title}`
                        : `Buka dashboard ${deck.title}`
                    }
                    onClick={() => {
                      if (hasSubdecks) {
                        toggleExpand(deck.id);
                      } else {
                        navigate(`/deck/${deck.id}`);
                      }
                    }}
                    title={
                      hasSubdecks
                        ? isExpanded
                          ? "Tutup sub-deck"
                          : "Tekan untuk melihat sub-deck"
                        : `Buka dashboard ${deck.title}`
                    }
                  >
                    <span>{deckTileGlyph(deck.kanji, deck.title)}</span>
                    <i />
                  </button>
                  {imported && <em className="dk-badge">ANKI</em>}
                  <div className="dk-card-tools">
                    <button
                      type="button"
                      aria-label={`Buka halaman ${deck.title}`}
                      title="Buka Halaman Deck"
                      onClick={() => navigate(`/deck/${deck.id}`)}
                    >
                      <Icon name="arrow" size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Kelola kartu ${deck.title}`}
                      title="Kelola &amp; Edit Kartu"
                      onClick={() => navigate(`/deck/${deck.id}?tab=kartu`)}
                    >
                      <Icon name="cards" size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Pengaturan ${deck.title}`}
                      title="Pengaturan Deck"
                      onClick={() => navigate(`/deck/${deck.id}?tab=pengaturan`)}
                    >
                      <Icon name="settings" size={15} />
                    </button>
                  </div>
                </div>
                <div className="deck-body">
                  <div className="dk-card-top-meta">
                    <span className="deck-level">{deck.level}</span>
                  </div>
                  <h3 title={deck.title}>
                    <button
                      type="button"
                      className="text-left bg-transparent border-0 p-0 cursor-pointer hover:text-[var(--ai)] transition-colors"
                      aria-expanded={hasSubdecks ? isExpanded : undefined}
                      onClick={() => {
                        if (hasSubdecks) {
                          toggleExpand(deck.id);
                        } else {
                          navigate(`/deck/${deck.id}`);
                        }
                      }}
                    >
                      {deck.title}
                    </button>
                  </h3>
                  <div className="deck-meta font-mono text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={s.newToday > 0 ? "text-[var(--kon)] font-bold" : "text-[var(--teks-redup)]"}
                        aria-label={`${s.newToday} kartu baru`}
                      >
                        新 {s.newToday}
                      </span>
                      <span
                        className={s.learning > 0 ? "text-[var(--kon)] font-bold" : "text-[var(--teks-redup)]"}
                        aria-label={`${s.learning} sedang dipelajari`}
                      >
                        習 {s.learning}
                      </span>
                      <span
                        className={s.reviewDue > 0 ? "text-[var(--kon)] font-bold" : "text-[var(--teks-redup)]"}
                        aria-label={`${s.reviewDue} ulasan`}
                      >
                        復 {s.reviewDue}
                      </span>
                    </div>
                    <span className="font-sans text-[var(--teks-redup)]">
                      {deck.total.toLocaleString("id-ID")} kartu
                    </span>
                  </div>
                  <div className="my-2">
                    {s.progress >= 100 ? (
                      <Hanko char="済" size={36} label={`Penguasaan ${deck.title} 100%, tuntas`} />
                    ) : (
                      <DyeProgress percent={s.progress} label={`Penguasaan ${deck.title}`} />
                    )}
                  </div>

                  <div className="pg-deck-foot">
                    {hasSubdecks ? (
                      <Button
                        className="outline-button"
                        ariaExpanded={isExpanded}
                        onClick={() => toggleExpand(deck.id)}
                      >
                        {isExpanded ? "Tutup" : `Sub-deck (${sortedSubdecks.length})`}
                        <Icon name={isExpanded ? "chevron-up" : "chevron-down"} size={14} />
                      </Button>
                    ) : (
                      <Button
                        className={`deck-open ${s.due > 0 ? "deck-open-ready" : ""}`}
                        onClick={() => navigate(s.due > 0 ? `/deck/${deck.id}/review` : `/deck/${deck.id}`)}
                      >
                        {s.due > 0 ? "Belajar sekarang" : "Buka deck"}
                      </Button>
                    )}
                    <small>
                      {s.progress}% • {deckUpdatedLabel(deck)}
                    </small>
                  </div>

                  {hasSubdecks && isExpanded && (
                    <SubdeckDrawerPanel
                      compact
                      subdecks={sortedSubdecks}
                      getStats={st}
                      onOpenDeck={(id) => navigate(`/deck/${id}`)}
                      onStudyDeck={(id, due) => navigate(due > 0 ? `/deck/${id}/review` : `/deck/${id}`)}
                    />
                  )}
                </div>
              </article>
            );
          })}
          <button id="dk-new-import" type="button" className="pg-newdeck dk-newimport" onClick={() => openImport()}>
            <span>
              <Icon name="upload" size={22} />
            </span>
            <strong>Impor dari Anki</strong>
            <small>File .apkg dengan audio &amp; gambar</small>
          </button>
          <button id="dk-new-deck" type="button" className="pg-newdeck" onClick={() => setCreateOpen(true)}>
            <span>
              <Icon name="plus" size={22} />
            </span>
            <strong>Deck baru</strong>
            <small>Buat manual atau dari hasil mining</small>
          </button>
        </div>
      ) : (
        <div className="dk-table-wrap">
          <table className="dk-semantic-table">
            <thead>
              <tr>
                <th scope="col">Deck</th>
                <th scope="col">Level</th>
                <th scope="col">Hari ini</th>
                <th scope="col">Penguasaan</th>
                <th scope="col" className="text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>{list.map((deck) => renderDeckRow(deck))}</tbody>
          </table>
        </div>
      )}

      {list.length === 0 && (
        <p className="pg-empty">
          {q ? `Tidak ada deck yang cocok dengan "${q}".` : "Belum ada deck di kategori/filter ini."}
        </p>
      )}

      {pageDrag && (
        <div className="dk-drag-overlay" aria-hidden="true">
          <div>
            <Icon name="upload" size={34} />
            <strong>Lepaskan untuk mengimpor deck</strong>
            <small>.apkg / .colpkg</small>
          </div>
        </div>
      )}

      {importOpen && (
        <Suspense fallback={null}>
          <ImportDeckModal
            initialFile={importFile}
            onClose={() => {
              setImportOpen(false);
              setImportFile(null);
            }}
            onImported={(_id, title) => notify(`Deck "${title}" berhasil diimpor`)}
            onStudy={(id) => {
              setImportOpen(false);
              navigate(`/deck/${id}/review`);
            }}
          />
        </Suspense>
      )}

      {filterSheetOpen && (
        <div
          className="dk-sheet-backdrop"
          onClick={() => setFilterSheetOpen(false)}
        >
          <div
            id="dk-filter-sheet"
            className="dk-filter-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dk-filter-sheet-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dk-filter-sheet-head">
              <h2 id="dk-filter-sheet-title">Urutkan &amp; Filter Deck</h2>
              <button
                ref={filterCloseRef}
                type="button"
                className="dk-sheet-close"
                aria-label="Tutup filter"
                onClick={() => setFilterSheetOpen(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            <div className="dk-filter-sheet-group">
              <p className="dk-filter-sheet-label">Urutkan</p>
              <div className="dk-filter-sheet-chips" role="group" aria-label="Urutkan deck">
                {sorts.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={sort === s}
                    className={`dk-sheet-chip${sort === s ? " is-active" : ""}`}
                    onClick={() => setSort(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="dk-filter-sheet-group">
              <p className="dk-filter-sheet-label">Status</p>
              <div className="dk-filter-sheet-chips" role="group" aria-label="Filter status deck">
                {statusFilters.map((stOpt) => (
                  <button
                    key={stOpt}
                    type="button"
                    aria-pressed={statusFilter === stOpt}
                    className={`dk-sheet-chip${statusFilter === stOpt ? " is-active" : ""}`}
                    onClick={() => setStatusFilter(stOpt)}
                  >
                    {stOpt}
                  </button>
                ))}
              </div>
            </div>

            <div className="dk-filter-sheet-group">
              <p className="dk-filter-sheet-label">Mode Tampilan</p>
              <div className="dk-filter-sheet-chips" role="group" aria-label="Mode tampilan">
                <button
                  type="button"
                  aria-pressed={viewMode === "list"}
                  className={`dk-sheet-chip${viewMode === "list" ? " is-active" : ""}`}
                  onClick={() => setViewMode("list")}
                >
                  <Icon name="list" size={15} /> Daftar
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === "grid"}
                  className={`dk-sheet-chip${viewMode === "grid" ? " is-active" : ""}`}
                  onClick={() => setViewMode("grid")}
                >
                  <Icon name="grid" size={15} /> Grid
                </button>
              </div>
            </div>

            {viewMode === "list" && allParentIds.length > 0 && (
              <div className="dk-filter-sheet-group">
                <p className="dk-filter-sheet-label">Cabang Sub-deck</p>
                <button
                  type="button"
                  className="dk-sheet-chip dk-sheet-chip-wide"
                  aria-pressed={allExpanded}
                  onClick={toggleAll}
                >
                  <Icon name={allExpanded ? "chevron-up" : "chevron-down"} size={15} />
                  <span>{allExpanded ? "Tutup semua cabang sub-deck" : "Buka semua cabang sub-deck"}</span>
                </button>
              </div>
            )}

            <div className="dk-filter-sheet-foot">
              <button
                type="button"
                className="btn-kon w-full justify-center"
                onClick={() => setFilterSheetOpen(false)}
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {createOpen && (
        <Suspense fallback={null}>
          <DeckFormModal
            onClose={() => setCreateOpen(false)}
            onCreated={handleCreated}
            onImport={() => {
              setCreateOpen(false);
              openImport();
            }}
          />
        </Suspense>
      )}
    </>
  );
}

function FragmentRow({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
