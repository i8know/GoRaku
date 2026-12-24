import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Icon, Button, PageHead, Tabs, Toggle } from "../ui";
import { platform } from "../platform";
import { useAppTheme } from "../lib/theme";
import SignOutButton, { createSignOutFlowHandler } from "../components/SignOutButton";
import { deriveSyncPresentation } from "../components/SyncStatusBadge";
import { useOnlineStatus } from "../components/layout/useOnlineStatus";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { useMediaSyncStore } from "../store/useMediaSyncStore";
import { useReviewStore } from "../store/useReviewStore";
import { useSyncStore } from "../store/useSyncStore";
import { CURRENT_CONSENT_VERSION, isSupabaseConfigured, normalizeJlptLevel } from "../lib/supabase";
import { listDictionaries, type DictionaryRecord } from "../lib/lexiconDb";
import { clearAllReviewLogs, type SyncEntity } from "../lib/deckDb";
import { formatBytes } from "../lib/deckStats";
import {
  getLocalDeviceStorageSummary,
  type LocalDeviceStorageSummary,
} from "../lib/localStorageSummary";
import { flushReviewStorageWrites } from "../lib/reviewStorage";
import {
  downloadScheduleBackupJson,
  importScheduleBackup,
} from "../lib/scheduleBackup";
import {
  getPerDeckMediaUsage,
  purgeAllServerMedia,
  refreshMediaQueueCounts,
  refreshMediaQuotaStatus,
  retryMediaUploadQueue,
  runMediaGc,
  setMediaSyncEnabled,
  type PerDeckMediaUsage,
} from "../lib/sync/mediaSync";
import {
  dismissQuarantinedItem,
  flushSyncBeforeSignOut,
  retryQuarantinedItem,
  setSyncPausedOnDevice,
  syncNow,
} from "../lib/sync/syncController";
import { refreshStudyReminder } from "../lib/studyReminders";
import type { NotificationPermissionState } from "../platform";

export const PURGE_SERVER_MEDIA_CONFIRMATION_WORD = "HAPUS MEDIA";

const SYNC_ENTITY_LABELS: Record<SyncEntity, string> = {
  settings: "Pengaturan",
  decks: "Deck",
  cards: "Kartu",
  srs_cards: "Jadwal SRS",
  daily_counters: "Counter Harian",
  review_logs: "Riwayat Ulasan",
  deck_media: "Media Kartu",
};

function formatSyncTimestamp(ts: number | null): string {
  if (!ts || !Number.isFinite(ts)) return "Belum pernah";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString("id-ID");
  }
}

const DictionaryManagerModal = lazy(() => import("../components/DictionaryManagerModal"));

const SETTINGS_CATEGORIES = [
  "Semua",
  "Profil & Akun",
  "Belajar & Tampilan",
  "Sinkronisasi & Media",
  "Kamus & Data",
] as const;
type SettingsCategory = (typeof SETTINGS_CATEGORIES)[number];

