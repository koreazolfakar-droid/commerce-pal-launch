/**
 * Rules for the optional image banner of a home page section. The storefront
 * and the dashboard share this file so that a status shown to staff always
 * matches what a customer sees.
 */
export type SectionBannerType = "brand" | "category" | "deals";

export type SectionBannerImages = {
  imageUrl: string;
  desktopImageUrl: string;
  imageFocalX: number;
  imageFocalY: number;
  desktopFocalX: number;
  desktopFocalY: number;
};

type SectionBannerRules = {
  endsAt: string | null;
  productId: string | null;
  hideWhenOutOfStock: boolean;
};

type StockRow = {
  track_inventory: boolean;
  allow_backorder: boolean;
  stock_quantity: number;
};

export type BannerProductRow = StockRow & {
  status: string;
  variants: (StockRow & { is_active: boolean })[];
};

export type BannerProductState = "available" | "sold_out" | "unpublished";

export type SectionBannerStatus =
  "off" | "scheduled" | "expired" | "product_sold_out" | "product_unpublished" | "live";

const canSell = (row: StockRow) =>
  !row.track_inventory || row.allow_backorder || row.stock_quantity > 0;

export function bannerProductState(product: BannerProductRow | null): BannerProductState {
  if (product?.status !== "active") return "unpublished";
  const variants = product.variants.filter((variant) => variant.is_active);
  return (variants.length ? variants : [product]).some(canSell) ? "available" : "sold_out";
}

export function sectionBannerView(
  banner: SectionBannerRules,
  product: BannerProductState,
  now = Date.now(),
) {
  const ended = banner.endsAt !== null && Date.parse(banner.endsAt) <= now;
  const hiddenByProduct =
    banner.productId !== null && banner.hideWhenOutOfStock && product !== "available";
  return {
    visible: !ended && !hiddenByProduct,
    opensProduct: banner.productId !== null && product !== "unpublished",
  };
}

export function sectionBannerStatus(
  banner: SectionBannerRules & { isEnabled: boolean; startsAt: string | null },
  product: BannerProductState,
  now = Date.now(),
): SectionBannerStatus {
  if (!banner.isEnabled) return "off";
  if (banner.startsAt !== null && Date.parse(banner.startsAt) > now) return "scheduled";
  if (banner.endsAt !== null && Date.parse(banner.endsAt) <= now) return "expired";
  if (sectionBannerView(banner, product, now).visible) return "live";
  return product === "sold_out" ? "product_sold_out" : "product_unpublished";
}

/** Sections with a visible banner first, by banner order; the rest stay as they were. */
export function orderHomeSections<T>(sections: T[], bannerOrder: (section: T) => number | null) {
  const rank = (section: T) => bannerOrder(section) ?? Number.POSITIVE_INFINITY;
  return [...sections].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}

/** Moves an id to the place of another one, inside the complete saved order. */
export function moveSectionBanner(ids: string[], id: string, targetId: string) {
  const from = ids.indexOf(id);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0) return ids;
  const next = ids.filter((entry) => entry !== id);
  next.splice(to, 0, id);
  return next;
}

export function soldOutLast<T>(products: T[], inStock: (product: T) => boolean) {
  return [...products].sort((a, b) => Number(inStock(b)) - Number(inStock(a)));
}
