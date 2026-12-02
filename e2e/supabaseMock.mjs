// Mock lapisan jaringan (Playwright route interception) untuk layanan Supabase Auth & REST.
// Berjalan 100% lokal / CI tanpa kredensial nyata maupun rahasia apa pun.

export const MOCK_SUPABASE_URL = "https://mock.goraku.invalid";
export const MOCK_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_e2e_mock_public_only";
export const MOCK_USER_ID = "11111111-2222-4333-8444-555555555555";
export const MOCK_USER_EMAIL = "uji@goraku.invalid";
export const MOCK_USER_PASSWORD = "GoRakuE2E2026!";
export const MOCK_CONSENT_VERSION = "2026-12-02-b4";

function encodeBase64Url(obj) {
  return Buffer.from(JSON.stringify(obj), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function buildMockSession() {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + 3600;
  const jwt = `${encodeBase64Url({ alg: "HS256", typ: "JWT" })}.${encodeBase64Url({
    aud: "authenticated",
    exp: expSec,
    iat: nowSec,
    sub: MOCK_USER_ID,
    email: MOCK_USER_EMAIL,
    role: "authenticated",
  })}.mock_sig_e2e`;

  const user = {
    id: MOCK_USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email: MOCK_USER_EMAIL,
    email_confirmed_at: "2026-12-02T00:00:00.000Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {
      full_name: "Pelajar Uji",
      jlpt_level: "N4",
      consent_version: MOCK_CONSENT_VERSION,
    },
    identities: [{ id: "ident-e2e-1", user_id: MOCK_USER_ID, provider: "email" }],
    created_at: "2026-12-02T00:00:00.000Z",
    updated_at: "2026-12-02T00:00:00.000Z",
  };

  return {
    access_token: jwt,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: expSec,
    refresh_token: "mock-refresh-token-e2e",
    user,
  };
}

export async function installSupabaseNetworkMock(context) {
  const session = buildMockSession();
  const profileRow = {
    user_id: MOCK_USER_ID,
    display_name: "Pelajar Uji",
    jlpt_level: "N4",
    consented_at: "2026-12-02T00:00:00.000Z",
    consent_version: MOCK_CONSENT_VERSION,
    created_at: "2026-12-02T00:00:00.000Z",
    updated_at: "2026-12-02T00:00:00.000Z",
  };

  // Jaga Google Fonts agar deterministik tanpa jaringan luar
  await context.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/css", body: "" }),
  );
  await context.route("https://fonts.gstatic.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "font/woff2", body: "" }),
  );

  await context.route(`${MOCK_SUPABASE_URL}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method().toUpperCase();

    if (method === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        },
      });
    }

    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(body),
      });

    // 1. Auth token (password / refresh)
    if (pathname === "/auth/v1/token" && method === "POST") {
      const grant = url.searchParams.get("grant_type") ?? "";
      if (grant === "password") {
        let body = {};
        try {
          body = JSON.parse(req.postData() || "{}");
        } catch {
          body = {};
        }
        if (body.email === MOCK_USER_EMAIL && body.password === MOCK_USER_PASSWORD) {
          return json(session, 200);
        }
        return json(
          {
            error: "invalid_grant",
            error_description: "Invalid login credentials",
            msg: "Invalid login credentials",
            message: "Invalid login credentials",
          },
          400,
        );
      }
      if (grant === "refresh_token") {
        return json(session, 200);
      }
    }

    // 2. Auth user / logout / health / jwks
    if (pathname === "/auth/v1/user" && method === "GET") {
      return json(session.user, 200);
    }
    if (pathname === "/auth/v1/logout") {
      return route.fulfill({
        status: 204,
        headers: { "access-control-allow-origin": "*" },
      });
    }
    if (pathname === "/auth/v1/.well-known/jwks.json") {
      return json({ keys: [] }, 200);
    }

    // 3. Profiles table
    if (pathname === "/rest/v1/profiles") {
      const accept = req.headers()["accept"] ?? "";
      if (accept.includes("application/vnd.pgrst.object+json")) {
        return json(profileRow, 200);
      }
      return json([profileRow], 200);
    }

    // 4. Sync & Media RPCs
    if (pathname.startsWith("/rest/v1/rpc/")) {
      if (pathname.endsWith("/media_quota_status")) {
        return json({
          used_bytes: 0,
          quota_bytes: 52_428_800,
          stored_count: 0,
          reserved_count: 0,
        });
      }
      if (pathname.endsWith("/media_gc")) {
        return json({ deleted_count: 0, freed_bytes: 0, paths: [] });
      }
      return json({ applied: 0, skipped: 0, rejected: [] }, 200);
    }

    // 5. Semua tabel REST lain (pull inkremental kosong)
    if (pathname.startsWith("/rest/v1/")) {
      return json([], 200);
    }

    return json({}, 200);
  });

  return { session, profileRow };
}
