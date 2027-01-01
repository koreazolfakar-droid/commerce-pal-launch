import { memo, useMemo, useState } from "react";
import { PackageSearch } from "lucide-react";
import Thumb from "@/dashboard/components/page/Thumb";
import { posItemIsOut, type PosBrowse, type PosBrowseProduct } from "@/dashboard/data/posCatalog";
import { formatMoney, formatNumber } from "@/dashboard/lib/billingFormat";
import type { PosLang } from "./parts";

const ALL = "all";
const BEST = "best";

/** The shop's products as tiles, one category at a time. */
function ProductGrid({
  browse,
  loading,
  failed,
  phone,
  lang,
  onPick,
  onRetry,
}: {
  browse: PosBrowse | undefined;
  loading: boolean;
  failed: boolean;
  phone: boolean;
  lang: PosLang;
  onPick: (product: PosBrowseProduct) => void;
  onRetry: () => void;
}) {
  const ar = lang === "ar";
  const [chosen, setChosen] = useState(ALL);
  const chips = useMemo(
    () =>
      browse?.products.length
        ? [
            { id: ALL, label: ar ? "الكل" : "All" },
            ...browse.categories.map((category) => ({
              id: category.id,
              label: (ar && category.nameAr) || category.name,
            })),
            ...(browse.products.some((product) => product.bestSeller)
              ? [{ id: BEST, label: ar ? "الأكثر مبيعاً" : "Best sellers" }]
              : []),
          ]
        : [],
    [browse, ar],
  );
  // A category that emptied since the last refresh falls back to everything.
  const active = chips.some((chip) => chip.id === chosen) ? chosen : ALL;
  const products = (browse?.products ?? []).filter(
    (product) =>
      active === ALL || (active === BEST ? product.bestSeller : product.categoryId === active),
  );

  if (loading && !browse) {
    return (
      <div role="status" className="sc-pos-grid">
        <span className="sr-only">{ar ? "جارٍ تحميل المنتجات…" : "Loading products…"}</span>
        {Array.from({ length: 8 }, (_, index) => (
          <span key={index} className="sc-pos-tile sc-pos-ghost" aria-hidden="true" />
        ))}
      </div>
    );
  }
  if (!browse?.products.length) {
    return (
      <div className="sc-empty sc-pos-grid-empty" role={failed ? "alert" : undefined}>
        <PackageSearch aria-hidden="true" className="size-6" />
        <p>
          {failed
            ? ar
              ? "ما قدرنا نحمّل صور المنتجات. المسح والبحث شغّالين."
              : "The product tiles could not load. Scanning and search still work."
            : ar
              ? "ما في منتجات للبيع بعد."
              : "No products on sale yet."}
        </p>
        {failed ? (
          <button type="button" className="sc-btn" onClick={onRetry}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <>
      {chips.length > 2 ? (
        <div className="sc-pos-chips" role="group" aria-label={ar ? "التصنيفات" : "Categories"}>
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="sc-pos-chip"
              aria-pressed={chip.id === active}
              onClick={() => setChosen(chip.id)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      ) : null}
      <ul className="sc-pos-grid" aria-label={ar ? "المنتجات" : "Products"}>
        {products.map((product) => (
          <li key={product.id}>
            <Tile product={product} phone={phone} ar={ar} onPick={onPick} />
          </li>
        ))}
      </ul>
    </>
  );
}

const Tile = memo(function Tile({
  product,
  phone,
  ar,
  onPick,
}: {
  product: PosBrowseProduct;
  phone: boolean;
  ar: boolean;
  onPick: (product: PosBrowseProduct) => void;
}) {
  const { items } = product;
  const prices = items.map((item) => item.price);
  const lowest = Math.min(...prices);
  const out = items.every(posItemIsOut);
  const tracked = items.every((item) => item.trackInventory);
  const stock = items.reduce((sum, item) => sum + Math.max(0, item.stock), 0);
  const stockText = out
    ? ar
      ? "نفد"
      : "Out"
    : tracked
      ? ar
        ? `${formatNumber(stock)} قطعة`
        : `${formatNumber(stock)} left`
      : "";
  return (
    <button
      type="button"
      className="sc-pos-tile"
      onClick={() => onPick(product)}
      aria-haspopup={items.length > 1 ? "dialog" : undefined}
    >
      <Thumb src={product.imageUrl} size={phone ? 80 : 88} />
      <span className="sc-pos-tile-name" dir="auto">
        {(ar && product.titleAr) || product.title}
      </span>
      <span className="sc-pos-tile-foot">
        <span className="sc-pos-tile-price">
          {prices.some((price) => price !== lowest) ? (
            <span className="sc-muted">{ar ? "من " : "from "}</span>
          ) : null}
          <bdi dir="ltr">{formatMoney(lowest)}</bdi>
        </span>
        {stockText ? (
          <span className="sc-pos-tile-stock" data-out={out || undefined}>
            {stockText}
          </span>
        ) : null}
      </span>
    </button>
  );
});

export default memo(ProductGrid);
