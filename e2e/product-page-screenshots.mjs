// Temporary: captures before/after screenshots of the product editor for review.
// Uses the synthetic dashboard session and intercepted fixtures; nothing reaches a real backend.
import { mkdir } from "node:fs/promises";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const out = process.env.SHOTS_DIR || "/tmp/product-page-shots";
const sides = [
  ["before", process.env.BEFORE_ORIGIN || "http://127.0.0.1:4174"],
  ["after", process.env.AFTER_ORIGIN || "http://127.0.0.1:4173"],
];
await mkdir(out, { recursive: true });

const { browser, context, id: userId } = await createDashboardBrowser();
const now = new Date().toISOString();
const productId = "00000000-0000-4000-8000-000000000020";
const brandId = "00000000-0000-4000-8000-000000000022";
const categoryId = "00000000-0000-4000-8000-000000000023";
const collectionId = "00000000-0000-4000-8000-000000000024";
const product = {
  id: productId, handle: "galaxy-a55-128gb", title: "Samsung Galaxy A55 128GB", description: "Unlocked, dual SIM.",
  title_ar: "سامسونغ غالاكسي A55", description_ar: "", product_type: "Smartphone", tags: ["Android"],
  brand_id: brandId, category_id: categoryId, status: "active", base_price: 389, compare_at_price: 429,
  stock_quantity: 6, sku: "SAM-A55-128", barcode: "", seo_title: "", seo_description: "",
  specifications: { values: {}, keySpecs: [] }, catalog_details: {}, average_cost: 320, created_at: now, updated_at: now,
};
const variant = { id: "00000000-0000-4000-8000-000000000021", product_id: productId, title: "Default", sku: "SAM-A55-128", barcode: "", price: 389, compare_at_price: 429, stock_quantity: 6, track_inventory: true, allow_backorder: false, options: {}, image_url: "", sort_order: 0, is_active: true, created_at: now, updated_at: now };
let editing = false;
await context.route("**/rest/v1/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const name = url.pathname.split("/").at(-1);
  const json = (value) => route.fulfill({ json: value, headers: { "content-range": "0-0/1" } });
  if (name === "user_roles") return json({ user_id: userId, role: "admin", mfa_required: true, mfa_enrolled_at: now });
  if (Number(url.searchParams.get("offset") || 0) > 0) return json([]);
  if (name === "cms_brands") return json([{ id: brandId, name: "Samsung", slug: "samsung", is_visible: true }]);
  if (name === "store_categories") return json([{ id: categoryId, name: "Phones", slug: "phones", is_active: true, spec_template: { sections: [] } }]);
  if (name === "store_collections") return json([{ id: collectionId, title: "Featured", handle: "featured", is_active: true }]);
  if (name === "store_collection_products") return json([]);
  if (name === "store_product_variants") return json(editing ? [variant] : []);
  if (name === "store_product_images") return json([]);
  if (name === "store_products") return json(editing ? product : null);
  if (name === "store_product_expected_costs") return json(null);
  if (request.method() !== "GET") return route.fulfill({ status: 403, json: { message: "Read-only screenshot run" } });
  return json([]);
});

const page = await context.newPage();
await page.emulateMedia({ reducedMotion: "reduce" });
async function shot(file, { origin, path, width, height, lang, before }) {
  await page.setViewportSize({ width, height });
  await page.goto(`${origin}/dashboard`);
  await page.evaluate((language) => {
    localStorage.setItem("spacecall-language", language);
    localStorage.setItem("spacecall-dashboard-theme", "light");
  }, lang);
  await page.goto(`${origin}${path}`);
  await page.locator("#product-information").first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);
  if (before) await before();
  await page.screenshot({ path: `${out}/${file}`, fullPage: !before });
  console.log("saved", file);
}
for (const [side, origin] of sides) {
  editing = false;
  await shot(`${side}-new-desktop-en.png`, { origin, path: "/dashboard/products/new", width: 1440, height: 900, lang: "en" });
  await shot(`${side}-new-mobile-en.png`, { origin, path: "/dashboard/products/new", width: 390, height: 844, lang: "en" });
  await shot(`${side}-new-mobile-ar.png`, { origin, path: "/dashboard/products/new", width: 390, height: 844, lang: "ar" });
  await shot(`${side}-new-desktop-ar.png`, { origin, path: "/dashboard/products/new", width: 1440, height: 900, lang: "ar" });
  editing = true;
  await shot(`${side}-edit-desktop-en.png`, { origin, path: `/dashboard/products/${productId}`, width: 1440, height: 900, lang: "en" });
  await shot(`${side}-edit-menu-en.png`, {
    origin, path: `/dashboard/products/${productId}`, width: 1440, height: 900, lang: "en",
    before: async () => { await page.locator(".dashboard-product-more > summary").click(); await page.waitForTimeout(300); },
  });
}
await browser.close();
