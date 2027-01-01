// Categories and Brands: the list with the open one beside it, filters kept in
// the address, every kind of change with its request, a refused answer for each,
// what an editor may not do, and one view at a time on phones.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const requests = [];
const errors = [];
/** Names of the requests to refuse, for example "delete_store_brand" or "PATCH cms_brands". */
const refuse = new Set();
const WRITES = /^(cms_brands|store_categories|store_products)$/;

function backend() {
  const rows = {};
  const created = { cms_brands: 0, store_categories: 0 };
  const read = (table) => {
    rows[table] ??= JSON.parse(
      dashboardSampleData(new URL(`${origin}/rest/v1/${table}?select=*`), {
        method: () => "GET",
        headers: () => ({}),
      }).body,
    );
    return rows[table];
  };
  const json = (body) => ({
    status: 200,
    json: body,
    headers: { "content-range": `0-${Math.max(0, (body?.length ?? 1) - 1)}/${body?.length ?? 1}` },
  });
  return (url, request) => {
    const rpc = url.pathname.match(/\/rpc\/(\w+)$/)?.[1];
    const table = url.pathname.match(/\/rest\/v1\/(\w+)$/)?.[1];
    const method = request.method();
    const name = rpc ?? `${method} ${table}`;
    if (refuse.has(name)) return { status: 400, json: { message: `refused ${name}` } };
    if (rpc) {
      const args = request.postDataJSON() ?? {};
      if (rpc === "update_store_category_with_spec_template_v2") {
        requests.push([rpc, args]);
        const row = read("store_categories").find((item) => item.id === args.p_category_id);
        Object.assign(row, {
          name: args.p_name,
          name_ar: args.p_name_ar,
          slug: args.p_slug,
          is_active: args.p_is_active,
          is_featured: args.p_is_featured,
          spec_template: args.p_spec_template,
        });
        return json(null);
      }
      if (/^(delete_store_|reorder_store_)/.test(rpc)) {
        requests.push([rpc, args]);
        return json(null);
      }
      if (rpc === "get_dashboard_analytics_snapshot") {
        requests.push([rpc, args]);
        const metrics = { grossSales: 1, netSales: 1, orders: 1, paidOrders: 1, aov: 1 };
        return json({
          recentOrders: [],
          topBrands: [
            { brandId: id(102), name: "Apple", revenue: 900, share: 60 },
            { brandId: id(101), name: "Samsung", revenue: 600, share: 40 },
          ],
          periodStart: args.p_start,
          periodEnd: args.p_end,
          previousStart: null,
          previousEnd: null,
          currency: "USD",
          currencies: ["USD"],
          current: metrics,
          previous: null,
          catalog: {
            customers: 0,
            products: 0,
            totalUnits: 0,
            lowStock: 0,
            criticalStock: 0,
            outOfStock: 0,
            visibleBrands: 0,
          },
          trend: [],
          products: { topSelling: [], lowestPerforming: [], highestRevenue: [], restock: [] },
        });
      }
      return dashboardSampleData(url, request);
    }
    if (table && WRITES.test(table) && method !== "GET" && method !== "HEAD") {
      const body = request.postDataJSON();
      const wanted = [...url.searchParams]
        .filter(([key]) => key === "id")
        .flatMap(([, value]) => value.match(/[0-9a-f-]{36}/g) ?? []);
      requests.push([name, body, wanted]);
      const one = (request.headers().accept || "").includes("vnd.pgrst.object");
      if (method === "POST") {
        const added = [body].flat().map((row) => ({
          ...row,
          id: id(9000 + ++created[table] + (table === "cms_brands" ? 500 : 0)),
        }));
        read(table).push(...added);
        return json(one ? added[0] : added);
      }
      const changed = read(table).filter((row) => wanted.includes(row.id));
      changed.forEach((row) => Object.assign(row, body));
      return json(one ? changed[0] : changed);
    }
    if (table === "cms_brands" || table === "store_categories") {
      const wanted = url.searchParams.get("id")?.replace(/^eq\./, "");
      const list = read(table).filter((row) => !wanted || row.id === wanted);
      const one = (request.headers().accept || "").includes("vnd.pgrst.object");
      return json(one ? (list[0] ?? null) : list);
    }
    return dashboardSampleData(url, request);
  };
}

