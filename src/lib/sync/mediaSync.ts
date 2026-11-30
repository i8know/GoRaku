// Mesin sinkronisasi media kartu (Tahap B3) di atas jalur B2:
// - Opt-in per akun (default nonaktif), diblokir sampai persetujuan B3 diterima.
// - Upload: validasi magic bytes, resize gambar <= 1024 px, SHA-256, media_reserve (kuota keras),
//   upload ke bucket privat `card-media` path `<uid>/<sha256>`, media_commit, lalu tulis `deck_media`.
// - Download: on-demand saja (tidak eager), dedup in-flight per hash, verifikasi SHA-256 + magic bytes
//   sebelum cache ke IndexedDB, serta aksi eksplisit "Unduh media deck ini".
// - GC: rate-limited (6 jam otomatis atau manual) memakai `media_gc()` + Storage API `.remove()`.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  clearAllDeckMediaMap,
  clearAllMediaTransferQueue,
  deckDexie,
  enqueueMediaUploads,
  ensureDeckDbOpen,
  getAllLiveDeckMedia,
  getAllMediaTransferQueueRows,
  getCards,
  getDeckMediaEntry,
  getMedia,
  getRunnableMediaUploadRows,
  getSyncMeta,
  listAllStoredMediaKeys,
  putDeckMediaEntries,
  putMedia,
  setSyncMeta,
  type MediaTransferQueueRow,
} from "../deckDb";
import { CURRENT_CONSENT_VERSION, isSupabaseConfigured } from "../supabase";
import { useAppStore } from "../../store/useAppStore";
import { useAuthStore } from "../../store/useAuthStore";
import { useMediaSyncStore, type MediaQueueCounts } from "../../store/useMediaSyncStore";
import { useSyncStore } from "../../store/useSyncStore";
import { withSyncCaptureSuppressed } from "./captureControl";
import { yieldToEventLoop } from "./engine";
import {
  DEFAULT_MEDIA_QUOTA_BYTES,
  MAX_PARALLEL_TRANSFERS,
  MEDIA_BUCKET_NAME,
} from "./mediaConfig";
import {
  computeSha256Hex,
  isValidSha256Hex,
  prepareMediaBlobForUpload,
  sniffMediaMime,
} from "./mediaValidation";
import { classifySyncError, computeBackoffMs } from "./merge";
import { withSyncTabLock } from "./tabLock";

export const MEDIA_GC_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 jam
export const MEDIA_MAX_RETRY_ATTEMPTS = 5;
const META_LAST_MEDIA_GC_AT = "lastMediaGcAt";

export interface MediaDownloadResult {
  status: "ready" | "missing" | "offline" | "disabled" | "over_quota" | "failed";
  blob?: Blob;
  error?: string;
  fromNetwork?: boolean;
  bytes?: number;
}

export interface DeckMediaDownloadSummary {
  total: number;
  downloaded: number;
  skippedLocal: number;
  missingRemote: number;
  failed: number;
  bytes: number;
  requests: number;
  aborted: boolean;
}

export interface MediaUploadRunResult {
  ok: boolean;
  uploaded: number;
  deduped: number;
  rejected: number;
  overQuota: number;
  failed: number;
  skippedReason?: string;
}

export interface PerDeckMediaUsage {
  deckId: string;
  title: string;
  fileCount: number;
  totalBytes: number;
}

// Dedup unduhan in-flight per hash + semaphore konkurensi maksimal MAX_PARALLEL_TRANSFERS
const inFlightDownloadsByHash = new Map<string, Promise<{ blob?: Blob; error?: string; bytes: number }>>();
let activeDownloadSlots = 0;
const downloadWaiters: Array<() => void> = [];
let activeUploadPromise: Promise<MediaUploadRunResult> | null = null;

function isBrowserOnline(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean") return true;
  return navigator.onLine;
}

async function acquireDownloadSlot(): Promise<void> {
  if (activeDownloadSlots < MAX_PARALLEL_TRANSFERS) {
    activeDownloadSlots += 1;
    return;
  }
  await new Promise<void>((resolve) => downloadWaiters.push(resolve));
  activeDownloadSlots += 1;
}

