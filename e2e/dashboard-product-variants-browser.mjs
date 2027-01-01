// The variants of a saved product: the list, the bulk price, the generator, the
// order, deleting, and the variant window with its picture side.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const PRODUCT = "00000000-0000-4000-8000-000000000303";
const batches = [];
const orders = [];
const deleted = [];
const patches = [];
let rows;
let refuse = "";

const refused = (message) => ({ status: 400, json: { message } });
function fixtures(url, request) {
  const rpc = url.pathname.match(/\/rpc\/(\w+)$/)?.[1];
  if (rpc && rpc === refuse) return refused("the database said no");
  const args = rpc ? request.postDataJSON() : null;
  if (rpc === "save_store_advanced_variants") {
    batches.push(args.p_batch);
    const saved = args.p_batch.map((item, index) => ({
      ...rows[0],
      ...rows.find((row) => row.id === item.id),
      id: item.id ?? `00000000-0000-4000-8000-0000000009${10 + rows.length + index}`,
      title: item.p_title,
      sku: item.p_sku,
      price: item.p_price,
      compare_at_price: item.p_compare_at_price,
      stock_quantity: item.p_stock,
      options: item.p_options,
      is_active: item.p_is_active,
      image_url: item.p_image_url,
      sort_order: item.p_sort_order,
    }));
    rows = [...rows.filter((row) => !saved.some((item) => item.id === row.id)), ...saved].sort(
      (a, b) => a.sort_order - b.sort_order,
    );
    return { json: saved };
  }
  if (rpc === "reorder_store_product_variants") {
    orders.push(args.p_items.map((item) => item.id));
    return { json: null };
  }
  if (rpc === "delete_store_product_variant_safe") {
    deleted.push(args.p_variant_id);
    return { json: true };
  }
  if (url.pathname.endsWith("/store_product_variants")) {
    if (request.method() === "PATCH") {
      patches.push(request.postDataJSON());
      return { json: [] };
    }
    if (url.searchParams.get("select")?.includes("store_variant_expected_costs")) {
      if (refuse === "load") return refused("no connection to the list");
      rows ??= JSON.parse(dashboardSampleData(url, request).body);
      return { json: rows };
    }
  }
  return dashboardSampleData(url, request);
}

async function open(lang, viewport) {
  const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
  await context.addInitScript((value) => localStorage.setItem("spacecall-language", value), lang);
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.failures = [];
  page.on("pageerror", (error) => page.failures.push(error.message));
  await page.setViewportSize(viewport);
  await page.goto(`${origin}/dashboard/products/${PRODUCT}`);
  await page.locator("#product-variants").evaluate((element) => {
    element.open = true;
  });
  return { browser, page };
}