async function start(role) {
  const session = await createDashboardBrowser({ role, fixtures: backend() });
  session.context.setDefaultTimeout(10_000);
  await session.context.addInitScript(() => {
    if (!localStorage.getItem("spacecall-language"))
      localStorage.setItem("spacecall-language", "en");
  });
  const page = await session.context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  return { ...session, page };
}
const last = (name) => requests.filter(([key]) => key === name).at(-1);
const settled = (page) => page.locator(".cb-saving").waitFor({ state: "detached" });
const said = (page, text) => page.getByText(text, { exact: false }).first().waitFor();
const query = (page, key) => new URL(page.url()).searchParams.get(key);
const fits = async (page, at) =>
  assert.ok(
    await page.evaluate(
      () => document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth,
    ),
    `sideways scrolling: ${at}`,
  );

const admin = await start("admin");
try {
  const { page } = admin;

  // ------------------------------------------------------------- categories
  await page.goto(`${origin}/dashboard/categories`);
  const list = page.locator("#category-list");
  const details = page.locator("#category-details");
  const rows = list.locator(".cb-rows > li");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 4);
  await details.getByRole("heading", { name: "Smartphones", exact: true }).waitFor();

  await page.getByRole("button", { name: /^Hidden/ }).click();
  assert.equal(await rows.count(), 1);
  await details.getByRole("heading", { name: "Headphones", exact: true }).waitFor();
  await page.getByPlaceholder("Search Categories").fill("nothing like this");
  await details.waitFor({ state: "detached" });
  await list.getByRole("button", { name: "Reset filters" }).click();
  await page.waitForURL((url) => !url.search);
  await page.getByPlaceholder("Search Categories").fill("كابلات");
  await list.getByRole("button", { name: /^Cables/ }).waitFor();
  assert.equal(await rows.count(), 1, "an Arabic name is found");
  await page.getByRole("button", { name: "Clear filters" }).click();

  await rows.nth(1).locator(".cb-row-open").click();
  assert.equal(query(page, "item"), id(202));
  await page.reload();
  await details.getByRole("heading", { name: "Chargers", exact: true }).waitFor();

  // Switches: saved at once; a refused one says why and stays as it was.
  const active = details.getByRole("switch", { name: "Active" });
  await active.click();
  await list.getByText("Hidden", { exact: true }).nth(1).waitFor();
  assert.equal(last("update_store_category_with_spec_template_v2")[1].p_is_active, false);
  await said(page, "Hidden status takes precedence");
  refuse.add("update_store_category_with_spec_template_v2");
  await active.click();
  await said(page, "refused update_store_category");
  assert.equal(await active.getAttribute("aria-checked"), "false");
  refuse.clear();

  // The form: the link follows the name, a hyphen can be typed, closing asks.
  await page.getByRole("button", { name: "Add Category", exact: true }).click();
  let form = page.getByRole("dialog", { name: "Create category" });
  await form.getByLabel("Category Name").pressSequentially("Smart Rings");
  assert.equal(await form.getByLabel("Slug").inputValue(), "smart-rings");
  await form.getByLabel("Slug").fill("");
  await form.getByLabel("Slug").pressSequentially("smart-ring-x");
  assert.equal(await form.getByLabel("Slug").inputValue(), "smart-ring-x");
  await form.getByLabel("Arabic Name").fill("خواتم");
  await page.keyboard.press("Escape");
  const discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
  await discard.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await form.getByLabel("Category Name").inputValue(), "Smart Rings");
  await form.getByRole("button", { name: "Use Watch icon" }).click();
  await form.getByLabel("Specification template type").selectOption({ label: "Smartwatches" });
  await form.getByRole("button", { name: /^Add missing fields/ }).click();
  await form.getByRole("button", { name: "Add section" }).click();
  await form.getByLabel("Specification field label").last().fill("Ring size");
  await form.getByRole("button", { name: "Replace template" }).click();
  const replace = page.getByRole("dialog", { name: "Replace the current template?" });
  await replace.getByRole("button", { name: "Cancel" }).click();
  await form.getByRole("button", { name: "Technical options" }).click();
  const key = form.getByLabel("Specification field key").last();
  await key.fill("");
  await key.pressSequentially("ring_size");
  assert.equal(await key.inputValue(), "ring_size", "typing a key keeps the field");
  refuse.add("POST store_categories");
  await form.getByRole("button", { name: "Create Category" }).click();
  await said(page, "refused POST store_categories");
  assert.ok(await form.isVisible(), "a refused form keeps what was typed");
  refuse.clear();
  await form.getByRole("button", { name: "Create Category" }).click();
  await form.waitFor({ state: "detached" });
  const [, posted] = last("POST store_categories");
  assert.equal(posted.slug, "smart-ring-x");
  assert.equal(posted.name_ar, "خواتم");
  assert.equal(posted.icon, "Watch");
  assert.equal(posted.spec_template.sections.at(-1).fields[0].key, "ring_size");
  await details.getByRole("heading", { name: "Smart Rings", exact: true }).waitFor();

  // An empty name and a second family of the same products are refused here.
  await page.getByRole("button", { name: "Add Category", exact: true }).click();
  form = page.getByRole("dialog", { name: "Create category" });
  await form.getByRole("button", { name: "Create Category" }).click();
  await said(page, "Category name is required.");
  await form.getByLabel("Category Name").fill("Smart ring X");
  await form.getByRole("button", { name: "Create Category" }).click();
  await said(page, "instead of creating a duplicate family");
  await form.getByRole("button", { name: "Close category form" }).click();
  await discard.getByRole("button", { name: "Discard changes" }).click();
  await form.waitFor({ state: "detached" });

  // Products: assign, move, remove; a refused one keeps the dialog.
  await rows.nth(1).locator(".cb-row-open").click();
  await details.getByRole("button", { name: "Assign Products" }).click();
  const assign = page.getByRole("dialog", { name: "Assign Products to Chargers" });
  assert.ok(await assign.getByRole("button", { name: "Assign Selected" }).isDisabled());
  await assign.getByRole("searchbox").fill("cable");
  assert.equal(await assign.getByRole("checkbox").count(), 2);
  await assign.getByRole("checkbox").first().check();
  const before = requests.length;
  refuse.add("PATCH store_products");
  await assign.getByRole("button", { name: "Assign Selected" }).click();
  await said(page, "refused");
  assert.ok(await assign.isVisible());
  assert.equal(requests.length, before);
  refuse.clear();
  await assign.getByRole("button", { name: "Assign Selected" }).click();
  await assign.waitFor({ state: "detached" });
  await details.getByRole("button", { name: "Products 3" }).waitFor();
  const productMenu = async (name, item) => {
    await page.getByRole("button", { name: new RegExp(`^Actions for ${name}`) }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  await productMenu("Anker 322", "Move to Category");
  const move = page.getByRole("dialog", { name: "Move Product" });
  assert.equal(await move.getByRole("option", { name: "Chargers" }).count(), 0);
  await move.getByRole("combobox").selectOption({ label: "Cables" });
  await move.getByRole("button", { name: "Move Product" }).click();
  await move.waitFor({ state: "detached" });
  await details.getByRole("button", { name: "Products 2" }).waitFor();
  await productMenu("Anker Nano", "Remove from Category");
  await details.getByRole("button", { name: "Products 1" }).waitFor();

  // Order: arrows and the handle, then one request with every position.
  await page.getByRole("button", { name: "Reorder", exact: true }).click();
  await page.getByRole("button", { name: "Move Chargers up" }).click();
  await list.locator(".cb-grip").nth(3).dragTo(list.locator("li").first());
  refuse.add("reorder_store_categories");
  await page.getByRole("button", { name: "Save Order" }).click();
  await said(page, "refused reorder_store_categories");
  refuse.clear();
  await page.getByRole("button", { name: "Save Order" }).click();
  await rows.first().waitFor();
  assert.deepEqual(
    last("reorder_store_categories")[1].p_items.map((item) => item.sort_order),
    [1, 2, 3, 4, 5],
  );
  assert.equal(last("reorder_store_categories")[1].p_items[0].id, id(204));

  // The store's own grid opens the form; the choice of view is remembered.
  await list.getByRole("button", { name: "Storefront Category Grid" }).click();
  await page
    .locator("#storefront-category-grid")
    .getByRole("button", { name: /Cables/ })
    .click();
  await page.getByRole("dialog", { name: "Edit category" }).waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator("#storefront-category-grid").waitFor();
  await list.getByRole("button", { name: "List", exact: true }).click();

  // Copy and delete, with the products sent somewhere else.
  await list.getByRole("button", { name: "Actions for Smartphones" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await details.getByRole("heading", { name: "Smartphones Copy", exact: true }).waitFor();
  assert.equal(last("POST store_categories")[1].is_active, false);
  // A press beside an open menu only closes it: the row under the pointer stays closed.
  await list.getByRole("button", { name: "Actions for Smartphones", exact: true }).click();
  await list.getByText("Headphones", { exact: true }).click();
  await page.getByRole("menu").waitFor({ state: "detached" });
  await details.getByRole("heading", { name: "Smartphones Copy", exact: true }).waitFor();
  await list.getByRole("button", { name: "Actions for Smartphones", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  const remove = page.getByRole("dialog", { name: "Delete Smartphones?" });
  await remove.getByLabel("Move products to").selectOption({ label: "Cables" });
  refuse.add("delete_store_category");
  await remove.getByRole("button", { name: "Delete Category" }).click();
  await said(page, "refused delete_store_category");
  refuse.clear();
  await remove.getByRole("button", { name: "Delete Category" }).click();
  await remove.waitFor({ state: "detached" });
  assert.ok(JSON.stringify(last("delete_store_category")[1]).includes(id(203)));
  assert.equal(await list.getByRole("button", { name: /^Smartphones \d/ }).count(), 0);

  // ----------------------------------------------------------------- brands
  await page.goto(`${origin}/dashboard/brands`);
  const brandList = page.locator("#brand-list");
  const brand = page.locator("#brand-details");
  await brand.getByRole("heading", { name: "Samsung", exact: true }).waitFor();
  const search = page.getByPlaceholder("Search brands, products or SKU");
  await search.fill("SC-1001");
  await brand.getByRole("heading", { name: "Apple", exact: true }).waitFor();
  await search.fill("");

  // Several at once: a refused change keeps the ticks, a filter clears them.
  const tick = brandList.getByRole("checkbox", { name: "Select Anker", exact: true });
  await tick.check();
  await brandList.getByRole("checkbox", { name: "Select Xiaomi", exact: true }).check();
  refuse.add("PATCH cms_brands");
  await brandList.getByRole("button", { name: "Hide", exact: true }).click();
  await said(page, "refused PATCH cms_brands");
  assert.ok(await tick.isChecked());
  refuse.clear();
  await brandList.getByRole("button", { name: "Hide", exact: true }).click();
  await brandList.getByRole("button", { name: "Hide", exact: true }).waitFor({ state: "detached" });
  assert.deepEqual(last("PATCH cms_brands").slice(1), [{ is_visible: false }, [id(103), id(104)]]);
  await tick.check();
  await search.fill("an");
  assert.equal(await tick.isChecked(), false);
  await search.fill("");

  // What the panel holds.
  const quick = page.getByRole("navigation", { name: "Brand quick actions" });
  await quick.getByRole("button", { name: "Stock & health", exact: true }).click();
  await page
    .locator("#brand-insights")
    .getByRole("heading", { name: /completeness/ })
    .waitFor();
  await quick.getByRole("button", { name: "Collections & suppliers", exact: true }).click();
  const relations = page.locator("#brand-relationships");
  await relations.getByText(/^(New arrivals|وصل حديثاً)$/).first().waitFor();
  await relations.getByText("Beirut Mobile Distribution", { exact: true }).waitFor();
  await relations.getByRole("button", { name: "Create collection", exact: true }).click();
  const collection = page.getByRole("dialog", { name: "Create brand collection" });
  await collection.getByLabel("Handle").fill("Not Valid");
  assert.ok(
    await collection.getByRole("button", { name: "Create collection", exact: true }).isDisabled(),
  );
  await collection.getByRole("button", { name: "Cancel" }).click();
  await quick.getByRole("button", { name: "Sales", exact: true }).click();
  const sales = page.locator("#brand-sales");
  await sales.getByLabel("Period", { exact: true }).selectOption("7D");
  await sales.getByRole("button").filter({ hasText: "Apple" }).click();
  await brand.getByRole("heading", { name: "Apple", exact: true }).waitFor();
  await quick.getByRole("button", { name: "Details & preview" }).click();
  await page.locator("#brand-homepage-preview").waitFor();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    quick
      .getByRole("button", { name: "Brand actions" })
      .click()
      .then(() => page.getByRole("menuitem", { name: "Export CSV" }).click()),
  ]);
  assert.equal(file.suggestedFilename(), "space-call-brands.csv");

  // Edit: saved, refused, and the website is checked.
  await quick.getByRole("button", { name: "Edit & SEO", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit brand" });
  await edit.getByLabel("Website").fill("javascript:alert(1)");
  await edit.getByRole("button", { name: "Save Brand" }).click();
  await said(page, "Brand website must be");
  await edit.getByLabel("Website").fill("https://www.apple.com");
  await edit.getByLabel("SEO Title").fill("Apple in Lebanon");
  await edit.getByRole("button", { name: "Save Brand" }).click();
  await edit.waitFor({ state: "detached" });
  assert.equal(last("PATCH cms_brands")[1].seo_title, "Apple in Lebanon");
  // The logo's zoom and place are saved with the brand; a taken name is refused.
  await quick.getByRole("button", { name: "Edit & SEO", exact: true }).click();
  await edit.getByLabel(/^Zoom/).fill("1.5");
  await edit.getByLabel(/^Horizontal position/).fill("-10");
  await edit.getByLabel("Brand Name").fill("samsung");
  await edit.getByRole("button", { name: "Save Brand" }).click();
  await said(page, "A brand with that name already exists.");
  await edit.getByLabel("Brand Name").fill("Apple");
  await edit.getByRole("button", { name: "Save Brand" }).click();
  await edit.waitFor({ state: "detached" });
  const logo = last("PATCH cms_brands")[1];
  assert.deepEqual([logo.logo_scale, logo.logo_offset_x, logo.logo_offset_y], [1.5, -10, 0]);

  // Import: a wrong file says why; a right one is shown first and comes in hidden.
  await page.getByRole("button", { name: "Import CSV" }).click();
  const importer = page.getByRole("dialog", { name: "Import brands from CSV" });
  const csv = (text) => ({ name: "brands.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
  await importer.getByLabel("CSV file").setInputFiles(csv("Name,Slug\nApple,apple"));
  await importer.getByRole("alert").waitFor();
  await importer.getByLabel("CSV file").setInputFiles(csv("Name,Slug\nBaseus,baseus\nBASEUS ,b2"));
  await importer.getByRole("alert").waitFor();
  await importer.getByLabel("CSV file").setInputFiles(csv("Name,Slug\nBaseus,baseus\nap-ple,ap"));
  await importer.getByText("2 new brands").waitFor();
  await importer.getByRole("button", { name: "Confirm import" }).click();
  await importer.waitFor({ state: "detached" });
  assert.equal(last("POST cms_brands")[1][0].is_visible, false);

  // The same name twice is noticed, and merging starts with the right target.
  await page.getByRole("button", { name: /^Review merge/ }).click();
  const merge = page.getByRole("dialog", { name: "Delete ap-ple?" });
  await merge.getByText("no assigned products").waitFor();
  await merge.getByRole("button", { name: "Delete Brand" }).click();
  await merge.waitFor({ state: "detached" });
  assert.ok(JSON.stringify(last("delete_store_brand")[1]).includes(id(102)));

  // Grid: cards, one opens on its own, Back returns.
  await brandList.getByRole("button", { name: "Grid", exact: true }).click();
  await brandList.getByRole("button", { name: "Add product to Anker" }).click();
  await page.getByRole("dialog", { name: "Assign Products to Anker" }).waitFor();
  await page.keyboard.press("Escape");
  await brandList.locator(".cb-row-open").first().click();
  await brand.waitFor();
  assert.equal(await brandList.isVisible(), false);
  await page.goBack();
  await brandList.waitFor();
  await brandList.getByRole("button", { name: "List", exact: true }).click();

  // A failed load can be tried again.
  refuse.add("GET cms_brands");
  await page.reload();
  await page.getByText("Brands could not be loaded.").waitFor();
  refuse.clear();
  await page.getByRole("button", { name: "Retry" }).click();
  await brandList.waitFor();

  // Phones: one view at a time, in Arabic, and Back finds the same row.
  await page.evaluate(() => localStorage.setItem("spacecall-language", "ar"));
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["categories", "brands"]) {
    await page.goto(`${origin}/dashboard/${path}`);
    await page.locator(".cb-rows > li").first().waitFor();
    assert.equal(await page.locator(".cb-record").count(), 0);
    await fits(page, path);
    await page.locator(".cb-row-open").nth(2).click();
    await page.locator(".cb-record").waitFor();
    assert.equal(await page.locator(".cb-master").isVisible(), false);
    await fits(page, `${path}, one open`);
    await page.getByRole("button", { name: /^العودة/ }).click();
    await page.locator(".cb-master").waitFor();
    assert.equal(
      await page.evaluate(() =>
        [...document.querySelectorAll(".cb-row-open")].indexOf(document.activeElement),
      ),
      2,
      "the keyboard returns to the row",
    );
  }
  await page.getByRole("button", { name: "تحديد", exact: true }).click();
  await page.locator(".cb-row-open").first().click();
  await page.getByRole("button", { name: "إخفاء", exact: true }).waitFor();
  await settled(page);
} finally {
  await admin.browser.close();
}

// An editor sees why deleting is off, and nothing is sent.
const editor = await start("editor");
try {
  const { page } = editor;
  for (const path of ["categories", "brands"]) {
    await page.goto(`${origin}/dashboard/${path}`);
    await page.locator(".cb-rows > li .sc-more > button").first().click();
    const item = page.getByRole("menuitem", { name: /admins only/ });
    assert.ok(await item.isDisabled());
    await page.keyboard.press("Escape");
  }
} finally {
  await editor.browser.close();
}
assert.deepEqual(errors, []);
console.log(
  "Catalog checks passed: lists, filters, forms, products, order, bulk, import, phones, roles.",
);
