// Collections without a database: the list, the create window, the editor, the
// products of a collection and the picker, with refused saves. The same work
// against the real functions is in collections-dashboard.stack.mjs.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FIRST = id(1101);
const sent = [];
let rows;
let members;
let refuse = "";
let refusal = "the database said no";

const calls = (name) => sent.filter((call) => call.name === name).map((call) => call.args);
const product = (args, url, request, item) => {
  const all = JSON.parse(
    dashboardSampleData(url, {
      ...request,
      postDataJSON: () => ({ p_collection_id: FIRST, p_membership: "all", p_limit: 100 }),
      headers: () => ({}),
      method: () => "POST",
    }).body,
  ).items;
  return all.find((row) => row.id === item);
};

function fixtures(url, request) {
  const rpc = url.pathname.match(/\/rpc\/(\w+)$/)?.[1];
  const table = url.pathname.split("/").at(-1);
  if ((rpc ?? table) === refuse) return { status: 400, json: { message: refusal } };
  if (table === "store_collections" && !rpc) {
    rows ??= JSON.parse(dashboardSampleData(new URL(`${url.origin}${url.pathname}`), request).body);
    const wanted = url.searchParams.get("id")?.replace("eq.", "");
    if (!wanted) return { json: rows };
    return { json: rows.find((row) => row.id === wanted) ?? null };
  }
  if (!rpc?.includes("collection")) return dashboardSampleData(url, request);
  const args = request.postDataJSON();
  if (rpc === "search_collection_products") {
    if (args.p_collection_id !== FIRST) return { json: { total: 0, items: [] } };
    if (args.p_membership !== "in") {
      const page = JSON.parse(dashboardSampleData(url, request).body);
      return {
        json: {
          ...page,
          items: page.items.map((item) => ({ ...item, is_member: members.includes(item.id) })),
        },
      };
    }
    return {
      json: {
        total: members.length,
        items: members.map((item, index) => ({
          ...product(args, url, request, item),
          is_member: true,
          position: index + 1,
        })),
      },
    };
  }
  sent.push({ name: rpc, args });
  const change = (next) => {
    const previous = members;
    members = next;
    return { json: { changed: true, previous_product_ids: previous, product_ids: next } };
  };
  switch (rpc) {
    case "reorder_store_collections":
      rows = args.p_items.map((item) => rows.find((row) => row.id === item.id));
      return { json: null };
    case "delete_store_collection":
      rows = rows.filter((row) => row.id !== args.p_collection_id);
      return { json: null };
    case "create_store_collection":
    case "update_store_collection": {
      const old = rows.find((row) => row.id === args.p_collection_id);
      const row = {
        ...(old ?? { ...rows[0], products: [{ count: 0 }], cover: [] }),
        id: old?.id ?? args.p_id,
        title: args.p_title,
        title_ar: args.p_title_ar,
        handle: args.p_handle,
        description: args.p_description,
        image_url: args.p_image_url,
        is_active: args.p_is_active,
        is_featured: args.p_is_featured,
        seo_title: args.p_seo_title,
        seo_description: args.p_seo_description,
        version: (old?.version ?? 0) + 1,
      };
      rows = old ? rows.map((item) => (item.id === row.id ? row : item)) : [...rows, row];
      return { json: row };
    }
    case "add_store_collection_products":
      return change([...members, ...args.p_product_ids]);
    case "remove_store_collection_products":
      return change(members.filter((item) => !args.p_product_ids.includes(item)));
    case "set_store_collection_products":
      return change(args.p_product_ids);
    case "move_store_collection_product": {
      const rest = members.filter((item) => item !== args.p_product_id);
      const at = args.p_position
        ? args.p_position - 1
        : args.p_before_product_id
          ? rest.indexOf(args.p_before_product_id)
          : rest.indexOf(args.p_after_product_id) + 1;
      rest.splice(at, 0, args.p_product_id);
      return change(rest);
    }
    default:
      throw new Error(`unexpected ${rpc}`);
  }
}

async function open(path, lang, theme, viewport) {
  const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
  await context.addInitScript(
    (value) => {
      localStorage.setItem("spacecall-language", value.lang);
      localStorage.setItem("spacecall-dashboard-theme", value.theme);
    },
    { lang, theme },
  );
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.failures = [];
  page.on("pageerror", (error) => page.failures.push(error.message));
  await page.setViewportSize(viewport);
  await page.goto(`${origin}/dashboard/collections${path}`);
  return { browser, page };
}
const reset = () => {
  rows = undefined;
  members = [301, 302, 303, 307].map(id);
  sent.length = 0;
  refuse = "";
};

