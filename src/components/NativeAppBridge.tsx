import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "../ui";
import { parseAuthCallbackUrl, parseIncomingImportUrl } from "../core/authDeepLink";
import { enqueueIncomingImportFile } from "../lib/incomingImport";
import { liveDeckStats } from "../lib/deckStats";
import { getActiveReviewGuard } from "../lib/reviewSessionGuard";
import { refreshStudyReminder } from "../lib/studyReminders";
import { initPlatformShell, platform } from "../platform";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { useReviewStore } from "../store/useReviewStore";
import { useToastStore } from "../store/useToastStore";

const ROOT_ROUTES = new Set(["/", "/beranda", "/login"]);

/**
 * Resolves the best review destination when the user taps a study reminder notification.
 */
function resolveNotificationReviewRoute(): string {
  const { decks, settings, deckLimits } = useAppStore.getState();
  const { srsCards, newIntroduced } = useReviewStore.getState();
  const parentIds = new Set(decks.filter((d) => d.parentId).map((d) => d.parentId!));
  const now = Date.now();
  const firstDue =
    decks.find(
      (d) =>
        !parentIds.has(d.id) &&
        liveDeckStats(d, srsCards[d.id], newIntroduced[d.id], settings, now, deckLimits).due > 0,
    ) ?? decks.find((d) => !parentIds.has(d.id));
  return firstDue ? `/deck/${firstDue.id}/review` : "/deck";
}

/**
 * Attempts to dismiss the topmost open modal/sheet/dialog in the DOM before navigating back.
 */
function tryDismissTopModal(): boolean {
  if (typeof document === "undefined") return false;
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
  );
  if (dialogs.length === 0) return false;
  const top = dialogs[dialogs.length - 1];
  const closeBtn = top.querySelector<HTMLButtonElement>(
    'button.modal-close, button.mobile-drawer-close, button[aria-label^="Tutup"]',
  );
  if (closeBtn && !closeBtn.disabled) {
    closeBtn.click();
    return true;
  }
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  return true;
}

/**
 * Native Android runtime bridge mounted once inside `<BrowserRouter>`.
 * Strict no-op when `platform.kind !== "native"` so web behavior stays 100% unchanged.
 */
export default function NativeAppBridge() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location.pathname);
  locationRef.current = location.pathname;

  const [confirmExitReview, setConfirmExitReview] = useState<{ deckId: string | null } | null>(
    null,
  );
  const confirmExitRef = useRef(confirmExitReview);
  confirmExitRef.current = confirmExitReview;

  const handleIncomingUrl = useCallback(
    async (rawUrl: string) => {
      if (!rawUrl) return;

      // 1. Auth deep-link callback (`goraku://auth/callback`)
      const authParsed = parseAuthCallbackUrl(rawUrl);
      if (authParsed.ok) {
        const res = await useAuthStore.getState().completeAuthCallbackUrl(rawUrl);
        if (res.error) {
          useToastStore.getState().notify(res.error);
        }
        if (res.redirectPath) {
          navigate(res.redirectPath, { replace: true });
        }
        return;
      }

      // 2. Incoming `.apkg`/`.colpkg`/`.zip` via Android "Open with / Share to GoRaku"
      const fileParsed = parseIncomingImportUrl(rawUrl);
      if (fileParsed.ok && platform.files.readIncomingFile) {
        try {
          const file = await platform.files.readIncomingFile(
            fileParsed.uri,
            fileParsed.suggestedName,
          );
          enqueueIncomingImportFile(file);
          navigate("/deck");
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : "Gagal membuka berkas yang dibagikan ke GoRaku.";
          useToastStore.getState().notify(msg);
        }
      }
    },
    [navigate],
  );

  useEffect(() => {
    if (platform.kind !== "native") return;

    void initPlatformShell();

    // Cold-start launch URL (auth callback or "Open with / Share to GoRaku")
    void platform.authRedirect.getInitialReturnUrl?.().then((launchUrl) => {
      if (launchUrl) {
        void handleIncomingUrl(launchUrl);
      }
    });

    // Warm-start deep links & share intents
    const unsubReturnUrl = platform.authRedirect.onReturnUrl((url) => {
      void handleIncomingUrl(url);
    });

    // Local notification tap -> jump directly to review screen
    const unsubNotifAction = platform.notifications.onAction?.(() => {
      navigate(resolveNotificationReviewRoute());
    });

    // Refresh daily study reminder body/time once on cold start (never prompts for permission)
    void refreshStudyReminder().catch(() => {});

    // Android hardware Back button & foreground lifecycle handling:
    // 1) Foreground -> refresh study reminder (updates due count & catches timezone/time changes)
    // 2) Back button -> close modal -> confirm mid-review -> router back -> minimize on root
    const unsubLifecycle = platform.lifecycle.subscribe((ev) => {
      if (ev.type === "foreground") {
        void refreshStudyReminder().catch(() => {});
        return;
      }
      if (ev.type !== "back-button") return;

      if (confirmExitRef.current) {
        setConfirmExitReview(null);
        return;
      }

      if (tryDismissTopModal()) {
        return;
      }

      const guard = getActiveReviewGuard();
      if (guard.active && /^\/deck\/[^/]+\/review$/.test(locationRef.current)) {
        setConfirmExitReview({ deckId: guard.deckId });
        return;
      }

      if (ROOT_ROUTES.has(locationRef.current)) {
        void platform.lifecycle.minimizeApp?.();
        return;
      }

      navigate(-1);
    });

    return () => {
      unsubReturnUrl();
      unsubNotifAction?.();
      unsubLifecycle();
    };
  }, [handleIncomingUrl, navigate]);

  if (!confirmExitReview) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={() => setConfirmExitReview(null)}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="native-exit-review-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="native-exit-review-title">Keluar dari sesi review?</h2>
        <p className="modal-copy">
          Progres kartu yang sudah dinilai tetap tersimpan. Yakin ingin keluar dari sesi ulasan ini?
        </p>
        <div className="flex flex-col sm:flex-row gap-2.5 justify-end">
          <Button
            className="outline-button"
            onClick={() => setConfirmExitReview(null)}
          >
            Lanjut belajar
          </Button>
          <Button
            className="primary-light"
            onClick={() => {
              const targetDeckId = confirmExitReview.deckId;
              setConfirmExitReview(null);
              navigate(targetDeckId ? `/deck/${targetDeckId}` : "/deck", { replace: true });
            }}
          >
            Keluar ke deck
          </Button>
        </div>
      </div>
    </div>
  );
}
