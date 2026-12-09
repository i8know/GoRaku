import type { SecureStoragePort, StoragePort } from "../ports";

const memoryFallback = new Map<string, string>();

function getBrowserLocalStorage(): Storage | null {
  try {
    const candidate =
      typeof window !== "undefined" && window.localStorage
        ? window.localStorage
        : typeof localStorage !== "undefined"
          ? localStorage
          : null;
    if (
      candidate &&
      typeof candidate.getItem === "function" &&
      typeof candidate.setItem === "function" &&
      typeof candidate.removeItem === "function"
    ) {
      return candidate;
    }
  } catch {
    // Storage access can throw in restricted or private browser contexts.
  }
  return null;
}

/**
 * Web key-value storage backed by `localStorage` with an in-memory fallback
 * for restricted/private browser contexts or Node test environments.
 */
export function createWebStoragePort(): StoragePort {
  return {
    getItem(key: string): string | null {
      const store = getBrowserLocalStorage();
      if (store) {
        try {
          return store.getItem(key);
        } catch {
          // Fall back to in-memory storage below.
        }
      }
      return memoryFallback.get(key) ?? null;
    },

    setItem(key: string, value: string): void {
      const store = getBrowserLocalStorage();
      if (store) {
        try {
          store.setItem(key, value);
          return;
        } catch {
          // Ignore QuotaExceededError / SecurityError and fall back to memory.
        }
      }
      memoryFallback.set(key, value);
    },

    setItemStrict(key: string, value: string): void {
      const store = getBrowserLocalStorage();
      if (store) {
        store.setItem(key, value);
        return;
      }
      memoryFallback.set(key, value);
    },

    removeItem(key: string): void {
      const store = getBrowserLocalStorage();
      if (store) {
        try {
          store.removeItem(key);
        } catch {
          // Ignore restricted storage errors.
        }
      }
      memoryFallback.delete(key);
    },

    keys(): string[] {
      const store = getBrowserLocalStorage();
      if (store) {
        const result: string[] = [];
        try {
          for (let i = 0; i < store.length; i += 1) {
            const k = store.key(i);
            if (k !== null) result.push(k);
          }
          return result;
        } catch {
          // Fall back to memory keys below.
        }
      }
      return [...memoryFallback.keys()];
    },
  };
}

/**
 * Web session token storage (localStorage-backed to stay identical to current web behavior).
 */
export function createWebSecureStoragePort(): SecureStoragePort {
  const base = createWebStoragePort();
  return {
    getItem: (key) => base.getItem(key),
    setItem: (key, value) => base.setItem(key, value),
    removeItem: (key) => base.removeItem(key),
  };
}