reset();
refuse = "store_collections";
const { browser, page } = await open("", "en", "light", { width: 1440, height: 900 });
try {
  const main = page.locator("#dashboard-main");
  const row = (n) => page.locator(`[data-collection="${id(n)}"]`);
  const order = () =>
    page
      .locator("[data-collection]")
      .evaluateAll((items) => items.map((item) => Number(item.dataset.collection.slice(-4))));
  const said = (text) => page.getByText(text).first().waitFor();
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  const field = (name) => page.locator(`[data-field="${name}"] :is(input, textarea)`);

  // ----- the list
  await button(main, "Try again").waitFor();
  assert.equal(await page.getByText("No collections yet").count(), 0, "failed is not empty");
  refuse = "";
  await button(main, "Try again").click();
  await row(1101).waitFor();
  assert.equal(await page.locator(".sc-list-tabs .sc-list-tab").count(), 4);
  await main.getByRole("button", { name: /^Draft/ }).click();
  assert.deepEqual(await order(), [1104]);
  assert.equal(new URL(page.url()).searchParams.get("filter"), "draft");
  assert.equal(
    await row(1104).locator('[data-action="up"]').getAttribute("aria-disabled"),
    "true",
    "the order of a part of the list would be a guess",
  );
  await button(main, "Clear filters").click();
  await main.getByRole("button", { name: /^No Arabic title/ }).click();
  assert.deepEqual(await order(), [1104]);
  await page.getByText(/^1 of 5 shown/).waitFor();
  await main.getByRole("searchbox").fill("nothing like this");
  await said("No collections match this view.");
  await button(main, "Clear filters").click();
  assert.equal((await order()).length, 5);

  // Order: the arrow keeps the focus, the menu goes to the ends, a refusal goes back.
  await row(1103).locator('[data-action="up"]').focus();
  await page.keyboard.press("Enter");
  await said("Collection order saved.");
  assert.deepEqual(await order(), [1101, 1103, 1102, 1104, 1105]);
  assert.equal(
    await page.evaluate(() => document.activeElement.closest("tr")?.dataset.collection),
    id(1103),
  );
  const menu = async (scope, item) => {
    await scope.getByRole("button", { name: /^More actions/ }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  await menu(row(1105), "Move to the top");
  assert.equal((await order())[0], 1105);
  await page.getByText("Saving the new order…").waitFor({ state: "detached" });
  assert.equal(calls("reorder_store_collections").length, 2);
  assert.deepEqual(calls("reorder_store_collections")[1].p_expected_ids[0], FIRST);
  refuse = "reorder_store_collections";
  await menu(row(1105), "Move to the end");
  await said("the database said no");
  await page.waitForFunction(
    (first) => document.querySelector("[data-collection]")?.dataset.collection === first,
    id(1105),
  );
  refuse = "";

  // A draft has no store page; deleting asks, and a refusal is told.
  await row(1104)
    .getByRole("button", { name: /^More actions/ })
    .click();
  assert.equal(
    await page.getByRole("menuitem", { name: "A draft has no store page" }).isDisabled(),
    true,
  );
  await page.keyboard.press("Escape");
  await menu(row(1104), "Delete");
  const confirm = page.getByRole("dialog", { name: 'Delete "Back to school"?' });
  refuse = "delete_store_collection";
  await button(confirm, "Delete collection").click();
  await page
    .getByText(/Deleting collection failed/)
    .first()
    .waitFor();
  refuse = "";
  await button(confirm, "Delete collection").click();
  await said("Collection deleted.");
  await row(1104).waitFor({ state: "detached" });

  // ----- create
  await button(main, "New collection").click();
  const create = page.getByRole("dialog", { name: "Create collection" });
  await button(create, "Create collection").click();
  await create.getByText("Enter a title with at least two characters.").waitFor();
  await page.waitForFunction(() => document.activeElement?.name === "title");
  await field("title").fill("Fast charging");
  assert.equal(await field("handle").inputValue(), "fast-charging-2", "a free address");
  await field("handle").fill("fast-charging");
  await button(create, "Create collection").click();
  await create.getByText(/^Another collection already uses this handle/).waitFor();
  await field("handle").fill("car-chargers");
  await create.getByRole("switch", { name: "Featured" }).click();
  await create.getByText("Search engine listing").click();
  await field("seoTitle").fill("Car chargers");
  // Leaving with text asks, and a press outside does not throw it away.
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.keyboard.press("Escape");
  await page.mouse.click(10, 450);
  assert.equal(await field("handle").inputValue(), "car-chargers");
  refuse = "create_store_collection";
  await button(create, "Create collection").click();
  await create
    .getByRole("alert")
    .getByText(/the database said no/)
    .waitFor();
  refuse = "";
  await button(create, "Create collection").click();
  await page.locator("#collection-form").waitFor();
  const [made] = calls("create_store_collection");
  assert.deepEqual(
    [made.p_handle, made.p_is_active, made.p_is_featured, made.p_seo_title],
    ["car-chargers", true, true, "Car chargers"],
  );
  assert.ok(page.url().endsWith(made.p_id));

  // ----- the editor
  await page.goto(`${origin}/dashboard/collections/${FIRST}`);
  await page.locator("#collection-form").waitFor();
  const save = button(main, "Save").first();
  assert.equal(await save.isDisabled(), true, "nothing to save yet");
  const store = main.getByRole("link", { name: "Open in store" });
  assert.equal(await store.getAttribute("href"), "/collections/new-arrivals");
  await field("description").fill("Fresh from the box.");
  await field("handle").fill("fresh");
  await field("seoDescription").fill("Adapters, chargers and bags.");
  await page.getByRole("switch", { name: "Active" }).click();
  await page
    .locator(".sc-col-savebar")
    .getByText(/^Handle, Description, Active, SEO description$/)
    .waitFor();
  await said("The current address stops working after you save:");
  await page.locator(".sc-col-serp-result").getByText("Adapters, chargers and bags.").waitFor();
  assert.equal(await button(main, "Save").count(), 1, "one Save on a wide screen");
  await button(main, "Discard").click();
  assert.equal(await field("handle").inputValue(), "new-arrivals");
  await field("description").fill("Fresh from the box.");
  await page.getByRole("switch", { name: "Active" }).click();
  refuse = "update_store_collection";
  await save.click();
  await page
    .getByText(/the database said no/)
    .first()
    .waitFor();
  assert.equal(await field("description").inputValue(), "Fresh from the box.", "the text stays");
  refusal = "collection was changed by someone else";
  await save.click();
  await page.locator(".sc-col-notice").waitFor();
  await button(page.locator(".sc-col-notice"), "Keep my edits").click();
  refuse = "";
  refusal = "the database said no";
  await save.click();
  await said("Collection saved.");
  await page.getByText("Unsaved collection changes").waitFor({ state: "detached" });
  const stored = calls("update_store_collection").at(-1);
  assert.deepEqual(
    [stored.p_description, stored.p_is_active, stored.p_expected_version],
    ["Fresh from the box.", false, 1],
  );
  assert.equal(
    await main.getByRole("button", { name: /Open in store/ }).getAttribute("aria-disabled"),
    "true",
    "a draft has no store page",
  );
  await field("imageUrl").fill("https://example.test/missing.png");
  await page.locator('[data-image-state="failed"]').waitFor();
  await button(main, "Discard").click();

  // ----- products
  await page.getByRole("tab", { name: "Collection details" }).focus();
  await page.keyboard.press("ArrowRight");
  const item = (n) => page.locator(`[data-product="${id(n)}"]`);
  await item(301).waitFor();
  assert.equal(await page.getByRole("tab", { name: "Products 4" }).count(), 1);
  const shown = () =>
    page
      .locator("[data-product]")
      .evaluateAll((items) => items.map((entry) => Number(entry.dataset.product.slice(-3))));
  await item(303).locator('[data-action="up"]').focus();
  await page.keyboard.press("Enter");
  await said("is now number 2.");
  assert.deepEqual(await shown(), [301, 303, 302, 307]);
  assert.equal(calls("move_store_collection_product")[0].p_before_product_id, id(302));
  await button(main, "Undo").click();
  await said("Change undone.");
  // The list is read again after the message.
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll("[data-product]")]
        .map((entry) => entry.dataset.product.slice(-3))
        .join() === "301,302,303,307",
  );
  await menu(item(301), "Move to position…");
  const place = page.getByRole("dialog", { name: "Move to position" });
  await place.getByRole("spinbutton").fill("9");
  assert.equal(await button(place, "Move product").isDisabled(), true);
  await place.getByRole("spinbutton").fill("3");
  await button(place, "Move product").click();
  await said("is now number 3.");
  assert.deepEqual(await shown(), [302, 303, 301, 307]);
  refuse = "remove_store_collection_products";
  refusal = "dashboard administrator required";
  await item(307).locator('[data-action="remove"]').click();
  await page.waitForTimeout(300);
  assert.equal((await shown()).length, 4, "a refused removal brings the list back");
  refuse = "";
  refusal = "the database said no";
  await main.getByLabel("Select this page").check();
  await main.getByText("4 selected").waitFor();
  await button(main, "Clear selection").click();
  await item(307).getByRole("checkbox").check();
  await button(main, "Remove from collection").first().click();
  await item(307).waitFor({ state: "detached" });
  assert.deepEqual(calls("remove_store_collection_products").at(-1).p_product_ids, [id(307)]);

  // ----- the picker: ticks survive a search and a refused save
  await button(main, "Add products").click();
  const picker = page.getByRole("dialog", { name: "Add products" });
  await picker.getByText("8 products", { exact: true }).waitFor();
  assert.equal(await picker.getByText("In this collection", { exact: true }).count(), 3);
  await picker.getByLabel("Brand").selectOption({ label: "Anker" });
  await picker.getByText("2 products", { exact: true }).waitFor();
  await picker.getByRole("checkbox", { name: /^Anker Nano/ }).check();
  await picker.getByLabel("Brand").selectOption("");
  await picker.getByRole("searchbox").fill("buds3");
  await picker.getByText("1 product", { exact: true }).waitFor();
  await picker.getByRole("checkbox", { name: /Buds3/ }).check();
  refuse = "add_store_collection_products";
  await button(picker, "Add 2 products").click();
  await page
    .getByText(/the database said no/)
    .first()
    .waitFor();
  await picker.getByText("2 selected").waitFor();
  refuse = "";
  await button(picker, "Add 2 products").click();
  await picker.waitFor({ state: "detached" });
  await page.getByRole("tab", { name: "Products 5" }).waitFor();
  assert.deepEqual(calls("add_store_collection_products").at(-1).p_product_ids, [id(304), id(307)]);

  // ----- a wrong address
  await page.goto(`${origin}/dashboard/collections/${id(9999)}`);
  await said("Collection not found.");
  await button(page, "Back to collections").click();
  await row(1101).waitFor();
  assert.deepEqual(page.failures, []);
} finally {
  await browser.close();
}