function releaseDownloadSlot(): void {
  activeDownloadSlots = Math.max(0, activeDownloadSlots - 1);
  const next = downloadWaiters.shift();
  if (next) next();
}

export function isMediaSyncEligible(opts?: {
  client?: SupabaseClient | null;
  userId?: string | null;
  requireEnabled?: boolean;
}): {
  eligible: boolean;
  client?: SupabaseClient;
  userId?: string;
  reason?: "unconfigured" | "signed_out" | "consent_pending" | "disabled" | "paused" | "offline";
} {
  const auth = useAuthStore.getState();
  const sync = useSyncStore.getState();
  const media = useMediaSyncStore.getState();

  const client = opts?.client ?? auth._client;
  const userId = opts?.userId ?? auth.user?.id;

  if (!client || (!auth.isConfigured && !isSupabaseConfigured && !opts?.client)) {
    return { eligible: false, reason: "unconfigured" };
  }
  if ((auth.status !== "signedIn" && !opts?.userId) || !userId) {
    return { eligible: false, reason: "signed_out" };
  }
  if (!opts?.client && auth.profile?.consent_version !== CURRENT_CONSENT_VERSION) {
    return { eligible: false, reason: "consent_pending" };
  }
  if ((opts?.requireEnabled ?? true) && !media.enabled) {
    return { eligible: false, reason: "disabled" };
  }
  if (sync.pausedOnDevice) {
    return { eligible: false, reason: "paused" };
  }
  if (!isBrowserOnline()) {
    return { eligible: false, reason: "offline" };
  }
  return { eligible: true, client, userId };
}

export async function refreshMediaQueueCounts(): Promise<MediaQueueCounts> {
  try {
    const rows = await getAllMediaTransferQueueRows();
    const counts: MediaQueueCounts = {
      pending: 0,
      uploading: 0,
      failed: 0,
      overQuota: 0,
      rejected: 0,
    };
    for (const r of rows) {
      if (r.status === "pending") counts.pending += 1;
      else if (r.status === "uploading") counts.uploading += 1;
      else if (r.status === "failed") counts.failed += 1;
      else if (r.status === "over_quota") counts.overQuota += 1;
      else if (r.status === "rejected") counts.rejected += 1;
    }
    useMediaSyncStore.getState().setMediaSyncState({ queueCounts: counts });
    return counts;
  } catch {
    return { pending: 0, uploading: 0, failed: 0, overQuota: 0, rejected: 0 };
  }
}

export async function refreshMediaQuotaStatus(opts?: {
  client?: SupabaseClient;
  userId?: string;
}): Promise<{ usedBytes: number; quotaBytes: number; storedCount: number; reservedCount: number } | null> {
  const check = isMediaSyncEligible({ ...opts, requireEnabled: false });
  if (!check.eligible || !check.client) return null;
  try {
    const { data, error } = await check.client.rpc("media_quota_status");
    if (error || !data || typeof data !== "object") return null;
    const d = data as Record<string, unknown>;
    const usedBytes = Math.max(0, Math.round(Number(d.used_bytes ?? 0) || 0));
    const quotaBytes = Math.max(1, Math.round(Number(d.quota_bytes ?? DEFAULT_MEDIA_QUOTA_BYTES) || DEFAULT_MEDIA_QUOTA_BYTES));
    const storedCount = Math.max(0, Math.round(Number(d.stored_count ?? 0) || 0));
    const reservedCount = Math.max(0, Math.round(Number(d.reserved_count ?? 0) || 0));
    useMediaSyncStore.getState().setMediaSyncState({
      usedBytes,
      quotaBytes,
      storedCount,
      reservedCount,
    });
    return { usedBytes, quotaBytes, storedCount, reservedCount };
  } catch {
    return null;
  }
}

/**
 * Memindai seluruh media lokal di `deckDb.media` yang belum memiliki pemetaan `deckMediaMap`
 * lalu mengantrekannya ke `mediaTransferQueue` (dipanggil saat pengguna menyalakan opt-in B3).
 */
