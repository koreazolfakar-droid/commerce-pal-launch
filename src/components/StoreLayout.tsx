import { useEffect, type CSSProperties, type ReactNode } from "react";
import { SupportChatLauncher } from "@/components/support/SupportChatLauncher";
import { SupportChatProvider } from "@/components/support/SupportChatContext";
import { useQuery } from "@tanstack/react-query";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { brandPalette } from "@/lib/brandColor";
import { useRouterState } from "@tanstack/react-router";

import { BottomNav, MOBILE_NAV_HEIGHT } from "@/components/BottomNav";
import { CmsAnnouncementBar, CmsNavigationStrip } from "@/components/CmsStoreControls";
import { DeferredCartDrawer } from "@/components/DeferredCartDrawer";
import { DeferredDesktopHeader } from "@/components/DeferredDesktopHeader";
import { MobileTopBar } from "@/components/MobileTopBar";
import { DeferredSiteFooter } from "@/components/DeferredSiteFooter";
import "../dark-black.css";
import "../ui-overhaul.css";
import "../design-consistency.css";
import "../storefront-refresh.css";
import "../store-brand.css";
import "../store-type-scale.css";
import "../store-icon-scale.css";

/** Shared store chrome: desktop header, mobile app bar, footer and bottom nav. */
export function StoreLayout({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const { data: cms } = useQuery(cmsQueryOptions());
  const brandColor = cms?.settings["brand_color"];
  useEffect(() => {
    const palette = brandPalette(brandColor);
    if (!palette) return;
    const root = document.documentElement;
    root.dataset.storeBrand = "custom";
    root.style.setProperty("--store-brand-light", palette.light);
    root.style.setProperty("--store-brand-dark", palette.dark);
    root.style.setProperty("--store-brand-light-text", palette.lightText);
    root.style.setProperty("--store-brand-dark-text", palette.darkText);
    return () => {
      delete root.dataset.storeBrand;
      for (const key of ["light", "dark", "light-text", "dark-text"]) {
        root.style.removeProperty(`--store-brand-${key}`);
      }
    };
  }, [brandColor]);

  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const onHomePage = pathname === "/";
  const onCartPage = pathname === "/cart";
  const onOrdersPage = pathname === "/my-orders" || pathname.startsWith("/my-orders/");
  // Account and order screens are about the customer, not browsing: no search or category rail.
  // Order history and the account are about the customer, not the catalog.
  const onCustomerPage = onOrdersPage || pathname === "/account";
  const onProductPage = pathname.startsWith("/product/");
  // Category tabs only help while browsing the catalog; /shop has its own filters
  // and /categories already lists every category.
  const onBrowsePage =
    pathname.startsWith("/category/") ||
    pathname === "/brands" ||
    pathname.startsWith("/brand/") ||
    pathname === "/search" ||
    pathname.startsWith("/collections") ||
    pathname === "/used-phones";
  const mobileNavStyle = {
    "--mobile-nav-height": MOBILE_NAV_HEIGHT,
  } as CSSProperties;

  return (
    <SupportChatProvider enabled>
      <div
        className="store-layout flex min-h-[100dvh] min-w-0 flex-col bg-background"
        data-cart-page={onCartPage}
        style={mobileNavStyle}
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-background focus:p-3"
        >
          Skip to content
        </a>
        <CmsAnnouncementBar />
        <DeferredDesktopHeader />
        <MobileTopBar showSearch={!onCustomerPage} showCategoryRail={onBrowsePage} />
        <CmsNavigationStrip area="header" className="hidden lg:block" />
        <CmsNavigationStrip area="mobile_menu" className="lg:hidden" />
        <main id="main-content" tabIndex={-1} className={onCartPage ? "min-w-0" : "min-w-0 flex-1"}>
          {children}
        </main>
        {onHomePage && <DeferredSiteFooter />}
        {footer}
        <BottomNav />
        <DeferredCartDrawer />
        {/* Mobile opens chat from Account → Chat with us; the floating launcher is desktop-only.
          Product pages already offer a direct question link, so the launcher stays out of the buy box. */}
        <SupportChatLauncher floating={!onCartPage && !onProductPage && pathname !== "/checkout"} />
      </div>
    </SupportChatProvider>
  );
}
