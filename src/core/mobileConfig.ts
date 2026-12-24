/**
 * Single source of truth for GoRaku mobile (Capacitor Android) identifiers,
 * deep-link routing contract, and local notification constants.
 *
 * Pure TypeScript module (zero browser/DOM/Capacitor imports) so it can be
 * shared safely across `capacitor.config.ts`, `src/core/*`, `src/platform/*`,
 * and unit tests.
 */

/** Permanent Play Store application ID — never change once published. */
export const APP_ID = "app.goraku.mobile" as const;

export const APP_NAME = "GoRaku" as const;

/** Custom URL scheme for M1 OAuth & email deep-link return flow. */
export const DEEP_LINK_SCHEME = "goraku" as const;
export const AUTH_CALLBACK_HOST = "auth" as const;
export const AUTH_CALLBACK_PATH = "/callback" as const;
export const AUTH_CALLBACK_URL = `${DEEP_LINK_SCHEME}://${AUTH_CALLBACK_HOST}${AUTH_CALLBACK_PATH}` as const;

/** Default WebView origin configured via `server.androidScheme: "https"`. */
export const ANDROID_WEBVIEW_ORIGIN = "https://localhost" as const;

/** Study reminder local notification channel & IDs (Android 8+ API 26+). */
export const REMINDER_CHANNEL_ID = "study-reminders" as const;
export const REMINDER_CHANNEL_NAME = "Pengingat belajar" as const;
export const REMINDER_CHANNEL_DESCRIPTION =
  "Pengingat harian jadwal ulasan kartu GoRaku (tanpa alarm presisi)." as const;
export const REMINDER_NOTIFICATION_ID = 1001 as const;
export const REMINDER_DEFAULT_TIME = "19:00" as const;

/** Accepted extensions for "Open with / Share to GoRaku" deck import intents. */
export const SUPPORTED_INCOMING_IMPORT_EXTENSIONS = [
  ".apkg",
  ".colpkg",
  ".zip",
] as const;

/** Aizome brand colors mirrored for native StatusBar / SplashScreen / Notification accent. */
export const AIZOME_KON_HEX = "#12284A" as const;
export const AIZOME_SUMI_HEX = "#0B1320" as const;
export const AIZOME_SHU_HEX = "#B93C22" as const;
