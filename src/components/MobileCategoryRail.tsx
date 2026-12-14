import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useHydrated } from "@/hooks/useHydrated";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { navigationCatalogQueryOptions } from "@/lib/queries";
import { cn } from "@/lib/utils";

/**
 * Mobile category tabs shown while browsing the catalog (category, brand,
 * search, collection and used-phone pages).
 *
 * This is intentionally a separate lazy chunk. The homepage does not render the
 * category rail, so it should not pay the parse/evaluation cost of the catalog,
 * catalog query helpers and taxonomy code merely because the top bar is present.
 */

/** The current page decides the active tab, so every category page highlights itself. */
function activeTabFromPath(pathname: string) {
  if (pathname === "/used-phones") return "used-phones";
  const match = /^\/category\/([^/]+)/.exec(pathname);
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

const tabClass =
  "relative flex h-10 shrink-0 items-center px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

function ActiveMarker() {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-primary"
    />
  );
}

export function MobileCategoryRail() {
  const { t, language } = useLanguage();
  const hydrated = useHydrated();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const active = activeTabFromPath(pathname);
  const { data: catalog, isLoading } = useQuery(navigationCatalogQueryOptions());
  const list = hydrated ? (catalog?.categories ?? []) : [];
  const activeRef = useRef<HTMLAnchorElement>(null);

  // Keep the current category visible when the rail is wider than the screen.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [active, list.length]);

  if (!list.length && !isLoading) return null;

  const tab = (isActive: boolean) =>
    cn(tabClass, isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground");

  return (
    <nav
      aria-label={language === "ar" ? "فئات المنتجات" : "Product categories"}
      data-testid="mobile-category-rail"
      className="scroll-rail flex border-b border-border px-1"
    >
      {isLoading && list.length === 0
        ? Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="flex h-10 shrink-0 items-center px-3" aria-hidden>
              <div className="shimmer h-3 w-16 rounded bg-surface" />
            </div>
          ))
        : null}
      {list.length > 0 ? (
        <Link to="/shop" className={tab(false)}>
          {t("all")}
        </Link>
      ) : null}
      {hydrated && (catalog?.usedPhoneCount ?? 0) > 0 ? (
        <Link
          to="/used-phones"
          ref={active === "used-phones" ? activeRef : undefined}
          aria-current={active === "used-phones" ? "page" : undefined}
          className={tab(active === "used-phones")}
        >
          {t("usedPhones")}
          {active === "used-phones" ? <ActiveMarker /> : null}
        </Link>
      ) : null}
      {list.map((category) => {
        const isActive = active === category.slug;
        return (
          <Link
            key={category.slug}
            to="/category/$slug"
            params={{ slug: category.slug }}
            ref={isActive ? activeRef : undefined}
            aria-current={isActive ? "page" : undefined}
            className={tab(isActive)}
          >
            <span className="max-w-32 truncate">{categoryLabel(category, language)}</span>
            {isActive ? <ActiveMarker /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
