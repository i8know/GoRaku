import { Link } from "react-router-dom";
import { Icon } from "../../ui";
import type { NavBadge, NavItemDef } from "./useNavItems";

export interface MobileTabBarProps {
  tabs: readonly NavItemDef[];
  activeLabel: string;
  drawerOpen: boolean;
  drawerRouteActive: boolean;
  totalDue: number;
  getNavBadge: (label: string) => NavBadge | null;
  onToggleDrawer: () => void;
}

/**
 * Bottom navigation bar rendered on mobile viewports (<= 720px).
 * Displays at most 5 items: 4 primary study destinations + "Lainnya" drawer button.
 */
export default function MobileTabBar({
  tabs,
  activeLabel,
  drawerOpen,
  drawerRouteActive,
  totalDue,
  onToggleDrawer,
}: MobileTabBarProps) {
  return (
    <nav className="mobile-nav mobile-tabbar" aria-label="Navigasi utama seluler">
      {tabs.slice(0, 4).map((item) => {
        const isActive = !drawerOpen && activeLabel === item.label;
        const showDueDot = item.label === "Deck Saya" && totalDue > 0;
        return (
          <Link
            key={item.path}
            to={item.path}
            className={`mobile-tabbar-item${isActive ? " active" : ""}`}
            aria-current={isActive ? "page" : undefined}
            aria-label={item.label}
          >
            <span className="mobile-tabbar-icon">
              <Icon name={item.icon} size={20} />
              {showDueDot && (
                <span className="mobile-tabbar-badge" aria-label={`${totalDue} jatuh tempo`}>
                  {totalDue > 99 ? "99+" : totalDue}
                </span>
              )}
            </span>
            <span className="mobile-tabbar-label">{item.shortLabel}</span>
          </Link>
        );
      })}

      <button
        type="button"
        className={`mobile-tabbar-item${drawerOpen || drawerRouteActive ? " active" : ""}`}
        aria-expanded={drawerOpen}
        aria-controls="mobile-more-drawer"
        aria-label="Lainnya"
        onClick={onToggleDrawer}
      >
        <span className="mobile-tabbar-icon">
          <Icon name="more" size={20} />
        </span>
        <span className="mobile-tabbar-label">Lainnya</span>
      </button>
    </nav>
  );
}
