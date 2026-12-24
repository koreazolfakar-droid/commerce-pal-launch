import { CompactProductCard } from "@/components/CompactProductCard";
import type { StoreProduct } from "@/lib/storeTypes";
import { useLanguage } from "@/lib/i18n";

/** Compact offers, even when only one product is selected. */
export function DealSpotlight({ products }: { products: StoreProduct[] }) {
  const { language } = useLanguage();
  return (
    <div
      data-testid="deal-spotlight"
      role="list"
      aria-label={language === "ar" ? "العروض" : "Deals"}
      className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
    >
      {products.slice(0, 10).map((product) => (
        <CompactProductCard key={product.node.id} product={product} listItem market />
      ))}
    </div>
  );
}
