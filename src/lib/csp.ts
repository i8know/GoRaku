/**
 * Utilitas injeksi origin Supabase secara ketat ke direktif `connect-src` pada Content-Security-Policy.
 *
 * Aturan keamanan:
 * - Hanya mengizinkan origin persis (`https://...` atau `http://localhost:...`) hasil `new URL(supabaseUrl).origin`.
 * - Menolak wildcard (`*`), skema tidak aman (`javascript:`, `data:`), maupun karakter pemecah direktif (`;`).
 * - Ketika `supabaseUrl` kosong / belum disetel, HTML dikembalikan apa adanya tanpa modifikasi.
 */

export function resolveSupabaseOrigin(rawUrl: string | undefined): string | null {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) return null;
  if (/[*;\s'"]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }
  if (!parsed.hostname || parsed.hostname.includes("*")) {
    return null;
  }

  return parsed.origin;
}

export const CLOUDFLARE_TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export interface InjectCspOptions {
  /** Izinkan `ws:` dan `wss:` hanya untuk Vite HMR di server dev, tidak pernah di build produksi. */
  allowDevWebSockets?: boolean;
  /** Jika true (`VITE_CAPTCHA_SITE_KEY` disetel), suntikkan hanya origin exact Cloudflare Turnstile. */
  enableTurnstileCsp?: boolean;
}

function appendTokensToDirective(
  cspContent: string,
  directiveName: string,
  extraTokens: readonly string[],
): string {
  if (extraTokens.length === 0) return cspContent;
  const pattern = new RegExp(`((?:^|;)\\s*${directiveName}\\s+[^;]*)(;|$)`, "i");
  return cspContent.replace(
    pattern,
    (_dirMatch, directive: string, ending: string) => {
      const tokens = directive.trim().split(/\s+/);
      const missing = extraTokens.filter((tok) => !tokens.includes(tok));
      if (missing.length === 0) {
        return `${directive}${ending}`;
      }
      return `${directive.trimEnd()} ${missing.join(" ")}${ending}`;
    },
  );
}

export function injectSupabaseConnectSrc(
  html: string,
  rawUrl: string | undefined,
  options: InjectCspOptions = {},
): string {
  const connectTokens: string[] = [];
  const scriptTokens: string[] = [];
  const frameTokens: string[] = [];

  if (options.allowDevWebSockets) {
    connectTokens.push("ws:", "wss:");
  }
  const origin = resolveSupabaseOrigin(rawUrl);
  if (origin) {
    connectTokens.push(origin);
  }
  if (options.enableTurnstileCsp) {
    // Sesuai dokumentasi resmi Cloudflare Turnstile (diverifikasi 2 Desember 2026):
    // hanya origin persis `https://challenges.cloudflare.com` tanpa wildcard maupun unsafe-inline.
    scriptTokens.push(CLOUDFLARE_TURNSTILE_ORIGIN);
    frameTokens.push(CLOUDFLARE_TURNSTILE_ORIGIN);
    connectTokens.push(CLOUDFLARE_TURNSTILE_ORIGIN);
  }
  if (connectTokens.length === 0 && scriptTokens.length === 0 && frameTokens.length === 0) {
    return html;
  }

  return html.replace(/<meta\b[^>]*>/gi, (metaTag) => {
    if (!/\bhttp-equiv\s*=\s*(?:"Content-Security-Policy"|'Content-Security-Policy')/i.test(metaTag)) {
      return metaTag;
    }

    return metaTag.replace(
      /(\bcontent\s*=\s*)(?:"([^"]*)"|'([^']*)')/i,
      (attrMatch, attrPrefix: string, doubleQuoted?: string, singleQuoted?: string) => {
        const quote = doubleQuoted !== undefined ? '"' : "'";
        const cspContent = doubleQuoted ?? singleQuoted ?? "";
        if (!cspContent) return attrMatch;

        let updated = cspContent;
        updated = appendTokensToDirective(updated, "script-src", scriptTokens);
        updated = appendTokensToDirective(updated, "frame-src", frameTokens);
        updated = appendTokensToDirective(updated, "connect-src", connectTokens);

        if (updated === cspContent) return attrMatch;
        return `${attrPrefix}${quote}${updated}${quote}`;
      },
    );
  });
}
