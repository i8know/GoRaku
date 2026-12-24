import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Icon, Button, Tabs, DyeTile, DyeProgress } from "../ui";
import { deckTileGlyph, dyeStep } from "../lib/dye";
import { platform } from "../platform";
import { useAppStore } from "../store/useAppStore";
import { reviewedToday, useReviewStore } from "../store/useReviewStore";
import {
  cardState,
  deckUpdatedLabel,
  estimateMinutes,
  forecast,
  forecastLabels,
  formatBytes,
  liveDeckStats,
  relTime,
  type CardStateKey,
} from "../lib/deckStats";
import { addCards, exportDeck, loadDeckCards, removeCards, splitLevel, updateCard, type CardDraft } from "../lib/deckCards";
import { deleteDeckData, type StoredCard } from "../lib/deckDb";
import { downloadDeckMedia, ensureMediaAvailable } from "../lib/sync/mediaSync";
import { useMediaSyncStore } from "../store/useMediaSyncStore";
import { aggregateParentStats, getLeafDescendantDecks, extractLevelCode } from "../lib/deckSubdecks";
import { toPlain } from "../core/ankiText";
import { speakJapanese } from "../lib/tts";
import CardEditorModal from "../components/CardEditorModal";
import DeckIdentityFields, { type DeckIdentity } from "../components/DeckIdentityFields";
import { useOnlineStatus } from "../components/layout/useOnlineStatus";

const TABS = ["Ringkasan", "Kartu", "Pengaturan"] as const;
type Tab = (typeof TABS)[number];
const FILTERS: { key: CardStateKey | "all"; label: string }[] = [
  { key: "all", label: "Semua" },
  { key: "due", label: "Jatuh tempo" },
  { key: "new", label: "Baru" },
  { key: "learn", label: "Belajar" },
  { key: "known", label: "Dikuasai" },
];
const SORTS = ["Urutan asli", "A–Z", "Jadwal terdekat", "Tersulit"] as const;
const PAGE = 100;

type Editor = { mode: "add" } | { mode: "edit"; card: StoredCard } | null;

