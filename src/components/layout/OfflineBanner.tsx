import { Icon } from "../../ui";
import { useOnlineStatus } from "./useOnlineStatus";

/**
 * Calm Aizome offline status banner backed by `LifecyclePort`.
 * Never uses the primary `--shu` accent so it does not compete with screen actions.
 */
export default function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="offline-banner" role="status" aria-live="polite">
      <Icon name="offline" size={15} />
      <span>
        Sedang offline · sesi belajar dan pembaca tetap berjalan, sinkronisasi akan berlanjut otomatis saat terhubung.
      </span>
    </div>
  );
}
