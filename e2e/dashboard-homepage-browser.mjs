// The home page builder and today's deals: order, switches, the inner screens of
// every kind of section, drafts, deleting, the live store beside the list, and
// what is sent (or kept) when the server refuses.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const saves = [];
const deletes = [];
const prices = [];
let refuse = "";
let sections = null;

const answer = (json, status = 200) => ({ status, json });
function fixtures(url, request) {
  const table = url.pathname.match(/\/rest\/v1\/(\w+)$/)?.[1];
  const method = request.method();
  if (table === "cms_sections") {
    sections ??= JSON.parse(
      dashboardSampleData(new URL(`${url.origin}/rest/v1/cms_sections`), {
        method: () => "GET",
        headers: () => ({}),
      }).body,
    );
    if (method === "GET") {
      const id = url.searchParams.get("id") ?? "";
      const rows = id.startsWith("eq.")
        ? sections.filter((row) => id === `eq.${row.id}`)
        : sections;
      const single = (request.headers().accept || "").includes("vnd.pgrst.object");
      return answer(single ? (rows[0] ?? null) : rows);
    }
    if (method === "POST") {
      const rows = request.postDataJSON();
      saves.push(rows);
      if (refuse === "save") return answer({ message: "save refused" }, 400);
      sections = rows.map((row) => ({ ...sections.find((old) => old.id === row.id), ...row }));
      return answer(sections, 201);
    }
    if (method === "DELETE") {
      const id = url.searchParams.get("id").slice(3);
      deletes.push(id);
      if (refuse === "delete") return answer({ message: "delete refused" }, 400);
      sections = sections.filter((row) => row.id !== id);
      return answer([]);
    }
  }
  if (table === "store_product_variants" && method === "PATCH") {
    prices.push(request.postDataJSON());
    // An empty answer is how the database says "somebody changed it first".
    return answer(refuse === "price" ? null : { id: "changed" });
  }
  return dashboardSampleData(url, request);
}

