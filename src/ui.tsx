import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { deckTileGlyph, dyeStep, type DyeStep } from "./lib/dye";

export type IconName =
  | "home" | "cards" | "mine" | "book" | "chart" | "settings" | "search" | "bell" | "plus"
  | "arrow" | "flame" | "clock" | "play" | "close" | "check" | "filter" | "star" | "volume"
  | "target" | "trash" | "sparkle" | "grid" | "list" | "upload" | "bookmark" | "user" | "calendar"
  | "edit" | "bolt" | "lock" | "key" | "download" | "refresh" | "alert" | "deck" | "arrow-left" | "eye" | "eye-off"
  | "chevron-down" | "chevron-up" | "logout" | "more" | "offline" | "sun" | "moon";

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  const paths: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9" /><path d="M9 20v-6h6v6" /></>,
    cards: <><rect x="4" y="5" width="15" height="16" rx="2" /><path d="M8 5V3h11a2 2 0 0 1 2 2v12h-2" /><path d="M8 10h7M8 14h5" /></>,
    mine: <><path d="M12 3v3M4.2 7.5l2.6 1.4M19.8 7.5l-2.6 1.4M5 17h14" /><path d="M8 17v-5a4 4 0 0 1 8 0v5M7 21h10" /></>,
    book: <><path d="M4 4.5A3.5 3.5 0 0 1 7.5 3H11v16H7.5A3.5 3.5 0 0 0 4 20.5Z" /><path d="M20 4.5A3.5 3.5 0 0 0 16.5 3H13v16h3.5a3.5 3.5 0 0 1 3.5 1.5Z" /></>,
    chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H3v-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6V3h4v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    arrow: <><path d="M5 12h14M14 7l5 5-5 5" /></>,
    flame: <path d="M12.5 2.5c.7 4.2-3.8 5.3-2 9 1-1.5 2-2 3.5-2.5.2 3 2.5 3.7 2.5 6.5a4.5 4.5 0 0 1-9 0c0-4 3-6 5-13Z" />,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    play: <path d="m9 7 8 5-8 5Z" />,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    check: <path d="m5 12 4 4L19 6" />,
    filter: <path d="M4 6h16M7 12h10M10 18h4" />,
    star: <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.4l6.1-.8Z" />,
    volume: <><path d="M4 9v6h4l5 4V5L8 9Z" /><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" /></>,
    target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
    trash: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
    sparkle: <path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3" />,
    grid: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>,
    list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
    upload: <><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v4h16v-4" /></>,
    bookmark: <path d="M6 3h12v18l-6-4-6 4Z" />,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
    edit: <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15H9v-3L18.5 2.5Z" /></>,
    bolt: <path d="M13 2L3 14h8l-1 8 10-12h-8l1-8Z" />,
    lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4M12 16v2" /></>,
    key: <><path d="M21 15a2 2 0 0 1-2 2h-2l-1 1v2l-2 2H2v-5a2 2 0 0 1 2-2h6l4-4" /><circle cx="17" cy="15" r="1" /></>,
    download: <><path d="M12 17v-7M7 12l5 5 5-5M4 20h16" /></>,
    refresh: <><path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36M20.49 15A9 9 0 0 1 5.64 19.36" /></>,
    alert: <><path d="M12 2L2 20h20L12 2Z" /><path d="M12 9v4M12 17h.01" /></>,
    deck: <><rect x="3" y="3" width="9" height="9" /><rect x="12" y="3" width="9" height="9" /><rect x="3" y="12" width="9" height="9" /><rect x="12" y="12" width="9" height="9" /></>,
    "arrow-left": <><path d="M19 12H5M12 19l-7-7 7-7" /></>,
    eye: <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" /><circle cx="12" cy="12" r="3" /></>,
    "eye-off": <><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94" /><path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" /><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" /><path d="M1 1l22 22" /></>,
    "chevron-down": <path d="m6 9 6 6 6-6" />,
    "chevron-up": <path d="m18 15-6-6-6 6" />,
    logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>,
    more: <><circle cx="5" cy="12" r="1.5" fill="currentColor" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /><circle cx="19" cy="12" r="1.5" fill="currentColor" /></>,
    offline: <><path d="M2 2 22 22" /><path d="M8.5 16.5a5 5 0 0 1 7 0" /><path d="M5 12.859a10 10 0 0 1 5.17-2.69" /><path d="M19 12.859a10 10 0 0 0-2.007-1.523" /><path d="M2 8.82a15 15 0 0 1 4.177-2.643" /><path d="M22 8.82a15 15 0 0 0-11.288-3.764" /><circle cx="12" cy="20" r="1" fill="currentColor" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>,
    moon: <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export function Button({
  children, className = "", onClick, ariaLabel, ariaExpanded, ariaPressed, title, type = "button", disabled, style,
}: {
  children: ReactNode; className?: string; onClick?: (e: MouseEvent<HTMLButtonElement>) => void; ariaLabel?: string; ariaExpanded?: boolean; ariaPressed?: boolean; title?: string; type?: "button" | "submit"; disabled?: boolean; style?: React.CSSProperties;
}) {
  return <button type={type} className={className} onClick={onClick} aria-label={ariaLabel} aria-expanded={ariaExpanded} aria-pressed={ariaPressed} title={title} disabled={disabled} style={style}>{children}</button>;
}

export function PageHead({ eyebrow, title, accent, copy, children }: { eyebrow: string; title: string; accent?: string; copy: string; children?: ReactNode }) {
  return (
    <section className="pg-head">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title} {accent && <span>{accent}</span>}</h1>
        <p className="welcome-copy">{copy}</p>
      </div>
      {children && <div className="pg-head-actions">{children}</div>}
    </section>
  );
}

