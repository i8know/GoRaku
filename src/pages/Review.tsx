import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Icon, Button, Hanko } from "../ui";
import { useAppStore } from "../store/useAppStore";
import {
  useReviewStore,
  useReviewStoreHydrated,
  waitForReviewStoreHydration,
} from "../store/useReviewStore";
import type { StoredCard } from "../lib/deckDb";
import { loadDeckCards } from "../lib/deckCards";
import { ensureMediaAvailable } from "../lib/sync/mediaSync";
import { loadHydratedSessionQueue, selectLearnMoreBatch } from "../lib/sessionQueue";
import {
  classifyReviewKeyEvent,
  computeSessionProgress,
  countUniqueReviewedCards,
  getGradeButtonHint,
  removeDrillCardByKey,
  REVIEW_GRADES,
  type ReviewSessionCard,
  type ReviewUndoItem,
} from "../core/reviewSession";
import { initCard } from "../core/srs";
import { previewIntervals, type FsrsGrade } from "../core/fsrsScheduler";
import { renderJapanese, sanitizeInline } from "../core/ankiText";
import { speakJapanese } from "../lib/tts";
import { setActiveReviewGuard } from "../lib/reviewSessionGuard";
import { refreshStudyReminder } from "../lib/studyReminders";
import { platform } from "../platform";

type ReviewCard = ReviewSessionCard;
type UndoHistoryItem = ReviewUndoItem;
export type MediaSlotStatus = "loading" | "ready" | "missing" | "offline" | "over_quota" | "failed";

export function describeMissingMediaSlot(
  slot: "audio" | "sentenceAudio" | "image",
  status: MediaSlotStatus | undefined,
): { text: string; canRetry: boolean } | null {
  if (!status || status === "ready") return null;
  const isAudio = slot !== "image";
  if (status === "loading") {
    return {
      text: isAudio ? "Mengunduh audio asli… (suara sistem tetap siap)" : "Mengunduh gambar kartu…",
      canRetry: false,
    };
  }
  if (status === "over_quota") {
    return {
      text: isAudio
        ? "Audio tidak diunggah karena kuota penuh · memakai suara sistem."
        : "Gambar tidak diunggah karena kuota penyimpanan media penuh.",
      canRetry: false,
    };
  }
  if (status === "offline") {
    return {
      text: isAudio
        ? "Offline · audio asli belum tersimpan di perangkat ini (memakai suara sistem)."
        : "Offline · gambar belum tersimpan di perangkat ini.",
      canRetry: true,
    };
  }
  if (status === "failed") {
    return {
      text: isAudio
        ? "Gagal mengunduh audio asli · memakai suara sistem."
        : "Gagal mengunduh gambar kartu.",
      canRetry: true,
    };
  }
  return {
    text: isAudio
      ? slot === "audio"
        ? "Audio asli hanya di perangkat sumber · memakai suara sistem."
        : "Audio kalimat asli hanya di perangkat sumber · memakai suara sistem."
      : "Gambar hanya tersimpan di perangkat sumber.",
    canRetry: false,
  };
}

export function ReviewGradeButtons({
  isDrill,
  intervals,
  onGrade,
}: {
  isDrill: boolean;
  intervals: Record<FsrsGrade, number>;
  onGrade: (quality: number) => void;
}) {
  return (
    <div className="review-buttons">
      {REVIEW_GRADES.map((g, i) => (
        <Button key={g.q} className={`review-btn review-btn-${g.cls}`} onClick={() => onGrade(g.q)}>
          <strong>{g.label}</strong>
          <small>{getGradeButtonHint(g.q, isDrill, intervals)}</small>
          <kbd className="rv-kbd">{i + 1}</kbd>
        </Button>
      ))}
    </div>
  );
}

