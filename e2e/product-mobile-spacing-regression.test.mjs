import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("product page uses inline purchase actions and shared bottom navigation spacing", () => {
  const product = read("src/routes/product.$handle.tsx");
  const layout = read("src/components/StoreLayout.tsx");
  assert.match(layout, /<BottomNav\s*\/>/);
  assert.doesNotMatch(layout, /productPurchaseBar/);
  assert.match(product, /max-w-7xl px-4 py-4 pb-6 sm:px-5/);
  assert.doesNotMatch(product, /pb-\[calc\(var\(--mobile-nav-height\)\+/);
  assert.match(product, /data-testid="product-purchase-actions" className="grid gap-2\.5"/);
  // The old bar replaced the bottom navigation; the quick-buy bar sits above it instead.
  assert.doesNotMatch(product, /data-testid="product-purchase-bar"/);
  assert.match(product, /data-testid="product-quick-buy"\s+hidden=\{!showQuickBuy\}/);
  assert.match(product, /bottom-\[calc\(4\.5rem\+env\(safe-area-inset-bottom\)\)\][^"]*lg:hidden/);
});

test("recommendation view controls stay in the heading without a separate empty row", () => {
  const product = read("src/components/product/ProductSuggestions.tsx");
  assert.match(product, /id="similar-products"[\s\S]*?<ProductViewToggle\s+mode=\{recommendationViewMode\}/);
  assert.match(product, /<ProductGrid\s+products=\{similar\}\s+viewMode=\{recommendationViewMode\}[\s\S]*?showViewToggle=\{false\}/);
  assert.match(product, /aria-labelledby="more-from-brand"/);
});

test("mobile footer uses compact section spacing without removing links", () => {
  const footer = read("src/components/SiteFooter.tsx");
  assert.match(footer, /px-4 py-8 sm:py-12/);
  assert.match(footer, /gap-6 sm:gap-10 md:grid-cols-2/);
  assert.match(footer, /<FooterColumn title=\{isAr \? "المتجر" : "Shop"\}/);
  assert.match(footer, /<FooterColumn title=\{isAr \? "الشركة" : "Company"\}/);
});
