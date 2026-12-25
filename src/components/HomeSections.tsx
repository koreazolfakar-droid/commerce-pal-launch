import { useQuery } from "@tanstack/react-query";

import { ProductRail } from "@/components/ProductRail";
import { isHomepageMerchandise } from "@/lib/homeMerchandising";
import { productsByHandlesQueryOptions } from "@/lib/queries";
import { useLanguage } from "@/lib/i18n";
import { useRecentlyViewedStore } from "@/stores/recentlyViewedStore";

/** Real products previously opened by this shopper; never invents history. */
export function RecentlyViewed() {
  const { t } = useLanguage();
  const handles = useRecentlyViewedStore((state) => state.handles);
  const requestedHandles = handles.slice(0, 6);
  const { data: opened = [] } = useQuery(productsByHandlesQueryOptions(requestedHandles));
  const recent = opened.filter(isHomepageMerchandise);
  if (!recent.length) return null;
  return (
    <section aria-labelledby="recently-viewed">
      <div className="home-section-header">
        <div>
          <h2 id="recently-viewed">{t("homeRecentlyViewed")}</h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {t("homeRecentlyViewedDetail")}
          </p>
        </div>
      </div>
      <ProductRail products={recent} storageKey="space-cell-recently-viewed" compactGrid />
    </section>
  );
}
