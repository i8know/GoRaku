import { create } from "zustand";
import {
  DEFAULT_MEDIA_QUOTA_BYTES,
} from "../core/sync/mediaConfig";
import {
  getScopedStorageItem,
  MEDIA_SYNC_ENABLED_KEY_PREFIX,
  setScopedStorageItem,
} from "../lib/userStorageScope";

export interface MediaTransferProgress {
  phase: "upload" | "download";
  done: number;
  total: number;
}

export interface MediaQueueCounts {
  pending: number;
  uploading: number;
  failed: number;
  overQuota: number;
  rejected: number;
}

interface MediaSyncStoreState {
  /** Opt-in per akun; default SELALU false (nonaktif). */
  enabled: boolean;
  usedBytes: number;
  quotaBytes: number;
  storedCount: number;
  reservedCount: number;
  transferring: boolean;
  progress: MediaTransferProgress | null;
  queueCounts: MediaQueueCounts;
  lastError: string | null;
  lastQuotaMessage: string | null;
  lastGcAt: number | null;
  /** Telemetri unduhan sesi berjalan (jumlah request & total byte terunduh). */
  sessionDownloadRequests: number;
  sessionDownloadBytes: number;

  loadEnabledPreference: (userId?: string | null) => boolean;
  setEnabledPreference: (enabled: boolean, userId?: string | null) => void;
  setMediaSyncState: (patch: Partial<MediaSyncStoreState>) => void;
  recordDownloadMetrics: (bytes: number) => void;
  resetMediaSyncState: () => void;
}

const EMPTY_QUEUE: MediaQueueCounts = {
  pending: 0,
  uploading: 0,
  failed: 0,
  overQuota: 0,
  rejected: 0,
};

const INITIAL_STATE = {
  enabled: false,
  usedBytes: 0,
  quotaBytes: DEFAULT_MEDIA_QUOTA_BYTES,
  storedCount: 0,
  reservedCount: 0,
  transferring: false,
  progress: null as MediaTransferProgress | null,
  queueCounts: { ...EMPTY_QUEUE },
  lastError: null as string | null,
  lastQuotaMessage: null as string | null,
  lastGcAt: null as number | null,
  sessionDownloadRequests: 0,
  sessionDownloadBytes: 0,
};

export const useMediaSyncStore = create<MediaSyncStoreState>((set) => ({
  ...INITIAL_STATE,
  loadEnabledPreference: (userId) => {
    const raw = getScopedStorageItem(MEDIA_SYNC_ENABLED_KEY_PREFIX, userId);
    const enabled = raw === "1";
    set({ enabled });
    return enabled;
  },
  setEnabledPreference: (enabled, userId) => {
    setScopedStorageItem(MEDIA_SYNC_ENABLED_KEY_PREFIX, enabled ? "1" : "0", userId);
    set((state) => ({
      enabled,
      transferring: enabled ? state.transferring : false,
      progress: enabled ? state.progress : null,
      lastError: enabled ? state.lastError : null,
    }));
  },
  setMediaSyncState: (patch) => set((state) => ({ ...state, ...patch })),
  recordDownloadMetrics: (bytes) =>
    set((state) => ({
      sessionDownloadRequests: state.sessionDownloadRequests + 1,
      sessionDownloadBytes: state.sessionDownloadBytes + Math.max(0, bytes),
    })),
  resetMediaSyncState: () => set({ ...INITIAL_STATE, queueCounts: { ...EMPTY_QUEUE } }),
}));