export default function ReviewPage() {
  const { deckId } = useParams<{ deckId: string }>();
  const navigate = useNavigate();
  const deck = useAppStore((s) => s.decks.find((d) => d.id === deckId));
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const deckLimits = useAppStore((s) => s.deckLimits);
  const reviewCardAction = useReviewStore((s) => s.reviewCardAction);
  const restoreCardState = useReviewStore((s) => s.restoreCardState);
  const addExtraNewToday = useReviewStore((s) => s.addExtraNewToday);
  const reviewHydrated = useReviewStoreHydrated();

  const [allCards, setAllCards] = useState<StoredCard[]>([]);
  const [queue, setQueue] = useState<ReviewCard[] | null>(null);
  const [pos, setPos] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [history, setHistory] = useState<UndoHistoryItem[]>([]);
  const [media, setMedia] = useState<{ audio?: string; sentenceAudio?: string; image?: string }>({});
  const [mediaStatus, setMediaStatus] = useState<{
    audio?: MediaSlotStatus;
    sentenceAudio?: MediaSlotStatus;
    image?: MediaSlotStatus;
  }>({});
  const [mediaRetryTick, setMediaRetryTick] = useState(0);
  const [playing, setPlaying] = useState<"word" | "sentence" | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const drillSeqRef = useRef(0);

  const card = queue && pos < queue.length ? queue[pos] : undefined;
  const srsCard = useReviewStore((s) => {
    if (!card) return undefined;
    const targetDeckId = card.deckId || deckId;
    return targetDeckId ? s.srsCards[targetDeckId]?.[card.id] : undefined;
  });

  // Build the session queue once after review store hydration: due reviews first, then today's new cards.
  useEffect(() => {
    if (!deck || !reviewHydrated) return;
    let alive = true;
    loadHydratedSessionQueue({
      deckId: deck.id,
      waitForHydration: waitForReviewStoreHydration,
      loadCards: loadDeckCards,
      getReviewState: () => useReviewStore.getState(),
      settings,
      deckLimits,
    })
      .then(({ cards, queue: nextQueue }) => {
        if (!alive) return;
        setAllCards(cards);
        setQueue(nextQueue);
      })
      .catch(() => alive && setQueue([]));
    return () => {
      alive = false;
    };
    // Queue is intentionally built once per deck; SRS updates during the session must not reshuffle it.
  }, [deck?.id, reviewHydrated]); // eslint-disable-line react-hooks/exhaustive-deps

  const isSessionActive = Boolean(queue && queue.length > 0 && pos < queue.length);
  const isSessionCompleted = Boolean(queue && pos >= queue.length);

  useEffect(() => {
    setActiveReviewGuard(isSessionActive, deckId ?? null);
    return () => {
      setActiveReviewGuard(false, null);
    };
  }, [isSessionActive, deckId]);

  // Refresh study reminder due-card count after a review session finishes
  useEffect(() => {
    if (isSessionCompleted) {
      void refreshStudyReminder().catch(() => {});
    }
  }, [isSessionCompleted]);

  // Resolve media blobs for the current card (local cache first, then on-demand B3 download with SHA-256 check).
  useEffect(() => {
    setMedia({});
    if (!card || !deck) {
      setMediaStatus({});
      return;
    }
    let alive = true;
    const urls: string[] = [];
    const lookupDeckId = card.deckId || deck.id;

    const initialStatus: {
      audio?: MediaSlotStatus;
      sentenceAudio?: MediaSlotStatus;
      image?: MediaSlotStatus;
    } = {};
    for (const k of ["audio", "sentenceAudio", "image"] as const) {
      if (card[k]) initialStatus[k] = "loading";
    }
    setMediaStatus(initialStatus);

    (async () => {
      const slots = (["audio", "sentenceAudio", "image"] as const).filter((k) => Boolean(card[k]));
      await Promise.all(
        slots.map(async (k) => {
          const name = card[k]!;
          const res = await ensureMediaAvailable(lookupDeckId, name).catch(
            () => ({ status: "failed" as const }),
          );
          if (!alive) return;
          if (res.status === "ready" && res.blob) {
            const url = platform.files.createBlobUrl(res.blob);
            urls.push(url);
            setMedia((prev) => ({ ...prev, [k]: url }));
            setMediaStatus((prev) => ({ ...prev, [k]: "ready" }));
          } else {
            const mapped: MediaSlotStatus =
              res.status === "offline"
                ? "offline"
                : res.status === "over_quota"
                  ? "over_quota"
                  : res.status === "failed"
                    ? "failed"
                    : "missing";
            setMediaStatus((prev) => ({ ...prev, [k]: mapped }));
          }
        }),
      );
    })();

    return () => {
      alive = false;
      urls.forEach((u) => platform.files.revokeBlobUrl(u));
    };
  }, [card, deck, mediaRetryTick]);

  const stopAudio = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setPlaying(null);
  };
  useEffect(() => stopAudio, [pos]);

  const play = useCallback(
    (which: "word" | "sentence") => {
      if (!card) return;
      const blobSrc = which === "word" ? media.audio : media.sentenceAudio;
      if (blobSrc) {
        audioRef.current?.pause();
        const a = new Audio(blobSrc);
        audioRef.current = a;
        setPlaying(which);
        a.addEventListener("ended", () => setPlaying(null));
        a.addEventListener("error", () => setPlaying(null));
        a.play().catch(() => setPlaying(null));
        return;
      }

      // Gunakan Web Speech API (ja-JP) jika kartu tidak memiliki berkas audio bawaan
      const textToSpeak =
        which === "word"
          ? card.reading || card.word
          : card.sentence.replace(/\[[^\]]*\]/g, "");
      if (speakJapanese(textToSpeak)) {
        setPlaying(which);
        window.setTimeout(() => setPlaying(null), 1200);
      }
    },
    [card, media],
  );

  // Auto-play once when the answer is revealed.
  useEffect(() => {
    if (showAnswer && settings.audio) play("word");
  }, [showAnswer]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = useCallback(
    (quality: number) => {
      if (!card || !deckId) return;
      const targetDeckId = card.deckId || deckId;
      const currentSrsMap = useReviewStore.getState().srsCards[targetDeckId] ?? {};
      const prevSrsCard = currentSrsMap[card.id];
      const wasNew = !prevSrsCard;
      const wasDrill = Boolean(card.isDrill);
      const wasRequeued = quality === 0;
      const requeuedDrillKey = wasRequeued
        ? `drill-${++drillSeqRef.current}-${targetDeckId}-${card.id}`
        : undefined;

      setHistory((h) => [
        ...h,
        {
          pos,
          cardId: card.id,
          deckId: targetDeckId,
          prevSrsCard: prevSrsCard ? { ...prevSrsCard } : undefined,
          wasNew,
          wasRequeued,
          wasDrill,
          requeuedDrillKey,
        },
      ]);

      reviewCardAction(targetDeckId, card.id, quality, { drill: wasDrill });
      // "Lupa" puts the card back at the end of this session as a drill (does not alter FSRS state on second pass).
      if (wasRequeued) {
        setQueue((q) =>
          q ? [...q, { ...card, isDrill: true, drillKey: requeuedDrillKey }] : q,
        );
      }
      setShowAnswer(false);
      setPos((p) => p + 1);
    },
    [card, deckId, pos, reviewCardAction],
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0 || !deckId) return;
    const last = history[history.length - 1];
    const targetDeckId = last.deckId || deckId;
    restoreCardState(targetDeckId, last.cardId, last.prevSrsCard, last.wasNew, {
      drill: last.wasDrill,
    });
    if (last.wasRequeued) {
      setQueue((q) => (q ? removeDrillCardByKey(q, last.requeuedDrillKey) : q));
    }
    setHistory((h) => h.slice(0, -1));
    setPos(last.pos);
    setShowAnswer(true);
  }, [history, deckId, restoreCardState]);

  // Keyboard: Space/Enter reveals, 1–4 grades (tanpa repeat/modifier), R plays audio, Ctrl/Cmd+Z undoes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditableTarget = Boolean(
        target &&
          (target.isContentEditable ||
            (typeof target.closest === "function" &&
              target.closest("input, textarea, select, [contenteditable]"))),
      );
      const action = classifyReviewKeyEvent({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        repeat: e.repeat,
        isComposing: e.isComposing,
        hasCard: Boolean(card),
        showAnswer,
        inEditableTarget,
      });
      if (action.type === "undo") {
        e.preventDefault();
        handleUndo();
      } else if (action.type === "reveal") {
        e.preventDefault();
        setShowAnswer(true);
      } else if (action.type === "grade") {
        answer(REVIEW_GRADES[action.gradeIndex].q);
      } else if (action.type === "play-word") {
        play("word");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, showAnswer, answer, play, handleUndo]);

  if (!deck) {
    return (
      <div className="review-empty">
        <p>Deck tidak ditemukan.</p>
        <Button onClick={() => navigate("/deck")}>Kembali ke Deck Saya</Button>
      </div>
    );
  }

  if (queue === null) {
    return (
      <div className="review-container">
        <div className="review-stage">
          <div className="review-card-front rv-loading" aria-busy="true">
            <i /><i /><i />
          </div>
        </div>
      </div>
    );
  }

  const uniqueReviewed = countUniqueReviewedCards(history, deckId);

  if (!card) {
    const nothingToDo = queue.length === 0;
    const { srsCards } = useReviewStore.getState();
    const queuedKeys = new Set(queue.map((q) => `${q.deckId || deck.id}::${q.id}`));
    const remainingUnlearned = allCards.filter((c) => {
      const targetDeckId = c.deckId || deck.id;
      const sc = targetDeckId ? srsCards[targetDeckId]?.[c.id] : undefined;
      return !sc && !queuedKeys.has(`${targetDeckId}::${c.id}`);
    });

    const handleLearnMore = (extraAmount: number) => {
      const now = Date.now();
      const { batch, extraByGroup } = selectLearnMoreBatch({
        remainingUnlearned,
        amount: extraAmount,
        rootDeckId: deck.id,
        settings,
        now,
      });
      for (const [groupId, count] of Object.entries(extraByGroup)) {
        addExtraNewToday(groupId, count, now, settings.dayStartHour);
      }
      if (batch.length > 0) {
        setQueue((prev) => [...(prev ?? []), ...batch]);
      }
    };

    return (
      <div className="review-complete">
        <div className="review-complete-content review-complete-v2">
          <div className="review-complete-v2__banner">
            <div className="review-complete-v2__seigaiha motif-seigaiha" aria-hidden="true" />
            <div className="relative z-10">
              <p className="text-[11px] font-bold tracking-[0.16em] uppercase text-[var(--mizu)] m-0 mb-1">
                {nothingToDo ? "本日の学習完了 • BERISTIRAHAT" : "復習完了 • SESI TUNTAS"}
              </p>
              <h2 className="text-xl sm:text-2xl font-serif font-bold text-white m-0">
                {nothingToDo ? "Tidak ada kartu hari ini" : "Sesi selesai! お疲れ様でした！"}
              </h2>
            </div>
          </div>

          <div className="review-complete-v2__body">
            {uniqueReviewed > 0 ? (
              <div className="mb-5">
                <Hanko char="済" size={96} />
              </div>
            ) : (
              <div className="mb-4 w-12 h-12 rounded-md border border-[var(--garis)] bg-[var(--kertas-2)] grid place-items-center text-[var(--kon)]">
                <Icon name="check" size={24} />
              </div>
            )}

            <p className="text-sm text-[var(--tinta-2)] max-w-md mb-6">
              {nothingToDo
                ? `Semua kartu di "${deck.title}" sudah kamu kerjakan. Kembali lagi besok, ya.`
                : `Kamu telah menyelesaikan ${uniqueReviewed} kartu pada deck "${deck.title}" hari ini.`}
            </p>

            {remainingUnlearned.length > 0 && (
              <div className="review-complete-actions" style={{ marginBottom: 12 }}>
                {([5, 10, 20] as const).map((n) => (
                  <Button
                    key={n}
                    className="outline-button"
                    onClick={() => handleLearnMore(n)}
                  >
                    <Icon name="plus" size={16} /> Pelajari lebih +{n} kartu baru
                  </Button>
                ))}
              </div>
            )}
            <div className="review-complete-actions">
              {history.length > 0 && (
                <Button className="outline-button" onClick={handleUndo}>
                  <Icon name="refresh" size={16} /> Batalkan kartu terakhir
                </Button>
              )}
              <Button className="btn-kon" onClick={() => navigate("/beranda")}>
                <Icon name="home" size={16} /> Ke Beranda
              </Button>
              <Button className="outline-button" onClick={() => navigate("/deck")}>
                <Icon name="deck" size={16} /> Lihat Deck Saya
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const base = srsCard ?? initCard(card.id);
  const isNewCard = !srsCard;
  const sessionProgress = computeSessionProgress(queue, pos);
  const progressPct =
    sessionProgress.totalBase > 0
      ? Math.min(100, Math.round((sessionProgress.currentStep / sessionProgress.totalBase) * 100))
      : 0;
  const intervals = previewIntervals(base, Date.now(), {
    desiredRetention: settings.desiredRetention,
  });

  const audioNotice = describeMissingMediaSlot("audio", mediaStatus.audio);
  const sentenceAudioNotice = describeMissingMediaSlot("sentenceAudio", mediaStatus.sentenceAudio);
  const imageNotice = describeMissingMediaSlot("image", mediaStatus.image);

  const handleCardFaceTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (showAnswer) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea, audio")) return;
    setShowAnswer(true);
  };

  return (
    <div className="review-container">
      <header className="review-hud" aria-label="Status sesi ulasan">
        <div className="review-hud-row">
          <div className="review-hud-left">
            <button
              type="button"
              className="review-hud-btn"
              onClick={() => navigate(`/deck/${deck.id}`)}
              aria-label="Kembali ke detail deck"
            >
              <Icon name="arrow-left" size={14} />
              <span>Keluar</span>
            </button>
            <span className="review-hud-title" title={deck.title}>
              {deck.title}
            </span>
          </div>
          <div className="review-hud-actions">
            <button
              type="button"
              className={`review-hud-btn ${settings.furi ? "is-on" : ""}`}
              aria-pressed={settings.furi}
              onClick={() => updateSettings({ furi: !settings.furi })}
              title="Tampilkan atau sembunyikan furigana"
            >
              <span lang="ja">ふりがな</span>
              <span>{settings.furi ? "Aktif" : "Mati"}</span>
            </button>
            <button
              type="button"
              className="review-hud-btn"
              disabled={history.length === 0}
              onClick={handleUndo}
              aria-label="Batalkan kartu terakhir"
              title="Batalkan kartu terakhir (Ctrl+Z)"
            >
              <Icon name="refresh" size={14} />
              <span>Batal</span>
            </button>
          </div>
        </div>
        <div className="review-hud-meta">
          <span>
            Kartu {sessionProgress.currentStep} / {sessionProgress.totalBase}
            {sessionProgress.remainingDrills > 0 && ` (+${sessionProgress.remainingDrills} ulangan)`}
          </span>
          <span>{progressPct}%</span>
        </div>
        <div
          className="review-hud-bar"
          role="progressbar"
          aria-label="Progres sesi ulasan"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${progressPct}%` }} />
        </div>
      </header>

      <div
        className="review-stage"
        data-review-step={sessionProgress.currentStep}
        data-review-total={sessionProgress.totalBase}
      >
        <span className="sr-only review-count" aria-live="off">
          {sessionProgress.currentStep} / {sessionProgress.totalBase}
          {sessionProgress.remainingDrills > 0 && ` (+${sessionProgress.remainingDrills} ulangan)`}
        </span>

        <div
          className={`review-card-front${!showAnswer ? " is-flippable" : ""}`}
          onClick={handleCardFaceTap}
          data-flippable={!showAnswer ? "true" : "false"}
        >
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            {card.subdeck && <span className="rv-subdeck-badge">{card.subdeck}</span>}
            {isNewCard && <span className="rv-new">Kartu baru</span>}
          </div>
          {(settings.furi || showAnswer) && card.reading && <small className="review-reading" lang="ja">{card.reading}</small>}
          <div className="review-word-row">
            <h1 className="review-word" lang="ja">{card.word}</h1>
            <button
              className={`review-audio-btn ${playing === "word" ? "rv-playing" : ""}`}
              onClick={() => (playing === "word" ? stopAudio() : play("word"))}
              aria-label={audioNotice ? "Putar pengucapan kata (suara sistem)" : "Putar audio"}
              title={audioNotice ? audioNotice.text : "Putar pengucapan kata (R)"}
            >
              <Icon name="volume" size={22} />
            </button>
          </div>
          {audioNotice && (
            <p className="rv-missing-media" role="note" aria-live="polite">
              <span>{audioNotice.text}</span>
              {audioNotice.canRetry && (
                <button
                  type="button"
                  className="rv-retry-btn"
                  onClick={() => setMediaRetryTick((n) => n + 1)}
                >
                  Coba lagi
                </button>
              )}
            </p>
          )}
          {!showAnswer && (
            <p className="review-tap-hint" aria-hidden="true">
              Ketuk kartu untuk melihat jawaban
            </p>
          )}
          {showAnswer && (
            <div className="review-answer">
              {card.image && (
                <div className={`rv-media-frame${media.image ? " is-ready" : ""}`}>
                  {media.image ? (
                    <img
                      className="rv-image"
                      src={media.image}
                      alt=""
                      onError={() => {
                        setMedia((prev) => ({ ...prev, image: undefined }));
                        setMediaStatus((prev) => ({ ...prev, image: "failed" }));
                      }}
                    />
                  ) : imageNotice ? (
                    <p className="rv-missing-media" role="note" aria-live="polite">
                      <Icon name="eye" size={13} /> <span>{imageNotice.text}</span>
                      {imageNotice.canRetry && (
                        <button
                          type="button"
                          className="rv-retry-btn"
                          onClick={() => setMediaRetryTick((n) => n + 1)}
                        >
                          Coba lagi
                        </button>
                      )}
                    </p>
                  ) : null}
                </div>
              )}
              {card.meaning && <p className="review-meaning" dangerouslySetInnerHTML={{ __html: sanitizeInline(card.meaning) }} />}
              {(card.sentence || card.translation) && (
                <div className="review-context">
                  {card.sentence && (
                    <div className="rv-sentence-row">
                      <p className="review-sentence" lang="ja" dangerouslySetInnerHTML={{ __html: renderJapanese(sanitizeInline(card.sentence), settings.furi) }} />
                      <button
                        className={`rv-mini-audio ${playing === "sentence" ? "rv-playing" : ""}`}
                        onClick={() => play("sentence")}
                        aria-label="Putar audio kalimat"
                        title={sentenceAudioNotice ? sentenceAudioNotice.text : "Dengarkan kalimat"}
                      >
                        <Icon name="volume" size={15} />
                      </button>
                    </div>
                  )}
                  {sentenceAudioNotice && (
                    <p className="rv-missing-media" role="note" aria-live="polite">
                      <span>{sentenceAudioNotice.text}</span>
                      {sentenceAudioNotice.canRetry && (
                        <button
                          type="button"
                          className="rv-retry-btn"
                          onClick={() => setMediaRetryTick((n) => n + 1)}
                        >
                          Coba lagi
                        </button>
                      )}
                    </p>
                  )}
                  {card.translation && <p className="review-translation" dangerouslySetInnerHTML={{ __html: sanitizeInline(card.translation) }} />}
                </div>
              )}
            </div>
          )}
        </div>

        {!showAnswer ? (
          <Button className="review-show" onClick={() => setShowAnswer(true)}>
            <Icon name="eye" size={18} /> Tampilkan jawaban <kbd className="rv-kbd">Spasi</kbd>
          </Button>
        ) : (
          <div className="review-actions">
            <p className="review-prompt">Seberapa baik kamu mengingat kata ini?</p>
            <ReviewGradeButtons
              isDrill={Boolean(card.isDrill)}
              intervals={intervals}
              onGrade={answer}
            />
          </div>
        )}
      </div>
    </div>
  );
}
