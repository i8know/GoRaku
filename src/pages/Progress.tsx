import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Icon, PageHead, Tabs } from "../ui";
import { jlptDyeStep } from "../lib/dye";
import { deckDexie, type ReviewLogEntry } from "../lib/deckDb";
import { forecast, forecastLabels, forecastNew } from "../lib/deckStats";
import {
  buildDailyReviewCounts,
  computeCumulativeLearnedSeries,
  computeHeatmap16Weeks,
  computeJlptProgress,
  computeRangeMetrics,
  computeSourceMix,
  computeStreaks,
  isMatureCard,
  type SeriesPoint,
} from "../core/progressStats";
import { useAppStore } from "../store/useAppStore";
import { useReviewStore } from "../store/useReviewStore";

const ranges = ["7 hari", "30 hari", "90 hari"] as const;
type R = (typeof ranges)[number];

const RANGE_DAYS: Record<R, number> = {
  "7 hari": 7,
  "30 hari": 30,
  "90 hari": 90,
};

function formatDeltaComparison(current: number, previous: number, unit = ""): string {
  if (previous <= 0) {
    return current > 0 ? "Periode aktif pertama" : "Belum ada ulasan pada periode ini";
  }
  const diff = current - previous;
  if (diff === 0) return "Sama dengan periode sebelumnya";
  const prefix = diff > 0 ? "naik" : "turun";
  return `${prefix} ${Math.abs(diff).toLocaleString("id-ID")}${unit} vs periode lalu`;
}

function formatRetentionComparison(current: number | null, previous: number | null): string {
  if (current === null) return "Mulai review untuk menghitung retensi";
  if (previous === null) return "Data periode sebelumnya belum tersedia";
  const diff = current - previous;
  if (diff === 0) return "Stabil dibanding periode lalu";
  return `${diff > 0 ? "naik" : "turun"} ${Math.abs(diff)} poin vs periode lalu`;
}

function Line({
  pts,
  activeIdx,
  onActiveIdx,
}: {
  pts: readonly SeriesPoint[];
  activeIdx: number | null;
  onActiveIdx: (idx: number | null) => void;
}) {
  const gradId = useId();
  const W = 600;
  const H = 190;
  const pad = 14;
  const values = pts.map((p) => p.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const min = Math.max(0, rawMin - Math.max(2, Math.round((rawMax - rawMin) * 0.15)));
  const max = Math.max(min + 1, rawMax + Math.max(2, Math.round((rawMax - rawMin) * 0.12)));

  const xy = pts.map((p, i) => [
    pts.length === 1 ? W / 2 : pad + (i * (W - pad * 2)) / (pts.length - 1),
    H - pad - ((p.value - min) / (max - min)) * (H - pad * 2),
  ]);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const last = xy[xy.length - 1];
  const selIdx = activeIdx !== null && activeIdx < pts.length ? activeIdx : pts.length - 1;
  const selPt = xy[selIdx] ?? last;
  const tooltipPt = activeIdx !== null && activeIdx < xy.length ? xy[activeIdx] : null;
  const tooltipPoint = activeIdx !== null && activeIdx < pts.length ? pts[activeIdx] : null;
  const pctX = tooltipPt ? (tooltipPt[0] / W) * 100 : 0;
  const pctY = tooltipPt ? (tooltipPt[1] / H) * 100 : 0;
  const translateX = pctX < 14 ? "0%" : pctX > 86 ? "-100%" : "-50%";

  return (
    <div className="pr-chart-wrap" onMouseLeave={() => onActiveIdx(null)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pr-line"
        role="img"
        aria-label="Grafik pertumbuhan kumulatif kartu yang dipelajari"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#12284A" stopOpacity="0.22" />
            <stop offset="55%" stopColor="#1F5C85" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#1F5C85" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} />
        ))}
        {xy.length > 1 && (
          <path d={`${d} L${last[0]} ${H} L${xy[0][0]} ${H} Z`} fill={`url(#${gradId})`} />
        )}
        {xy.length > 1 && <path d={d} className="stroke" />}
        <line
          x1={selPt[0]}
          x2={selPt[0]}
          y1={pad}
          y2={H - pad}
          className="pr-cursor-line"
        />
        {xy.map(([x, y], i) => {
          const isSel = i === selIdx;
          const pt = pts[i];
          const label = `${pt.label}: ${pt.value.toLocaleString("id-ID")} kartu`;
          return (
            <g
              key={pt.dateKey || i}
              role="button"
              tabIndex={0}
              aria-label={label}
              className="cursor-pointer"
              onMouseEnter={() => onActiveIdx(i)}
              onFocus={() => onActiveIdx(i)}
              onBlur={() => onActiveIdx(null)}
              onClick={() => onActiveIdx(i)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onActiveIdx(i);
                }
              }}
            >
              <circle cx={x} cy={y} r={14} className="pr-dot-hit" />
              <circle cx={x} cy={y} r={7.5} className="pr-dot-focus" />
              <circle cx={x} cy={y} r={isSel ? 4.5 : 3} className={`pr-dot${isSel ? " is-active" : ""}`} />
            </g>
          );
        })}
      </svg>

      {tooltipPt && tooltipPoint && activeIdx !== null && (
        <div
          role="tooltip"
          className="pr-tooltip"
          style={{
            left: `${pctX}%`,
            top: `${pctY}%`,
            transform: `translate(${translateX}, -130%)`,
          }}
        >
          <span className="pr-tooltip-sub">{tooltipPoint.label}</span>
          <span>{tooltipPoint.value.toLocaleString("id-ID")} kartu</span>
        </div>
      )}
    </div>
  );
}

