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
