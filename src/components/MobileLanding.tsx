import { useState } from "react";
import { Link } from "react-router-dom";
import { BrandMark, Icon } from "../ui";
import { speakJapanese } from "../lib/tts";

type ReaderPaperTheme = "light" | "sepia" | "dark";

const DEINFLECTION_TAGS = [
  "kausatif (-させる)",
  "pasif (-られる)",
  "lampau (-なかった)",
] as const;

const PAPER_THEMES: ReadonlyArray<{ id: ReaderPaperTheme; label: string }> = [
  { id: "light", label: "和紙" },
  { id: "sepia", label: "琥珀" },
  { id: "dark", label: "墨" },
];

export default function MobileLanding() {
  const [paperTheme, setPaperTheme] = useState<ReaderPaperTheme>("light");
  const [furiganaOn, setFuriganaOn] = useState(true);
  const [minedPreview, setMinedPreview] = useState(false);

  const sheetPalette =
    paperTheme === "dark"
      ? {
          bg: "#171A18",
          fg: "#EBE7DF",
          muted: "#B8C7D1",
          border: "#323C38",
          pillBg: "#233039",
          pillFg: "#D9E8EF",
          accent: "#8EC2DC",
          mineBg: "#1F5C85",
          mineFg: "#FFFFFF",
          speakBg: "#1E2624",
        }
      : paperTheme === "sepia"
        ? {
            bg: "#F3EAD6",
            fg: "#2B231A",
            muted: "#5E4E3D",
            border: "#D9C8AD",
            pillBg: "#E6D9BF",
            pillFg: "#17406A",
            accent: "#17406A",
            mineBg: "#12284A",
            mineFg: "#FFFFFF",
            speakBg: "#ECE1C9",
          }
        : {
            bg: "#FFFFFF",
            fg: "#14202B",
            muted: "#44566A",
            border: "#E1E9EE",
            pillBg: "#DCE8F0",
            pillFg: "#17406A",
            accent: "#1F5C85",
            mineBg: "#12284A",
            mineFg: "#FFFFFF",
            speakBg: "#F4F7F9",
          };

  return (
    <div className="mobile-landing washi">
      <header className="mobile-landing-header">
        <div className="mobile-landing-header-inner">
          <div className="mobile-landing-brand">
            <BrandMark size={34} />
            <strong className="mobile-landing-brand-name">GoRaku</strong>
            <span className="mobile-landing-brand-jp" lang="ja">
              語楽
            </span>
          </div>
        </div>
      </header>

      <main id="main-content" className="mobile-landing-main">
        <section className="mobile-landing-hero">
          <h1 className="mobile-landing-title">
            Baca karya asli Jepang, simpan kosakata langsung ke ingatan
          </h1>
          <p className="mobile-landing-sub">
            Novel EPUB dan manga OCR, kamus offline Yomitan, flashcard FSRS kompatibel Anki
            (.apkg), serta latihan JLPT N5 hingga N1. Tetap aktif di ponsel tanpa internet.
          </p>

          <div className="mobile-landing-cta">
            <Link to="/login?mode=register" className="mobile-landing-btn-primary">
              <span>Mulai Belajar Gratis</span>
              <Icon name="arrow" size={16} />
            </Link>
            <Link to="/login" className="mobile-landing-btn-secondary">
              Masuk ke Akun
            </Link>
          </div>
        </section>

        <section
          className="mobile-landing-bunko"
          aria-label="Pratinjau pembaca novel dan kamus Yomitan"
        >
          <div className="mobile-landing-bunko-bar">
            <span lang="ja" className="mobile-landing-bunko-meta">
              文庫判 · 四十二頁
            </span>
            <div className="mobile-landing-theme-group" role="group" aria-label="Tema kertas baca">
              {PAPER_THEMES.map((theme) => {
                const active = paperTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPaperTheme(theme.id)}
                    className={`mobile-landing-theme-btn${active ? " is-active" : ""}`}
                  >
                    <span className="mobile-landing-theme-pill">{theme.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="mobile-landing-bunko-sheet"
            style={{
              backgroundColor: sheetPalette.bg,
              color: sheetPalette.fg,
              borderColor: sheetPalette.border,
            }}
          >
            <div className="mobile-landing-sheet-head">
              <span
                lang="ja"
                className="mobile-landing-sheet-book"
                style={{ color: sheetPalette.muted }}
              >
                夏目漱石『吾輩は猫である』
              </span>
              <button
                type="button"
                aria-pressed={furiganaOn}
                onClick={() => setFuriganaOn((v) => !v)}
                className="mobile-landing-rubi-btn"
              >
                <span
                  className="mobile-landing-rubi-pill"
                  style={{
                    backgroundColor: sheetPalette.pillBg,
                    color: sheetPalette.pillFg,
                  }}
                >
                  {furiganaOn ? "ルビ ON" : "ルビ OFF"}
                </span>
              </button>
            </div>

            <p lang="ja" className="mobile-landing-excerpt">
              {furiganaOn ? (
                <>
                  <ruby>
                    昨日<rt>きのう</rt>
                  </ruby>
                  は
                  <ruby>
                    野菜<rt>やさい</rt>
                  </ruby>
                  を「
                  <ruby>
                    食<rt>た</rt>
                  </ruby>
                  べさせられなかった」ので、
                  <ruby>
                    少<rt>すこ</rt>
                  </ruby>
                  し
                  <ruby>
                    困<rt>こま</rt>
                  </ruby>
                  っていたようだった。
                </>
              ) : (
                "昨日は野菜を「食べさせられなかった」ので、少し困っていたようだった。"
              )}
            </p>

            <hr
              className="mobile-landing-divider"
              style={{ borderColor: sheetPalette.border }}
            />

            <div className="mobile-landing-entry-head">
              <div className="mobile-landing-entry-term">
                <strong lang="ja" className="mobile-landing-entry-word">
                  食べる
                </strong>
                <span
                  lang="ja"
                  className="mobile-landing-entry-reading"
                  style={{ color: sheetPalette.accent }}
                >
                  たべる · [2]
                </span>
              </div>
              <span className="mobile-landing-jlpt-badge">N5</span>
            </div>

            <div className="mobile-landing-tags">
              {DEINFLECTION_TAGS.map((tag) => (
                <span
                  key={tag}
                  className="mobile-landing-tag"
                  style={{
                    backgroundColor: sheetPalette.pillBg,
                    color: sheetPalette.pillFg,
                  }}
                >
                  {tag}
                </span>
              ))}
            </div>

            <p
              className="mobile-landing-meaning"
              style={{ color: sheetPalette.muted }}
            >
              1. makan; mengonsumsi · 2. hidup dari
            </p>

            <div className="mobile-landing-sheet-actions">
              <button
                type="button"
                onClick={() => setMinedPreview((v) => !v)}
                aria-pressed={minedPreview}
                className="mobile-landing-mine-btn"
                style={{
                  backgroundColor: minedPreview ? "#1F5C85" : sheetPalette.mineBg,
                  color: sheetPalette.mineFg,
                }}
              >
                {minedPreview ? (
                  <>
                    <Icon name="check" size={15} />
                    <span>Tersimpan di Sub-deck N5</span>
                  </>
                ) : (
                  "Tambang ke Sub-deck N5"
                )}
              </button>
              <button
                type="button"
                onClick={() => speakJapanese("たべる")}
                aria-label="Dengarkan pengucapan 食べる"
                title="Dengarkan pengucapan 食べる"
                className="mobile-landing-speak-btn"
                style={{
                  backgroundColor: sheetPalette.speakBg,
                  color: sheetPalette.fg,
                  borderColor: sheetPalette.border,
                }}
              >
                <Icon name="volume" size={16} />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="px-4 py-6 mt-4 border-t border-[var(--garis)] text-center text-xs text-[var(--tinta-2)]">
        <nav aria-label="Tautan hukum dan lisensi" className="flex items-center justify-center gap-2 flex-wrap">
          <Link
            to="/privasi"
            className="inline-flex items-center min-h-[44px] px-3 text-[var(--tinta-2)] hover:text-[var(--ai)] no-underline font-semibold"
          >
            Kebijakan Privasi
          </Link>
          <Link
            to="/syarat"
            className="inline-flex items-center min-h-[44px] px-3 text-[var(--tinta-2)] hover:text-[var(--ai)] no-underline font-semibold"
          >
            Syarat Penggunaan
          </Link>
          <Link
            to="/license"
            className="inline-flex items-center min-h-[44px] px-3 text-[var(--tinta-2)] hover:text-[var(--ai)] no-underline font-semibold"
          >
            Atribusi &amp; Lisensi
          </Link>
        </nav>
        <p className="m-0 mt-1 text-[var(--teks-redup)]">© 2026 GoRaku (語楽)</p>
      </footer>
    </div>
  );
}
