import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { orderSearchFilter } from "../src/dashboard/lib/orderSearch.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

// Bugs found while testing the live dashboard on 2026-12-27.

test("orders search finds a customer by a local phone number", () => {
  assert.deepEqual(orderSearchFilter("70396180"), {
    kind: "orderNumberOrPhone",
    orderNumber: 70396180,
    phoneDigits: "70396180",
  });
  // Spaces, a leading 0 and the country code all still reach the same phone.
  assert.deepEqual(orderSearchFilter("70 396 180"), {
    kind: "orderNumberOrPhone",
    orderNumber: 70396180,
    phoneDigits: "70396180",
  });
  assert.deepEqual(orderSearchFilter("03123456"), {
    kind: "orderNumberOrPhone",
    orderNumber: 3123456,
    phoneDigits: "3123456",
  });
  // A full international number is too big for an order number, so only the phone is searched.
  assert.deepEqual(orderSearchFilter("+961 70 396 180"), {
    kind: "orderNumberOrPhone",
    orderNumber: null,
    phoneDigits: "96170396180",
  });
});

test("orders search keeps short numbers and public numbers exact", () => {
  assert.deepEqual(orderSearchFilter("38"), { kind: "orderNumber", value: 38 });
  assert.deepEqual(orderSearchFilter(" 60336-23432 "), {
    kind: "publicNumber",
    value: "60336-23432",
  });
  assert.deepEqual(orderSearchFilter("Fadi"), { kind: "text", value: "Fadi" });
  assert.deepEqual(orderSearchFilter("a%b,c"), { kind: "text", value: "a b c" });
  assert.deepEqual(orderSearchFilter("   "), { kind: "none" });
});

test("orders data uses the shared search rules, phone included", async () => {
  const orders = await read("src/dashboard/data/orders.ts");
  assert.match(orders, /orderSearchFilter\(search\)/);
  assert.match(orders, /customer_phone\.ilike\.%\$\{filter\.phoneDigits\}%/);
});

test("home sales card names the paid figure it shows, not gross sales", async () => {
  const page = await read("src/dashboard/pages/DashboardHomePage.tsx");
  const translations = await read("src/dashboard/uiTranslations.ts");
  assert.match(page, /label="Paid sales"/);
  assert.doesNotMatch(page, /label="Gross sales"/);
  assert.match(page, /"Paid sales \(USD\)"/);
  assert.match(translations, /"Paid sales": "المبيعات المدفوعة"/);
  assert.match(translations, /"Total paid after discounts · full refunds excluded":/);
});

test("order quick view shows the unit price beside the quantity", async () => {
  const drawer = await read("src/dashboard/components/orders/OrderQuickDrawer.tsx");
  assert.match(drawer, /money\(order, item\.unitPrice\)\} × \{item\.quantity\}/);
});

test("Arabic invoice keeps SKUs under the item and the minus sign with the amount", async () => {
  const doc = await read("src/dashboard/components/billing/InvoiceDocument.tsx");
  // A block marked ltr inside an Arabic cell drifts to the left of the cell.
  assert.doesNotMatch(doc, /<div className="billing-doc__muted" dir="ltr">/);
  assert.match(doc, /<bdi dir="ltr">\{line\.sku\}<\/bdi>/);
  assert.match(
    doc,
    /<bdi dir="ltr">−\{formatMoney\(invoice\.discountTotal, invoice\.currency\)\}<\/bdi>/,
  );
  assert.match(doc, /totalSecondary/);
  assert.match(doc, /الإجمالي بالليرة اللبنانية/);
});

test("English product names keep their start visible in Arabic", async () => {
  const products = await read("src/dashboard/pages/ProductsPage.tsx");
  const home = await read("src/dashboard/pages/DashboardHomePage.tsx");
  const nameCells = products.match(/dir="auto"[^>]*>\s*\{product\.name\}/g) ?? [];
  assert.equal(nameCells.length, 2, "desktop row and phone card");
  assert.match(home, /dir="auto"[^>]*>\s*\{product\.title\}/);
});

test("product list shows Arabic category names in Arabic", async () => {
  const catalog = await read("src/dashboard/data/catalog.ts");
  const products = await read("src/dashboard/pages/ProductsPage.tsx");
  assert.match(catalog, /store_categories"\)\.select\("id,name,name_ar"\)/);
  assert.match(catalog, /categoryAr: row\.category_id/);
  assert.match(products, /categoryLabel\(product\)/);
});

test("supplier mapping counts items, names options and lines up its columns", async () => {
  const mapping = await read("src/dashboard/components/procurement/SupplierProductMapping.tsx");
  const data = await read("src/dashboard/data/supplierMapping.ts");
  assert.match(mapping, /L\("Products and options", "المنتجات وخياراتها"\)/);
  assert.doesNotMatch(mapping, /md:grid-cols-\[1\.6fr_\.5fr_1\.2fr_\.6fr_\.5fr_auto\]/);
  // One real table: the header and every row have the same six columns.
  const table = mapping.slice(mapping.indexOf("<table"), mapping.indexOf("</table>"));
  assert.equal((table.match(/<th>/g) ?? []).length, 6, "six headings");
  assert.equal((table.match(/<td[ >]/g) ?? []).length, 6, "six cells in a row");
  assert.match(data, /variantTitle: variant\.title/);
  assert.match(mapping, /product\.variantTitle/);
});
