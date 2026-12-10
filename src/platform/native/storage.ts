import { createWebSecureStoragePort, createWebStoragePort } from "../web/storage";
import type { SecureStoragePort, StoragePort } from "../ports";

/**
 * M1 native key-value storage backed by Android WebView localStorage (with in-memory fallback).
 */
export function createNativeStoragePort(): StoragePort {
  return createWebStoragePort();
}

/**
 * M1 native session storage.
 *
 * Security note (documented in `docs/mobile/keamanan.md`):
 * M1 intentionally keeps the Supabase Auth session in Android WebView private app storage
 * (`allowBackup="false"`, sandboxed per-UID). Upgrading this adapter to Android Keystore /
 * EncryptedSharedPreferences is planned for M2 without changing any callers.
 */
export function createNativeSecureStoragePort(): SecureStoragePort {
  return createWebSecureStoragePort();
}