const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
context.setDefaultTimeout(10_000);
const errors = [];
const last = () => saves.at(-1);
const row = (rows, key) => rows.find((entry) => entry.section_key === key);
const settings = (rows, key) => row(rows, key).content.builder.settings;
try {
  await context.addInitScript(() => {
    localStorage.setItem("spacecall-language", sessionStorage.getItem("test-language") || "en");
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/dashboard/homepage`);
  const list = page.getByRole("region", { name: "Homepage sections" });
  const names = () => list.locator(".hp-row-name").allTextContents();
  const save = page.getByRole("button", { name: "Save changes", exact: true });
  const sent = async (press = () => save.click()) => {
    const before = saves.length;
    await press();
    while (saves.length === before) await page.waitForTimeout(50);
    return last();
  };
  const menu = async (name, item) => {
    await page.getByRole("button", { name: `Options for ${name}`, exact: true }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  await list.waitFor();
  assert.deepEqual(await names(), [
    "Main banners",
    "Service promises",
    "Categories",
    "Best sellers",
    "Today's deals",
    "Ad cards",
    "Brands",
    "Holiday gifts",
  ]);
  await page.getByText("3 banners · change every 5 seconds").waitFor();
  assert.ok(await save.isDisabled(), "nothing to save yet");

  // The store itself, beside the list, with the chosen part marked.
  const store = page.frameLocator("iframe[title='Store preview']");
  await store.locator('[data-testid="home-hero"]').waitFor({ state: "attached" });
  await list.getByRole("button", { name: /^Today's deals/ }).click();
  await store.locator('[data-testid="deals-section"]').waitFor({ state: "attached" });
  await page.waitForFunction(() =>
    document
      .querySelector("iframe[title='Store preview']")
      ?.contentDocument?.getElementById("sc-dashboard-mark")
      ?.textContent.includes("deals-section"),
  );
  await page.getByRole("button", { name: "Computer", exact: true }).click();
  await page.locator('.hp-device[data-device="computer"]').waitFor();

  // Switches: a refused save keeps everything that was changed.
  await page.getByRole("switch", { name: "Shown in the store: Brands" }).click();
  await page.getByRole("switch", { name: "Shown in the store: Today's deals" }).click();
  await page.getByText("Unsaved changes", { exact: true }).first().waitFor();
  refuse = "save";
  await sent();
  await page
    .getByText(/save refused/)
    .first()
    .waitFor();
  refuse = "";
  assert.ok(await save.isEnabled(), "still unsaved");
  let rows = await sent();
  assert.equal(row(rows, "brands").is_visible, false);
  assert.equal(row(rows, "brands").content.builder.enabled, false);
  assert.equal(row(rows, "hero").is_visible, true);
  assert.equal(settings(rows, "featured_products").dealsEnabled, false);
  assert.equal(settings(rows, "featured_products").dealsProductIds.length, 3, "deals are kept");
  assert.equal(row(rows, "promo_december").is_visible, false, "a draft stays a draft");
  await page.getByText("All changes saved", { exact: true }).first().waitFor();
  await page.getByRole("switch", { name: "Shown in the store: Brands" }).click();
  await page.getByRole("switch", { name: "Shown in the store: Today's deals" }).click();

  // Order: with the menu and by dragging. The promises stay under the banners.
  await menu("Brands", "Move up");
  assert.deepEqual((await names()).slice(2, 5), ["Categories", "Brands", "Best sellers"]);
  await list
    .locator("[data-section]", { hasText: "Holiday gifts" })
    .locator(".hp-row-icon")
    .dragTo(list.locator("[data-section]", { hasText: "Categories" }).locator(".hp-row-icon"));
  assert.deepEqual((await names()).slice(0, 4), [
    "Main banners",
    "Service promises",
    "Holiday gifts",
    "Categories",
  ]);
  rows = await sent();
  assert.deepEqual(
    [...rows].sort((a, b) => a.sort_order - b.sort_order).map((entry) => entry.section_key),
    ["hero", "trust", "promo_december", "categories", "brands", "featured_products"],
  );

  // Leaving with unsaved work asks first.
  await page.getByRole("switch", { name: "Shown in the store: Categories" }).click();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Edit Ad cards" }).click();
  assert.equal(new URL(page.url()).pathname, "/dashboard/homepage");
  await page.getByRole("switch", { name: "Shown in the store: Categories" }).click();
  await sent();

  // Inner screen of a products section: source, a real collection, own choice.
  await page.getByRole("button", { name: "Edit Best sellers" }).click();
  await page.getByRole("heading", { name: "Best sellers", level: 1 }).waitFor();
  assert.ok(new URL(page.url()).searchParams.get("edit"));
  // "Display order" counts the rows on screen, the promises under the banners too.
  const place = page.getByLabel("Display order");
  const stood = Number(await place.inputValue());
  assert.ok(stood > 3);
  await place.selectOption("3");
  assert.equal(await place.inputValue(), "3");
  await place.selectOption(String(stood));
  assert.equal(await place.inputValue(), String(stood));
  await page.getByLabel("Products source").selectOption("collection");
  await page.getByLabel("Collection", { exact: true }).selectOption({ label: "Fast charging" });
  await page.getByLabel("Number of products").fill("");
  await page.getByLabel("Number of products").fill("8");
  await page.getByLabel("Title", { exact: true }).fill("Charge faster");
  rows = await sent();
  assert.equal(settings(rows, "featured_products").source, "collection");
  assert.equal(settings(rows, "featured_products").sourceValue, "fast-charging");
  assert.equal(settings(rows, "featured_products").count, 8);
  assert.equal(row(rows, "featured_products").title_en, "Charge faster");
  await page.getByLabel("Products source").selectOption("manual");
  const search = page.getByRole("searchbox", { name: /Search product name/ });
  await search.fill("redmi");
  await page.getByRole("button", { name: /Redmi Note 14 Pro.*Add/ }).click();
  await search.fill("anker nano");
  await page.getByRole("button", { name: /Anker Nano.*Add/ }).click();
  await page.getByRole("button", { name: /^Move up: Anker Nano/ }).click();
  rows = await sent();
  const chosen = settings(rows, "featured_products").manualProductIds;
  assert.equal(chosen.length, 2);
  assert.equal(settings(rows, "featured_products").sourceValue, chosen.join(","));
  await page.getByRole("button", { name: /^Remove: Anker Nano/ }).click();
  await page.goBack();
  await list.waitFor();
  assert.ok(
    (await names()).includes("Chosen products"),
    "Back returns to the list and keeps what was changed",
  );
  assert.ok(await save.isEnabled());

  // Promises: typing in a line keeps the cursor in it.
  await page.getByRole("button", { name: "Edit Service promises" }).click();
  const promise = page.getByRole("textbox", { name: "Title 1", exact: true });
  await promise.click();
  await promise.press("End");
  await page.keyboard.type(" now");
  assert.equal(await promise.inputValue(), "Delivery all over Lebanon now");
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await page.getByRole("button", { name: "Remove 2", exact: true }).click();
  await page.getByRole("switch", { name: "Show on storefront" }).click();
  await page.getByRole("switch", { name: "Show on tablet" }).click();
  await page.getByLabel("Start date (optional)").fill("2097-02-01");
  await page.getByLabel("End date (optional)").fill("2097-01-01");
  await page.getByText(/The end is before the start/).waitFor();
  await page.getByLabel("End date (optional)").fill("2097-03-01");
  rows = await sent();
  const trust = row(rows, "trust").content.builder;
  assert.deepEqual(
    trust.settings.items.map((item) => item.title),
    ["Delivery all over Lebanon now", "New benefit"],
  );
  assert.deepEqual(
    [trust.enabled, trust.showOnStorefront, trust.showOnTablet, trust.startDate, trust.endDate],
    [true, true, false, "2097-02-01", "2097-03-01"],
  );
  await page.getByRole("button", { name: "Back to sections" }).click();
  await list.getByText("Scheduled", { exact: true }).waitFor();

  // Every kind can be added and opens its own fields.
  const kinds = [
    [
      "FAQ",
      async () => {
        await page.getByRole("button", { name: "Add FAQ", exact: true }).click();
        await page.getByRole("textbox", { name: "Question 1" }).fill("Do you deliver?");
        await page.getByRole("textbox", { name: "Answer 1" }).fill("Everywhere.");
      },
    ],
    ["Announcement", () => page.getByLabel("Icon name").fill("Truck")],
    ["Countdown", () => page.getByLabel("Target date and time").fill("2027-01-05T12:00")],
    ["Video", () => page.getByLabel("Safe video URL").fill("https://video.example.test/a")],
    [
      "Collection Grid",
      () => page.getByLabel("Collection", { exact: true }).selectOption({ label: "New arrivals" }),
    ],
    ["Image + Text", () => page.getByLabel("Image position").selectOption("left")],
  ];
  for (const [kind, fill] of kinds) {
    await page.getByRole("button", { name: "Add section", exact: true }).first().click();
    await page
      .getByRole("dialog", { name: "Add homepage section" })
      .getByRole("button", { name: new RegExp(`^${kind.replace("+", "\\+")}`) })
      .first()
      .click();
    await page.getByRole("heading", { name: kind, level: 1 }).waitFor();
    await fill();
    await page.getByRole("button", { name: "Back to sections" }).click();
    await list.waitFor();
  }
  await page.getByRole("button", { name: "Add section", exact: true }).first().click();
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 0);
  rows = await sent();
  const added = Object.fromEntries(rows.map((entry) => [entry.content.builder.type, entry]));
  assert.equal(added.faq.content.builder.settings.items[0].question, "Do you deliver?");
  assert.equal(added.announcement.content.builder.settings.icon, "Truck");
  assert.equal(added.countdown.content.builder.settings.targetDate, "2027-01-05T12:00");
  assert.equal(added.video.content.builder.settings.videoUrl, "https://video.example.test/a");
  assert.equal(added["collection-grid"].content.builder.settings.collection, "new-arrivals");
  assert.equal(added["image-text"].content.builder.settings.imagePosition, "left");
  assert.ok(kinds.length === 6 && !added.faq.is_visible, "new sections are drafts");

  // The drawing of what is typed follows the device rules.
  await page.getByRole("button", { name: "Preview", exact: true }).first().click();
  const drawing = page.getByRole("dialog", { name: "Draft Preview" });
  await drawing.getByText("Do you deliver?").waitFor();
  await drawing.getByRole("button", { name: "Tablet", exact: true }).click();
  await page.keyboard.press("Escape");
  await drawing.waitFor({ state: "detached" });

  // Copy, remove the copy (never saved), delete for good (asked, refused, done).
  await menu("FAQ", "Duplicate");
  await list.getByText("FAQ copy", { exact: true }).waitFor();
  await menu("FAQ copy", "Delete");
  await list.getByText("FAQ copy", { exact: true }).waitFor({ state: "detached" });
  assert.equal(deletes.length, 0);
  await sent();
  await menu("FAQ", "Delete");
  const confirm = page.getByRole("dialog", { name: /^Delete “FAQ”/ });
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(deletes.length, 0);
  await menu("FAQ", "Delete");
  refuse = "delete";
  await confirm.getByRole("button", { name: "Delete section", exact: true }).click();
  await page
    .getByText(/delete refused/)
    .first()
    .waitFor();
  assert.ok((await names()).includes("FAQ"), "a refused delete changes nothing");
  refuse = "";
  await confirm.getByRole("button", { name: "Delete section", exact: true }).click();
  await list.locator(".hp-row-name").filter({ hasText: /^FAQ$/ }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Options for Brands", exact: true }).click();
  assert.equal(await page.getByRole("menuitem", { name: "Delete", exact: true }).count(), 0);
  await page.keyboard.press("Escape");

  // One draft by its menu, then all of them after a question that names them.
  await menu("Announcement", "Mark as published");
  rows = await sent();
  assert.equal(rows.find((entry) => entry.section_type === "announcement").is_visible, true);
  await page.getByRole("button", { name: "Publish all", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish every draft?" });
  await publish.getByText(/Holiday gifts/).waitFor();
  const before = saves.length;
  await publish.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(saves.length, before);
  await page.getByRole("button", { name: "Publish all", exact: true }).click();
  rows = await sent(() => publish.getByRole("button", { name: "Publish all" }).click());
  assert.ok(rows.every((entry) => entry.content.builder.status === "published"));
  await publish.waitFor({ state: "detached" });
  assert.ok(await page.getByRole("button", { name: "Publish all", exact: true }).isDisabled());

  // Today's deals: from its row, then its own page.
  await page.getByRole("button", { name: "Edit Today's deals" }).click();
  await page.getByRole("heading", { name: "Today's deals", level: 1 }).waitFor();
  const readiness = page.getByTestId("deals-publish-readiness");
  await readiness.getByText("3/3 with catalog discount").waitFor();
  await page.getByRole("button", { name: "Automatic", exact: true }).click();
  await page.getByLabel("Maximum automatic offers").selectOption("4");
  await page.getByRole("button", { name: "Add items", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Choose products" });
  await picker.getByRole("checkbox", { name: "Discounted products only" }).check();
  await picker.getByText("4 matching products").waitFor();
  await picker.getByRole("button", { name: "Reset filters" }).click();
  await picker.getByRole("searchbox", { name: "Search catalog" }).fill("pro apple");
  await picker.getByRole("button", { name: /iPhone 16 Pro/ }).click();
  await picker.getByRole("button", { name: /iPhone 16 Pro.*Added/ }).waitFor();
  await picker.getByRole("button", { name: "Done", exact: true }).click();
  await readiness.getByText("3/4 with catalog discount · 1 need a discount").waitFor();
  await page.getByRole("button", { name: /^Move up: iPhone/ }).click();
  await page.getByRole("button", { name: /^Remove item: Redmi/ }).click();
  await page.getByLabel("Layout").selectOption("carousel");
  await page.getByRole("switch", { name: "Show countdown when scheduled" }).click();
  await page.getByLabel("Start date (UTC)").fill("2030-01-05");
  await page.getByText("End date must be on or after start date.").waitFor();
  assert.ok(await save.isDisabled(), "dates the wrong way round cannot be saved");
  await page.getByLabel("Start date (UTC)").fill("");
  rows = await sent();
  const deals = settings(rows, "featured_products");
  assert.equal(deals.dealsSource, "manual");
  assert.equal(deals.dealsProductIds.length, 3);
  assert.equal(deals.dealsCount, 4);
  assert.equal(deals.dealsLayout, "carousel");
  assert.equal(deals.dealsCountdown, false);

  // A discount changes the catalogue at once; a stale price is refused and said.
  await page.getByRole("button", { name: /^Set discount \(%\): iPhone/ }).click();
  const price = page.getByRole("dialog", { name: "Discount price" });
  await price.getByRole("button", { name: "10%", exact: true }).click();
  await price.getByText("$989.10").waitFor();
  refuse = "price";
  await price.getByRole("button", { name: "Apply discount" }).click();
  await price.getByText(/Price or inventory changed/).waitFor();
  assert.ok(await price.getByText("$989.10").isVisible(), "the typed discount stays");
  refuse = "";
  await price.getByRole("button", { name: "Apply discount" }).click();
  await price.waitFor({ state: "detached" });
  assert.deepEqual(prices.at(-1), { price: 989.1, compare_at_price: 1099 });

  // Phones, in Arabic: the save bar, the menu, and nothing wider than the screen.
  await page.evaluate(() => sessionStorage.setItem("test-language", "ar"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/dashboard/homepage`);
  const phone = page.getByRole("region", { name: "أقسام الصفحة الرئيسية" });
  await phone.waitFor();
  assert.ok(await page.locator(".dashboard-mobile-nav").isVisible());
  assert.ok(!(await page.locator(".hp-preview").isVisible()), "no small store on a phone");
  await page.getByRole("switch", { name: "ظاهر بالمتجر: العلامات التجارية" }).click();
  await page.getByText("في تعديلات ما انحفظت").locator("visible=true").waitFor();
  assert.ok(!(await page.locator(".dashboard-mobile-nav").isVisible()), "the save bar takes over");
  await page.getByRole("button", { name: "خيارات العلامات التجارية" }).click();
  await page.getByRole("menuitem", { name: "نقل لأعلى" }).click();
  rows = await sent(() =>
    page.locator(".hp-bar").getByRole("button", { name: "حفظ التعديلات" }).click(),
  );
  assert.equal(row(rows, "brands").is_visible, false);
  assert.ok(row(rows, "brands").sort_order < row(rows, "categories").sort_order);
  const fits = () =>
    page.evaluate(
      () => document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth,
    );
  assert.ok(await fits());
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await phone.locator('[data-section="deals"] .hp-row-main').click();
    await page.getByRole("heading", { name: "عروض اليوم", level: 1 }).waitFor();
    assert.ok(await fits(), `deals at ${width}`);
    await page.goBack();
    await phone.getByRole("button", { name: /^منتجات مختارة/ }).click();
    await page.getByRole("heading", { name: "منتجات مختارة", level: 1 }).waitFor();
    assert.ok(await fits(), `section at ${width}`);
    await page.goBack();
    await phone.waitFor();
    assert.ok(await fits(), `list at ${width}`);
  }

  // The deals entry of the menu opens the same screen on its own address.
  await page.goto(`${origin}/dashboard/deals`);
  await page.getByRole("heading", { name: "عروض اليوم", level: 1 }).waitFor();
  await page.getByRole("button", { name: "العودة للأقسام" }).click();
  await phone.waitFor();
  assert.equal(new URL(page.url()).pathname, "/dashboard/homepage");

  assert.deepEqual(errors, []);
  console.log("Homepage checks passed: order, switches, every editor, drafts, deals, phones.");
} finally {
  await browser.close();
}