export function Tabs<T extends string>({ items, value, onChange }: { items: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="pg-tabs" role="tablist">
      {items.map((it) => (
        <button key={it} type="button" role="tab" aria-selected={value === it} className={value === it ? "on" : ""} onClick={() => onChange(it)}>{it}</button>
      ))}
    </div>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`pg-toggle ${on ? "on" : ""}`}
      onClick={() => {
        if (!disabled) onChange(!on);
      }}
    >
      <i />
    </button>
  );
}

/**
 * Ikon merek resmi GoRaku: cap hanko vermilion (`#B93C22`) dengan bingkai putih halus dan glif `語`.
 * Identik dengan `public/favicon.svg`, ikon PWA, dan ikon peluncur Android GoRaku.
 */
export function BrandMark({
  size = 38,
  label,
  className = "",
  style,
}: {
  size?: number;
  label?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const cleanLabel = label?.trim();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`goraku-brand-mark ${className}`.trim()}
      style={{ flexShrink: 0, display: "block", ...style }}
      role={cleanLabel ? "img" : undefined}
      aria-label={cleanLabel || undefined}
      aria-hidden={cleanLabel ? undefined : true}
    >
      <rect width="64" height="64" rx="14" fill="#B93C22" />
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="11"
        stroke="#FFFFFF"
        strokeOpacity="0.48"
        strokeWidth="2"
      />
      <g
        stroke="#FFFFFF"
        strokeWidth="3.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M17.6 13.8 L21.0 18.0" />
        <path d="M11.8 22.6 H26.8" />
        <path d="M14.4 28.8 H24.8" />
        <path d="M14.4 35.0 H24.8" />
        <rect x="14.6" y="41.2" width="10.0" height="8.8" rx="0.5" />
        <path d="M32.0 15.6 H50.4" />
        <path d="M41.2 15.6 L37.8 34.4" />
        <path d="M33.2 24.8 H49.0 V34.4" />
        <path d="M30.0 34.4 H52.4" />
        <rect x="33.4" y="41.2" width="16.2" height="8.8" rx="0.5" />
      </g>
    </svg>
  );
}

/**
 * Cap hanko merah (`--shu`) yang muncul saat sesuatu selesai (mis. sesi selesai atau deck 100% dikuasai).
 * Bawaan bersifat dekoratif (`aria-hidden="true"`). Jika `label` diberikan, beralih menjadi
 * `role="img"` dengan `aria-label` agar bermakna bagi pembaca layar.
 */
export function Hanko({
  char = "済",
  tilt = -6,
  size = 52,
  label,
  className = "",
}: {
  char?: string;
  tilt?: number;
  size?: number;
  label?: string;
  className?: string;
}) {
  const borderW = size >= 84 ? 4.5 : size <= 40 ? 3 : 3.5;
  const radius = size >= 84 ? 8 : 5;
  const fontSize = Math.round(size * 0.56);
  const style = {
    width: `${size}px`,
    height: `${size}px`,
    borderWidth: `${borderW}px`,
    borderRadius: `${radius}px`,
    fontSize: `${fontSize}px`,
    "--hanko-tilt": `${tilt}deg`,
  } as CSSProperties;
  const cleanLabel = label?.trim();

  return (
    <span
      className={`hanko-stamp ${className}`.trim()}
      style={style}
      lang="ja"
      role={cleanLabel ? "img" : undefined}
      aria-label={cleanLabel || undefined}
      aria-hidden={cleanLabel ? undefined : true}
      title={cleanLabel || undefined}
    >
      {char}
    </span>
  );
}

/**
 * Bilah penguasaan berbasis skala celupan indigo (`dyeStep` 0–4) dengan atribut ARIA progressbar.
 */
export function DyeProgress({
  percent,
  label,
  showLabel = true,
  className = "",
}: {
  percent: number;
  label?: string;
  showLabel?: boolean;
  className?: string;
}) {
  const clamped = Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : 0;
  const step = dyeStep(clamped);
  const ariaLabel = label ?? `Penguasaan ${clamped}%`;

  return (
    <div className={`dye-progress-wrap ${className}`.trim()}>
      <div
        className="dye-bar"
        data-step={step}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        aria-label={ariaLabel}
      >
        <i style={{ width: `${clamped}%` }} />
      </div>
      {showLabel && (
        <div className="dye-progress-meta">
          <strong>{clamped}%</strong>
          <span>dikuasai</span>
        </div>
      )}
    </div>
  );
}

/**
 * Ubin kanji 48–56px dengan warna langkah celupan indigo (`.dye-0` .. `.dye-4`)
 * dan tipografi Shippori Mincho 700.
 */
export function DyeTile({
  glyph,
  fallbackTitle,
  step = 2,
  size = 52,
  className = "",
}: {
  glyph: string;
  fallbackTitle?: string;
  step?: DyeStep;
  size?: number;
  className?: string;
}) {
  const displayGlyph = deckTileGlyph(glyph, fallbackTitle);
  const charCount = Array.from(displayGlyph).length;
  const fontSize =
    charCount > 1
      ? Math.max(12, Math.round(size * 0.36))
      : Math.max(15, Math.round(size * 0.48));
  return (
    <span
      className={`dye-tile dye-${step} ${className}`.trim()}
      style={{ width: `${size}px`, height: `${size}px`, fontSize: `${fontSize}px` }}
      lang="ja"
      aria-hidden="true"
    >
      {displayGlyph}
    </span>
  );
}