export async function enqueueAllLocalMediaForUpload(): Promise<number> {
  await ensureDeckDbOpen();
  const [storedKeys, liveMapped] = await Promise.all([
    listAllStoredMediaKeys(),
    getAllLiveDeckMedia(),
  ]);
  const mappedSet = new Set(liveMapped.map((m) => `${m.deckId}::${m.name}`));
  const byDeck = new Map<string, string[]>();

  for (const { deckId, name } of storedKeys) {
    if (mappedSet.has(`${deckId}::${name}`)) continue;
    const list = byDeck.get(deckId) ?? [];
    list.push(name);
    byDeck.set(deckId, list);
  }

  let queued = 0;
  for (const [deckId, names] of byDeck.entries()) {
    queued += await enqueueMediaUploads(deckId, names);
  }
  await refreshMediaQueueCounts();
  return queued;
}

/**
 * Memproses antrean unggah media (`mediaTransferQueue`) dengan maksimal 3 paralel,
 * penguncian lintas-tab (`withSyncTabLock(..., "media")`), berhenti rapi saat kuota penuh,
 * serta menyimpan backoff retry ke IndexedDB agar tahan muat ulang (reload).
 */
export async function processMediaUploadQueue(opts?: {
  client?: SupabaseClient;
  userId?: string;
  shouldAbort?: () => boolean;
  onProgress?: (done: number, total: number) => void;
}): Promise<MediaUploadRunResult> {
  if (activeUploadPromise) return activeUploadPromise;

  const run = async (): Promise<MediaUploadRunResult> => {
    const check = isMediaSyncEligible({ client: opts?.client, userId: opts?.userId, requireEnabled: true });
    if (!check.eligible || !check.client || !check.userId) {
      return {
        ok: false,
        uploaded: 0,
        deduped: 0,
        rejected: 0,
        overQuota: 0,
        failed: 0,
        skippedReason: check.reason,
      };
    }

    const client = check.client;
    const userId = check.userId;

    const locked = await withSyncTabLock(
      userId,
      async () => {
        const runnable = await getRunnableMediaUploadRows(Date.now());
        if (runnable.length === 0) {
          await refreshMediaQueueCounts();
          return { ok: true, uploaded: 0, deduped: 0, rejected: 0, overQuota: 0, failed: 0 };
        }

        const total = runnable.length;
        let done = 0;
        let uploaded = 0;
        let deduped = 0;
        let rejected = 0;
        let overQuota = 0;
        let failed = 0;
        let quotaHit = false;
        let quotaErrorMsg = "";
        let cursorIdx = 0;

        useMediaSyncStore.getState().setMediaSyncState({
          transferring: true,
          progress: { phase: "upload", done: 0, total },
          lastError: null,
        });

        const processOne = async (row: MediaTransferQueueRow) => {
          if (opts?.shouldAbort?.() || !useMediaSyncStore.getState().enabled) return;
          if (quotaHit) {
            if (row.id !== undefined) {
              await deckDexie.mediaTransferQueue.update(row.id, {
                status: "over_quota",
                error: quotaErrorMsg || "Kuota penyimpanan media akun telah penuh.",
              });
              overQuota += 1;
            }
            return;
          }

          if (row.id !== undefined) {
            await deckDexie.mediaTransferQueue.update(row.id, { status: "uploading" });
          }

          try {
            const localBlob = await getMedia(row.deckId, row.name);
            if (!localBlob) {
              if (row.id !== undefined) await deckDexie.mediaTransferQueue.delete(row.id);
              return;
            }

            const prepared = await prepareMediaBlobForUpload(localBlob, row.name);
            if (!prepared.ok) {
              rejected += 1;
              if (row.id !== undefined) {
                await deckDexie.mediaTransferQueue.update(row.id, {
                  status: "rejected",
                  error: prepared.reason,
                });
              }
              return;
            }

            const reserveRes = await client.rpc("media_reserve", {
              p_hash: prepared.hash,
              p_size: prepared.size,
              p_mime: prepared.mime,
            });
            if (reserveRes.error) {
              throw reserveRes.error;
            }
            const rData = (reserveRes.data ?? {}) as Record<string, unknown>;
            if (typeof rData.used_bytes === "number" && typeof rData.quota_bytes === "number") {
              useMediaSyncStore.getState().setMediaSyncState({
                usedBytes: rData.used_bytes,
                quotaBytes: rData.quota_bytes,
              });
            }

            if (rData.ok !== true) {
              const code = String(rData.code ?? "");
              const reason = String(rData.reason ?? "Reservasi media ditolak server.");
              if (code === "QUOTA_EXCEEDED") {
                quotaHit = true;
                quotaErrorMsg = reason;
                overQuota += 1;
                if (row.id !== undefined) {
                  await deckDexie.mediaTransferQueue.update(row.id, {
                    status: "over_quota",
                    size: prepared.size,
                    mime: prepared.mime,
                    hash: prepared.hash,
                    error: reason,
                  });
                }
                useMediaSyncStore.getState().setMediaSyncState({ lastQuotaMessage: reason });
                return;
              }
              rejected += 1;
              if (row.id !== undefined) {
                await deckDexie.mediaTransferQueue.update(row.id, {
                  status: "rejected",
                  error: reason,
                });
              }
              return;
            }

            const needsUpload = rData.needs_upload !== false;
            const storagePath = `${userId}/${prepared.hash}`;

            if (needsUpload) {
              const upRes = await client.storage
                .from(MEDIA_BUCKET_NAME)
                .upload(storagePath, prepared.blob, {
                  contentType: prepared.mime,
                  upsert: false,
                });
              if (upRes.error) {
                const msg = String((upRes.error as { message?: string }).message ?? "");
                const status = Number((upRes.error as { statusCode?: number; status?: number }).statusCode ?? (upRes.error as { status?: number }).status ?? 0);
                // 409/already exists aman dilanjutkan ke media_commit (idempoten setelah retry)
                if (status !== 409 && !/already exists|duplicate/i.test(msg)) {
                  throw upRes.error;
                }
              }

              const commitRes = await client.rpc("media_commit", { p_hash: prepared.hash });
              if (commitRes.error) throw commitRes.error;
              const cData = (commitRes.data ?? {}) as Record<string, unknown>;
              if (cData.ok !== true) {
                const code = String(cData.code ?? "");
                const reason = String(cData.reason ?? "Commit media gagal.");
                if (code === "QUOTA_EXCEEDED") {
                  quotaHit = true;
                  quotaErrorMsg = reason;
                  overQuota += 1;
                  if (row.id !== undefined) {
                    await deckDexie.mediaTransferQueue.update(row.id, {
                      status: "over_quota",
                      error: reason,
                    });
                  }
                  return;
                }
                throw new Error(reason);
              }
              if (typeof cData.used_bytes === "number" && typeof cData.quota_bytes === "number") {
                useMediaSyncStore.getState().setMediaSyncState({
                  usedBytes: cData.used_bytes,
                  quotaBytes: cData.quota_bytes,
                });
              }
              uploaded += 1;
            } else {
              deduped += 1;
            }

            // Simpan pemetaan `deck_media` lokal & antrekan sinkronisasi ke outbox B2
            const now = Date.now();
            await putDeckMediaEntries(
              [
                {
                  deckId: row.deckId,
                  name: row.name,
                  hash: prepared.hash,
                  size: prepared.size,
                  mime: prepared.mime,
                  clientUpdatedAt: now,
                  deletedAt: null,
                },
              ],
              { enqueueOutbox: true },
            );

            if (row.id !== undefined) {
              await deckDexie.mediaTransferQueue.delete(row.id);
            }
          } catch (err) {
            const classified = classifySyncError(err);
            const nextAttempts = (row.attempts ?? 0) + 1;
            const retryable = classified.kind === "retryable" && nextAttempts < MEDIA_MAX_RETRY_ATTEMPTS;
            failed += 1;
            if (row.id !== undefined) {
              await deckDexie.mediaTransferQueue.update(row.id, {
                status: retryable ? "failed" : "rejected",
                attempts: nextAttempts,
                nextRetryAt: retryable ? Date.now() + computeBackoffMs(nextAttempts - 1) : 0,
                error: classified.message,
              });
            }
            useMediaSyncStore.getState().setMediaSyncState({ lastError: classified.message });
          } finally {
            done += 1;
            useMediaSyncStore.getState().setMediaSyncState({
              progress: { phase: "upload", done, total },
            });
            opts?.onProgress?.(done, total);
          }
        };

        const workers = Array.from(
          { length: Math.min(MAX_PARALLEL_TRANSFERS, runnable.length) },
          async () => {
            while (cursorIdx < runnable.length) {
              if (opts?.shouldAbort?.() || !useMediaSyncStore.getState().enabled) break;
              const idx = cursorIdx++;
              await processOne(runnable[idx]);
              if (idx % 5 === 4) await yieldToEventLoop();
            }
          },
        );
        await Promise.all(workers);

        useMediaSyncStore.getState().setMediaSyncState({
          transferring: false,
          progress: null,
        });
        await refreshMediaQueueCounts();
        return { ok: failed === 0, uploaded, deduped, rejected, overQuota, failed };
      },
      "media",
    );

    if (!locked.acquired) {
      return {
        ok: true,
        uploaded: 0,
        deduped: 0,
        rejected: 0,
        overQuota: 0,
        failed: 0,
        skippedReason: "tab_locked",
      };
    }
    return locked.value!;
  };

  activeUploadPromise = run().finally(() => {
    activeUploadPromise = null;
  });
  return activeUploadPromise;
}

