// Helper murni (tanpa ketergantungan Deno) untuk mengosongkan seluruh objek Storage
// milik sebuah akun (`<userId>/...`) pada bucket privat `card-media` secara bertahap
// SEBELUM `auth.admin.deleteUser(userId)` dijalankan.
//
// Catatan Supabase Storage:
// - Menghapus user dari `auth.users` atau tabel Postgres TIDAK menghapus objek Storage/S3.
// - Penghapusan objek wajib lewat Storage API `.list()` + `.remove()` (bukan SQL langsung).
// - Karena `.remove()` menyusutkan daftar folder, tiap iterasi selalu memanggil `offset: 0`
//   hingga daftar kosong, dengan batas iterasi pengaman agar tidak pernah loop tak berhingga.

export const CARD_MEDIA_BUCKET = "card-media";
export const DEFAULT_PURGE_BATCH_SIZE = 100;
export const DEFAULT_MAX_PURGE_BATCHES = 500;

export interface StorageBucketLike {
  list(
    path?: string,
    options?: { limit?: number; offset?: number },
  ): Promise<{
    data: Array<{ name?: string | null }> | null;
    error: { message?: string; statusCode?: string | number; status?: number } | null;
  }>;
  remove(paths: string[]): Promise<{
    data: unknown[] | null;
    error: { message?: string; statusCode?: string | number; status?: number } | null;
  }>;
}

export interface StoragePurgeResult {
  ok: boolean;
  removedCount: number;
  batches: number;
  error?: string;
}

export async function purgeUserStoragePrefix(
  bucket: StorageBucketLike,
  userId: string,
  opts?: { batchSize?: number; maxBatches?: number },
): Promise<StoragePurgeResult> {
  const cleanUserId = userId.trim();
  if (!cleanUserId) {
    return { ok: false, removedCount: 0, batches: 0, error: "ID pengguna tidak valid." };
  }

  const batchSize = Math.max(1, Math.min(1000, opts?.batchSize ?? DEFAULT_PURGE_BATCH_SIZE));
  const maxBatches = Math.max(1, opts?.maxBatches ?? DEFAULT_MAX_PURGE_BATCHES);
  let removedCount = 0;
  let batches = 0;

  for (let i = 0; i < maxBatches; i++) {
    const listRes = await bucket.list(cleanUserId, { limit: batchSize, offset: 0 });
    if (listRes.error) {
      return {
        ok: false,
        removedCount,
        batches,
        error: listRes.error.message || "Gagal membaca daftar objek media akun.",
      };
    }

    const items = (listRes.data ?? []).filter(
      (it): it is { name: string } => typeof it?.name === "string" && it.name.length > 0,
    );
    if (items.length === 0) {
      return { ok: true, removedCount, batches };
    }

    const paths = items.map((it) => `${cleanUserId}/${it.name}`);
    const removeRes = await bucket.remove(paths);
    if (removeRes.error) {
      return {
        ok: false,
        removedCount,
        batches,
        error: removeRes.error.message || "Gagal menghapus objek media akun.",
      };
    }

    removedCount += paths.length;
    batches += 1;
  }

  // Pastikan benar-benar kosong setelah mencapai batas iterasi
  const tailCheck = await bucket.list(cleanUserId, { limit: 1, offset: 0 });
  if (tailCheck.error) {
    return {
      ok: false,
      removedCount,
      batches,
      error: tailCheck.error.message || "Gagal memverifikasi pengosongan objek media.",
    };
  }
  if ((tailCheck.data ?? []).some((it) => typeof it?.name === "string" && it.name.length > 0)) {
    return {
      ok: false,
      removedCount,
      batches,
      error: "Masih terdapat objek media tersisa setelah batas iterasi pembersihan.",
    };
  }

  return { ok: true, removedCount, batches };
}
