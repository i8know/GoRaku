import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import DesktopSidebar from "../DesktopSidebar";
import MobileDrawer from "../MobileDrawer";
import MobileTabBar from "../MobileTabBar";
import OfflineBanner from "../OfflineBanner";
import {
  DAILY_QUOTES,
  DESKTOP_NAV_ITEMS,
  isMobileDrawerRoute,
  MOBILE_DRAWER_ITEMS,
  MOBILE_PRIMARY_TABS,
  resolveActiveNavLabel,
} from "../useNavItems";
import {
  getPlatform,
  resetPlatformAdapter,
  setPlatformAdapter,
  type LifecyclePort,
} from "../../../platform";

function stubOnlineState(online: boolean): void {
  const base = getPlatform();
  const lifecycle: LifecyclePort = {
    ...base.lifecycle,
    isOnline: () => online,
    subscribe: () => () => {},
  };
  setPlatformAdapter({ ...base, lifecycle });
}

afterEach(() => {
  resetPlatformAdapter();
});

describe("Layout navigation split (DesktopSidebar / MobileTabBar / MobileDrawer) & OfflineBanner", () => {
  it("caps MobileTabBar at 5 total controls (4 primary routes + 1 Lainnya drawer button)", () => {
    expect(MOBILE_PRIMARY_TABS.length).toBeLessThanOrEqual(4);

    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/beranda"]}>
        <MobileTabBar
          tabs={MOBILE_PRIMARY_TABS}
          activeLabel="Beranda"
          drawerOpen={false}
          drawerRouteActive={false}
          totalDue={14}
          getNavBadge={() => null}
          onToggleDrawer={() => {}}
        />
      </MemoryRouter>,
    );

    const itemMatches = html.match(/class="mobile-tabbar-item/g) ?? [];
    expect(itemMatches.length).toBe(5);
    expect(html).toContain('aria-label="Navigasi utama seluler"');
    expect(html).toContain(">Beranda<");
    expect(html).toContain(">Deck<");
    expect(html).toContain(">Pustaka<");
    expect(html).toContain(">JLPT<");
    expect(html).toContain(">Lainnya<");
    expect(html).toContain("14");
  });

  it("highlights Lainnya when navigating to secondary drawer routes and resolves active labels", () => {
    expect(isMobileDrawerRoute("/mining")).toBe(true);
    expect(isMobileDrawerRoute("/progress")).toBe(true);
    expect(isMobileDrawerRoute("/settings")).toBe(true);
    expect(isMobileDrawerRoute("/profile")).toBe(true);
    expect(isMobileDrawerRoute("/beranda")).toBe(false);
    expect(isMobileDrawerRoute("/deck")).toBe(false);
    expect(isMobileDrawerRoute("/library")).toBe(false);
    expect(isMobileDrawerRoute("/exam")).toBe(false);

    expect(resolveActiveNavLabel("/settings")).toBe("Pengaturan");
    expect(resolveActiveNavLabel("/profile")).toBe("Profil");
    expect(resolveActiveNavLabel("/deck/abc")).toBe("Deck Saya");

    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/settings"]}>
        <MobileTabBar
          tabs={MOBILE_PRIMARY_TABS}
          activeLabel="Pengaturan"
          drawerOpen={false}
          drawerRouteActive={true}
          totalDue={0}
          getNavBadge={() => null}
          onToggleDrawer={() => {}}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('class="mobile-tabbar-item active"');
    expect(html).toContain('aria-label="Lainnya"');
  });

  it("keeps MobileDrawer unmounted when closed and renders secondary destinations + sign-out when open", () => {
    const closedHtml = renderToStaticMarkup(
      <MemoryRouter>
        <MobileDrawer
          open={false}
          items={MOBILE_DRAWER_ITEMS}
          activeLabel="Beranda"
          userName="Hana"
          userLevel="N3"
          activeDictCount={2}
          getNavBadge={() => null}
          onClose={() => {}}
          onOpenDictManager={() => {}}
        />
      </MemoryRouter>,
    );
    expect(closedHtml).toBe("");

    const openHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/settings"]}>
        <MobileDrawer
          open={true}
          items={MOBILE_DRAWER_ITEMS}
          activeLabel="Pengaturan"
          userName="Hana"
          userLevel="N3"
          activeDictCount={2}
          getNavBadge={() => null}
          onClose={() => {}}
          onOpenDictManager={() => {}}
        />
      </MemoryRouter>,
    );
    expect(openHtml).toContain('role="dialog"');
    expect(openHtml).toContain("Sentence Mining");
    expect(openHtml).toContain("Progres");
    expect(openHtml).toContain("Pengaturan");
    expect(openHtml).toContain("Profil");
    expect(openHtml).toContain("Kamus Yomitan");
    expect(openHtml).toContain("2 kamus aktif");
    expect(openHtml).toContain("Keluar");
  });

  it("renders DesktopSidebar with all 6 primary destinations and desktop collapse toggle", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/beranda"]}>
        <DesktopSidebar
          navItems={DESKTOP_NAV_ITEMS}
          active="Beranda"
          effectiveCollapsed={false}
          streakDays={12}
          todayDayOfWeek={2}
          todayReviewedCount={8}
          dailyGoalTarget={20}
          dailyGoalPct={40}
          totalDue={12}
          rootDecksCount={3}
          subdecksCount={4}
          minedQueueCount={1}
          booksCount={2}
          activeDictCount={1}
          priorityDecks={[]}
          recentBook={null}
          quote={DAILY_QUOTES[0]}
          showTranslation={false}
          isSpeakingQuote={false}
          quoteCopied={false}
          userName="Hana"
          userLevel="N3"
          getNavBadge={() => null}
          onToggleCollapse={() => {}}
          onOpenDictModal={() => {}}
          onOpenPalette={() => {}}
          onQuickStartReview={() => {}}
          onSpeakQuote={() => {}}
          onCopyQuote={() => {}}
          onRevealTranslation={() => {}}
          onNextQuote={() => {}}
        />
      </MemoryRouter>,
    );

    expect(html).toContain('aria-label="Sidebar Utama 語楽"');
    for (const item of DESKTOP_NAV_ITEMS) {
      expect(html).toContain(item.label);
    }
    expect(html).toContain("Pengaturan");
    expect(html).toContain("sidebar-signout-btn");
  });

  it("renders OfflineBanner only when LifecyclePort reports offline", () => {
    stubOnlineState(true);
    expect(renderToStaticMarkup(<OfflineBanner />)).toBe("");

    stubOnlineState(false);
    const offlineHtml = renderToStaticMarkup(<OfflineBanner />);
    expect(offlineHtml).toContain('role="status"');
    expect(offlineHtml).toContain("Sedang offline");
  });
});