/**
 * Mengambil blob media secara lokal, atau mengunduh *on-demand* dari bucket privat `card-media`
 * jika ada pemetaan `deck_media` aktif dan sinkronisasi media aktif.
 * Memverifikasi SHA-256 + magic bytes SEBELUM menyimpan ke IndexedDB lokal.
 */
export async function ensureMediaAvailable(
  deckId: string,
  name: string,
  opts?: {
    client?: SupabaseClient;
    userId?: string;
    allowNetwork?: boolean;
  },
): Promise<MediaDownloadResult> {
  if (!deckId || !name) return { status: "missing" };

  // 1. Cek cache lokal terlebih dahulu (0 request jaringan)
  const local = await getMedia(deckId, name).catch(() => undefined);
  if (local) {
    return { status: "ready", blob: local, fromNetwork: false, bytes: local.size };
  }

  // 2. Cek apakah file ini tertahan karena kuota penuh di antrean lokal
  try {
    await ensureDeckDbOpen();
    const queued = await deckDexie.mediaTransferQueue
      .where("[deckId+name]")
      .equals([deckId, name])
      .first();
    if (queued?.status === "over_quota") {
      return {
        status: "over_quota",
        error: queued.error || "Media tidak dapat diunggah karena kuota penyimpanan penuh.",
      };
    }
  } catch {
    // Abaikan cek antrean
  }

  // 3. Cek pemetaan `deck_media`
  const mapping = await getDeckMediaEntry(deckId, name).catch(() => undefined);
  if (!mapping || mapping.deletedAt !== null || !isValidSha256Hex(mapping.hash)) {
    return { status: "missing" };
  }

  if (opts?.allowNetwork === false) {
    return { status: "missing" };
  }

  const check = isMediaSyncEligible({
    client: opts?.client,
    userId: opts?.userId,
    requireEnabled: true,
  });
  if (!check.eligible || !check.client || !check.userId) {
    if (check.reason === "offline") return { status: "offline" };
    if (check.reason === "disabled") return { status: "disabled" };
    return { status: "missing" };
  }

  const client = check.client;
  const userId = check.userId;
  const hash = mapping.hash;
  // Path SELALU dibentuk dari userId + hash SHA-256 (tidak pernah dari nama file pengguna)
  const storagePath = `${userId}/${hash}`;

  let shared = inFlightDownloadsByHash.get(hash);
  if (!shared) {
    shared = (async () => {
      await acquireDownloadSlot();
      try {
        const res = await client.storage.from(MEDIA_BUCKET_NAME).download(storagePath);
        if (res.error || !res.data) {
          const classified = classifySyncError(res.error ?? new Error("Unduhan media gagal."));
          return { error: classified.message, bytes: 0 };
        }

        const rawBytes = new Uint8Array(await res.data.arrayBuffer());
        const actualHash = await computeSha256Hex(rawBytes);
        if (actualHash !== hash) {
          return {
            error: "Integritas berkas media tidak cocok (SHA-256). Unduhan ditolak.",
            bytes: rawBytes.byteLength,
          };
        }

        const sniff = sniffMediaMime(rawBytes);
        if (!sniff.ok || !sniff.mime) {
          return {
            error: sniff.reason ?? "Format media dari server tidak valid.",
            bytes: rawBytes.byteLength,
          };
        }

        useMediaSyncStore.getState().recordDownloadMetrics(rawBytes.byteLength);
        return {
          blob: new Blob([rawBytes], { type: sniff.mime }),
          bytes: rawBytes.byteLength,
        };
      } catch (err) {
        const classified = classifySyncError(err);
        return { error: classified.message, bytes: 0 };
      } finally {
        releaseDownloadSlot();
        inFlightDownloadsByHash.delete(hash);
      }
    })();
    inFlightDownloadsByHash.set(hash, shared);
  }

  const outcome = await shared;
  if (!outcome.blob) {
    return { status: "failed", error: outcome.error ?? "Gagal mengunduh media.", bytes: outcome.bytes };
  }

  // Simpan ke IndexedDB lokal tanpa memicu echo upload
  await withSyncCaptureSuppressed(async () => {
    await putMedia(deckId, [[name, outcome.blob!]], { suppressSync: true });
  });

  return {
    status: "ready",
    blob: outcome.blob,
    fromNetwork: true,
    bytes: outcome.bytes,
  };
}