export default function ProgressPage() {
  const navigate = useNavigate();
  const [range, setRange] = useState<R>("7 hari");
  const [hoverPtIdx, setHoverPtIdx] = useState<number | null>(null);
  const [hoverHeatIdx, setHoverHeatIdx] = useState<number | null>(null);
  const [logs, setLogs] = useState<ReviewLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const decks = useAppStore((s) => s.decks);
  const settings = useAppStore((s) => s.settings);
  const deckLimits = useAppStore((s) => s.deckLimits);
  const srsCards = useReviewStore((s) => s.srsCards);
  const newIntroduced = useReviewStore((s) => s.newIntroduced);
  const activity = useReviewStore((s) => s.activity);

  const loadReviewLogs = useCallback(async () => {
    setLoadingLogs(true);
    setLoadError(null);
    try {
      const rows = await deckDexie.reviewLogs.toArray();
      setLogs(rows);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Gagal membaca riwayat review lokal dari IndexedDB.",
      );
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    void loadReviewLogs();
  }, [loadReviewLogs, activity]);

  const now = Date.now();
  const rangeDays = RANGE_DAYS[range];

  const realStats = useMemo(() => {
    const parentIds = new Set(decks.filter((d) => d.parentId).map((d) => d.parentId!));
    const leafDecks = decks.filter((d) => !parentIds.has(d.id));
    const totalCardsInDecks = leafDecks.reduce((s, d) => s + d.total, 0);
    let totalStudiedCards = 0;
    let totalMasteredCards = 0;
    for (const deckMap of Object.values(srsCards)) {
      const list = Object.values(deckMap ?? {});
      totalStudiedCards += list.length;
      totalMasteredCards += list.filter(isMatureCard).length;
    }
    return {
      totalDecks: decks.filter((d) => !d.parentId).length,
      totalCardsInDecks,
      totalStudiedCards,
      totalMasteredCards,
    };
  }, [decks, srsCards]);

  const dailyCounts = useMemo(
    () => buildDailyReviewCounts(logs, activity, settings.dayStartHour),
    [logs, activity, settings.dayStartHour],
  );
  const streaks = useMemo(
    () => computeStreaks(dailyCounts, now, settings.dayStartHour),
    [dailyCounts, now, settings.dayStartHour],
  );
  const rangeMetrics = useMemo(
    () => computeRangeMetrics(logs, rangeDays, now, settings.dayStartHour),
    [logs, rangeDays, now, settings.dayStartHour],
  );
  const learnedSeries = useMemo(
    () => computeCumulativeLearnedSeries(logs, rangeDays, now, settings.dayStartHour),
    [logs, rangeDays, now, settings.dayStartHour],
  );
  const heatCells = useMemo(
    () => computeHeatmap16Weeks(dailyCounts, now, settings.dayStartHour),
    [dailyCounts, now, settings.dayStartHour],
  );
  const jlptProgress = useMemo(
    () => computeJlptProgress(decks, srsCards),
    [decks, srsCards],
  );
  const sourceMix = useMemo(
    () => computeSourceMix(decks, srsCards),
    [decks, srsCards],
  );
  const forecastBars = useMemo(() => {
    const rev = forecast(Object.values(srsCards), 7, now, settings.dayStartHour);
    const fresh = forecastNew(decks, srsCards, newIntroduced, settings, 7, now, deckLimits);
    const labels = forecastLabels(7, now, settings.dayStartHour);
    const totals = rev.map((r, i) => r + (fresh[i] ?? 0));
    const maxVal = Math.max(1, ...totals);
    return totals.map((count, i) => ({
      count,
      reviewCount: rev[i] ?? 0,
      newCount: fresh[i] ?? 0,
      label: labels[i] ?? "",
      heightPct: count === 0 ? 4 : Math.max(10, Math.round((count / maxVal) * 100)),
    }));
  }, [decks, srsCards, newIntroduced, settings, deckLimits, now]);

  const firstDeckId = useMemo(() => {
    const root = decks.find((d) => !d.parentId) ?? decks[0];
    return root?.id ?? null;
  }, [decks]);

  const selectedPtIndex =
    learnedSeries.length > 0
      ? hoverPtIdx !== null && hoverPtIdx < learnedSeries.length
        ? hoverPtIdx
        : learnedSeries.length - 1
      : 0;
  const selectedPt = learnedSeries[selectedPtIndex];

  const cards = [
    {
      l: "Kartu direview",
      v: rangeMetrics.cardsReviewed.toLocaleString("id-ID"),
      note: formatDeltaComparison(rangeMetrics.cardsReviewed, rangeMetrics.prevCardsReviewed),
    },
    {
      l: "Retensi rata-rata",
      v: rangeMetrics.retentionPct !== null ? `${rangeMetrics.retentionPct}%` : "Belum ada",
      note: formatRetentionComparison(rangeMetrics.retentionPct, rangeMetrics.prevRetentionPct),
    },
    {
      l: "Hari aktif belajar",
      v: `${rangeMetrics.activeDays} / ${rangeDays}`,
      note: formatDeltaComparison(rangeMetrics.activeDays, rangeMetrics.prevActiveDays, " hari"),
    },
    {
      l: "Kartu baru dimulai",
      v: rangeMetrics.newCards.toLocaleString("id-ID"),
      note: formatDeltaComparison(rangeMetrics.newCards, rangeMetrics.prevNewCards),
    },
  ];

  const activeHeatInfo = useMemo(() => {
    if (hoverHeatIdx === null) return null;
    const cell = heatCells[hoverHeatIdx];
    if (!cell) return null;
    if (cell.isFuture) return `${cell.dateKey} (${cell.dayName}): hari mendatang`;
    return `${cell.dateKey} (${cell.dayName}): ${cell.count.toLocaleString("id-ID")} kartu diulas`;
  }, [hoverHeatIdx, heatCells]);

  const hasAnyHistory = logs.length > 0 || realStats.totalStudiedCards > 0;
  const hasAnyJlptDeck = jlptProgress.some((j) => j.total > 0);

  return (
    <>
      <PageHead
        eyebrow="PERKEMBANGAN"
        title="Progres"
        accent="belajar"
        copy="Rekam jejak nyata dari sesi review FSRS dan penguasaan dekmu setiap hari."
      >
        <Tabs
          items={ranges}
          value={range}
          onChange={(r) => {
            setRange(r);
            setHoverPtIdx(null);
          }}
        />
      </PageHead>

      {loadError && (
        <section
          role="alert"
          className="mb-5 rounded-md border border-[rgba(185,60,34,0.35)] bg-[rgba(185,60,34,0.06)] px-5 py-4 flex items-center justify-between gap-4 flex-wrap text-xs"
        >
          <div className="flex items-start gap-2.5">
            <Icon name="alert" size={16} className="text-[var(--shu)] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[var(--shu)] block">Riwayat review gagal dimuat</strong>
              <span className="text-[var(--tinta)]">{loadError}</span>
            </div>
          </div>
          <Button className="outline-button" onClick={() => void loadReviewLogs()}>
            <Icon name="refresh" size={14} /> Muat ulang
          </Button>
        </section>
      )}

      {loadingLogs ? (
        <section
          role="status"
          aria-live="polite"
          className="mb-5 rounded-md border border-[var(--garis)] bg-[var(--panel)] px-5 py-8 text-center text-sm text-[var(--tinta-2)]"
        >
          Memuat riwayat review lokal…
        </section>
      ) : (
        <>
          <section className="pr-kpis pr-kpis-aizome">
            {cards.map((c) => (
              <article key={c.l}>
                <strong>{c.v}</strong>
                <small>{c.l}</small>
                <em>{c.note}</em>
              </article>
            ))}
          </section>

          <section className="mb-5 rounded-md border border-[var(--garis)] bg-[var(--panel)] px-5 py-3.5 flex items-center justify-between gap-4 flex-wrap text-xs">
            <div className="flex items-center gap-2.5">
              <span
                className="w-7 h-7 rounded bg-[var(--mizu-soft)] text-[var(--kon)] grid place-items-center"
                aria-hidden="true"
              >
                <Icon name="check" size={15} />
              </span>
              <div>
                <strong className="text-[var(--tinta)]">Status Koleksi &amp; SRS Aktif:</strong>{" "}
                <span className="text-[var(--tinta-2)]">
                  {realStats.totalDecks} deck induk • {realStats.totalCardsInDecks.toLocaleString("id-ID")} total kartu
                </span>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span>
                Sudah dipelajari: <strong className="text-[var(--kon)]">{realStats.totalStudiedCards.toLocaleString("id-ID")} kartu</strong>
              </span>
              <span>
                Dikuasai (matang): <strong className="text-[var(--ai)]">{realStats.totalMasteredCards.toLocaleString("id-ID")} kartu</strong>
              </span>
            </div>
          </section>

          {!hasAnyHistory && (
            <section
              className="mb-5 rounded-md border border-[var(--garis)] bg-[var(--panel)] px-6 py-5 flex items-center justify-between gap-4 flex-wrap"
              aria-label="Belum ada riwayat ulasan"
            >
              <div>
                <h2 className="text-base font-serif font-bold text-[var(--kon)] m-0">
                  Belum ada riwayat sesi review
                </h2>
                <p className="text-xs text-[var(--tinta-2)] m-0 mt-1">
                  Selesaikan satu sesi review SRS agar grafik pertumbuhan kosakata, retensi, dan peta konsistensi terisi otomatis dari belajarmu.
                </p>
              </div>
              <Button
                className="pg-primary"
                onClick={() => navigate(firstDeckId ? `/deck/${firstDeckId}/review` : "/deck")}
              >
                <Icon name="play" size={15} /> Mulai sesi review pertama
              </Button>
            </section>
          )}
        </>
      )}

      <div className="pr-row">
        <section className="pr-panel pr-panel-aizome pr-wide">
          <div className="section-heading compact">
            <div>
              <h2>Kartu unik yang sudah dipelajari</h2>
            </div>
            {selectedPt && (
              <span className="goal">
                {selectedPt.label}: {selectedPt.value.toLocaleString("id-ID")} kartu
              </span>
            )}
          </div>
          {learnedSeries.length > 0 ? (
            <>
              <Line pts={learnedSeries} activeIdx={hoverPtIdx} onActiveIdx={setHoverPtIdx} />
              <div className="pr-axis pr-axis-aizome">
                <span>{range === "7 hari" ? "7 hari lalu" : range === "30 hari" ? "30 hari lalu" : "90 hari lalu"}</span>
                <span>Hari ini</span>
              </div>
            </>
          ) : (
            <div className="py-10 text-center text-xs text-[var(--tinta-2)]">
              <p className="m-0 mb-3">
                Belum ada kartu yang tercatat pada rentang {range}. Mulai ulasan di salah satu deck untuk membentuk grafik pertumbuhanmu.
              </p>
              <Button
                className="outline-button"
                onClick={() => navigate(firstDeckId ? `/deck/${firstDeckId}/review` : "/deck")}
              >
                Buka sesi review
              </Button>
            </div>
          )}
        </section>

        <section className="pr-panel pr-panel-aizome">
          <div className="section-heading compact">
            <div>
              <h2>Kemajuan level JLPT</h2>
            </div>
          </div>
          {hasAnyJlptDeck ? (
            <ul className="pr-jlpt pr-jlpt-aizome">
              {jlptProgress.map((j) => {
                const step = jlptDyeStep(j.lv);
                return (
                  <li key={j.lv}>
                    <b className={`pr-jlpt-badge dye-${step}`}>{j.lv}</b>
                    <div
                      className="dye-bar"
                      data-step={step}
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={j.pct}
                      aria-label={`Kemajuan ${j.lv}: ${j.pct}%`}
                    >
                      <i style={{ width: `${j.pct}%` }} />
                    </div>
                    <small>
                      {j.total > 0
                        ? `${j.mastered.toLocaleString("id-ID")} / ${j.total.toLocaleString("id-ID")} matang`
                        : "Belum ada deck"}
                    </small>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="py-8 text-center text-xs text-[var(--tinta-2)]">
              <p className="m-0 mb-3">
                Belum ada deck berlabel level JLPT (N5 sampai N1). Impor paket `.apkg` atau buat deck dengan level JLPT.
              </p>
              <Button className="outline-button" onClick={() => navigate("/deck")}>
                Kelola Deck
              </Button>
            </div>
          )}
        </section>
      </div>

      <section className="pr-panel pr-panel-aizome pr-heat-wrap">
        <div className="section-heading compact">
          <div>
            <h2>Konsistensi 16 minggu terakhir</h2>
          </div>
          <div className="pr-streaks pr-streaks-aizome items-center">
            {activeHeatInfo && (
              <span className="rounded bg-[var(--mizu-soft)] px-2.5 py-1 text-xs font-bold text-[var(--kon)]">
                {activeHeatInfo}
              </span>
            )}
            <span>
              <Icon name="flame" size={16} /> Streak <b>{streaks.current}</b>
            </span>
            <span>
              Terpanjang <b>{streaks.longest}</b>
            </span>
          </div>
        </div>
        <div
          className="pr-heat"
          role="region"
          aria-label={
            activeHeatInfo
              ? `Peta aktivitas belajar (${activeHeatInfo})`
              : "Peta aktivitas belajar 16 minggu terakhir (arahkan kursor atau gunakan tombol panah untuk menelusuri hari)"
          }
          tabIndex={0}
          onMouseLeave={() => setHoverHeatIdx(null)}
          onBlur={() => setHoverHeatIdx(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowDown") {
              e.preventDefault();
              setHoverHeatIdx((prev) => (prev === null ? 0 : Math.min(heatCells.length - 1, prev + 1)));
            } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
              e.preventDefault();
              setHoverHeatIdx((prev) => (prev === null ? heatCells.length - 1 : Math.max(0, prev - 1)));
            }
          }}
        >
          {heatCells.map((cell, i) => (
            <i
              key={cell.dateKey}
              className={`l${cell.level} transition-transform hover:scale-125${hoverHeatIdx === i ? " ring-2 ring-[var(--kon)]" : ""}`}
              onMouseEnter={() => setHoverHeatIdx(i)}
              title={
                cell.isFuture
                  ? `${cell.dateKey} (${cell.dayName}): hari mendatang`
                  : `${cell.dateKey} (${cell.dayName}): ${cell.count} kartu diulas`
              }
            />
          ))}
        </div>
        <div className="pr-legend pr-legend-aizome">
          Sedikit <i className="l0" /><i className="l1" /><i className="l2" /><i className="l3" /><i className="l4" /> Banyak
        </div>
      </section>

      <div className="pr-row pr-row-b">
        <section className="pr-panel pr-panel-aizome">
          <div className="section-heading compact">
            <div>
              <h2>Prakiraan review 7 hari ke depan</h2>
            </div>
          </div>
          <div className="pr-forecast pr-forecast-aizome">
            {forecastBars.map((bar, i) => (
              <div
                key={i}
                title={`${bar.label}: ${bar.count} kartu (${bar.reviewCount} ulasan, ${bar.newCount} baru)`}
              >
                <span>{bar.count}</span>
                <i style={{ height: `${bar.heightPct}%` }} className={i === 0 ? "today" : ""} />
                <small>{bar.label}</small>
              </div>
            ))}
          </div>
        </section>

        <section className="pr-panel pr-panel-aizome">
          <div className="section-heading compact">
            <div>
              <h2>
                {sourceMix.basis === "studied"
                  ? "Sebaran kartu yang dipelajari"
                  : "Sebaran koleksi deck saat ini"}
              </h2>
            </div>
          </div>
          {sourceMix.items.length > 0 ? (
            <>
              <div className="pr-stack">
                {sourceMix.items.map((s) => (
                  <i
                    key={s.name}
                    style={{ width: `${s.pct}%`, background: s.color }}
                    title={`${s.name}: ${s.count.toLocaleString("id-ID")} kartu (${s.pct}%)`}
                  />
                ))}
              </div>
              <ul className="pr-mix pr-mix-aizome">
                {sourceMix.items.map((s) => (
                  <li key={s.name}>
                    <i style={{ background: s.color }} />
                    {s.name}
                    <b>{s.pct}%</b>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="py-8 text-center text-xs text-[var(--tinta-2)]">
              Belum ada deck aktif untuk dihitung komposisi sumbernya.
            </div>
          )}
        </section>
      </div>
    </>
  );
}