export default function DeckDetailPage({ notify }: { notify: (m: string) => void }) {
  const { deckId = "" } = useParams<{ deckId: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const allDecks = useAppStore((s) => s.decks);
  const deck = allDecks.find((d) => d.id === deckId);
  const childSubdecks = useMemo(() => allDecks.filter((d) => d.parentId === deckId), [allDecks, deckId]);
  const allDescendants = useMemo(() => {
    const res: typeof allDecks = [];
    const walk = (parentId: string) => {
      const children = allDecks.filter((d) => d.parentId === parentId);
      for (const child of children) {
        res.push(child);
        walk(child.id);
      }
    };
    walk(deckId);
    return res;
  }, [allDecks, deckId]);
  const parentDeck = useMemo(
    () => (deck?.parentId ? allDecks.find((d) => d.id === deck.parentId) : undefined),
    [allDecks, deck?.parentId],
  );

  const [subdeckViewMode, setSubdeckViewMode] = useState<"direct" | "all-levels">("direct");
  const isOnline = useOnlineStatus();

  const ancestorChain = useMemo(() => {
    const chain: typeof allDecks = [];
    let cur = deck?.parentId ? allDecks.find((d) => d.id === deck.parentId) : undefined;
    while (cur) {
      chain.unshift(cur);
      const pid: string | undefined = cur.parentId;
      cur = pid ? allDecks.find((d) => d.id === pid) : undefined;
    }
    return chain;
  }, [allDecks, deck?.parentId]);

  const leafDescendants = useMemo(() => {
    return getLeafDescendantDecks(deckId, allDecks);
  }, [allDecks, deckId]);

  const settings = useAppStore((s) => s.settings);
  const deckLimits = useAppStore((s) => s.deckLimits);
  const updateDeck = useAppStore((s) => s.updateDeck);
  const removeDeck = useAppStore((s) => s.removeDeck);
  const allSrsCards = useReviewStore((s) => s.srsCards);
  const allIntros = useReviewStore((s) => s.newIntroduced);
  const srsDeck = allSrsCards[deckId];
  const intro = allIntros[deckId];
  const activity = useReviewStore((s) => s.activity[deckId]);
  const forgetCards = useReviewStore((s) => s.forgetCards);
  const resetSrs = useReviewStore((s) => s.removeDeck);

  const initialTab = TABS.find((t) => t.toLowerCase() === params.get("tab")) ?? "Ringkasan";
  const [tab, setTabState] = useState<Tab>(initialTab);
  const [cards, setCards] = useState<StoredCard[] | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<CardStateKey | "all">("all");
  const [subdeckFilter, setSubdeckFilter] = useState<string>("all");
  const [sort, setSort] = useState<(typeof SORTS)[number]>("Urutan asli");
  const [page, setPage] = useState(0);
  const [downloadingDeckMedia, setDownloadingDeckMedia] = useState<{ done: number; total: number } | null>(null);
  const deckMediaAbortRef = useRef<AbortController | null>(null);
  const mediaSyncEnabled = useMediaSyncStore((s) => s.enabled);
  const plainCacheRef = useRef<Map<string, string>>(new Map());
  const activeAudioRef = useRef<{ audio: HTMLAudioElement; url?: string } | null>(null);

  const getPlainMeaning = useCallback((c: StoredCard): string => {
    const cached = plainCacheRef.current.get(c.id);
    if (cached !== undefined) return cached;
    const computed = toPlain(c.meaning);
    plainCacheRef.current.set(c.id, computed);
    return computed;
  }, []);

  const stopRowAudio = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.audio.pause();
      if (activeAudioRef.current.url) platform.files.revokeBlobUrl(activeAudioRef.current.url);
      activeAudioRef.current = null;
    }
  }, []);

  useEffect(() => stopRowAudio, [stopRowAudio]);

  const playCardAudio = useCallback(
    async (c: StoredCard) => {
      stopRowAudio();
      if (!c.audio) return;
      const res = await ensureMediaAvailable(c.deckId || deckId, c.audio).catch(
        () => ({ status: "failed" as const, blob: undefined }),
      );
      if (res.status !== "ready" || !res.blob) {
        const spoken = speakJapanese(c.reading || c.word);
        const reason =
          res.status === "offline"
            ? "Offline · audio asli belum tersedia lokal"
            : res.status === "failed"
              ? "Gagal mengunduh audio asli"
              : res.status === "over_quota"
                ? "Audio tidak diunggah karena kuota penuh"
                : "Audio asli hanya tersimpan di perangkat sumber";
        notify(spoken ? `${reason} · memutar suara sistem` : reason);
        return;
      }
      const url = platform.files.createBlobUrl(res.blob);
      const audio = new Audio(url);
      activeAudioRef.current = { audio, url };
      const cleanup = () => {
        platform.files.revokeBlobUrl(url);
        if (activeAudioRef.current?.url === url) activeAudioRef.current = null;
      };
      audio.addEventListener("ended", cleanup, { once: true });
      audio.addEventListener("error", cleanup, { once: true });
      void audio.play().catch(cleanup);
    },
    [deckId, notify, stopRowAudio],
  );

  const handleDownloadDeckMedia = useCallback(async () => {
    if (!deckId) return;
    if (downloadingDeckMedia) {
      deckMediaAbortRef.current?.abort();
      return;
    }
    const ctrl = new AbortController();
    deckMediaAbortRef.current = ctrl;
    setDownloadingDeckMedia({ done: 0, total: 1 });
    try {
      const summary = await downloadDeckMedia(deckId, {
        signal: ctrl.signal,
        onProgress: (done, total) => setDownloadingDeckMedia({ done, total }),
      });
      if (summary.aborted) {
        notify(`Unduhan media dibatalkan (${summary.downloaded} berkas tersimpan)`);
      } else if (summary.total === 0) {
        notify("Deck ini tidak memiliki berkas media");
      } else if (summary.downloaded === 0 && summary.failed === 0 && summary.missingRemote === 0) {
        notify("Semua media deck ini sudah tersedia offline di perangkat ini");
      } else {
        const parts = [`${summary.downloaded} media diunduh`];
        if (summary.bytes > 0) parts.push(formatBytes(summary.bytes));
        if (summary.failed > 0) parts.push(`${summary.failed} gagal`);
        if (summary.missingRemote > 0) parts.push(`${summary.missingRemote} hanya di perangkat sumber`);
        notify(parts.join(" · "));
      }
    } finally {
      deckMediaAbortRef.current = null;
      setDownloadingDeckMedia(null);
    }
  }, [deckId, downloadingDeckMedia, notify]);

  const setTab = (t: Tab) => {
    setTabState(t);
    const next = new URLSearchParams(params);
    if (t === "Ringkasan") next.delete("tab");
    else next.set("tab", t.toLowerCase());
    setParams(next, { replace: true });
  };

  const reload = useCallback(() => {
    loadDeckCards(deckId)
      .then(setCards)
      .catch(() => setCards([]));
  }, [deckId]);

  useEffect(() => {
    setCards(null);
    reload();
  }, [reload]);

  // `?add=1` opens the card editor straight away (used after creating a deck).
  useEffect(() => {
    if (params.get("add") === "1") {
      setEditor({ mode: "add" });
      setTabState("Kartu");
      const next = new URLSearchParams(params);
      next.delete("add");
      next.set("tab", "kartu");
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const stats = useMemo(() => {
    if (!deck) return null;
    if (childSubdecks.length > 0) {
      return aggregateParentStats(deck, childSubdecks, allSrsCards, allIntros, settings, allDecks, Date.now(), deckLimits);
    }
    return liveDeckStats(deck, srsDeck, intro, settings, Date.now(), deckLimits);
  }, [deck, childSubdecks, allSrsCards, allIntros, srsDeck, intro, settings, allDecks, deckLimits]);

  const fc = useMemo(() => {
    if (childSubdecks.length > 0) {
      return forecast(childSubdecks.map((cd) => allSrsCards[cd.id]));
    }
    return forecast([srsDeck]);
  }, [childSubdecks, allSrsCards, srsDeck]);
  const fcLabels = useMemo(() => forecastLabels(), []);

  const getCardSrs = useCallback(
    (c: StoredCard) => allSrsCards[c.deckId]?.[c.id] ?? srsDeck?.[c.id],
    [allSrsCards, srsDeck],
  );

  useEffect(() => {
    plainCacheRef.current.clear();
  }, [cards]);

  const counts = useMemo(() => {
    const out: Record<CardStateKey | "all", number> = { all: 0, new: 0, due: 0, learn: 0, known: 0 };
    for (const c of cards ?? []) {
      out.all++;
      out[cardState(getCardSrs(c)).key]++;
    }
    return out;
  }, [cards, getCardSrs]);

  const visible = useMemo(() => {
    if (!cards) return [];
    const s = q.trim().toLowerCase();
    let list = cards.filter((c) => {
      if (subdeckFilter !== "all" && c.deckId !== subdeckFilter) return false;
      const cSrs = getCardSrs(c);
      if (filter !== "all" && cardState(cSrs).key !== filter) return false;
      if (!s) return true;
      return (
        c.word.toLowerCase().includes(s) ||
        c.reading.includes(s) ||
        getPlainMeaning(c).toLowerCase().includes(s) ||
        c.tags?.some((t) => t.toLowerCase().includes(s))
      );
    });
    if (sort === "A–Z") list = [...list].sort((a, b) => a.reading.localeCompare(b.reading, "ja") || a.word.localeCompare(b.word, "ja"));
    if (sort === "Jadwal terdekat") list = [...list].sort((a, b) => (getCardSrs(a)?.nextReview ?? Infinity) - (getCardSrs(b)?.nextReview ?? Infinity));
    if (sort === "Tersulit") list = [...list].sort((a, b) => (getCardSrs(a)?.easeFactor ?? 9) - (getCardSrs(b)?.easeFactor ?? 9));
    return list;
  }, [cards, q, filter, sort, subdeckFilter, getCardSrs, getPlainMeaning]);

  const hardest = useMemo(() => {
    if (!cards || !srsDeck) return [];
    return cards
      .filter((c) => srsDeck[c.id] && srsDeck[c.id].easeFactor < 2.5)
      .sort((a, b) => srsDeck[a.id].easeFactor - srsDeck[b.id].easeFactor)
      .slice(0, 5);
  }, [cards, srsDeck]);

  useEffect(() => setPage(0), [q, filter, sort]);

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE));
  const safePage = Math.min(page, totalPages - 1);
  const pageSlice = useMemo(
    () => visible.slice(safePage * PAGE, (safePage + 1) * PAGE),
    [visible, safePage],
  );

  if (!deck || !stats) {
    return (
      <div className="dd-missing">
        <span className="dd-missing-kanji" aria-hidden="true">迷</span>
        <h1>Deck tidak ditemukan</h1>
        <p>Deck ini mungkin sudah dihapus.</p>
        <Button className="pg-primary" onClick={() => navigate("/deck")}><Icon name="arrow-left" size={15} /> Kembali ke Deck Saya</Button>
      </div>
    );
  }

  const imported = deck.source === "apkg";
  const canStudy = stats.due > 0;
  const study = () => navigate(`/deck/${deck.id}/review`);
  const fcMax = Math.max(1, ...fc);
  const comp = [
    { key: "known", label: "Dikuasai", n: stats.learned },
    { key: "learn", label: "Sedang dipelajari", n: stats.learning },
    { key: "new", label: "Belum dipelajari", n: stats.newTotal },
  ];

  // ------------------------------------------------------------------ actions
  const saveCard = async (draft: CardDraft, again: boolean) => {
    if (editor?.mode === "edit") {
      const next = await updateCard(editor.card, draft);
      setCards((cs) => cs?.map((c) => (c.id === next.id ? next : c)) ?? cs);
      notify(`Kartu “${next.word}” diperbarui`);
      setEditor(null);
    } else {
      const [created] = await addCards(deck.id, [draft]);
      setCards((cs) => [...(cs ?? []), created]);
      notify(`“${created.word}” ditambahkan`);
      if (!again) setEditor(null);
    }
  };

  const deleteCard = async (card: StoredCard) => {
    const targetDeckId = card.deckId || deck.id;
    await removeCards(targetDeckId, [card.id]);
    setCards((cs) => cs?.filter((c) => !(c.id === card.id && (c.deckId || deck.id) === targetDeckId)) ?? cs);
    setEditor(null);
    notify(`Kartu “${card.word}” dihapus`);
  };

  const resetCard = (card: StoredCard) => {
    forgetCards(card.deckId || deck.id, [card.id]);
    notify(`Progres “${card.word}” direset`);
  };

  return (
    <>
      <section className={`dd-hero deck-art ${deck.color}`}>
        <i />
        <nav className="dd-breadcrumbs" aria-label="Navigasi hirarki deck">
          <button
            type="button"
            className="dd-breadcrumb-item"
            onClick={() => navigate("/deck")}
          >
            <Icon name="arrow-left" size={13} /> Deck Saya
          </button>
          {ancestorChain.map((anc) => (
            <span key={anc.id} className="dd-breadcrumb-step">
              <span className="dd-breadcrumb-sep">›</span>
              <button
                type="button"
                className="dd-breadcrumb-item"
                onClick={() => navigate(`/deck/${anc.id}`)}
              >
                {anc.subdeckName || anc.title}
              </button>
            </span>
          ))}
          <span className="dd-breadcrumb-step">
            <span className="dd-breadcrumb-sep" aria-hidden="true">›</span>
            <span className="dd-breadcrumb-current" aria-current="page">
              {deck.subdeckName || deck.title}
            </span>
          </span>
        </nav>
        <div className="dd-hero-main">
          <span className="dd-hero-kanji" aria-hidden="true">{deck.kanji}</span>
          <div className="dd-hero-copy">
            <span className="dd-hero-level">
              {parentDeck && <b>SUB-DECK • </b>}
              {deck.level}
              {imported && <em>ANKI</em>}
            </span>
            <h1>{deck.title}</h1>
            <p>
              {deck.total.toLocaleString("id-ID")} kartu • diperbarui {deckUpdatedLabel(deck).toLowerCase()}
              {activity && <> • terakhir belajar {relTime(activity.last).toLowerCase()}</>}
            </p>
          </div>
          <div className="dd-hero-actions">
            {mediaSyncEnabled && (cards?.some((c) => c.audio || c.sentenceAudio || c.image) ?? false) && (
              <Button
                className="dd-ghost"
                disabled={!isOnline && !downloadingDeckMedia}
                title={!isOnline && !downloadingDeckMedia ? "Membutuhkan koneksi internet" : undefined}
                onClick={() => void handleDownloadDeckMedia()}
              >
                <Icon name="download" size={15} />{" "}
                {downloadingDeckMedia
                  ? `Batal unduh (${downloadingDeckMedia.done}/${downloadingDeckMedia.total})`
                  : "Unduh media deck ini"}
              </Button>
            )}
            <Button className="dd-ghost" onClick={() => setEditor({ mode: "add" })}><Icon name="plus" size={15} /> Tambah kartu</Button>
            <Button className="primary-light" onClick={study} disabled={!canStudy}>
              {canStudy ? <>Belajar sekarang <b className="dd-pill">{stats.due}</b> <Icon name="arrow" size={15} /></> : <>Selesai hari ini <Icon name="check" size={15} /></>}
            </Button>
          </div>
        </div>
      </section>

      <div className="dd-tabs">
        <Tabs items={TABS} value={tab} onChange={setTab} />
      </div>

      {tab === "Ringkasan" && (
        <div className="dd-overview">
          {childSubdecks.length > 0 && (
            <article className="dd-subdecks" style={{ gridColumn: "1 / -1" }}>
              <div className="dd-panel-head">
                <div>
                  <h2>Pilih Sub-deck untuk Belajar</h2>
                  <span className="goal">Tekan sub-deck di bawah untuk memilih level belajar (misal N5 dulu atau N1)</span>
                </div>
                {leafDescendants.length > childSubdecks.length && (
                  <div className="dd-subdeck-view-switcher" role="group" aria-label="Mode tampilan sub-deck">
                    <button
                      type="button"
                      aria-pressed={subdeckViewMode === "direct"}
                      className={`dd-subdeck-view-btn ${subdeckViewMode === "direct" ? "active" : ""}`}
                      onClick={() => setSubdeckViewMode("direct")}
                    >
                      Struktur Folder ({childSubdecks.length})
                    </button>
                    <button
                      type="button"
                      aria-pressed={subdeckViewMode === "all-levels"}
                      className={`dd-subdeck-view-btn ${subdeckViewMode === "all-levels" ? "active" : ""}`}
                      onClick={() => setSubdeckViewMode("all-levels")}
                    >
                      Pilih Level N5–N1 ({leafDescendants.length})
                    </button>
                  </div>
                )}
              </div>

              <div className="anki-legend" aria-label="Keterangan urutan angka kartu">
                <span className="anki-legend-label">
                  Keterangan: <strong>新</strong> Baru · <strong>習</strong> Belajar · <strong>復</strong> Ulasan
                </span>
              </div>

              <div className="dd-subdeck-grid">
                {(subdeckViewMode === "all-levels" && leafDescendants.length > 0
                  ? [...leafDescendants].sort((a, b) => {
                      const order: Record<string, number> = { N5: 1, N4: 2, N3: 3, N2: 4, N1: 5 };
                      const aCode = extractLevelCode(a.title) ?? extractLevelCode(a.subdeckName || "") ?? "Z";
                      const bCode = extractLevelCode(b.title) ?? extractLevelCode(b.subdeckName || "") ?? "Z";
                      return (order[aCode] ?? 9) - (order[bCode] ?? 9);
                    })
                  : childSubdecks
                ).map((sub) => {
                  const subChildren = allDecks.filter((d) => d.parentId === sub.id);
                  const isContainer = subChildren.length > 0;
                  const subSt = isContainer
                    ? aggregateParentStats(sub, subChildren, allSrsCards, allIntros, settings, allDecks, Date.now(), deckLimits)
                    : liveDeckStats(sub, allSrsCards[sub.id], allIntros[sub.id], settings, Date.now(), deckLimits);

                  return (
                    <article
                      key={sub.id}
                      className="dd-subdeck-card"
                    >
                      <div className="dd-subdeck-card-top">
                        <DyeTile
                          step={dyeStep(subSt.progress)}
                          glyph={deckTileGlyph(sub.kanji, sub.title)}
                          fallbackTitle={sub.title}
                          size={44}
                        />
                        <div className="dd-subdeck-card-info">
                          <h3 className="dd-subdeck-card-title">
                            <button
                              type="button"
                              className="w-full text-left bg-transparent border-0 p-0 cursor-pointer hover:text-[var(--ai)] truncate"
                              onClick={() => {
                                if (isContainer) {
                                  navigate(`/deck/${sub.id}`);
                                } else {
                                  navigate(subSt.due > 0 ? `/deck/${sub.id}/review` : `/deck/${sub.id}`);
                                }
                              }}
                            >
                              {sub.subdeckName || sub.title}
                            </button>
                          </h3>
                          <div className="dd-subdeck-card-pills">
                            <span className="dk-subdeck-pill">{sub.level}</span>
                            {isContainer && (
                              <span className="dk-badge-inline" style={{ fontSize: "10px" }}>
                                {subChildren.length} Sub-deck
                              </span>
                            )}
                            <small style={{ color: "var(--teks-redup)" }}>{sub.total.toLocaleString("id-ID")} kartu</small>
                          </div>
                        </div>
                      </div>

                      <div className="dd-subdeck-card-stats" style={{ flexDirection: "column", alignItems: "stretch", gap: "8px" }}>
                        <div className="flex items-center justify-between gap-2 text-[12px] tabular-nums text-[var(--teks-redup)]">
                          <span className="flex items-center gap-2.5">
                            <span title={`${subSt.newToday} kartu baru`}>
                              新 <strong className="text-[var(--tinta)]">{subSt.newToday}</strong>
                              <span className="sr-only"> baru</span>
                            </span>
                            <span title={`${subSt.learning} sedang belajar`}>
                              習 <strong className="text-[var(--tinta)]">{subSt.learning}</strong>
                              <span className="sr-only"> belajar</span>
                            </span>
                            <span title={`${subSt.reviewDue} ulasan jatuh tempo`}>
                              復 <strong className="text-[var(--tinta)]">{subSt.reviewDue}</strong>
                              <span className="sr-only"> ulasan</span>
                            </span>
                          </span>
                          <span style={{ fontWeight: 600, color: subSt.due > 0 ? "var(--ai-teks)" : "var(--teks-redup)" }}>
                            {subSt.due > 0 ? `${subSt.due} jatuh tempo` : "Tuntas"}
                          </span>
                        </div>
                        <DyeProgress percent={subSt.progress} showLabel={false} />
                      </div>

                      <div className="dd-subdeck-card-actions">
                        <Button
                          className={subSt.due > 0 ? "btn-kon" : "outline-button"}
                          style={{ flex: 1, padding: "6px 12px", fontSize: "12px", justifyContent: "center" }}
                          onClick={() => navigate(subSt.due > 0 ? `/deck/${sub.id}/review` : `/deck/${sub.id}`)}
                        >
                          {subSt.due > 0 ? (isContainer ? "Belajar Semua" : `Belajar ${sub.subdeckName || sub.title}`) : "Buka Deck"}
                        </Button>
                        {isContainer && (
                          <Button
                            className="outline-button"
                            style={{ padding: "6px 10px", fontSize: "12px" }}
                            onClick={() => navigate(`/deck/${sub.id}`)}
                            title="Buka sub-deck di dalamnya"
                          >
                            Buka Sub-deck
                          </Button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </article>
          )}

          <article className="dd-today">
            <p className="eyebrow light">
              {childSubdecks.length > 0 ? "SESI GABUNGAN SEMUA SUB-DECK" : "SESI HARI INI"}
            </p>
            <h2>
              {canStudy
                ? `${stats.due} kartu menunggu ${childSubdecks.length > 0 ? "di semua sub-deck" : ""}`
                : deck.total === 0
                  ? "Deck masih kosong"
                  : "Semua beres untuk hari ini"}
            </h2>
            <div className="dd-today-stats">
              <div><strong>{stats.reviewDue}</strong><span>ulasan</span></div>
              <div><strong>{stats.newToday}</strong><span>kartu baru</span></div>
              <div><strong>~{canStudy ? estimateMinutes(stats.reviewDue, stats.newToday) : 0}</strong><span>menit</span></div>
              <div><strong>{reviewedToday(activity)}</strong><span>sudah diulas</span></div>
            </div>
            {deck.total === 0 ? (
              <Button className="primary-light" onClick={() => setEditor({ mode: "add" })}><Icon name="plus" size={15} /> Tambah kartu pertama</Button>
            ) : (
              <Button className="primary-light" onClick={study} disabled={!canStudy}>
                {canStudy ? <>Mulai sesi {childSubdecks.length > 0 ? "Semua Sub-deck" : ""} <Icon name="arrow" size={15} /></> : <>Kembali besok <Icon name="check" size={15} /></>}
              </Button>
            )}
          </article>

          <article className="dd-panel dd-comp">
            <div className="dd-panel-head"><h2>Komposisi deck</h2><span className="goal">{stats.progress}% dikuasai</span></div>
            <div className="dd-stack" role="img" aria-label={comp.map((c) => `${c.label} ${c.n}`).join(", ")}>
              {comp.map((c) => c.n > 0 && <i key={c.key} className={c.key} style={{ flexGrow: c.n }} />)}
              {deck.total === 0 && <i className="empty" style={{ flexGrow: 1 }} />}
            </div>
            <ul className="dd-legend">
              {comp.map((c) => (
                <li key={c.key}><i className={c.key} /><span>{c.label}</span><b>{c.n.toLocaleString("id-ID")}</b></li>
              ))}
            </ul>
          </article>

          <article className="dd-panel dd-forecast">
            <div className="dd-panel-head"><h2>Perkiraan 7 hari</h2><small>{fc.reduce((a, b) => a + b, 0)} ulasan terjadwal</small></div>
            <div className="dd-bars">
              {fc.map((n, i) => (
                <div key={i} className={`dd-bar ${i === 0 ? "today" : ""}`}>
                  <b>{n || ""}</b>
                  <span><i style={{ height: `${(n / fcMax) * 100}%` }} /></span>
                  <small>{fcLabels[i]}</small>
                </div>
              ))}
            </div>
          </article>

          <article className="dd-panel dd-hard">
            <div className="dd-panel-head"><h2>Kartu paling sulit</h2><button type="button" className="imp-link" onClick={() => { setSort("Tersulit"); setFilter("all"); setTab("Kartu"); }}>Lihat semua</button></div>
            {hardest.length === 0 ? (
              <p className="dd-muted">Belum ada data. Kartu yang sering kamu lupakan akan muncul di sini.</p>
            ) : (
              <ul>
                {hardest.map((c) => (
                  <li key={c.id}>
                    <strong lang="ja">{c.word}</strong>
                    <span>{getPlainMeaning(c)}</span>
                    <em>{Math.round(((srsDeck?.[c.id]?.easeFactor ?? 2.5) / 2.5) * 100)}%</em>
                  </li>
                ))}
              </ul>
            )}
          </article>

          {deck.meta && (
            <dl className="dk-meta dd-meta">
              <div><dt>File sumber</dt><dd title={deck.meta.fileName}>{deck.meta.fileName}</dd></div>
              <div><dt>Ukuran</dt><dd>{formatBytes(deck.meta.fileSize)} • {deck.meta.format}</dd></div>
              <div><dt>Diimpor</dt><dd>{new Date(deck.meta.importedAt).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</dd></div>
              <div><dt>Media</dt><dd>{deck.meta.mediaCount.toLocaleString("id-ID")} file</dd></div>
              {deck.meta.noteTypes.length > 0 && <div className="wide"><dt>Tipe catatan</dt><dd>{deck.meta.noteTypes.join(", ")}</dd></div>}
              {deck.meta.subdecks.length > 1 && (
                <div className="wide"><dt>Sub-deck</dt><dd className="dk-chips">{deck.meta.subdecks.map((s) => <span key={s}>{s.split("::").pop()}</span>)}</dd></div>
              )}
            </dl>
          )}
        </div>
      )}

      {tab === "Kartu" && (
        <section className="dd-cards">
          <div className="dd-cards-bar">
            <div className="dd-filters" role="tablist" aria-label="Filter status kartu">
              {FILTERS.map((f) => (
                <button key={f.key} role="tab" aria-selected={filter === f.key} className={`dd-chip ${f.key} ${filter === f.key ? "on" : ""}`} onClick={() => setFilter(f.key)}>
                  {f.label} <b>{counts[f.key]}</b>
                </button>
              ))}
            </div>
            <div className="pg-toolbar-right">
              {childSubdecks.length > 0 && (
                <label className="pg-select">
                  <Icon name="cards" size={14} />
                  <select
                    value={subdeckFilter}
                    onChange={(e) => setSubdeckFilter(e.target.value)}
                    aria-label="Filter sub-deck"
                  >
                    <option value="all">Semua Sub-deck ({childSubdecks.length})</option>
                    {childSubdecks.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.subdeckName || sub.title} ({sub.total} kartu)
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="pg-search"><Icon name="search" size={15} /><input id="dd-card-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kata, arti, tag…" /></label>
              <label className="pg-select"><Icon name="filter" size={14} />
                <select id="dd-card-sort" value={sort} onChange={(e) => setSort(e.target.value as (typeof SORTS)[number])} aria-label="Urutkan kartu">
                  {SORTS.map((s) => <option key={s}>{s}</option>)}
                </select>
              </label>
              <Button className="pg-primary" onClick={() => setEditor({ mode: "add" })}><Icon name="plus" size={15} /> Tambah</Button>
            </div>
          </div>

          {cards !== null && cards.length === 0 ? (
            <div className="dd-empty">
              <div className="imp-stack" aria-hidden="true"><span className="c1">語</span><span className="c2">単</span><span className="c3">札</span></div>
              <h2>Deck ini belum punya kartu</h2>
              <p>Tambahkan kosakata secara manual, atau kirim kata dari halaman Sentence Mining.</p>
              <div className="imp-done-actions">
                <Button className="outline-button" onClick={() => navigate("/mining")}><Icon name="mine" size={15} /> Buka Mining</Button>
                <Button className="pg-primary" onClick={() => setEditor({ mode: "add" })}><Icon name="plus" size={15} /> Tambah kartu pertama</Button>
              </div>
            </div>
          ) : (
            <div className="dd-table" role="table" aria-label="Daftar kartu">
              <div className="dd-row dd-row-head" role="row">
                <span>Kata</span><span>Bacaan</span><span>Arti</span><span>Status</span><span />
              </div>
              {cards === null && Array.from({ length: 6 }).map((_, i) => <div key={i} className="dd-row skeleton-row"><i /><i /><i /></div>)}
              {pageSlice.map((c) => {
                const st = cardState(getCardSrs(c));
                const statusDyeStep =
                  st.key === "known" ? 4 : st.key === "due" ? 3 : st.key === "learn" ? 2 : 0;
                return (
                  <div key={c.id} className="dd-row" role="row">
                    <strong lang="ja">
                      <button
                        type="button"
                        className="text-left bg-transparent border-0 p-0 cursor-pointer hover:text-[var(--ai)]"
                        style={{ font: "inherit", color: "inherit" }}
                        onClick={() => setEditor({ mode: "edit", card: c })}
                      >
                        {c.word}
                      </button>
                      {c.subdeck && <span className="dk-subdeck-pill ml-1.5">{c.subdeck}</span>}
                      {(c.audio || c.image) && (
                        <span className="dd-media">
                          {c.audio && (
                            <button
                              type="button"
                              aria-label={`Putar audio ${c.word}`}
                              title={`Putar audio (${c.audio})`}
                              onClick={() => void playCardAudio(c)}
                            >
                              <Icon name="volume" size={12} />
                            </button>
                          )}
                          {c.image && (
                            <span title="Kartu memiliki gambar (tersimpan lokal di perangkat sumber)">
                              <Icon name="eye" size={12} />
                            </span>
                          )}
                        </span>
                      )}
                    </strong>
                    <span className="dk-read" lang="ja">{c.reading}</span>
                    <span className="dk-mean">{getPlainMeaning(c)}{c.tags?.length > 0 && <span className="dd-tags">{c.tags.slice(0, 3).map((t) => <em key={t}>{t}</em>)}</span>}</span>
                    <em className={`dk-state ${st.key}`}>
                      <i
                        className={`inline-block w-2 h-2 rounded-full mr-1.5 align-middle dye-${statusDyeStep}`}
                        aria-hidden="true"
                      />
                      {st.label}
                    </em>
                    <span className="dd-row-actions">
                      <button type="button" aria-label={`Edit ${c.word}`} title="Edit" onClick={() => setEditor({ mode: "edit", card: c })}><Icon name="edit" size={14} /></button>
                      <button type="button" aria-label={`Reset progres ${c.word}`} title="Reset progres" disabled={!getCardSrs(c)} onClick={() => resetCard(c)}><Icon name="refresh" size={14} /></button>
                      <button type="button" aria-label={`Hapus ${c.word}`} title="Hapus" className="danger" onClick={() => void deleteCard(c)}><Icon name="trash" size={14} /></button>
                    </span>
                  </div>
                );
              })}
              {cards !== null && visible.length === 0 && <p className="pg-empty">Tidak ada kartu yang cocok.</p>}
            </div>
          )}
          {visible.length > PAGE && (
            <div className="dd-more">
              <span>
                Menampilkan {(safePage * PAGE + 1).toLocaleString("id-ID")}–
                {Math.min(visible.length, (safePage + 1) * PAGE).toLocaleString("id-ID")} dari{" "}
                {visible.length.toLocaleString("id-ID")} kartu (Halaman {safePage + 1} / {totalPages})
              </span>
              <div style={{ display: "flex", gap: "8px" }}>
                <Button
                  className="outline-button"
                  disabled={safePage <= 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  <Icon name="arrow-left" size={14} /> Sebelumnya
                </Button>
                <Button
                  className="outline-button"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                >
                  Berikutnya <Icon name="arrow" size={14} />
                </Button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === "Pengaturan" && (
        <DeckSettings
          key={deck.id}
          deck={deck}
          onSave={(identity) => {
            updateDeck(deck.id, { title: identity.title.trim() || deck.title, level: `${identity.level} • ${identity.kind}`, kind: identity.kind, color: identity.color, kanji: identity.kanji.trim() || deck.kanji });
            notify("Pengaturan deck disimpan");
          }}
          onExport={async (fmt) => {
            const n = await exportDeck(deck.id, deck.title, fmt);
            notify(`${n} kartu diekspor ke ${fmt.toUpperCase()}`);
          }}
          onReset={() => {
            const idsToReset = [deck.id, ...allDescendants.map((d) => d.id)];
            for (const id of idsToReset) {
              resetSrs(id);
            }
            notify(`Progres “${deck.title}” direset`);
          }}
          onDelete={async () => {
            const idsToDelete = [deck.id, ...allDescendants.map((d) => d.id)];
            removeDeck(deck.id);
            for (const id of idsToDelete) {
              resetSrs(id);
              await deleteDeckData(id).catch(() => undefined);
            }
            notify(`Deck “${deck.title}” dihapus`);
            navigate("/deck");
          }}
        />
      )}

      {editor && (
        <CardEditorModal
          key={editor.mode === "edit" ? editor.card.id : "new"}
          deckTitle={deck.title}
          card={editor.mode === "edit" ? editor.card : undefined}
          onClose={() => setEditor(null)}
          onSave={saveCard}
          onDelete={editor.mode === "edit" ? () => void deleteCard(editor.card) : undefined}
        />
      )}
    </>
  );
}

function DeckSettings({
  deck,
  onSave,
  onExport,
  onReset,
  onDelete,
}: {
  deck: { id: string; title: string; level: string; kind: string; color: string; kanji: string };
  onSave: (v: DeckIdentity) => void;
  onExport: (fmt: "csv" | "json") => Promise<void>;
  onReset: () => void;
  onDelete: () => Promise<void>;
}) {
  const initial = useMemo<DeckIdentity>(() => ({ title: deck.title, ...splitLevel(deck), color: deck.color, kanji: deck.kanji }), [deck]);
  const [form, setForm] = useState(initial);
  const [armed, setArmed] = useState<"reset" | "delete" | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const settings = useAppStore((s) => s.settings);
  const deckLimits = useAppStore((s) => s.deckLimits);
  const setDeckLimits = useAppStore((s) => s.setDeckLimits);
  const currentOverride = deckLimits[deck.id];
  const hasOverride =
    currentOverride?.newCards !== undefined ||
    currentOverride?.maxReview !== undefined;
  const effectiveNewCards = currentOverride?.newCards ?? settings.newCards;
  const effectiveMaxReview = currentOverride?.maxReview ?? settings.maxReview;

  useEffect(() => setForm(initial), [initial]);

  return (
    <div className="dd-settings">
      <section className="imp-panel">
        <h4>Identitas deck</h4>
        <DeckIdentityFields value={form} onChange={(p) => setForm((f) => ({ ...f, ...p }))} idPrefix="dd-set" onSubmit={() => dirty && onSave(form)} />
        <div className="dd-settings-foot">
          <Button className="outline-button" disabled={!dirty} onClick={() => setForm(initial)}>Batalkan</Button>
          <Button className="pg-primary" disabled={!dirty} onClick={() => onSave(form)}><Icon name="check" size={15} /> Simpan perubahan</Button>
        </div>
      </section>

      <div className="dd-settings-side">
        <section className="imp-panel">
          <h4>Batas harian deck ini</h4>
          <p className="dd-muted">
            {hasOverride
              ? "Memakai batas khusus untuk deck ini."
              : `Memakai batas bawaan global (${settings.newCards} baru / ${settings.maxReview} review).`}
          </p>
          <div className="st-range">
            <div>
              <span>Kartu baru per hari</span>
              <b>{effectiveNewCards}</b>
            </div>
            <input
              type="range"
              min={1}
              max={50}
              step={1}
              value={effectiveNewCards}
              onChange={(e) =>
                setDeckLimits(deck.id, {
                  ...currentOverride,
                  newCards: +e.target.value,
                })
              }
              aria-label="Kartu baru per hari deck ini"
            />
          </div>
          <div className="st-range">
            <div>
              <span>Maksimum review per hari</span>
              <b>{effectiveMaxReview}</b>
            </div>
            <input
              type="range"
              min={20}
              max={300}
              step={10}
              value={effectiveMaxReview}
              onChange={(e) =>
                setDeckLimits(deck.id, {
                  ...currentOverride,
                  maxReview: +e.target.value,
                })
              }
              aria-label="Maksimum review per hari deck ini"
            />
          </div>
          <div className="dd-export">
            <Button
              className="outline-button"
              disabled={!hasOverride}
              onClick={() => setDeckLimits(deck.id, null)}
            >
              Pakai bawaan
            </Button>
          </div>
        </section>

        <section className="imp-panel">
          <h4>Ekspor data</h4>
          <p className="dd-muted">Unduh isi deck untuk cadangan atau dipakai di aplikasi lain. Media tidak ikut diekspor.</p>
          <div className="dd-export">
            <Button className="outline-button" onClick={() => void onExport("csv")}><Icon name="download" size={14} /> CSV (Excel / Anki)</Button>
            <Button className="outline-button" onClick={() => void onExport("json")}><Icon name="download" size={14} /> JSON + jadwal</Button>
          </div>
        </section>

        <section className="imp-panel dd-danger">
          <h4>Zona berbahaya</h4>
          <div className="imp-opt">
            <div><strong>Reset progres</strong><small>Semua kartu kembali menjadi kartu baru.</small></div>
            <Button className={`outline-button warn ${armed === "reset" ? "armed" : ""}`} onClick={() => (armed === "reset" ? (onReset(), setArmed(null)) : setArmed("reset"))}>
              <Icon name="refresh" size={14} /> {armed === "reset" ? "Yakin? Klik lagi" : "Reset"}
            </Button>
          </div>
          <div className="imp-opt">
            <div><strong>Hapus deck</strong><small>Kartu, media, dan jadwal dihapus permanen.</small></div>
            <Button className={`outline-button warn ${armed === "delete" ? "armed" : ""}`} onClick={() => (armed === "delete" ? void onDelete() : setArmed("delete"))}>
              <Icon name="trash" size={14} /> {armed === "delete" ? "Yakin? Klik lagi" : "Hapus"}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