rows = undefined;
refuse = "load";
const { browser, page } = await open("en", { width: 1440, height: 900 });
try {
  const section = page.locator("#product-variants");
  const row = (title) => section.locator("[data-variant]").filter({ hasText: title });
  const names = () => section.locator("[data-variant] .sc-row-button").allInnerTexts();
  const said = (text) => page.getByText(text, { exact: true }).first().waitFor();

  // A list that did not load says why and loads again.
  await section.getByText("no connection to the list").waitFor();
  refuse = "";
  await section.getByRole("button", { name: "Retry", exact: true }).click();
  await section.getByText("4 variants", { exact: true }).waitFor();

  // Bulk price: only the chosen ones, with what the page saw as a baseline.
  await section.getByRole("checkbox", { name: /^Select for bulk edit: Black/ }).check();
  await section.getByRole("checkbox", { name: /^Select for bulk edit: Blue/ }).check();
  await section.getByRole("button", { name: "Apply price (2)" }).click();
  await said("Enter a selling price greater than zero.");
  await section.getByLabel("Price for selected variants").fill("310");
  refuse = "save_store_advanced_variants";
  await section.getByRole("button", { name: "Apply price (2)" }).click();
  await page
    .getByText(/the database said no/)
    .first()
    .waitFor();
  assert.equal(await section.getByRole("button", { name: "Apply price (2)" }).count(), 1);
  refuse = "";
  await section.getByRole("button", { name: "Apply price (2)" }).click();
  await said("Variants saved");
  assert.deepEqual(
    batches[0].map((item) => [item.p_price, item.stockBaseline, item.p_options.storage]),
    [
      [310, 5, "256GB"],
      [310, 14, "256GB"],
    ],
  );
  await row("Blue").getByText("$310.00").waitFor();
  assert.equal(await section.getByRole("button", { name: /^Apply price/ }).count(), 0);
  await section.getByRole("checkbox", { name: "Select all variants" }).check();
  await section.getByText("4 selected").waitFor();
  await section.getByRole("button", { name: "Clear selection" }).click();

  // The order: at once on screen, stored, the focus stays; a refusal brings the old one back.
  const menu = async (title, item) => {
    await section.getByRole("button", { name: `Actions for ${title}`, exact: true }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  assert.equal(await row("Black").getByRole("button", { name: "Edit Black / 256GB" }).count(), 1);
  await menu("Black / 256GB", "Move variant down");
  assert.deepEqual((await names()).slice(0, 2), ["Blue / 256GB", "Black / 256GB"]);
  assert.equal(orders.length, 1);
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Actions for Black / 256GB",
  );
  refuse = "reorder_store_product_variants";
  await menu("Black / 256GB", "Move variant up");
  await page
    .getByText(/Reordering variants failed/)
    .first()
    .waitFor();
  refuse = "";

  // Deleting asks; a refusal keeps the question open.
  refuse = "delete_store_product_variant_safe";
  await menu("White / 128GB", "Delete White / 128GB");
  const question = page.getByRole("dialog", { name: "Delete this variant permanently?" });
  await question.getByRole("button", { name: "Delete variant" }).click();
  await page
    .getByText(/Deleting variant failed/)
    .first()
    .waitFor();
  assert.equal(await question.count(), 1);
  refuse = "";
  await question.getByRole("button", { name: "Delete variant" }).click();
  await question.waitFor({ state: "detached" });
  assert.equal(deleted.length, 1);
  await section.getByText("3 variants", { exact: true }).waitFor();
  rows = rows.filter((item) => item.id !== deleted[0]);

  // The generator names what it will add, refuses a wrong line, then adds it.
  await section.getByRole("button", { name: "Generate variant combinations" }).click();
  const lines = section.getByLabel("One option per line, with comma-separated values");
  await lines.fill("color Black");
  await section.getByLabel("Selling price").fill("300");
  await section.getByRole("button", { name: "Generate and save" }).click();
  await page
    .getByText(/^Use a different option name on each line/)
    .first()
    .waitFor();
  await lines.fill("color: Red, Gold\nstorage: 256GB");
  await section.getByText("Adds 2 variants:").waitFor();
  await section.getByRole("button", { name: "Generate and save" }).click();
  await section.getByText("5 variants", { exact: true }).waitFor();
  assert.deepEqual(
    batches.at(-1).map((item) => [item.p_title, item.p_price, item.p_sort_order]),
    [
      ["Red / 256GB", 300, 30],
      ["Gold / 256GB", 300, 40],
    ],
  );

  // The window: every way out asks while something is typed.
  await section.getByRole("button", { name: "Edit Blue / 256GB", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit variant", exact: true });
  const discard = page.getByRole("dialog", { name: "Discard unsaved variant changes?" });
  const field = (label) => dialog.getByLabel(label, { exact: true });
  await field("Price").fill("٢٩٥");
  assert.equal(await field("Price").inputValue(), "295", "Arabic digits are written as Latin ones");
  for (const leave of [
    () => page.keyboard.press("Escape"),
    () => dialog.getByRole("button", { name: "Close variant editor", exact: true }).click(),
    () => dialog.getByRole("button", { name: "Cancel", exact: true }).click(),
    () => page.mouse.click(20, 450),
  ]) {
    await leave();
    await discard.getByRole("button", { name: "Cancel", exact: true }).click();
    await discard.waitFor({ state: "detached" });
    assert.equal(await field("Price").inputValue(), "295");
  }

  // The picture stands beside the fields; one of the product's photos can be linked.
  const [image, title] = [
    await dialog.locator(".pv-image").boundingBox(),
    await field("Variant title").boundingBox(),
  ];
  assert.ok(image.x > title.x + title.width && image.y < title.y + 100, "beside the fields");
  const photo = dialog.getByRole("button", { name: "Image 1", exact: true });
  await photo.click();
  assert.equal(await photo.getAttribute("aria-pressed"), "true");
  await dialog.getByLabel("Active variant").uncheck();
  refuse = "save_store_advanced_variants";
  await dialog.getByRole("button", { name: "Save variant", exact: true }).click();
  await page
    .getByText(/Saving variants failed/)
    .first()
    .waitFor();
  assert.equal(await field("Price").inputValue(), "295", "a refused save keeps the text");
  refuse = "";
  await dialog.getByRole("button", { name: "Save variant", exact: true }).click();
  await said("Variant updated.");
  const sent = batches.at(-1)[0];
  assert.deepEqual([sent.p_price, sent.p_is_active, sent.stockBaseline], [295, false, 14]);
  assert.match(sent.p_image_url, /__sample-art/);
  await dialog.getByRole("button", { name: "Clear image", exact: true }).click();
  await said("Variant image cleared.");
  assert.deepEqual(patches, [{ image_url: null }]);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await row("Blue").getByText("Inactive", { exact: true }).waitFor();

  // A new one: named from its options, and the window closes.
  await section.getByRole("button", { name: "Add variant", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add variant", exact: true });
  assert.equal(
    await add.getByRole("button", { name: "Save variant first" }).isDisabled(),
    true,
    "a picture needs a saved variant",
  );
  await add.getByRole("button", { name: "Color: Green", exact: true }).click();
  await add.getByLabel("Storage / capacity", { exact: true }).fill("1TB");
  await add.getByLabel("Price", { exact: true }).fill("450");
  await add.getByRole("button", { name: "Save variant", exact: true }).click();
  await add.waitFor({ state: "detached" });
  assert.equal(batches.at(-1)[0].p_title, "Green / 1TB");
  await section.getByText("6 variants", { exact: true }).waitFor();
  assert.deepEqual(page.failures, []);
} finally {
  await browser.close();
}

// Arabic phone: no English names on the buttons, nothing wider than the screen.
const phone = await open("ar", { width: 390, height: 844 });
try {
  const section = phone.page.locator("#product-variants");
  await section.getByText("6 نسخ", { exact: true }).waitFor();
  const labels = await section
    .locator("button[aria-label]")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  assert.deepEqual(
    labels.filter((label) => /^(?:Edit|Delete|Actions)\b/.test(label)),
    [],
  );
  const small = await section.locator("button:visible").evaluateAll((buttons) =>
    buttons
      .filter((button) => !button.matches(".sc-row-button"))
      .filter((button) => Math.min(button.offsetWidth, button.offsetHeight) < 44)
      .map((button) => button.outerHTML.slice(0, 120)),
  );
  assert.deepEqual(small, []);
  // The name is the way into the window on a phone.
  await section.locator("[data-variant] .sc-row-button").first().click();
  const dialog = phone.page.getByRole("dialog", { name: "تعديل النسخة", exact: true });
  await dialog.waitFor();
  for (const width of [390, 320]) {
    await phone.page.setViewportSize({ width, height: 844 });
    const wide = await phone.page.evaluate(() => {
      const body = document.querySelector(".sc-dialog-body");
      return [
        document.documentElement.scrollWidth - innerWidth,
        body.scrollWidth - body.clientWidth,
      ];
    });
    assert.ok(Math.max(...wide) <= 0, `sideways at ${width}px: ${wide}`);
    const foot = await dialog
      .getByRole("button", { name: "حفظ النسخة", exact: true })
      .boundingBox();
    assert.ok(foot.y + foot.height <= 844, "the save button stays on screen");
  }
  assert.deepEqual(phone.page.failures, []);
} finally {
  await phone.browser.close();
}
console.log("product variants: list, bulk price, generator, order, delete and window pass");
