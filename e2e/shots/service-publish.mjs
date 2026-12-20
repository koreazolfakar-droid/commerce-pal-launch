// Before/after evidence for publishing a new digital service (Alfa recharge).
// Synthetic data only; every backend request is intercepted, nothing reaches a
// real store. The intercepted backend applies the live store's rule: a product
// is published only when its gallery (store_product_images) has an image, and
// the editor adds a gallery image only when the product is first created.
import { mkdir } from "node:fs/promises";
import { createDashboardBrowser } from "../helpers/dashboard-browser.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const out = process.env.SHOTS_DIR || "/tmp/service-publish-shots";
await mkdir(out, { recursive: true });
const { browser, context, id: userId } = await createDashboardBrowser();
const now = new Date().toISOString();
const productId = "00000000-0000-4000-8000-0000000000b1";
const categories = [
  { id: "00000000-0000-4000-8000-0000000000a1", name: "Smartphone", slug: "smartphone", is_active: true, sort_order: 1, spec_template: { sections: [] } },
  { id: "00000000-0000-4000-8000-0000000000a2", name: "Alfa", name_ar: "الفا", slug: "a", is_active: true, sort_order: 2, spec_template: { sections: [] } },
];
const log = [];
const gallery = [];
let variants = [];
let created = false;
const variantRow = (input, id, sortOrder) => ({
  id,
  product_id: productId,
  title: input?.title ?? "Default",
  sku: input?.sku ?? null,
  barcode: input?.barcode ?? null,
  price: input?.price ?? 0,
  compare_at_price: input?.compareAt ?? null,
  stock_quantity: input?.stock ?? 0,
  track_inventory: input?.trackInventory ?? false,
  allow_backorder: input?.allowBackorder ?? false,
  options: input?.options ?? {},
  image_url: input?.imageUrl || null,
  sort_order: sortOrder,
  is_active: input?.isActive ?? true,
  created_at: now,
  updated_at: now,
  catalog_details: null,
  average_cost: 0,
  expected_cost: null,
});
await context.route(/\/storage\/v1\/object\//, async (route) => {
  log.push(`storage ${route.request().method()} ${new URL(route.request().url()).pathname.split("/cms-media/")[1] ?? ""}`);
  return route.fulfill({ json: { Key: "cms-media/x", Id: "x" } });
});
await context.route("**/rest/v1/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const name = url.pathname.split("/").at(-1);
  const method = request.method();
  const json = (value, status = 200) => route.fulfill({ status, json: value, headers: { "content-range": "0-0/1" } });
  if (name === "user_roles") return json({ user_id: userId, role: "admin", mfa_required: true, mfa_enrolled_at: now });
  if (Number(url.searchParams.get("offset") || 0) > 0) return json([]);
  if (name === "store_categories") {
    const idFilter = url.searchParams.get("id");
    if (idFilter) {
      const row = categories.find((category) => `eq.${category.id}` === idFilter);
      return json(row ? { ...row, image_url: null, description: "", icon: "", is_featured: false } : null);
    }
    return json(categories);
  }
  if (name === "save_store_typed_product" || name === "save_store_advanced_product") {
    const body = request.postDataJSON();
    const editor = body.p_editor ?? {};
    const isNew = !editor.p_product_id;
    log.push(`save ${editor.p_status} (${isNew ? "new" : "existing"}) image=${editor.p_image_url ? "yes" : "no"}`);
    // The editor adds a gallery image only while creating the product.
    if (isNew && String(editor.p_image_url ?? "").trim()) {
      gallery.push({ id: `img-${gallery.length}`, product_id: productId, url: editor.p_image_url, thumbnail_url: null, alt_text: "", sort_order: 0, is_primary: true, created_at: now });
    }
    if (isNew) {
      created = true;
      variants = [variantRow({ price: editor.p_price }, "00000000-0000-4000-8000-0000000000c0", 0)];
    }
    if (editor.p_status === "active" && !gallery.some((image) => String(image.url).trim())) {
      log.push("database refused: no gallery image");
      return json({ code: "P0001", message: "publication requires a title, an image and positive prices for active variants", details: null, hint: null }, 400);
    }
    return json({ id: productId, handle: "alfa-recharge", stock: 0, variant_managed_separately: variants.length > 1, product_kind: "general" });
  }
  if (name === "store_product_variants") {
    if (method === "PATCH") {
      const patch = request.postDataJSON();
      const idFilter = url.searchParams.get("id");
      variants = variants.map((variant) => `eq.${variant.id}` === idFilter ? { ...variant, ...patch } : variant);
      log.push(`variant picture ${patch.image_url ? "linked" : "cleared"}`);
      return route.fulfill({ status: 204, body: "" });
    }
    return json(created ? variants : []);
  }
  if (name === "save_store_advanced_variants") {
    const { p_batch: batch } = request.postDataJSON();
    const rows = batch.map((entry, index) =>
      variantRow(entry, entry.id ?? `00000000-0000-4000-8000-0000000000c${index + 1}`, index),
    );
    variants = rows;
    log.push(`packages saved: ${rows.length}`);
    return json(rows);
  }
  if (name === "store_product_images") {
    if (method === "POST") {
      const row = { id: `img-${gallery.length}`, created_at: now, thumbnail_url: null, ...request.postDataJSON() };
      gallery.push(row);
      log.push("gallery image added");
      return json(row, 201);
    }
    if (method === "PATCH") {
      log.push("gallery image updated");
      return json(gallery[0] ?? null);
    }
    return json(gallery);
  }
  if (name === "register_cms_media_asset") return json(null);
  if (name.startsWith("store_products") || name === "store_products") return json([]);
  return json([]);
});

const page = await context.newPage();
await page.emulateMedia({ reducedMotion: "reduce" });
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`${origin}/dashboard/products/new`);
await page.getByLabel("Title", { exact: true }).waitFor();
await page.waitForTimeout(400);
await page.getByRole("button", { name: /^Alfa recharge/ }).click();
await page.waitForTimeout(900);
await page.getByLabel("Package name").first().fill("$10 + 35 days");
await page.getByLabel("Price").first().fill("11.32");
// A 64x64 PNG generated in the page as the package picture.
const png = await page.evaluate(async () => {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const draw = canvas.getContext("2d");
  draw.fillStyle = "#e11d48";
  draw.fillRect(0, 0, 64, 64);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return Array.from(new Uint8Array(await blob.arrayBuffer()));
});
await page
  .locator("#product-variants input[type=file]")
  .first()
  .setInputFiles({ name: "alfa-card.png", mimeType: "image/png", buffer: Buffer.from(png) });
await page.waitForTimeout(600);
await page.getByRole("button", { name: "Publish Product" }).first().click();
await page.waitForTimeout(600);
const confirm = page.getByRole("button", { name: "Confirm publish" });
if (await confirm.count()) await confirm.first().click();
await page.waitForTimeout(3500);
await page.screenshot({ path: `${out}/service-publish.png` });
console.log(JSON.stringify({ out, url: page.url(), log }));
await browser.close();
