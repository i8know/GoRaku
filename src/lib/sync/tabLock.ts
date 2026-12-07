// Penguncian lintas-tab agar hanya satu tab per pengguna yang menyinkronkan pada satu waktu.
// Cross-tab lock using Web Locks API with a TTL StoragePort lease fallback.
import { platform } from "../../platform";
// ketika lingkungan tidak mendukung Web Locks (mis. Safari lama atau lingkungan uji).

const FALLBACK_LOCK_PREFIX = "goraku-sync-tab-lock::";
const FALLBACK_LEASE_MS = 20_000;

let fallbackOwnerCounter = 0;

function makeOwnerId(): string {
  fallbackOwnerCounter += 1;
  return `${Date.now().toString(36)}-${fallbackOwnerCounter}`;
}

export interface TabLockResult<T> {
  acquired: boolean;
  value?: T;
}

/**
 * Menjalankan `fn` di dalam kunci eksklusif lintas-tab untuk `userId`.
 * Jika tab lain sedang memegang kunci, langsung mengembalikan `{ acquired: false }` tanpa menunggu.
 */
export async function withSyncTabLock<T>(
  userId: string,
  fn: () => Promise<T>,
  scope: "sync" | "media" = "sync",
): Promise<TabLockResult<T>> {
  const lockName = `goraku-${scope}:${userId}`;

  // 1. Jalur utama: Web Locks API
  const locks =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & {
          locks?: {
            request: <R>(
              name: string,
              options: { mode?: "exclusive" | "shared"; ifAvailable?: boolean },
              callback: (lock: unknown | null) => Promise<R> | R,
            ) => Promise<R>;
          };
        }).locks
      : undefined;

  if (locks && typeof locks.request === "function") {
    return locks.request(lockName, { mode: "exclusive", ifAvailable: true }, async (lock) => {
      if (!lock) return { acquired: false };
      const value = await fn();
      return { acquired: true, value };
    });
  }

  // 2. Fallback TTL lease backed by StoragePort
  const key = `${FALLBACK_LOCK_PREFIX}${scope}::${userId}`;
  const now = Date.now();
  try {
    const existingRaw = platform.storage.getItem(key);
    if (existingRaw) {
      const existing = JSON.parse(existingRaw) as { owner?: string; expiresAt?: number };
      if (typeof existing.expiresAt === "number" && existing.expiresAt > now) {
        return { acquired: false };
      }
    }
  } catch {
    // Corrupted lease entry -> overwrite safely.
  }

  const owner = makeOwnerId();
  platform.storage.setItem(key, JSON.stringify({ owner, expiresAt: now + FALLBACK_LEASE_MS }));

  try {
    const value = await fn();
    return { acquired: true, value };
  } finally {
    try {
      const curRaw = platform.storage.getItem(key);
      if (curRaw) {
        const cur = JSON.parse(curRaw) as { owner?: string };
        if (cur.owner === owner) {
          platform.storage.removeItem(key);
        }
      }
    } catch {
      // Ignore fallback lock release errors.
    }
  }
}
