import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../ui";
import SignOutButton from "../SignOutButton";
import SyncStatusBadge from "../SyncStatusBadge";
import type { NavBadge, NavItemDef } from "./useNavItems";

export interface MobileDrawerProps {
  open: boolean;
  items: readonly NavItemDef[];
  activeLabel: string;
  userName: string;
  userLevel: string;
  activeDictCount: number;
  getNavBadge: (label: string) => NavBadge | null;
  onClose: () => void;
  onOpenDictManager: () => void;
}

/**
 * Secondary navigation sheet ("Lainnya") for mobile viewports (<= 720px).
 * Houses Mining, Progres, Pengaturan, Profil, Dictionary Manager, Sync status, and Sign-out.
 */
export default function MobileDrawer({
  open,
  items,
  activeLabel,
  userName,
  userLevel,
  activeDictCount,
  getNavBadge,
  onClose,
  onOpenDictManager,
}: MobileDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="mobile-drawer-overlay" onClick={onClose}>
      <section
        id="mobile-more-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Menu lainnya"
        className="mobile-drawer-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mobile-drawer-handle" aria-hidden="true" />
        <header className="mobile-drawer-head">
          <div className="mobile-drawer-user">
            <span className="avatar shrink-0" aria-hidden="true">
              {userName.charAt(0)}
            </span>
            <div className="min-w-0">
              <strong className="block text-sm truncate text-[var(--tinta)]">{userName}</strong>
              <small className="block text-xs text-[var(--tinta-2)]">Target {userLevel}</small>
            </div>
          </div>
          <button
            type="button"
            className="mobile-drawer-close"
            onClick={onClose}
            aria-label="Tutup menu lainnya"
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <nav className="mobile-drawer-list" aria-label="Navigasi tambahan">
          {items.map((item) => {
            const isActive = activeLabel === item.label;
            const badge = getNavBadge(item.label);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`mobile-drawer-link${isActive ? " active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                onClick={onClose}
              >
                <span className="mobile-drawer-link-icon">
                  <Icon name={item.icon} size={18} />
                </span>
                <span className="mobile-drawer-link-text">
                  <strong>{item.label}</strong>
                  <small lang="ja">{item.jp}</small>
                </span>
                {badge && <em className="mobile-drawer-badge">{badge.text}</em>}
              </Link>
            );
          })}

          <button
            type="button"
            className="mobile-drawer-link"
            onClick={() => {
              onClose();
              onOpenDictManager();
            }}
          >
            <span className="mobile-drawer-link-icon">
              <Icon name="book" size={18} />
            </span>
            <span className="mobile-drawer-link-text">
              <strong>Kamus Yomitan</strong>
              <small>{activeDictCount > 0 ? `${activeDictCount} kamus aktif` : "Belum ada kamus"}</small>
            </span>
          </button>
        </nav>

        <div className="mobile-drawer-footer">
          <SyncStatusBadge variant="topbar" />
          <SignOutButton
            variant="label"
            className="mobile-drawer-signout"
            onBeforeSignOut={onClose}
          />
        </div>
      </section>
    </div>
  );
}
