type CatalogDeal = { status: string; price: number; compareAt: number | null };
export function dealProductStatus(product?: CatalogDeal) {
  if (!product) return "missing";
  if (product.status !== "Active") return "unavailable";
  return Number.isFinite(product.price) && product.price > 0 && product.compareAt !== null && product.compareAt > product.price ? "discounted" : "needs-discount";
}
export function addDealProduct(ids: string[], id: string) {
  return [...new Set([...ids, id])].slice(0, 10);
}
export function moveDealProduct(ids: string[], index: number, direction: -1 | 1) {
  const next = [...ids];
  const target = index + direction;
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

export function matchesDealSearch(product: { name: string; brand: string; category: string; sku: string; barcode: string; handle?: string }, query: string) {
  const normalize = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const haystack = normalize([product.name, product.brand, product.category, product.sku, product.barcode, product.handle ?? ""].join(" "));
  return normalize(query).split(/\s+/).every((part) => haystack.includes(part));
}

/** Percentage is based on the original compare-at price, never compounded. */
export function calculateDealPrice(price: number, compareAt: number | null, percent: number) {
  const original = compareAt !== null && Number.isFinite(compareAt) && compareAt > price ? compareAt : price;
  if (!Number.isFinite(original) || original <= 0 || !Number.isFinite(percent) || percent <= 0 || percent >= 100) return null;
  const cents = Math.round(original * 100);
  if (!Number.isSafeInteger(cents)) return null;
  const discountedCents = Math.round(cents * (1 - percent / 100));
  if (discountedCents <= 0 || discountedCents >= cents) return null;
  return { original: cents / 100, price: discountedCents / 100, savings: (cents - discountedCents) / 100 };
}
