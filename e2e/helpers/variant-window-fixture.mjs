import { createDashboardBrowser } from "./dashboard-browser.mjs";

const productId = "00000000-0000-4000-8000-000000000020";
const variantId = "00000000-0000-4000-8000-000000000021";
const categoryId = "00000000-0000-4000-8000-000000000023";

/**
 * A signed-in dashboard with one saved product of the given category and its
 * variants. Every request is intercepted; saved variant batches are collected.
 */
export async function openVariantWindowFixture({ category, title, options, lang = "en" }) {
  const { browser, context, id: userId } = await createDashboardBrowser();
  const now = new Date().toISOString();
  const batches = [];
  const row = {
    id: variantId,
    product_id: productId,
    title: "First version",
    sku: "",
    barcode: "",
    price: 33,
    compare_at_price: null,
    stock_quantity: 2,
    track_inventory: true,
    allow_backorder: false,
    options,
    catalog_details: null,
    image_url: "",
    sort_order: 0,
    is_active: true,
    created_at: now,
    updated_at: now,
  };
  const product = {
    id: productId,
    handle: "fixture",
    title,
    description: "",
    title_ar: "",
    description_ar: "",
    product_type: "",
    tags: [],
    brand_id: null,
    category_id: categoryId,
    status: "draft",
    base_price: 33,
    compare_at_price: null,
    sku: "",
    barcode: "",
    stock_quantity: 2,
    image_url: "",
    catalog_details: null,
    specifications: {},
    attributes: {},
    serial_tracking: false,
    currency: "USD",
    created_at: now,
    updated_at: now,
  };
  await context.addInitScript((value) => localStorage.setItem("spacecall-language", value), lang);
  await context.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const name = url.pathname.split("/").at(-1);
    const json = (value) => route.fulfill({ json: value, headers: { "content-range": "0-0/1" } });
    if (name === "user_roles")
      return json({ user_id: userId, role: "admin", mfa_required: true, mfa_enrolled_at: now });
    if (Number(url.searchParams.get("offset") || 0) > 0) return json([]);
    if (
      name === "cms_brands" ||
      name === "store_collections" ||
      name === "store_collection_products"
    )
      return json([]);
    if (name === "store_product_images" || name === "store_variant_expected_costs") return json([]);
    if (name === "store_product_expected_costs") return json(null);
    if (name === "store_categories")
      return json([
        {
          id: categoryId,
          name: category,
          slug: category,
          is_active: true,
          spec_template: { sections: [] },
        },
      ]);
    if (name === "store_product_variants") return json([row]);
    if (name === "store_products") return json(product);
    if (name === "save_store_advanced_variants") {
      const batch = request.postDataJSON().p_batch;
      batches.push(batch);
      return json(
        batch.map((item, index) => ({
          ...row,
          id: item.id ?? `00000000-0000-4000-8000-0000000001${10 + index}`,
          title: item.p_title,
          options: item.p_options,
          price: item.p_price,
          stock_quantity: item.p_stock,
        })),
      );
    }
    return route.fallback();
  });
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.on("dialog", (dialog) => dialog.accept());
  const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
  return { browser, page, batches, url: `${origin}/dashboard/products/${productId}` };
}

/** Opens the folded Variants section, then the window of the saved version. */
export async function openVariantWindow(page) {
  const section = page.locator("#product-variants");
  await section.waitFor({ state: "attached" });
  await section.evaluate((element) => {
    const details =
      element instanceof HTMLDetailsElement
        ? element
        : (element.closest("details") ?? element.querySelector("details"));
    if (details) details.open = true;
  });
  await page.getByRole("button", { name: "Edit First version", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: /^(Edit variant|تعديل المتغير|تعديل النسخة|تعديل المتغيّر)$/,
  });
  await dialog.waitFor();
  return dialog;
}
