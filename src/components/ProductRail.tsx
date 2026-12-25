import { CompactProductCard } from "@/components/CompactProductCard";
import type { ProductViewMode } from "@/hooks/useProductViewMode";
import { useLanguage } from "@/lib/i18n";
import { productInStock } from "@/lib/productPricing";
import { soldOutLast } from "@/lib/sectionBanners";
import type { StoreProduct } from "@/lib/storeTypes";

/**
 * Shared storefront product rail.
 *
 * Product sections stay horizontally swipeable on every viewport. A small
 * trailing peek communicates that more products are available without adding
 * extra controls or changing the product-card purchase experience.
 */
export function ProductRail({
  products,
  compactGrid = false,
  eagerCount = 0,
}: {
  products: StoreProduct[];
  storageKey: string;
  viewMode?: ProductViewMode;
  onViewModeChange?: (mode: ProductViewMode) => void;
  showViewToggle?: boolean;
  compactGrid?: boolean;
  /** Explicitly prioritize only cards actually visible above the fold. */
  eagerCount?: number;
}) {
  const { language } = useLanguage();
  const visible = soldOutLast(products, productInStock).slice(0, compactGrid ? 6 : 10);

  if (visible.length === 0) return null;

  return (
    <div className="product-rail min-w-0">
      <div
        className="scroll-rail product-rail-items product-swipe-rail"
        role="list"
        aria-label={language === "ar" ? "منتجات" : "Products"}
        data-product-layout="swipe"
      >
        {visible.map((product, index) => (
          <CompactProductCard
            key={product.node.id}
            product={product}
            listItem
            eager={index < eagerCount}
            market
            className="snap-start"
          />
        ))}
      </div>
    </div>
  );
}
