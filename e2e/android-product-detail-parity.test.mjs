import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
const kt = name => readFileSync(new URL("../android/app/src/main/kotlin/store/spacecallapp/app/" + name + ".kt", import.meta.url), "utf8");
const detail = kt("AndroidProductActivity");
test("product overview groups real purchase controls and preserves meaningful variants", () => {
  assert.match(detail, /ProductPurchaseCard\(/);
  assert.match(detail, /VariantPicker\.visibleOptions\(/);
  assert.match(detail, /openCheckout = links::checkout/);
  assert.match(detail, /button.*Sold out/is);
});
test("gallery and product information read from the selected product", () => {
  assert.match(detail, /ProductGallery\(/);
  assert.match(detail, /ProductInformationCard\(/);
  assert.match(detail, /readProductSpecifications\(row\)/);
  assert.match(kt("ProductSuggestions"), /row\.optJSONObject\("specifications"\)/);
  assert.match(detail, /ProductInfoSection\(/);
});

test("product breadcrumb stays on a single row with a truncatable full title", () => {
  const breadcrumb = detail.split("private fun ProductBreadcrumb(")[1]?.split("@Composable")[0] ?? "";
  assert.match(breadcrumb, /Row\(/);
  assert.doesNotMatch(breadcrumb, /FlowRow/);
  assert.match(breadcrumb, /Text\(title, Modifier\.weight\(1f\)/);
  assert.match(breadcrumb, /maxLines = 1, overflow = TextOverflow\.Ellipsis/);
});

test("gallery uses the website image stage and counts real selected images only", () => {
  const gallery = detail.split("private fun ProductGallery(")[1]?.split("@OptIn")[0] ?? "";
  assert.match(gallery, /StorefrontColors\.darkImageStage else StorefrontColors\.lightImageStage/);
  assert.match(gallery, /stageColor = imageStage/);
  assert.match(gallery, /selectedIndex >= 0 && photos\.size > 1/);
  assert.match(gallery, /GalleryCounter\(selectedIndex \+ 1, photos\.size/);
});