// Phones: the steps are in the menu, Save is at the thumb, 44px to press, nothing sideways.
reset();
const phone = await open("", "ar", "dark", { width: 390, height: 844 });
try {
  const main = phone.page.locator("#dashboard-main");
  const check = async (name) => {
    for (const width of [320, 390, 768]) {
      await phone.page.setViewportSize({ width, height: 844 });
      const problems = await phone.page.evaluate(() => {
        const scope = document.querySelector("[role=dialog]") ?? document.querySelector(".sc-col");
        const small = [...scope.querySelectorAll("button, select, .sc-btn")]
          .filter((element) => element.checkVisibility({ visibilityProperty: true }))
          .filter((element) => {
            const { width, height } = element.getBoundingClientRect();
            return width > 1 && Math.min(width, height) < 43.5;
          })
          .map((element) => element.outerHTML.slice(0, 90));
        const over = document.documentElement.scrollWidth - innerWidth;
        return over > 0 ? [`sideways ${over}px`, ...small] : small;
      });
      assert.deepEqual(problems, [], `${name} at ${width}px`);
    }
    await phone.page.setViewportSize({ width: 390, height: 844 });
  };
  const second = phone.page.locator(`[data-collection="${id(1102)}"]`);
  await second.waitFor();
  await check("list");
  await second.getByRole("button", { name: /^إجراءات أخرى/ }).click();
  await phone.page.getByRole("menuitem", { name: "نقل لأعلى", exact: true }).click();
  await phone.page.waitForFunction(
    (first) => document.querySelector("[data-collection]")?.dataset.collection === first,
    id(1102),
  );
  await second.getByRole("link").first().click();
  await phone.page.locator("#collection-form").waitFor();
  await phone.page.locator('[data-field="description"] textarea').fill("وصف جديد");
  await check("editor");
  const save = main.getByRole("button", { name: "حفظ", exact: true });
  assert.equal(await save.count(), 1, "one Save on a phone");
  const box = await save.boundingBox();
  assert.ok(box.y > 600 && box.y + box.height < 780, "Save is above the phone's navigation");
  await save.click();
  await phone.page.locator(".sc-col-savebar").waitFor({ state: "detached" });
  assert.equal(calls("update_store_collection").at(-1).p_description, "وصف جديد");

  await phone.page.goto(`${origin}/dashboard/collections/${FIRST}#add-products`);
  const picker = phone.page.getByRole("dialog", { name: "إضافة منتجات" });
  await picker.locator(".sc-col-pick").first().waitFor();
  await check("picker");
  await phone.page.keyboard.press("Escape");
  await picker.waitFor({ state: "detached" });
  await check("products");
  const last = phone.page.locator(`[data-product="${id(307)}"]`);
  await last.getByRole("button", { name: /^إجراءات أخرى/ }).click();
  await phone.page.getByRole("menuitem", { name: "إزالة من المجموعة" }).click();
  await last.waitFor({ state: "detached" });
  assert.deepEqual(phone.page.failures, []);
} finally {
  await phone.browser.close();
}
console.log("collections: list, create, editor, products and picker pass");