/**
 * Mengunduh seluruh media yang belum tersedia secara lokal untuk satu deck (termasuk sub-deck)
 * dengan batas paralel 3 dan deduplikasi hash (aksi eksplisit "Unduh media deck ini").
 */
export async function downloadDeckMedia(
  deckId: string,
  opts?: {
    client?: SupabaseClient;
    userId?: string;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<DeckMediaDownloadSummary> {
  const allDecks = useAppStore.getState().decks;
  const targetDeckIds = new Set<string>([deckId]);
  const walk = [deckId];
  while (walk.length > 0) {
    const cur = walk.shift()!;
    for (const d of allDecks) {
      if (d.parentId === cur && !targetDeckIds.has(d.id)) {
        targetDeckIds.add(d.id);
        walk.push(d.id);
      }
    }
  }

  const wanted = new Map<string, { deckId: string; name: string }>();
  for (const dId of targetDeckIds) {
    const cards = await getCards(dId);
    for (const c of cards) {
      const ownerDeck = c.deckId || dId;
      for (const field of [c.audio, c.sentenceAudio, c.image]) {
        if (!field) continue;
        wanted.set(`${ownerDeck}::${field}`, { deckId: ownerDeck, name: field });
      }
    }
  }

  const list = [...wanted.values()];
  const total = list.length;
  let done = 0;
  let downloaded = 0;
  let skippedLocal = 0;
  let missingRemote = 0;
  let failed = 0;
  let bytes = 0;
  let requests = 0;
  let aborted = false;
  let cursor = 0;

  if (total === 0) {
    return { total: 0, downloaded: 0, skippedLocal: 0, missingRemote: 0, failed: 0, bytes: 0, requests: 0, aborted: false };
  }

  const seenHashes = new Set<string>();
  const runWorker = async () => {
    while (cursor < list.length) {
      if (opts?.signal?.aborted) {
        aborted = true;
        break;
      }
      const item = list[cursor++];
      const local = await getMedia(item.deckId, item.name).catch(() => undefined);
      if (local) {
        skippedLocal += 1;
      } else {
        const entry = await getDeckMediaEntry(item.deckId, item.name).catch(() => undefined);
        const alreadyRequestedHash = entry?.hash ? seenHashes.has(entry.hash) : false;
        if (entry?.hash) seenHashes.add(entry.hash);

        const res = await ensureMediaAvailable(item.deckId, item.name, {
          client: opts?.client,
          userId: opts?.userId,
        });
        if (res.status === "ready") {
          downloaded += 1;
          if (res.fromNetwork && !alreadyRequestedHash) {
            requests += 1;
            bytes += res.bytes ?? 0;
          }
        } else if (res.status === "missing" || res.status === "disabled") {
          missingRemote += 1;
        } else {
          failed += 1;
        }
      }
      done += 1;
      opts?.onProgress?.(done, total);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(MAX_PARALLEL_TRANSFERS, list.length) }, () => runWorker()),
  );

  return { total, downloaded, skippedLocal, missingRemote, failed, bytes, requests, aborted };
}

/**
 * Menjalankan garbage collection `media_gc()` lalu menghapus objek tak terpakai lewat Storage API `.remove()`.
 * Dibatasi frekuensi otomatis maks 1x per 6 jam kecuali `force: true`.
 */
export async function runMediaGc(opts?: {
  client?: SupabaseClient;
  userId?: string;
  force?: boolean;
  graceSeconds?: number;
  staleReserveSeconds?: number;
}): Promise<{ ran: boolean; deletedCount: number; freedBytes: number; error?: string }> {
  const check = isMediaSyncEligible({
    client: opts?.client,
    userId: opts?.userId,
    requireEnabled: !opts?.force,
  });
  if (!check.eligible || !check.client) {
    return { ran: false, deletedCount: 0, freedBytes: 0 };
  }

  if (!opts?.force) {
    const lastGc = await getSyncMeta<number>(META_LAST_MEDIA_GC_AT).catch(() => null);
    if (typeof lastGc === "number" && Date.now() - lastGc < MEDIA_GC_MIN_INTERVAL_MS) {
      return { ran: false, deletedCount: 0, freedBytes: 0 };
    }
  }

  try {
    const { data, error } = await check.client.rpc("media_gc", {
      p_grace_seconds: opts?.graceSeconds ?? 86400,
      p_stale_reserve_seconds: opts?.staleReserveSeconds ?? 3600,
    });
    if (error || !data || typeof data !== "object") {
      return {
        ran: false,
        deletedCount: 0,
        freedBytes: 0,
        error: classifySyncError(error ?? new Error("GC gagal")).message,
      };
    }

    const d = data as Record<string, unknown>;
    const paths = Array.isArray(d.paths) ? d.paths.filter((p): p is string => typeof p === "string" && p.length > 0) : [];
    const CHUNK = 100;
    for (let i = 0; i < paths.length; i += CHUNK) {
      const rmRes = await check.client.storage.from(MEDIA_BUCKET_NAME).remove(paths.slice(i, i + CHUNK));
      if (rmRes.error) {
        return {
          ran: true,
          deletedCount: 0,
          freedBytes: 0,
          error: classifySyncError(rmRes.error).message,
        };
      }
    }

    const now = Date.now();
    await setSyncMeta(META_LAST_MEDIA_GC_AT, now).catch(() => {});
    useMediaSyncStore.getState().setMediaSyncState({
      lastGcAt: now,
      ...(typeof d.used_bytes === "number" ? { usedBytes: d.used_bytes } : {}),
      ...(typeof d.quota_bytes === "number" ? { quotaBytes: d.quota_bytes } : {}),
    });

    return {
      ran: true,
      deletedCount: Math.max(0, Number(d.deleted_count ?? paths.length) || 0),
      freedBytes: Math.max(0, Number(d.freed_bytes ?? 0) || 0),
    };
  } catch (err) {
    return {
      ran: false,
      deletedCount: 0,
      freedBytes: 0,
      error: classifySyncError(err).message,
    };
  }
}

/**
 * Menghapus seluruh objek media milik akun ini di server Storage + metadata `media_objects`/`deck_media`
 * sambil membiarkan berkas media lokal di peramban tetap utuh.
 */
export async function purgeAllServerMedia(opts?: {
  client?: SupabaseClient;
  userId?: string;
}): Promise<{ ok: boolean; deletedCount: number; error?: string }> {
  const check = isMediaSyncEligible({
    client: opts?.client,
    userId: opts?.userId,
    requireEnabled: false,
  });
  if (!check.eligible || !check.client || !check.userId) {
    return { ok: false, deletedCount: 0, error: "Akun belum masuk atau perangkat sedang offline." };
  }

  const client = check.client;
  const userId = check.userId;

  try {
    // 1. Kumpulkan seluruh path objek di prefix `<userId>/` via Storage API list()
    const storagePaths = new Set<string>();
    let offset = 0;
    const LIMIT = 100;
    while (true) {
      const listRes = await client.storage.from(MEDIA_BUCKET_NAME).list(userId, { limit: LIMIT, offset });
      if (listRes.error) {
        return { ok: false, deletedCount: 0, error: classifySyncError(listRes.error).message };
      }
      const items = listRes.data ?? [];
      for (const it of items) {
        if (it?.name) storagePaths.add(`${userId}/${it.name}`);
      }
      if (items.length < LIMIT) break;
      offset += items.length;
    }

    // 2. Hapus objek fisik terlebih dahulu lewat Storage API `.remove()` (batch 100)
    const allPaths = [...storagePaths];
    for (let i = 0; i < allPaths.length; i += 100) {
      const rmRes = await client.storage.from(MEDIA_BUCKET_NAME).remove(allPaths.slice(i, i + 100));
      if (rmRes.error) {
        return { ok: false, deletedCount: 0, error: classifySyncError(rmRes.error).message };
      }
    }

    // 3. Tombstone seluruh `deck_media` & hapus `media_objects` di Postgres
    const metaRes = await client.rpc("media_purge_all_metadata");
    if (metaRes.error) {
      return { ok: false, deletedCount: allPaths.length, error: classifySyncError(metaRes.error).message };
    }
    const extraPaths = Array.isArray((metaRes.data as { paths?: unknown[] } | null)?.paths)
      ? ((metaRes.data as { paths: string[] }).paths).filter((p) => !storagePaths.has(p))
      : [];
    for (let i = 0; i < extraPaths.length; i += 100) {
      await client.storage.from(MEDIA_BUCKET_NAME).remove(extraPaths.slice(i, i + 100));
    }

    // 4. Bersihkan metadata/antrean transfer lokal (berkas media lokal di store `media` TIDAK disentuh)
    await Promise.all([clearAllDeckMediaMap(), clearAllMediaTransferQueue()]);
    useMediaSyncStore.getState().setMediaSyncState({
      usedBytes: 0,
      storedCount: 0,
      reservedCount: 0,
      lastQuotaMessage: null,
      lastError: null,
      queueCounts: { pending: 0, uploading: 0, failed: 0, overQuota: 0, rejected: 0 },
    });

    return { ok: true, deletedCount: Math.max(allPaths.length, Number((metaRes.data as { deleted_count?: number })?.deleted_count ?? 0)) };
  } catch (err) {
    return { ok: false, deletedCount: 0, error: classifySyncError(err).message };
  }
}

export async function retryMediaUploadQueue(): Promise<void> {
  await ensureDeckDbOpen();
  const rows = await getAllMediaTransferQueueRows();
  await deckDexie.transaction("rw", deckDexie.mediaTransferQueue, async () => {
    for (const r of rows) {
      if (r.id !== undefined && (r.status === "failed" || r.status === "over_quota")) {
        await deckDexie.mediaTransferQueue.update(r.id, {
          status: "pending",
          nextRetryAt: 0,
          error: undefined,
        });
      }
    }
  });
  useMediaSyncStore.getState().setMediaSyncState({ lastQuotaMessage: null, lastError: null });
  await refreshMediaQueueCounts();
  void processMediaUploadQueue();
}

export async function getPerDeckMediaUsage(): Promise<PerDeckMediaUsage[]> {
  const [liveEntries, decks] = await Promise.all([
    getAllLiveDeckMedia().catch(() => []),
    Promise.resolve(useAppStore.getState().decks),
  ]);
  const titleById = new Map(decks.map((d) => [d.id, d.title]));
  const grouped = new Map<string, { fileCount: number; totalBytes: number }>();

  for (const e of liveEntries) {
    const cur = grouped.get(e.deckId) ?? { fileCount: 0, totalBytes: 0 };
    cur.fileCount += 1;
    cur.totalBytes += e.size;
    grouped.set(e.deckId, cur);
  }

  return [...grouped.entries()]
    .map(([deckId, stat]) => ({
      deckId,
      title: titleById.get(deckId) ?? deckId,
      fileCount: stat.fileCount,
      totalBytes: stat.totalBytes,
    }))
    .sort((a, b) => b.totalBytes - a.totalBytes);
}

export function setMediaSyncEnabled(enabled: boolean): void {
  const userId = useAuthStore.getState().user?.id ?? null;
  useMediaSyncStore.getState().setEnabledPreference(enabled, userId);
  if (enabled) {
    void enqueueAllLocalMediaForUpload().then(() => processMediaUploadQueue());
    void refreshMediaQuotaStatus();
  }
}

export function resetInFlightDownloadsForTest(): void {
  inFlightDownloadsByHash.clear();
  activeDownloadSlots = 0;
  downloadWaiters.length = 0;
  activeUploadPromise = null;
}