export default function SettingsPage({ notify }: { notify: (m: string) => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeCategory, setActiveCategory] = useState<SettingsCategory>("Semua");
  const [appTheme, setAppTheme] = useAppTheme();
  const user = useAppStore((s) => s.user);
  const updateUser = useAppStore((s) => s.updateUser);
  const authUser = useAuthStore((s) => s.user);
  const authStatus = useAuthStore((s) => s.status);
  const authConfigured = useAuthStore((s) => s.isConfigured);
  const authProfile = useAuthStore((s) => s.profile);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const updateEmail = useAuthStore((s) => s.updateEmail);
  const signOut = useAuthStore((s) => s.signOut);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const syncStatus = useSyncStore((s) => s.status);
  const syncPendingCount = useSyncStore((s) => s.pendingCount);
  const syncQuarantined = useSyncStore((s) => s.quarantined);
  const syncLastSyncAt = useSyncStore((s) => s.lastSyncAt);
  const syncLastError = useSyncStore((s) => s.lastError);
  const syncPausedOnDevice = useSyncStore((s) => s.pausedOnDevice);
  const syncProgress = useSyncStore((s) => s.progress);

  const mediaEnabled = useMediaSyncStore((s) => s.enabled);
  const mediaUsedBytes = useMediaSyncStore((s) => s.usedBytes);
  const mediaQuotaBytes = useMediaSyncStore((s) => s.quotaBytes);
  const mediaStoredCount = useMediaSyncStore((s) => s.storedCount);
  const mediaTransferring = useMediaSyncStore((s) => s.transferring);
  const mediaProgress = useMediaSyncStore((s) => s.progress);
  const mediaQueueCounts = useMediaSyncStore((s) => s.queueCounts);
  const mediaLastQuotaMessage = useMediaSyncStore((s) => s.lastQuotaMessage);
  const mediaLastError = useMediaSyncStore((s) => s.lastError);
  const isOnline = useOnlineStatus();

  const syncAvailable = authStatus === "signedIn" && (authConfigured || isSupabaseConfigured);
  const syncConsentPending = authProfile?.consent_version !== CURRENT_CONSENT_VERSION;
  const mediaUsedPct = Math.min(
    100,
    Math.round((mediaUsedBytes / Math.max(1, mediaQuotaBytes)) * 100),
  );
  const syncView = deriveSyncPresentation({
    status: syncStatus,
    pendingCount: syncPendingCount,
    quarantinedCount: syncQuarantined.length,
    pausedOnDevice: syncPausedOnDevice,
    progress: syncProgress,
    consentPending: syncConsentPending,
    lastError: syncLastError,
  });

  useEffect(() => {
    if (
      (location.hash === "#sinkronisasi" || location.hash === "#penyimpanan-media") &&
      typeof document !== "undefined"
    ) {
      setActiveCategory("Semua");
      document
        .getElementById(location.hash.slice(1))
        ?.scrollIntoView({ behavior: "auto", block: "start" });
    }
  }, [location.hash]);

  const [name, setName] = useState(user?.name || "");
  const [level, setLevel] = useState(user?.level || "N4");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(user?.name || "");
    setLevel(user?.level || "N4");
  }, [user?.name, user?.level]);
  const [newCards, setNewCards] = useState(settings.newCards);
  const [maxReview, setMaxReview] = useState(settings.maxReview);
  const [dayStartHour, setDayStartHour] = useState(settings.dayStartHour ?? 4);
  const [desiredRetention, setDesiredRetention] = useState(settings.desiredRetention ?? 0.9);
  const [newOrder, setNewOrder] = useState<"urutan" | "acak">(settings.newOrder ?? "urutan");
  const [furi, setFuri] = useState(settings.furi);
  const [audio, setAudio] = useState(settings.audio);
  const [romaji, setRomaji] = useState(settings.romaji);
  const [remind, setRemind] = useState(settings.remind);
  const [time, setTime] = useState(settings.time);
  const [weekly, setWeekly] = useState(settings.weekly);
  const [size, setSize] = useState(settings.size);
  const [dictModalOpen, setDictModalOpen] = useState(false);
  const [dictionaries, setDictionaries] = useState<DictionaryRecord[]>([]);
  const [localStorageSummary, setLocalStorageSummary] = useState<LocalDeviceStorageSummary | null>(null);
  const [loadingLocalStorage, setLoadingLocalStorage] = useState(false);
  const [deckMediaUsage, setDeckMediaUsage] = useState<PerDeckMediaUsage[]>([]);
  const [runningMediaGc, setRunningMediaGc] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeInput, setPurgeInput] = useState("");
  const [purgingMedia, setPurgingMedia] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmGlobalSignOut, setConfirmGlobalSignOut] = useState(false);
  const [globalSigningOut, setGlobalSigningOut] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>("prompt");
  const isNativePlatform = platform.kind === "native";
  const globalSignOutInFlightRef = useRef(false);
  const [changeEmailOpen, setChangeEmailOpen] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState("");
  const [savingEmail, setSavingEmail] = useState(false);

  const handleGlobalSignOut = createSignOutFlowHandler(
    {
      signOut: () => signOut("global"),
      notify,
      flushBeforeSignOut: () => flushSyncBeforeSignOut(3_000),
      successNotice:
        "Berhasil keluar dari semua perangkat. Sesi di perangkat lain akan berakhir paling lambat saat token aksesnya kedaluwarsa.",
      navigateToLogin: () => navigate("/login", { replace: true, state: null }),
      onPendingChange: setGlobalSigningOut,
    },
    globalSignOutInFlightRef,
  );

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEmail(true);
    const res = await updateEmail(newEmailInput);
    setSavingEmail(false);
    if (res.error) {
      notify(res.error);
      return;
    }
    setChangeEmailOpen(false);
    setNewEmailInput("");
    notify(
      "Tautan konfirmasi perubahan email telah dikirim. Periksa kotak masuk email baru (dan email lama jika diminta) untuk menyelesaikannya.",
    );
  };

  const refreshMediaPanelData = async () => {
    await Promise.all([
      refreshMediaQueueCounts().catch(() => {}),
      getPerDeckMediaUsage().then(setDeckMediaUsage).catch(() => setDeckMediaUsage([])),
      syncAvailable && !syncConsentPending ? refreshMediaQuotaStatus().catch(() => null) : Promise.resolve(null),
    ]);
  };

  const refreshLocalStorageSummary = async () => {
    setLoadingLocalStorage(true);
    try {
      const next = await getLocalDeviceStorageSummary();
      setLocalStorageSummary(next);
    } catch {
      // Abaikan kegagalan baca penyimpanan
    } finally {
      setLoadingLocalStorage(false);
    }
  };

  const handleExportSchedule = async () => {
    try {
      await downloadScheduleBackupJson();
      notify("Jadwal belajar diekspor sebagai JSON");
    } catch {
      notify("Gagal mengekspor jadwal belajar");
    }
  };

  const handleImportScheduleFile = async () => {
    const files = await platform.files.pickFiles({
      accept: ".json,application/json",
      multiple: false,
    });
    const file = files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const { cardsCount, logsCount } = await importScheduleBackup(text);
      notify(`Jadwal berhasil digabungkan (${cardsCount} kartu diproses, ${logsCount} log baru)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Berkas jadwal tidak valid";
      notify(msg);
    }
  };

  useEffect(() => {
    void listDictionaries().then(setDictionaries).catch(() => {});
    void refreshLocalStorageSummary();
    void platform.notifications.getPermission().then(setNotifPermission).catch(() => {});
  }, []);

  useEffect(() => {
    if (!syncAvailable) return;
    void refreshMediaPanelData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncAvailable, syncConsentPending, mediaEnabled, mediaStoredCount]);

  const handleSave = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      notify("Nama panggilan tidak boleh kosong");
      return;
    }
    const normalizedLevel = normalizeJlptLevel(level);
    setSaving(true);

    updateSettings({
      newCards,
      maxReview,
      dayStartHour,
      desiredRetention,
      newOrder,
      furi,
      audio,
      romaji,
      remind,
      time,
      weekly,
      size,
    });

    if (authUser) {
      const res = await updateProfile({
        display_name: cleanName,
        jlpt_level: normalizedLevel,
      });
      setSaving(false);
      if (res.error) {
        notify(`Preferensi belajar disimpan, tetapi profil akun gagal disinkronkan: ${res.error}`);
        return;
      }
    } else {
      setSaving(false);
      updateUser(cleanName, normalizedLevel);
    }

    setName(cleanName);
    setLevel(normalizedLevel);
    void refreshStudyReminder({ overrideEnabled: remind, overrideTime: time })
      .then((res) => setNotifPermission(res.permission))
      .catch(() => {});
    notify("Pengaturan disimpan");
  };

  const showCat = (cat: Exclude<SettingsCategory, "Semua">) =>
    activeCategory === "Semua" || activeCategory === cat;

  return (
    <>
      <PageHead eyebrow="PREFERENSI" title="Pengaturan" accent="設定" copy="Atur ritme belajar, tampilan kartu, tema aplikasi, dan sinkronisasi sesuai caramu.">
        <Button className="pg-primary" disabled={saving} onClick={() => void handleSave()}>
          <Icon name="check" size={17} /> {saving ? "Menyimpan…" : "Simpan perubahan"}
        </Button>
      </PageHead>

      <div className="mb-5">
        <Tabs items={SETTINGS_CATEGORIES} value={activeCategory} onChange={setActiveCategory} />
      </div>

      <div className="st-grid">
        {showCat("Profil & Akun") && (
        <section className="st-card">
          <div className="st-title"><span><Icon name="user" size={18} /></span><div><h2>Profil</h2><p>Identitas dan target belajarmu</p></div></div>
          <div className="st-profile"><div className="avatar st-avatar">{(name.trim() || "P").charAt(0).toUpperCase()}</div><div><strong>{name.trim() || "Pelajar"}</strong><small>Target {level} • {authUser?.email || user?.email || "Akun GoRaku"}</small></div></div>
          <label className="field"><span>Nama panggilan</span><input value={name} maxLength={40} autoComplete="name" required onChange={(e) => setName(e.target.value)} /></label>
          <label className="field"><span>Target level JLPT</span>
            <select value={level} onChange={(e) => setLevel(e.target.value)}>{["N5", "N4", "N3", "N2", "N1"].map((l) => <option key={l}>{l}</option>)}</select>
          </label>
        </section>
        )}

        {showCat("Profil & Akun") && (
        <section className="st-card" aria-labelledby="settings-account-heading">
          <div className="st-title">
            <span><Icon name="lock" size={18} /></span>
            <div>
              <h2 id="settings-account-heading">Akun</h2>
              <p>Sesi masuk pada perangkat ini</p>
            </div>
          </div>
          <div className="st-row">
            <div>
              <strong>Email</strong>
              <small>{authUser?.email || user?.email || "-"}</small>
            </div>
            <SignOutButton variant="label" />
          </div>
          {syncAvailable && (
            <div className="st-actions" style={{ marginTop: 10 }}>
              {!changeEmailOpen && (
                <Button
                  className="outline-button"
                  onClick={() => {
                    setNewEmailInput("");
                    setChangeEmailOpen(true);
                  }}
                >
                  <Icon name="edit" size={15} /> Ubah email
                </Button>
              )}
              {!confirmGlobalSignOut && (
                <Button
                  className="outline-button warn"
                  disabled={globalSigningOut}
                  onClick={() => setConfirmGlobalSignOut(true)}
                >
                  <Icon name="logout" size={15} /> Keluar dari semua perangkat
                </Button>
              )}
            </div>
          )}
          {syncAvailable && changeEmailOpen && (
            <form
              onSubmit={(e) => void handleChangeEmail(e)}
              className="st-media-purge-box"
              style={{ marginTop: 10, borderColor: "var(--garis)", background: "var(--tsuki)" }}
            >
              <p>
                Masukkan alamat email baru. GoRaku akan mengirim tautan verifikasi sebelum email akun diperbarui.
              </p>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={newEmailInput}
                onChange={(e) => setNewEmailInput(e.target.value)}
                placeholder="email-baru@contoh.com"
                aria-label="Alamat email baru"
                required
                disabled={savingEmail}
              />
              <div className="st-actions">
                <Button
                  type="submit"
                  className="outline-button"
                  disabled={savingEmail || !isOnline}
                  title={!isOnline ? "Membutuhkan koneksi internet" : undefined}
                >
                  {savingEmail ? "Mengirim…" : "Kirim konfirmasi email"}
                </Button>
                <Button
                  className="outline-button"
                  disabled={savingEmail}
                  onClick={() => {
                    setChangeEmailOpen(false);
                    setNewEmailInput("");
                  }}
                >
                  Batal
                </Button>
              </div>
            </form>
          )}
          {syncAvailable && confirmGlobalSignOut && (
            <div
              className="st-media-purge-box"
              role="region"
              aria-label="Konfirmasi keluar dari semua perangkat"
              style={{ marginTop: 10 }}
            >
              <p>
                Semua perangkat lain yang memakai akun ini akan dicabut sesinya dan berhenti bekerja
                paling lambat saat token aksesnya kedaluwarsa. Data lokal pada perangkat ini tetap tersimpan aman.
              </p>
              <div className="st-actions">
                <Button
                  className="outline-button warn"
                  disabled={globalSigningOut}
                  onClick={() => void handleGlobalSignOut()}
                >
                  <Icon name="logout" size={15} />{" "}
                  {globalSigningOut ? "Mengeluarkan…" : "Konfirmasi keluar semua perangkat"}
                </Button>
                <Button
                  className="outline-button"
                  disabled={globalSigningOut}
                  onClick={() => setConfirmGlobalSignOut(false)}
                >
                  Batal
                </Button>
              </div>
            </div>
          )}
          <p className="st-note mt-3">
            Data belajarmu tetap tersimpan lokal di perangkat ini dan disinkronkan ke akunmu secara otomatis saat terhubung.
          </p>
        </section>
        )}

        {showCat("Sinkronisasi & Media") && (
        <section className="st-card" id="sinkronisasi" aria-labelledby="settings-sync-heading">
          <div className="st-title">
            <span><Icon name="refresh" size={18} /></span>
            <div>
              <h2 id="settings-sync-heading">Sinkronisasi</h2>
              <p>Sinkronisasi data belajar lintas perangkat (local-first)</p>
            </div>
          </div>

          {!syncAvailable ? (
            <p className="st-note">
              Masuk ke akun GoRaku dengan layanan Supabase aktif untuk menyinkronkan deck, kartu, jadwal FSRS, dan pengaturan antar perangkat.
            </p>
          ) : (
            <>
              <div className="st-row">
                <div>
                  <strong>Status saat ini</strong>
                  <small aria-live="polite">
                    <span className={`sync-inline-status sync-tone--${syncView.tone}`}>
                      <Icon name={syncView.icon} size={13} /> {syncView.label}
                    </span>
                  </small>
                </div>
                <Button
                  className="outline-button"
                  disabled={syncStatus === "syncing" || syncPausedOnDevice || syncConsentPending || !isOnline}
                  title={!isOnline ? "Membutuhkan koneksi internet" : undefined}
                  onClick={async () => {
                    const res = await syncNow({ manual: true });
                    if (res?.ok) {
                      notify("Sinkronisasi selesai");
                    } else if (res?.error) {
                      notify(res.error.message);
                    }
                  }}
                >
                  <Icon name="refresh" size={15} />{" "}
                  {syncStatus === "syncing" ? "Menyinkronkan…" : "Sinkronkan sekarang"}
                </Button>
              </div>

              <div className="st-row">
                <div>
                  <strong>Terakhir tersinkron</strong>
                  <small>{formatSyncTimestamp(syncLastSyncAt)}</small>
                </div>
                <div style={{ textAlign: "right" }}>
                  <strong>Perubahan tertunda</strong>
                  <small>{syncPendingCount.toLocaleString("id-ID")} perubahan</small>
                </div>
              </div>

              <div className="st-row">
                <div>
                  <strong>Jeda sinkronisasi di perangkat ini</strong>
                  <small>Perubahan tetap disimpan secara lokal sampai diaktifkan lagi</small>
                </div>
                <Toggle
                  on={syncPausedOnDevice}
                  onChange={(paused) => {
                    setSyncPausedOnDevice(paused);
                    notify(
                      paused
                        ? "Sinkronisasi dijeda di perangkat ini"
                        : "Sinkronisasi diaktifkan kembali",
                    );
                  }}
                  label="Jeda sinkronisasi di perangkat ini"
                />
              </div>

              {syncLastError && (
                <div className="sync-alert" role="alert">
                  <Icon name="alert" size={15} />
                  <span>{syncLastError}</span>
                </div>
              )}

              {syncQuarantined.length > 0 && (
                <div className="sync-quarantine" aria-label="Daftar perubahan yang perlu ditinjau">
                  <p className="sync-quarantine-head">
                    <Icon name="alert" size={14} />{" "}
                    <strong>{syncQuarantined.length} perubahan ditolak server</strong>, data lain tetap tersinkron.
                  </p>
                  <ul className="sync-quarantine-list">
                    {syncQuarantined.map((row) => (
                      <li key={row.id ?? `${row.entity}:${row.key}`} className="sync-quarantine-item">
                        <div className="sync-quarantine-meta">
                          <strong>
                            {SYNC_ENTITY_LABELS[row.entity] ?? row.entity} · <code>{row.key}</code>
                          </strong>
                          <small>{row.error || "Ditolak oleh aturan validasi server."}</small>
                        </div>
                        <div className="sync-quarantine-actions">
                          <Button
                            className="outline-button"
                            disabled={!isOnline}
                            title={!isOnline ? "Membutuhkan koneksi internet" : undefined}
                            onClick={async () => {
                              if (row.id !== undefined) {
                                await retryQuarantinedItem(row.id);
                                notify("Mencoba menyinkronkan ulang baris yang tertahan");
                              }
                            }}
                          >
                            Coba lagi
                          </Button>
                          <Button
                            className="outline-button warn"
                            onClick={async () => {
                              if (row.id !== undefined) {
                                await dismissQuarantinedItem(row.id);
                                notify("Baris yang tertahan dihapus dari antrean sinkronisasi");
                              }
                            }}
                          >
                            Abaikan
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="st-note mt-2">
                Buku/novel, manga, dan kamus Yomitan tetap disimpan lokal di perangkat masing-masing. Media kartu (audio/gambar) bersifat opsional dan dapat diatur pada bagian Penyimpanan media.
              </p>
            </>
          )}
        </section>
        )}

        {showCat("Sinkronisasi & Media") && (
        <section className="st-card" id="penyimpanan-media" aria-labelledby="settings-media-storage-heading">
          <div className="st-title">
            <span><Icon name="volume" size={18} /></span>
            <div>
              <h2 id="settings-media-storage-heading">Penyimpanan media</h2>
              <p>Sinkronisasi opsional audio &amp; gambar kartu dengan kuota per akun</p>
            </div>
          </div>

          {!syncAvailable ? (
            <p className="st-note">
              Masuk ke akun GoRaku dengan layanan Supabase aktif untuk menyalakan sinkronisasi media kartu (opsional, nonaktif secara bawaan). Buku/novel, halaman manga, dan kamus Yomitan tidak pernah disinkronkan.
            </p>
          ) : (
            <>
              <div className="st-row">
                <div>
                  <strong>Sinkronkan media kartu</strong>
                  <small>
                    Nonaktif secara bawaan · unggah audio &amp; gambar kartu ke bucket privat akunmu
                  </small>
                </div>
                <Toggle
                  on={mediaEnabled}
                  disabled={syncConsentPending}
                  onChange={(next) => {
                    if (syncConsentPending) {
                      notify("Setujui versi kebijakan privasi terbaru terlebih dahulu");
                      return;
                    }
                    setMediaSyncEnabled(next);
                    notify(
                      next
                        ? "Sinkronisasi media kartu diaktifkan"
                        : "Sinkronisasi media kartu dimatikan (salinan lokal tetap utuh)",
                    );
                  }}
                  label="Sinkronkan media kartu"
                />
              </div>

              {syncConsentPending && (
                <p className="st-note" role="note">
                  Setujui versi Kebijakan Privasi terbaru (<code>{CURRENT_CONSENT_VERSION}</code>) terlebih dahulu sebelum mengaktifkan sinkronisasi media kartu.
                </p>
              )}

              <div className="st-storage-meter">
                <div className="st-storage-meter-head">
                  <strong>Kuota penyimpanan media akun</strong>
                  <span>
                    {formatBytes(mediaUsedBytes)} / {formatBytes(mediaQuotaBytes)} ({mediaUsedPct}%)
                  </span>
                </div>
                <div
                  className="st-storage-bar"
                  role="progressbar"
                  aria-label="Kuota penyimpanan media akun"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={mediaUsedPct}
                >
                  <span style={{ width: `${mediaUsedPct}%` }} />
                </div>
                <small className="st-note" style={{ margin: 0 }}>
                  {mediaStoredCount.toLocaleString("id-ID")} objek tersimpan di server · tersisa{" "}
                  {formatBytes(Math.max(0, mediaQuotaBytes - mediaUsedBytes))}
                </small>
              </div>

              <div aria-live="polite" style={{ display: "grid", gap: "6px" }}>
                {mediaTransferring && mediaProgress && (
                  <p className="st-note" style={{ margin: 0 }}>
                    {mediaProgress.phase === "upload" ? "Mengunggah media kartu…" : "Mengunduh media kartu…"}{" "}
                    ({mediaProgress.done}/{mediaProgress.total})
                  </p>
                )}

                {(mediaQueueCounts.pending > 0 ||
                  mediaQueueCounts.uploading > 0 ||
                  mediaQueueCounts.failed > 0 ||
                  mediaQueueCounts.overQuota > 0 ||
                  mediaQueueCounts.rejected > 0) && (
                  <div className="st-media-queue-pills" aria-label="Status antrean media">
                    {mediaQueueCounts.pending > 0 && (
                      <span className="st-media-pill">{mediaQueueCounts.pending} menunggu</span>
                    )}
                    {mediaQueueCounts.uploading > 0 && (
                      <span className="st-media-pill">{mediaQueueCounts.uploading} mengunggah</span>
                    )}
                    {mediaQueueCounts.failed > 0 && (
                      <span className="st-media-pill is-warn">{mediaQueueCounts.failed} gagal</span>
                    )}
                    {mediaQueueCounts.overQuota > 0 && (
                      <span className="st-media-pill is-warn">
                        {mediaQueueCounts.overQuota} tertahan (kuota penuh)
                      </span>
                    )}
                    {mediaQueueCounts.rejected > 0 && (
                      <span className="st-media-pill is-warn">
                        {mediaQueueCounts.rejected} ditolak (tipe/ukuran tidak didukung)
                      </span>
                    )}
                  </div>
                )}
              </div>

              {(mediaLastQuotaMessage || mediaLastError) && (
                <div className="sync-alert" role="alert">
                  <Icon name="alert" size={15} />
                  <span>{mediaLastQuotaMessage || mediaLastError}</span>
                </div>
              )}

              <div>
                <div className="st-row" style={{ marginBottom: 4 }}>
                  <div>
                    <strong>Rincian per deck</strong>
                    <small>Media kartu yang terpetakan ke penyimpanan akun</small>
                  </div>
                </div>
                {deckMediaUsage.length > 0 ? (
                  <ul className="st-media-decks">
                    {deckMediaUsage.map((item) => (
                      <li key={item.deckId}>
                        <strong title={item.title}>{item.title}</strong>
                        <span className="st-storage-val">
                          {item.fileCount.toLocaleString("id-ID")} berkas · {formatBytes(item.totalBytes)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="st-note" style={{ margin: 0 }}>
                    Belum ada media kartu yang tersinkron di server.
                  </p>
                )}
              </div>

              <div className="st-actions">
                {(mediaQueueCounts.failed > 0 || mediaQueueCounts.overQuota > 0) && (
                  <Button
                    className="outline-button"
                    disabled={syncConsentPending || !isOnline}
                    title={!isOnline ? "Membutuhkan koneksi internet" : undefined}
                    onClick={() => {
                      void retryMediaUploadQueue().then(() => {
                        notify("Mencoba mengunggah ulang antrean media");
                        void refreshMediaPanelData();
                      });
                    }}
                  >
                    <Icon name="refresh" size={15} /> Coba lagi antrean
                  </Button>
                )}

                <Button
                  className="outline-button"
                  disabled={runningMediaGc || syncConsentPending || !isOnline}
                  title={!isOnline ? "Membutuhkan koneksi internet" : undefined}
                  onClick={async () => {
                    setRunningMediaGc(true);
                    try {
                      const res = await runMediaGc({ force: true });
                      await refreshMediaPanelData();
                      if (res.error) {
                        notify(`Gagal membersihkan penyimpanan: ${res.error}`);
                      } else if (res.deletedCount > 0) {
                        notify(
                          `Pembersihan selesai: ${res.deletedCount} objek dibebaskan (${formatBytes(res.freedBytes)})`,
                        );
                      } else {
                        notify("Tidak ada objek media tak terpakai di server");
                      }
                    } finally {
                      setRunningMediaGc(false);
                    }
                  }}
                >
                  <Icon name="sparkle" size={15} />{" "}
                  {runningMediaGc ? "Membersihkan…" : "Bersihkan penyimpanan"}
                </Button>

                {!purgeOpen && (
                  <Button
                    className="outline-button warn"
                    disabled={purgingMedia || syncConsentPending || !isOnline}
                    title={!isOnline ? "Membutuhkan koneksi internet" : undefined}
                    onClick={() => {
                      setPurgeInput("");
                      setPurgeOpen(true);
                    }}
                  >
                    <Icon name="trash" size={15} /> Hapus media saya dari server
                  </Button>
                )}
              </div>

              {purgeOpen && (
                <div className="st-media-purge-box" role="region" aria-label="Konfirmasi hapus media server">
                  <p>
                    Tindakan ini menghapus seluruh objek media kartu akunmu di server Supabase dan
                    mengosongkan kuota menjadi 0 B. <strong>Salinan media lokal di perangkat ini tetap utuh.</strong>{" "}
                    Ketik <code>{PURGE_SERVER_MEDIA_CONFIRMATION_WORD}</code> untuk melanjutkan.
                  </p>
                  <input
                    type="text"
                    value={purgeInput}
                    onChange={(e) => setPurgeInput(e.target.value)}
                    placeholder={`Ketik ${PURGE_SERVER_MEDIA_CONFIRMATION_WORD}`}
                    aria-label={`Ketik ${PURGE_SERVER_MEDIA_CONFIRMATION_WORD} untuk konfirmasi`}
                    disabled={purgingMedia}
                  />
                  <div className="st-actions">
                    <Button
                      className="outline-button warn"
                      disabled={
                        purgingMedia ||
                        purgeInput.trim().toUpperCase() !== PURGE_SERVER_MEDIA_CONFIRMATION_WORD
                      }
                      onClick={async () => {
                        setPurgingMedia(true);
                        try {
                          const res = await purgeAllServerMedia();
                          await Promise.all([refreshMediaPanelData(), refreshLocalStorageSummary()]);
                          if (res.ok) {
                            setPurgeOpen(false);
                            setPurgeInput("");
                            notify(
                              `Media server berhasil dihapus (${res.deletedCount} objek). Salinan lokal tetap utuh.`,
                            );
                          } else {
                            notify(res.error || "Gagal menghapus media dari server");
                          }
                        } finally {
                          setPurgingMedia(false);
                        }
                      }}
                    >
                      <Icon name="trash" size={15} />{" "}
                      {purgingMedia ? "Menghapus…" : "Konfirmasi hapus media server"}
                    </Button>
                    <Button
                      className="outline-button"
                      disabled={purgingMedia}
                      onClick={() => {
                        setPurgeOpen(false);
                        setPurgeInput("");
                      }}
                    >
                      Batal
                    </Button>
                  </div>
                </div>
              )}

              <p className="st-note mt-2">
                Yang disinkronkan saat aktif: audio dan gambar raster kartu flashcard (kuota bawaan
                50 MB/akun; audio ≤ 3 MB; gambar ≤ 1,5 MB setelah diubah ukuran ≤ 1024 px; SVG
                ditolak). Buku/novel, halaman manga, dan kamus Yomitan tetap lokal saja dan tidak
                pernah diunggah.
              </p>
            </>
          )}
        </section>
        )}

        {showCat("Kamus & Data") && (
        <section className="st-card" id="penyimpanan-lokal" aria-labelledby="settings-local-storage-heading">
          <div className="st-title">
            <span><Icon name="deck" size={18} /></span>
            <div>
              <h2 id="settings-local-storage-heading">Penyimpanan di perangkat ini</h2>
              <p>Pemakaian IndexedDB &amp; media lokal pada peramban ini (hanya baca)</p>
            </div>
          </div>

          {localStorageSummary?.estimate && localStorageSummary.estimate.quota > 0 ? (
            <div className="st-storage-meter">
              <div className="st-storage-meter-head">
                <strong>Total terpakai di peramban</strong>
                <span>
                  {formatBytes(localStorageSummary.estimate.usage)} /{" "}
                  {formatBytes(localStorageSummary.estimate.quota)} (
                  {Math.min(
                    100,
                    Math.round(
                      (localStorageSummary.estimate.usage / localStorageSummary.estimate.quota) * 100,
                    ),
                  )}
                  %)
                </span>
              </div>
              <div
                className="st-storage-bar"
                role="progressbar"
                aria-label="Pemakaian penyimpanan peramban"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(
                  100,
                  Math.round(
                    (localStorageSummary.estimate.usage / localStorageSummary.estimate.quota) * 100,
                  ),
                )}
              >
                <span
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (localStorageSummary.estimate.usage / localStorageSummary.estimate.quota) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
            </div>
          ) : (
            <p className="st-note">
              {loadingLocalStorage
                ? "Menghitung pemakaian penyimpanan lokal…"
                : "Estimasi kuota peramban tidak tersedia di lingkungan ini."}
            </p>
          )}

          <div className="st-row">
            <div>
              <strong>Media kartu</strong>
              <small>Audio &amp; gambar kartu flashcard</small>
            </div>
            <span className="st-storage-val">
              {localStorageSummary
                ? `${localStorageSummary.cardMedia.count.toLocaleString("id-ID")} berkas · ${formatBytes(localStorageSummary.cardMedia.bytes)}`
                : "Belum dimuat"}
            </span>
          </div>

          <div className="st-row">
            <div>
              <strong>Buku / novel</strong>
              <small>EPUB &amp; TXT di Perpustakaan</small>
            </div>
            <span className="st-storage-val">
              {localStorageSummary
                ? `${localStorageSummary.novels.count.toLocaleString("id-ID")} buku · ${formatBytes(localStorageSummary.novels.bytes)}`
                : "Belum dimuat"}
            </span>
          </div>

          <div className="st-row">
            <div>
              <strong>Halaman manga</strong>
              <small>
                {localStorageSummary
                  ? `${localStorageSummary.manga.booksCount.toLocaleString("id-ID")} judul manga`
                  : "Manga lokal"}
              </small>
            </div>
            <span className="st-storage-val">
              {localStorageSummary
                ? `${localStorageSummary.manga.pagesCount.toLocaleString("id-ID")} halaman · ${formatBytes(localStorageSummary.manga.bytes)}`
                : "Belum dimuat"}
            </span>
          </div>

          <div className="st-row">
            <div>
              <strong>Kamus Yomitan</strong>
              <small>
                {localStorageSummary
                  ? `${localStorageSummary.dictionaries.termCount.toLocaleString("id-ID")} entri`
                  : "Kamus lokal"}
              </small>
            </div>
            <span className="st-storage-val">
              {localStorageSummary
                ? `${localStorageSummary.dictionaries.count.toLocaleString("id-ID")} kamus · ${localStorageSummary.dictionaries.estimated ? "~" : ""}${formatBytes(localStorageSummary.dictionaries.bytes)}`
                : "Belum dimuat"}
            </span>
          </div>

          <div className="st-row">
            <p className="st-note" style={{ margin: 0 }}>
              Buku, manga, dan kamus tidak disinkronkan ke server, jadi impor ulang berkasnya jika kamu berpindah ke perangkat baru.
            </p>
            <Button
              className="outline-button"
              disabled={loadingLocalStorage}
              onClick={() => void refreshLocalStorageSummary()}
            >
              <Icon name="refresh" size={14} /> {loadingLocalStorage ? "Menghitung…" : "Perbarui"}
            </Button>
          </div>
        </section>
        )}

        {showCat("Belajar & Tampilan") && (
        <section className="st-card">
          <div className="st-title"><span><Icon name="target" size={18} /></span><div><h2>Ritme belajar</h2><p>Batas harian agar tetap konsisten</p></div></div>
          <div className="st-range"><div><span>Kartu baru per hari</span><b>{newCards}</b></div><input type="range" min={1} max={50} step={1} value={newCards} onChange={(e) => setNewCards(+e.target.value)} aria-label="Kartu baru per hari" /></div>
          <div className="st-range"><div><span>Maksimum review per hari</span><b>{maxReview}</b></div><input type="range" min={40} max={300} step={20} value={maxReview} onChange={(e) => setMaxReview(+e.target.value)} aria-label="Maksimum review per hari" /></div>
          <div className="st-range"><div><span>Pergantian hari belajar</span><b>{String(dayStartHour).padStart(2, "0")}:00</b></div><input type="range" min={0} max={8} step={1} value={dayStartHour} onChange={(e) => setDayStartHour(+e.target.value)} aria-label="Pergantian hari belajar" /></div>
          <div className="st-range"><div><span>Target ingatan (FSRS)</span><b>{Math.round(desiredRetention * 100)}%</b></div><input type="range" min={0.8} max={0.97} step={0.01} value={desiredRetention} onChange={(e) => setDesiredRetention(+e.target.value)} aria-label="Target ingatan (FSRS)" /></div>
          <div className="st-row"><div><strong>Urutan kartu baru</strong><small>Sesuai urutan deck atau diacak per hari</small></div>
            <div className="st-seg" role="group" aria-label="Urutan kartu baru">
              {([
                { id: "urutan", label: "Urutan" },
                { id: "acak", label: "Acak" },
              ] as const).map((opt) => (
                <button key={opt.id} type="button" aria-pressed={newOrder === opt.id} className={newOrder === opt.id ? "on" : ""} onClick={() => setNewOrder(opt.id)}>
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <p className="st-note">Target retensi lebih tinggi menjadwalkan review lebih sering agar hafalan lebih kuat.</p>
          <p className="st-note">Estimasi waktu: sekitar <strong>{Math.round((newCards * 1.2 + maxReview * 0.18) / 5) * 5} menit</strong> per hari.</p>
        </section>
        )}

        {showCat("Belajar & Tampilan") && (
        <section className="st-card">
          <div className="st-title"><span><Icon name="cards" size={18} /></span><div><h2>Tampilan &amp; Tema</h2><p>Tema antarmuka dan tampilan kartu</p></div></div>
          <div className="st-row"><div><strong>Tema aplikasi</strong><small>Washi terang untuk siang, Sumi-Ai gelap untuk malam</small></div>
            <div className="st-seg" role="group" aria-label="Tema aplikasi">
              {([
                { id: "light", label: "Washi" },
                { id: "dark", label: "Sumi-Ai" },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={appTheme === opt.id}
                  className={appTheme === opt.id ? "on" : ""}
                  onClick={() => {
                    setAppTheme(opt.id);
                    notify(opt.id === "dark" ? "Tema Sumi-Ai (gelap) diaktifkan" : "Tema Washi (terang) diaktifkan");
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="st-row"><div><strong>Tampilkan furigana</strong><small>Bacaan hiragana di atas kanji</small></div><Toggle on={furi} onChange={setFuri} label="Furigana" /></div>
          <div className="st-row"><div><strong>Putar audio otomatis</strong><small>Saat kartu dibalik</small></div><Toggle on={audio} onChange={setAudio} label="Audio otomatis" /></div>
          <div className="st-row"><div><strong>Tampilkan romaji</strong><small>Untuk pemula</small></div><Toggle on={romaji} onChange={setRomaji} label="Romaji" /></div>
          <div className="st-row"><div><strong>Ukuran teks Jepang</strong></div>
            <div className="st-seg" role="group" aria-label="Ukuran teks Jepang">
              {["Kecil", "Sedang", "Besar"].map((s) => (
                <button key={s} type="button" aria-pressed={size === s} className={size === s ? "on" : ""} onClick={() => setSize(s)}>{s}</button>
              ))}
            </div>
          </div>
        </section>
        )}

        {showCat("Belajar & Tampilan") && (
        <section className="st-card" id="pengingat-belajar" aria-labelledby="settings-reminder-heading">
          <div className="st-title">
            <span><Icon name="bell" size={18} /></span>
            <div>
              <h2 id="settings-reminder-heading">Pengingat belajar</h2>
              <p>Notifikasi lokal harian agar ritme belajarmu tetap terjaga</p>
            </div>
          </div>
          <div className="st-row">
            <div>
              <strong>Aktifkan pengingat belajar</strong>
              <small>Notifikasi lokal harian (tanpa push/FCM, hemat baterai)</small>
            </div>
            <Toggle
              on={remind}
              onChange={(next) => {
                if (!next) {
                  setRemind(false);
                  updateSettings({ remind: false });
                  void refreshStudyReminder({ overrideEnabled: false, overrideTime: time })
                    .then((res) => setNotifPermission(res.permission))
                    .catch(() => {});
                  notify("Pengingat belajar dimatikan");
                  return;
                }
                void refreshStudyReminder({
                  requestPermissionIfPrompt: true,
                  overrideEnabled: true,
                  overrideTime: time,
                }).then((res) => {
                  setNotifPermission(res.permission);
                  if (res.permission === "denied") {
                    setRemind(false);
                    updateSettings({ remind: false });
                    notify("Izin notifikasi belum diberikan. Aktifkan melalui Pengaturan perangkat.");
                    return;
                  }
                  setRemind(true);
                  updateSettings({ remind: true, time });
                  if (isNativePlatform && res.scheduled) {
                    notify(`Pengingat belajar dijadwalkan setiap hari pukul ${time}`);
                  } else if (!isNativePlatform) {
                    notify("Preferensi pengingat disimpan (notifikasi terjadwal aktif di aplikasi Android)");
                  }
                });
              }}
              label="Pengingat belajar"
            />
          </div>
          <div className="st-row">
            <div>
              <strong>Waktu pengingat</strong>
              <small>Bawaan 19:00 waktu lokal perangkat</small>
            </div>
            <input
              className="st-time"
              type="time"
              value={time}
              disabled={!remind}
              onChange={(e) => {
                const nextTime = e.target.value || "19:00";
                setTime(nextTime);
                updateSettings({ time: nextTime });
                if (remind) {
                  void refreshStudyReminder({ overrideEnabled: true, overrideTime: nextTime })
                    .then((res) => setNotifPermission(res.permission))
                    .catch(() => {});
                }
              }}
              aria-label="Waktu pengingat"
            />
          </div>
          {notifPermission === "denied" && (
            <p className="st-note" role="status" aria-live="polite">
              Izin notifikasi sedang ditolak oleh sistem. Untuk mengaktifkannya kembali, buka{" "}
              <strong>Pengaturan perangkat → Aplikasi → GoRaku → Notifikasi</strong>, lalu aktifkan kembali tombol di atas.
            </p>
          )}
          <div className="st-row"><div><strong>Ringkasan mingguan</strong><small>Dikirim setiap hari Minggu</small></div><Toggle on={weekly} onChange={setWeekly} label="Ringkasan mingguan" /></div>
        </section>
        )}

        {showCat("Kamus & Data") && (
        <section className="st-card st-danger">
          <div className="st-title"><span><Icon name="upload" size={18} /></span><div><h2>Data &amp; Kamus</h2><p>Kelola kamus lokal, koleksi deck, dan riwayat belajarmu</p></div></div>
          <p className="st-note">Data belajar disimpan di peramban ini (localStorage &amp; IndexedDB). Ekspor jadwal secara berkala agar progres tidak hilang saat data situs dibersihkan.</p>
          <div className="st-actions">
            <Button className="outline-button" onClick={() => navigate("/privasi")}>
              <Icon name="lock" size={16} /> Kebijakan Privasi
            </Button>
            <Button className="outline-button" onClick={() => navigate("/syarat")}>
              <Icon name="bookmark" size={16} /> Syarat Penggunaan
            </Button>
            <Button className="outline-button" onClick={() => navigate("/license")}>
              <Icon name="bookmark" size={16} /> Lisensi &amp; Atribusi Sumber Data
            </Button>
            <Button className="outline-button" onClick={() => setDictModalOpen(true)}>
              <Icon name="book" size={16} /> Kelola Kamus Yomitan ({dictionaries.filter((d) => d.enabled).length})
            </Button>
            <Button className="outline-button" onClick={() => void handleExportSchedule()}>
              <Icon name="download" size={16} /> Ekspor jadwal belajar (JSON)
            </Button>
            <Button className="outline-button" onClick={() => void handleImportScheduleFile()}>
              <Icon name="upload" size={16} /> Impor jadwal belajar (JSON)
            </Button>
            <Button className="outline-button" onClick={() => navigate("/deck")}>
              <Icon name="upload" size={16} /> Ekspor / Kelola Deck
            </Button>
            <Button className="outline-button" onClick={() => navigate("/deck")}>
              <Icon name="plus" size={16} /> Impor Deck (.apkg)
            </Button>
            {!confirmReset ? (
              <Button className="outline-button warn" onClick={() => setConfirmReset(true)}>
                <Icon name="trash" size={16} /> Reset progres review
              </Button>
            ) : (
              <>
                <Button
                  className="outline-button warn"
                  onClick={() => {
                    useReviewStore.setState({ srsCards: {}, newIntroduced: {}, activity: {} });
                    void flushReviewStorageWrites();
                    void clearAllReviewLogs();
                    setConfirmReset(false);
                    notify("Semua progres ulasan kartu berhasil direset");
                  }}
                >
                  <Icon name="trash" size={16} /> Konfirmasi Reset Progres
                </Button>
                <Button className="outline-button" onClick={() => setConfirmReset(false)}>
                  Batal
                </Button>
              </>
            )}
          </div>
        </section>
        )}
      </div>

      {dictModalOpen && (
        <Suspense fallback={null}>
          <DictionaryManagerModal
            open={dictModalOpen}
            onClose={() => setDictModalOpen(false)}
            onDictionariesChanged={setDictionaries}
          />
        </Suspense>
      )}
    </>
  );
}
