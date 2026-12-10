import {
  AUTH_CALLBACK_HOST,
  AUTH_CALLBACK_PATH,
  DEEP_LINK_SCHEME,
  SUPPORTED_INCOMING_IMPORT_EXTENSIONS,
} from "./mobileConfig";

export type ParsedAuthCallback =
  | {
      ok: true;
      kind: "pkce";
      code: string;
      nextPath: string;
      isRecovery: boolean;
    }
  | {
      ok: true;
      kind: "implicit";
      accessToken: string;
      refreshToken: string;
      nextPath: string;
      isRecovery: boolean;
    }
  | {
      ok: true;
      kind: "token_hash";
      tokenHash: string;
      otpType: string;
      nextPath: string;
      isRecovery: boolean;
    }
  | {
      ok: true;
      kind: "error";
      search: string;
      hash: string;
    }
  | {
      ok: false;
      reason:
        | "invalid-url"
        | "unexpected-scheme"
        | "unexpected-host"
        | "unexpected-path"
        | "missing-payload";
    };

export type ParsedIncomingImport =
  | {
      ok: true;
      uri: string;
      scheme: "content" | "file";
      suggestedName: string;
    }
  | {
      ok: false;
      reason: "invalid-url" | "unsupported-scheme" | "unsupported-extension";
    };

/**
 * Sanitizes an internal app route carried via `?next=...` in a deep link.
 * Rejects protocol-relative URLs, backslashes, and `/login` redirect loops.
 */
export function sanitizeDeepLinkNextPath(raw: string | null, fallback = "/beranda"): string {
  const candidate = (raw ?? "").trim();
  if (!candidate.startsWith("/") || candidate.startsWith("//") || candidate.startsWith("/\\")) {
    return fallback;
  }
  if (
    candidate === "/login" ||
    candidate.startsWith("/login?") ||
    candidate.startsWith("/login#")
  ) {
    return fallback;
  }
  return candidate;
}

/**
 * Parses and strictly allow-lists custom-scheme Supabase Auth callbacks (`goraku://auth/callback`).
 * Rejects any unexpected scheme, host, or path so arbitrary deep links cannot trigger auth actions.
 */
export function parseAuthCallbackUrl(rawUrl: string): ParsedAuthCallback {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) {
    return { ok: false, reason: "invalid-url" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalid-url" };
  }

  const expectedProtocol = `${DEEP_LINK_SCHEME}:`;
  if (parsed.protocol.toLowerCase() !== expectedProtocol) {
    return { ok: false, reason: "unexpected-scheme" };
  }

  if (parsed.hostname.toLowerCase() !== AUTH_CALLBACK_HOST) {
    return { ok: false, reason: "unexpected-host" };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, "") || "/";
  if (normalizedPath !== AUTH_CALLBACK_PATH) {
    return { ok: false, reason: "unexpected-path" };
  }

  const queryParams = parsed.searchParams;
  const hashRaw = parsed.hash.replace(/^#/, "");
  const hashParams = new URLSearchParams(hashRaw);

  const errorCode = (
    queryParams.get("error_code") ??
    hashParams.get("error_code") ??
    queryParams.get("error") ??
    hashParams.get("error") ??
    ""
  ).trim();
  if (errorCode) {
    return {
      ok: true,
      kind: "error",
      search: parsed.search,
      hash: parsed.hash,
    };
  }

  const rawType = (queryParams.get("type") ?? hashParams.get("type") ?? "").trim().toLowerCase();
  const nextPath = sanitizeDeepLinkNextPath(
    queryParams.get("next") ?? hashParams.get("next"),
    rawType === "recovery" ? "/atur-ulang-sandi" : "/beranda",
  );
  const isRecovery = rawType === "recovery" || nextPath.startsWith("/atur-ulang-sandi");

  const code = (queryParams.get("code") ?? hashParams.get("code") ?? "").trim();
  if (code) {
    return {
      ok: true,
      kind: "pkce",
      code,
      nextPath,
      isRecovery,
    };
  }

  const accessToken = (hashParams.get("access_token") ?? queryParams.get("access_token") ?? "").trim();
  const refreshToken = (hashParams.get("refresh_token") ?? queryParams.get("refresh_token") ?? "").trim();
  if (accessToken && refreshToken) {
    return {
      ok: true,
      kind: "implicit",
      accessToken,
      refreshToken,
      nextPath,
      isRecovery,
    };
  }

  const tokenHash = (queryParams.get("token_hash") ?? hashParams.get("token_hash") ?? "").trim();
  if (tokenHash && rawType) {
    return {
      ok: true,
      kind: "token_hash",
      tokenHash,
      otpType: rawType,
      nextPath,
      isRecovery,
    };
  }

  return { ok: false, reason: "missing-payload" };
}

/**
 * Validates incoming Android "Open with" / "Share to GoRaku" file URIs (`content://` or `file://`).
 */
export function parseIncomingImportUrl(rawUrl: string): ParsedIncomingImport {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) {
    return { ok: false, reason: "invalid-url" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalid-url" };
  }

  const proto = parsed.protocol.toLowerCase();
  if (proto !== "content:" && proto !== "file:") {
    return { ok: false, reason: "unsupported-scheme" };
  }

  const decodedPath = (() => {
    try {
      return decodeURIComponent(parsed.pathname || "");
    } catch {
      return parsed.pathname || "";
    }
  })();

  const lastSegment = decodedPath.split("/").filter(Boolean).pop() ?? "";
  const lowerSeg = lastSegment.toLowerCase();
  const hasKnownExt = SUPPORTED_INCOMING_IMPORT_EXTENSIONS.some((ext) =>
    lowerSeg.endsWith(ext),
  );

  // `file://` URIs always include a filename — enforce supported archive extensions strictly.
  if (proto === "file:" && !hasKnownExt) {
    return { ok: false, reason: "unsupported-extension" };
  }

  // `content://` URIs from providers like WhatsApp/Downloads may use opaque numeric document IDs;
  // reject clearly unrelated extensions (e.g. .pdf, .jpg) while allowing opaque IDs or .apkg/.colpkg/.zip.
  const dotIdx = lowerSeg.lastIndexOf(".");
  if (proto === "content:" && dotIdx > 0 && !hasKnownExt) {
    return { ok: false, reason: "unsupported-extension" };
  }

  const suggestedName = hasKnownExt ? lastSegment : "imported-deck.apkg";
  return {
    ok: true,
    uri: trimmed,
    scheme: proto === "content:" ? "content" : "file",
    suggestedName,
  };
}
