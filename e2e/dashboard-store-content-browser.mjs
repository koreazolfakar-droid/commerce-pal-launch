// The store content pages: hero banners, section banners, ad cards, links,
// media library and SEO. Every kind of save once, each with a refused answer
// too, the questions before work is lost, and the pages on an Arabic phone.
import assert from "node:assert/strict";
import sharp from "sharp";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const only = process.env.STORE_CONTENT_ONLY?.split(",");
const picture = await sharp({
  create: { width: 1600, height: 900, channels: 3, background: "#2457a8" },
})
  .composite([
    {
      input: await sharp({
        create: { width: 300, height: 600, channels: 3, background: "#f4c542" },
      })
        .png()
        .toBuffer(),
    },
  ])
  .png()
  .toBuffer();

const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");

const get = { method: () => "GET", headers: () => ({}) };
const sample = (name) =>
  JSON.parse(dashboardSampleData(new URL(`http://sample/rest/v1/${name}`), get).body);
const TABLES = [
  "cms_hero_slides",
  "cms_section_banners",
  "cms_ad_cards",
  "cms_navigation_items",
  "cms_media_assets",
  "cms_seo_pages",
];

/** What the server holds and what it was asked, for one page at a time. */
let tables, calls, refuse, refused, hold, usage, stored;
function reset() {
  tables = Object.fromEntries(TABLES.map((name) => [name, sample(name)]));
  for (const asset of tables.cms_media_assets) asset.object_path = `library/${asset.file_name}`;
  calls = [];
  refuse = "";
  refused = 0;
  hold = undefined;
  usage = [];
  stored = [];
}
/** Ends a refusal once it was met, so a slow request cannot slip past it. */
async function allow() {
  for (let tries = 0; !refused && tries < 200; tries += 1)
    await new Promise((done) => setTimeout(done, 50));
  assert.ok(refused, `${refuse} was never asked`);
  refuse = "";
  refused = 0;
}
const named = (name) => calls.filter((call) => call.name === name);
const fields = (args) =>
  Object.fromEntries(Object.entries(args).map(([key, value]) => [key.replace(/^p_/, ""), value]));
const saveIn = (table, id, values) => {
  const row = tables[table].find((entry) => entry.id === id);
  if (row) return Object.assign(row, values);
  const added = {
    id: `00000000-0000-4000-9000-${String(calls.length).padStart(12, "0")}`,
    sort_order: tables[table].length,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...values,
  };
  tables[table].push(added);
  return added;
};
const answers = {
  create_cms_hero_slide_v3: (args) => saveIn("cms_hero_slides", null, fields(args)),
  update_cms_hero_slide_v3: ({ p_slide_id, ...args }) =>
    saveIn("cms_hero_slides", p_slide_id, fields(args)),
  delete_cms_hero_slide: ({ p_slide_id }) => {
    tables.cms_hero_slides = tables.cms_hero_slides.filter((row) => row.id !== p_slide_id);
    return null;
  },
  reorder_cms_hero_slides: ({ p_items }) => {
    const order = new Map(p_items.map((item) => [item.id, item.sort_order]));
    for (const row of tables.cms_hero_slides) row.sort_order = order.get(row.id);
    tables.cms_hero_slides.sort((a, b) => a.sort_order - b.sort_order);
    return null;
  },
  save_cms_section_banner: ({ p_banner_id, ...args }) =>
    saveIn("cms_section_banners", p_banner_id, fields(args)),
  set_cms_section_banner_enabled: (args) =>
    saveIn("cms_section_banners", args.p_banner_id, { is_enabled: args.p_is_enabled }),
  reorder_cms_section_banners: () => null,
  save_cms_ad_card: ({ p_card_id, ...args }) => saveIn("cms_ad_cards", p_card_id, fields(args)),
  set_cms_ad_card_enabled: (args) =>
    saveIn("cms_ad_cards", args.p_card_id, { is_enabled: args.p_is_enabled }),
  reorder_cms_ad_cards: () => null,
  register_cms_media_asset: (args) =>
    saveIn("cms_media_assets", null, { bucket_id: "cms-media", ...fields(args) }),
  get_dashboard_media_usage: () => usage,
};

const json = (body, count) => ({
  json: body,
  headers: { "content-range": `0-${Math.max(0, count ?? 0)}/${count ?? 0}` },
});
const refusing = (name) => {
  if (refuse !== name) return false;
  refused += 1;
  return true;
};
function fixtures(url, request) {
  const method = request.method();
  const storage = url.pathname.match(/\/storage\/v1\/object\/(.*)$/)?.[1];
  if (storage !== undefined) {
    if (method === "GET") return { contentType: "image/png", body: picture };
    const name = storage.startsWith("list/") ? "storage list" : `storage ${method}`;
    calls.push({ name, path: storage });
    if (refusing(name)) return { status: 500, json: { message: "storage is resting" } };
    if (name === "storage list") {
      const { prefix, offset } = request.postDataJSON();
      return { json: offset ? [] : stored.filter((entry) => entry.folder === prefix) };
    }
    return { json: method === "DELETE" ? [] : { Id: "object", Key: storage } };
  }
  const match = url.pathname.match(/\/rest\/v1\/(rpc\/)?(\w+)$/);
  if (!match) return dashboardSampleData(url, request);
  const [, rpc, name] = match;
  if (rpc && answers[name]) {
    const args = request.postDataJSON();
    calls.push({ name, args });
    if (refusing(name)) return { status: 400, json: { message: "the server said no" } };
    return { json: answers[name](args) };
  }
  if (!tables[name]) return dashboardSampleData(url, request);
  if (method === "GET") {
    if (refusing(`load ${name}`)) return { status: 500, json: { message: "database is resting" } };
    return json(tables[name], tables[name].length);
  }
  const key = ["id", "page_slug"].find((entry) => url.searchParams.has(entry));
  const id = key && url.searchParams.get(key).replace(/^eq\./, "");
  calls.push({
    name: `${method} ${name}`,
    id,
    args: method === "DELETE" ? null : request.postDataJSON(),
  });
  if (refusing(`${method} ${name}`))
    return { status: 400, json: { message: "the server said no" } };
  if (method === "DELETE") {
    tables[name] = tables[name].filter((row) => row[key] !== id);
    return { json: [] };
  }
  const values = request.postDataJSON();
  const known = tables[name].find((row) =>
    key ? row[key] === id : name === "cms_seo_pages" && row.page_slug === values.page_slug,
  );
  return { json: known ? Object.assign(known, values) : saveIn(name, null, values) };
}

const { browser, context } = await createDashboardBrowser({
  role: "admin",
  fixtures: (url, request) => fixtures(url, request),
});
const errors = [];
async function open(path, { lang = "en", width = 1440, height = 900 } = {}) {
  reset();
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(`${path}: ${error.message}`));
  await page.addInitScript((code) => localStorage.setItem("spacecall-language", code), lang);
  await page.setViewportSize({ width, height });
  await page.route("**/rest/v1/rpc/**", async (route) => {
    if (hold && route.request().url().includes(hold.name)) await hold.until;
    return route.fallback();
  });
  page.go = () => page.goto(`${origin}/dashboard/${path}`, { waitUntil: "domcontentloaded" });
  page.toast = async (text) => {
    await page.locator("[data-sonner-toast]").getByText(text).first().waitFor();
    // Under the pointer a message stays, and could cover the next button.
    await page.mouse.move(2, 2);
  };
  page.menu = async (name, item) => {
    await page.getByRole("button", { name, exact: true }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  page.answer = async (button) => {
    const question = page.locator('[role="alertdialog"], [role="dialog"]').last();
    await question.getByRole("button", { name: button, exact: true }).click();
    await question.waitFor({ state: "detached" });
  };
  await page.go();
  return page;
}
/** The browser's own question before leaving unsaved work. */
const reply = (page, yes) => page.once("dialog", (box) => (yes ? box.accept() : box.dismiss()));
const file = { name: "scene.png", mimeType: "image/png", buffer: picture };

const parts = {
  async hero() {
    const page = await open("homepage/hero");
    const slides = page.locator("[data-hero-slide]");
    await slides.first().waitFor();
    assert.equal(await slides.count(), 3);
    const title = page.locator(".st-sections").getByLabel("Title", { exact: true });
    const save = page
      .locator(".dashboard-page-header")
      .getByRole("button", { name: "Save changes" });
    assert.equal(await title.inputValue(), "Galaxy S25 Ultra");
    assert.ok(await save.isDisabled(), "nothing to save yet");

    // The switch in the list: on and off at once, and the open form stays clean.
    await slides.first().getByRole("switch").click();
    await page.toast("Hero slide saved.");
    assert.equal(named("update_cms_hero_slide_v3").at(-1).args.p_is_published, false);
    assert.equal(named("update_cms_hero_slide_v3").at(-1).args.p_title_en, "Galaxy S25 Ultra");
    await slides.first().getByText("Draft", { exact: true }).waitFor();
    assert.ok(await save.isDisabled(), "a switched slide is not an unsaved change");
    await slides.first().getByRole("switch").click();
    await slides.first().getByText("Live", { exact: true }).waitFor();

    // Typing: shown live, asked about before another slide opens, kept after a refused save.
    await title.fill("A new phone");
    await page.locator(".st-hero-preview").getByText("A new phone").first().waitFor();
    await page.getByText("Unsaved Hero changes").first().waitFor();
    reply(page, false);
    await slides.nth(1).locator(".st-open").click();
    assert.equal(await title.inputValue(), "A new phone");
    await page.getByRole("button", { name: "Slide actions" }).click();
    for (const item of ["Move slide up", "Move slide down", "Duplicate"])
      assert.ok(await page.getByRole("menuitem", { name: item }).isDisabled(), `${item} waits`);
    await page.keyboard.press("Escape");
    refuse = "update_cms_hero_slide_v3";
    await save.click();
    await page.toast(/the server said no/);
    assert.equal(await title.inputValue(), "A new phone");
    await allow();
    await save.click();
    await slides.first().getByText("A new phone").waitFor();
    assert.ok(await save.isDisabled());

    // Arabic words, the link, the schedule and the look, all in one save.
    await page.locator(".st-sections").getByRole("button", { name: "العربية" }).first().click();
    await title.fill("موبايل جديد");
    await page.locator("summary", { hasText: "Link & CTA" }).click();
    const links = page.locator("details", { hasText: "Link & CTA" });
    await links.locator("select").first().selectOption("url");
    await links.getByPlaceholder("/shop or https://...").first().fill("javascript:alert(1)");
    await save.click();
    await page.toast(/Primary custom URL must be/);
    await links.getByPlaceholder("/shop or https://...").first().fill("/brands");
    await page.locator("summary", { hasText: "Publishing & schedule" }).click();
    await page.getByLabel("Starts at").fill("2030-02-02T10:00");
    await page.getByLabel("Ends at").fill("2030-02-01T10:00");
    await save.click();
    await page.toast(/after/);
    await page.getByLabel("Ends at").fill("2030-02-03T10:00");
    await page.locator("summary", { hasText: "Advanced appearance" }).click();
    await page
      .locator("details", { hasText: "Advanced appearance" })
      .locator("select")
      .first()
      .selectOption("center");
    const before = named("update_cms_hero_slide_v3").length;
    await save.click();
    await page.toast("Hero slide saved.");
    await page.waitForFunction(() =>
      document.querySelector("[data-hero-slide]")?.textContent.includes("Scheduled"),
    );
    const sent = named("update_cms_hero_slide_v3");
    assert.equal(sent.length, before + 1, "nothing was sent while a check failed");
    assert.equal(sent.at(-1).args.p_title_ar, "موبايل جديد");
    assert.equal(sent.at(-1).args.p_target_value, "/brands");
    assert.equal(sent.at(-1).args.p_content_alignment, "center");

    // Order, copy, delete.
    await page.menu("Slide actions", "Move slide down");
    await page.toast("Hero order saved.");
    assert.match(named("reorder_cms_hero_slides")[0].args.p_items[1].id, /2100$/);
    await page.locator("[data-hero-slide] [draggable=true]").nth(2).dragTo(slides.first());
    await page.waitForFunction(() =>
      document.querySelector("[data-hero-slide]")?.textContent.includes("Fast charging"),
    );
    // The list moves first, the save follows; the menu is back when it is done.
    await page.waitForFunction(
      () => !document.querySelector(".st-hero [aria-haspopup=menu]").disabled,
    );
    assert.equal(named("reorder_cms_hero_slides").length, 2);
    await page.menu("Slide actions", "Duplicate");
    await page.toast("Hero duplicated as draft.");
    assert.equal(named("create_cms_hero_slide_v3")[0].args.p_is_published, false);
    assert.equal(await slides.count(), 4);
    refuse = "delete_cms_hero_slide";
    await page.menu("Slide actions", "Delete");
    await page.answer("Delete");
    await page.toast(/the server said no/);
    assert.equal(await slides.count(), 4);
    await allow();
    await page.menu("Slide actions", "Delete");
    await page.answer("Cancel");
    assert.equal(named("delete_cms_hero_slide").length, 1);
    await page.menu("Slide actions", "Delete");
    await page.answer("Delete");
    await page.toast("Hero slide deleted.");
    await page.waitForFunction(() => document.querySelectorAll("[data-hero-slide]").length === 3);
    await page.waitForFunction(() => !document.querySelector(".st-new").disabled);

    // A picture: cropped, waiting, uploaded, and part of a new slide.
    await page.getByRole("button", { name: "New slide" }).click();
    await page.locator(".st-hero-title").getByText("New slide").waitFor();
    await page.locator("summary", { hasText: "Media" }).first().click();
    await page.locator('[data-hero-media="desktop"] input[type=file]').setInputFiles(file);
    await page
      .getByRole("button", { name: "Save adjustment" })
      .or(page.getByRole("button", { name: "Use this crop" }))
      .first()
      .click();
    await page.getByText("Hero image ready to upload").first().waitFor();
    assert.ok(await page.getByRole("button", { name: "Create slide" }).first().isDisabled());
    refuse = "storage POST";
    await page.getByRole("button", { name: "Confirm upload" }).click();
    await page.toast(/storage is resting/);
    await allow();
    await page.getByRole("button", { name: "Confirm upload" }).click();
    await page.getByText("Hero image ready to upload").first().waitFor({ state: "detached" });
    const media = page.locator("summary", { hasText: "Media" }).first();
    if (!(await media.evaluate((node) => node.parentElement.open))) await media.click();
    await page.getByText("Real WebP optimization complete").waitFor();
    await page
      .locator('[data-hero-media="desktop"]')
      .getByLabel(/^Alt text/)
      .fill("Blue phone");
    await page.getByRole("button", { name: "Create slide" }).first().click();
    await page.toast("Hero slide created.");
    const made = named("create_cms_hero_slide_v3").at(-1).args;
    assert.match(made.p_image_url, /\/cms-media\/.+\.webp$/);
    assert.equal(made.p_is_published, true, "the first picture turns the slide on");

    // A picture out of the library, then thrown away with a refresh.
    await page.locator(".st-hero-preview").getByRole("button", { name: "Library" }).click();
    const library = page.getByRole("dialog");
    await library.getByText("violet-phone.webp").click();
    await library.waitFor({ state: "detached" });
    await page.getByText("Unsaved Hero changes").first().waitFor();
    reply(page, false);
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.getByText("Unsaved Hero changes").first().waitFor();
    reply(page, true);
    await page.getByRole("button", { name: "Refresh" }).click();
    await page
      .locator(".st-hero .sc-pill", { hasText: "Unsaved Hero changes" })
      .waitFor({ state: "detached" });

    refuse = "load cms_hero_slides";
    await page.go();
    await page
      .getByRole("alert")
      .getByText(/database is resting/)
      .waitFor();
    await allow();
    await page.getByRole("button", { name: "Try again" }).click();
    await slides.first().waitFor();
    await page.close();
  },

  async scene() {
    const page = await open("homepage/hero");
    const save = page
      .locator(".dashboard-page-header")
      .getByRole("button", { name: "Save changes" });
    const editor = page.locator(".st-hero-preview");
    await editor.getByText("Galaxy S25 Ultra").first().waitFor();
    const config = async () => {
      await save.click();
      await page.waitForFunction(() => !document.querySelector(".st-new").disabled);
      return named("update_cms_hero_slide_v3").at(-1).args.p_visual_config;
    };

    // The words are dragged in the preview, then taken back and forth.
    const words = editor
      .locator(".hero-scene-editor-root [role=group], .st-scene [role=group]")
      .first();
    const box = await words.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 - 15, { steps: 6 });
    await page.mouse.up();
    await editor.locator("summary").click();
    const across = editor.getByRole("slider").first();
    const dragged = await across.inputValue();
    await editor.getByRole("button", { name: "Undo" }).click();
    assert.notEqual(await across.inputValue(), dragged);
    await editor.getByRole("button", { name: "Redo" }).click();
    assert.equal(await across.inputValue(), dragged);
    await editor.getByLabel("Button placement").selectOption("free");
    await editor.getByLabel("Element").selectOption("buttons");
    await editor.getByLabel("Button label", { exact: true }).fill("Buy it");
    await across.fill("70");
    const placed = await config();
    assert.equal(placed.buttonPlacement, "free");
    assert.equal(placed.desktopLayout.buttons.x, 70);
    assert.equal(placed.desktopLayout.content.x, Number(dragged));
    await editor.getByRole("button", { name: "Reset positions" }).click();

    // The point of the picture that stays in view: keys, pointer, sliders, reset.
    await editor.getByRole("button", { name: "Image", exact: true }).click();
    const point = editor.getByRole("group", { name: "Move the hero image focal point" });
    await point.focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("ArrowDown");
    await editor.getByLabel("Vertical focus").fill("30");
    assert.deepEqual((await config()).focalPoint, { x: 55, y: 30 });
    const area = await point.boundingBox();
    await page.mouse.click(area.x + area.width * 0.25, area.y + area.height * 0.5);
    assert.ok(Math.abs(Number(await editor.getByLabel("Horizontal focus").inputValue()) - 25) < 3);
    await editor.getByRole("button", { name: "Reset image focus" }).click();
    assert.equal(await editor.getByLabel("Horizontal focus").inputValue(), "50");

    // The phone has its own picture and its own point.
    await editor.getByRole("button", { name: "Mobile", exact: true }).click();
    await editor.getByLabel("Horizontal focus").fill("10");
    assert.equal((await config()).mobileFocalPoint.x, 10);
    await page.locator("summary", { hasText: "Media" }).first().click();
    const mobile = page.locator('[data-hero-media="mobile"]');
    await mobile.getByRole("button", { name: "Adjust" }).click();
    const crop = page.getByRole("dialog");
    await crop
      .getByRole("button", { name: /^(Cancel|Close)/ })
      .first()
      .click();
    await crop.waitFor({ state: "detached" });
    // Moving pictures skip the crop and go up as they are, straight into the clean slide.
    await mobile
      .locator("input[type=file]")
      .setInputFiles({ name: "move.gif", mimeType: "image/gif", buffer: gif });
    await mobile.getByText("Original format preserved").waitFor();
    await page.waitForFunction(() => !document.querySelector(".st-new").disabled);
    assert.match(named("register_cms_media_asset")[0].args.p_object_path, /\.gif$/);
    assert.match(named("update_cms_hero_slide_v3").at(-1).args.p_mobile_image_url, /\.gif$/);
    await mobile.getByRole("button", { name: "Remove" }).click();
    await config();
    assert.equal(named("update_cms_hero_slide_v3").at(-1).args.p_mobile_image_url ?? "", "");

    const opened = page.waitForEvent("popup");
    await page.getByRole("button", { name: "View storefront" }).click();
    const store = await opened;
    await store.waitForURL(`${origin}/`, { waitUntil: "commit" });
    await store.close();
    await page.close();
  },

  async sections() {
    const page = await open("homepage/section-banners");
    await page.locator("[data-section-banners-ready]").waitFor();
    const row = (name) => page.locator("[data-section-banner]", { hasText: name });
    const names = () => page.locator("[data-section-name]").allTextContents();
    assert.equal((await names()).length, 4);
    await page.getByRole("button", { name: "Brands 2" }).click();
    assert.equal((await names()).length, 2);
    await page.getByRole("button", { name: "All 4" }).click();

    // The switch, with its form closed until the answer is there.
    let finish;
    hold = {
      name: "set_cms_section_banner_enabled",
      until: new Promise((done) => (finish = done)),
    };
    await row("Samsung").getByRole("switch").click();
    assert.ok(await row("Samsung").getByRole("button", { name: /^Edit/ }).isDisabled());
    finish();
    await row("Samsung").getByText("Off", { exact: true }).waitFor();
    hold = undefined;
    refuse = "set_cms_section_banner_enabled";
    await row("Samsung").getByRole("switch").click();
    await page.toast(/the server said no/);
    await row("Samsung").getByText("Off", { exact: true }).waitFor();
    await allow();
    assert.ok(await row("Anker").getByRole("switch").isDisabled(), "no picture, no switch");

    // The order, with the keyboard and by dragging; a refused one comes back.
    const first = (await names())[0];
    const down = row(first).getByRole("button", { name: /^Move .* down$/ });
    await down.focus();
    await page.keyboard.press("Enter");
    await page.getByText(`${first} moved to position 2 of 4`).waitFor();
    assert.ok(await down.evaluate((node) => node === document.activeElement));
    await row(first)
      .locator("[draggable=true]")
      .dragTo(page.locator("[data-section-banner]").first());
    await page.getByText(`${first} moved to position 1 of 4`).waitFor();
    assert.equal(named("reorder_cms_section_banners").length, 2);
    refuse = "reorder_cms_section_banners";
    await down.click();
    await page.toast(/the server said no/);
    await allow();
    await page.waitForFunction(
      (name) => document.querySelector("[data-section-name]")?.textContent === name,
      first,
    );

    // A new banner: checked, uploaded, and sent again after a refused save without a second upload.
    await page.getByRole("button", { name: "New banner" }).click();
    const dialog = page.getByRole("dialog", { name: "New banner" });
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByRole("alert").getByText("Choose a section").waitFor();
    await dialog.getByLabel("Home section").selectOption("brand:apple");
    await dialog.getByRole("switch", { name: "Visible on the store" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByText("Add a mobile image before turning the banner on.").waitFor();
    await dialog.getByLabel("Mobile image", { exact: true }).setInputFiles(file);
    await page.getByRole("button", { name: "Use this crop" }).click();
    await dialog.locator('[data-banner-preview="mobile"] img').waitFor();
    await dialog.locator("summary", { hasText: "Focus of the mobile image" }).click();
    await dialog.getByRole("slider").first().fill("20");
    refuse = "save_cms_section_banner";
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog
      .getByRole("alert")
      .getByText(/the server said no/)
      .waitFor();
    await allow();
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(named("storage POST").length, 1, "one upload for two tries");
    const saved = named("save_cms_section_banner").at(-1).args;
    assert.equal(saved.p_section_slug, "apple");
    assert.equal(saved.p_image_focal_x, 20);
    assert.match(saved.p_image_url, /section-banners\/.+\.webp$/);
    await row("Apple").waitFor();

    // Leaving with changes asks first.
    await row("Samsung").getByRole("button", { name: /^Edit/ }).click();
    const edit = page.getByRole("dialog", { name: "Edit banner" });
    await edit.getByRole("button", { name: "Remove the desktop image" }).click();
    await edit.getByText("Unsaved changes").waitFor();
    reply(page, false);
    await edit.getByRole("button", { name: "Cancel" }).click();
    assert.ok(await edit.isVisible());
    reply(page, true);
    await edit.getByRole("button", { name: "Cancel" }).click();
    await edit.waitFor({ state: "detached" });

    refuse = "load cms_section_banners";
    await page.go();
    await page
      .getByRole("alert")
      .getByText(/database is resting/)
      .waitFor();
    await allow();
    await page.getByRole("button", { name: "Try again" }).click();
    await row("Samsung").waitFor();
    await page.close();
  },

  async cards() {
    const page = await open("homepage/ad-cards");
    await page.locator("[data-ad-cards-ready]").waitFor();
    const row = (name) => page.locator("[data-ad-card-row]", { hasText: name });
    await row("New from Samsung").getByText("Live", { exact: true }).waitFor();
    assert.ok(await row("Apple").getByRole("switch").isDisabled());
    await row("New from Samsung").getByRole("switch").click();
    await row("New from Samsung").getByText("Off", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Move New from Samsung down" }).click();
    await page.getByText("Samsung moved to position 2 of 4").waitFor();
    await row("New from Samsung").locator("[draggable=true]").dragTo(row("Charge faster"));
    await page.getByText("Samsung moved to position 1 of 4").waitFor();
    assert.equal(named("reorder_cms_ad_cards").length, 2);

    await page.getByRole("button", { name: "New card" }).click();
    const dialog = page.getByRole("dialog", { name: "New card" });
    const save = dialog.getByRole("button", { name: "Save" });
    await dialog.getByRole("switch", { name: "Visible on the store" }).click();
    await save.click();
    await dialog.getByRole("alert").getByText("Choose a brand or collection").waitFor();
    await dialog.getByLabel("Opens this brand or collection").selectOption("brand:anker");
    await save.click();
    await dialog
      .getByRole("alert")
      .getByText("Write the phrase before turning the card on.")
      .waitFor();
    await dialog.getByLabel("Phrase in English").fill("Shop Anker");
    await save.click();
    await dialog
      .getByRole("alert")
      .getByText("Add a picture before turning the card on.")
      .waitFor();
    await dialog.getByLabel("Card picture", { exact: true }).setInputFiles(file);
    await page.getByRole("button", { name: "Use this crop" }).click();
    await dialog.getByText("Card picture compression preview").waitFor();
    await dialog.locator("[data-ad-card-preview]").getByText("Shop Anker").waitFor();
    await dialog.getByLabel("Place on the home page").selectOption("after_hero");
    const product = dialog.getByLabel("Product 1");
    const chosen = await product.locator("option").nth(1).getAttribute("value");
    await product.selectOption(chosen);
    assert.equal(
      await dialog.getByLabel("Product 2").locator(`option[value="${chosen}"]`).count(),
      0,
    );
    refuse = "save_cms_ad_card";
    await save.click();
    await dialog
      .getByRole("alert")
      .getByText(/the server said no/)
      .waitFor();
    await allow();
    await save.click();
    await dialog.waitFor({ state: "detached" });
    const saved = named("save_cms_ad_card").at(-1).args;
    assert.deepEqual(
      [
        saved.p_link_slug,
        saved.p_title_en,
        saved.p_placement,
        saved.p_product_ids,
        saved.p_is_enabled,
      ],
      ["anker", "Shop Anker", "after_hero", [chosen], true],
    );
    assert.equal(named("storage POST").length, 1);
    await page.close();
  },

  async links() {
    const page = await open("navigation");
    const rows = page.locator("[data-nav-item]");
    await rows.first().waitFor();
    assert.equal(await rows.count(), 8);
    await page.getByRole("button", { name: "Footer 2" }).click();
    assert.equal(await rows.count(), 2);
    assert.equal(new URL(page.url()).searchParams.get("area"), "footer");
    await page.getByRole("button", { name: "Clear area filter" }).click();
    await page.getByRole("searchbox", { name: "Search navigation..." }).fill("cart");
    await page.waitForFunction(() => document.querySelectorAll("[data-nav-item]").length === 1);
    await page.getByRole("button", { name: "Clear search" }).click();
    await page.getByRole("searchbox", { name: "Search navigation..." }).fill("nothing like this");
    await page.getByText("No navigation items match this filter.").waitFor();
    await page.getByRole("button", { name: "Show all links" }).click();

    const cart = page.locator("[data-nav-item]", { hasText: "Cart" });
    await cart.getByRole("switch").click();
    await cart.getByText("Hidden").waitFor();
    assert.equal(named("PATCH cms_navigation_items")[0].args.is_visible, false);

    await page.getByRole("button", { name: "Edit navigation item: Cart" }).click();
    const edit = page.getByRole("dialog", { name: "Edit navigation item" });
    await edit.getByLabel("URL / path").fill("javascript:alert(1)");
    await edit.getByRole("button", { name: "Save" }).click();
    await page.toast(/Navigation URL must be/);
    await edit.getByLabel("URL / path").fill("/my-cart");
    reply(page, false);
    await edit.getByRole("button", { name: "Cancel" }).click();
    assert.ok(await edit.isVisible());
    refuse = "PATCH cms_navigation_items";
    await edit.getByRole("button", { name: "Save" }).click();
    await page.toast(/the server said no/);
    await allow();
    await edit.getByRole("button", { name: "Save" }).click();
    await edit.waitFor({ state: "detached" });
    await cart.getByText("/my-cart").waitFor();

    await page.getByRole("button", { name: "Add item" }).click();
    const add = page.getByRole("dialog", { name: "Add navigation item" });
    await add.getByLabel("Primary label").fill("Offers");
    await add.getByLabel("Area").selectOption("header");
    await add.getByLabel("Icon type").selectOption("none");
    await add.getByRole("button", { name: "Save" }).click();
    await add.waitFor({ state: "detached" });
    assert.deepEqual(
      [named("POST cms_navigation_items")[0].args].flat().map((row) => [row.area, row.icon_type]),
      [["header", "none"]],
    );
    await page.menu("Actions: Offers", "Delete");
    await page.answer("Cancel");
    assert.equal(named("DELETE cms_navigation_items").length, 0);
    await page.menu("Actions: Offers", "Delete");
    await page.answer("Delete");
    await page.toast("Navigation item deleted.");
    assert.equal(await rows.count(), 8);
    await page.close();
  },

  async media() {
    const page = await open("media");
    const assets = page.locator("[data-media-asset]");
    await assets.first().waitFor();
    await page.getByText("4 images, 2 without alt text").waitFor();
    await page.getByRole("searchbox").fill("violet");
    await page.waitForFunction(() => document.querySelectorAll("[data-media-asset]").length === 1);
    await page.getByRole("button", { name: "Clear search" }).click();

    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    await page.getByRole("button", { name: "Copy URL: violet-phone.webp" }).click();
    await page.toast("Media URL copied.");
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /violet-phone\.webp/);

    // Alt text: saved only when it changed, and kept when the save is refused.
    await page.getByRole("button", { name: "Edit alt text: violet-phone.webp" }).click();
    const alt = page.getByRole("dialog", { name: "Image accessibility" });
    assert.ok(await alt.getByRole("button", { name: "Save alt text" }).isDisabled());
    await alt.getByLabel("Alt text").fill("A violet phone");
    reply(page, false);
    await alt.getByRole("button", { name: "Cancel" }).click();
    refuse = "PATCH cms_media_assets";
    await alt.getByRole("button", { name: "Save alt text" }).click();
    await page.toast(/the server said no/);
    await allow();
    await alt.getByRole("button", { name: "Save alt text" }).click();
    await alt.waitFor({ state: "detached" });
    await page.getByText("4 images, 1 without alt text").waitFor();

    // Upload: crop, compression, then the button; a refused upload keeps the file.
    await page.locator(".dashboard-page-header input[type=file]").setInputFiles(file);
    await page.getByRole("button", { name: "Save adjustment" }).click();
    const confirm = page.getByRole("button", { name: "Confirm & upload" });
    await confirm.waitFor();
    refuse = "storage POST";
    await confirm.click();
    await page.toast(/storage is resting/);
    await allow();
    await confirm.click();
    await page.toast("Image uploaded and optimized to WebP.");
    assert.equal(await assets.count(), 5);
    assert.match(named("register_cms_media_asset")[0].args.p_object_path, /\.webp$/);

    await page.menu("Actions: violet-phone.webp", "Adjust image");
    await page.getByRole("button", { name: "Save adjustment" }).click();
    await page.toast("Image adjustment saved without changing its media URL.");

    // Deleting: a picture in use stays, a free one goes after the question.
    usage = [{ source: "hero_slide", record_id: "one" }];
    await page.menu("Actions: violet-phone.webp", "Delete");
    await page.toast(/Image is in use: hero_slide/);
    assert.equal(named("DELETE cms_media_assets").length, 0);
    usage = [];
    await page.menu("Actions: violet-phone.webp", "Delete");
    await page.answer("Cancel");
    assert.equal(named("DELETE cms_media_assets").length, 0);
    await page.menu("Actions: violet-phone.webp", "Delete");
    await page.answer("Delete");
    await page.toast("Media removed.");
    assert.equal(await assets.count(), 4);
    assert.equal(named("storage DELETE").length, 1);
    await page.close();
  },

  async optimizer() {
    const page = await open("media");
    stored = [
      {
        folder: "products",
        name: "old-one.png",
        id: "1",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
        metadata: { size: 400_000, mimetype: "image/png" },
      },
    ];
    const box = page.locator("[data-image-optimizer]");
    await box.getByRole("button", { name: /Global old-image WebP optimizer/ }).click();
    await page.toast(/^Found \d+ image references across the dashboard\.$/);
    const rows = box.locator("[data-optimize]");
    await box.getByRole("button", { name: /^Media library 4$/ }).click();
    assert.equal(await rows.count(), 4);
    await box.getByRole("button", { name: /^All / }).click();

    // Only the library pictures, analyzed by themselves after the choice.
    const all = box.getByRole("checkbox", { name: /^Select visible/ });
    await all.uncheck();
    await box.getByText("0 total selected").waitFor();
    await box.getByRole("button", { name: /^Media library 4$/ }).click();
    await all.check();
    await box.getByText("4 total selected").waitFor();
    await box.getByLabel("Max resolution").selectOption("1080");
    await box.getByLabel(/^WebP quality/).selectOption("strong");
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll("[data-optimize] .sc-pill")].filter(
          (pill) => pill.textContent === "Ready",
        ).length === 4,
    );
    await rows.first().getByText("1080 × 608").waitFor();
    await rows.first().getByText("PNG").waitFor();
    await rows
      .first()
      .getByText(/^\d+% smaller$/)
      .waitFor();
    await box.getByText("Estimated saving").waitFor();

    const convert = box.getByRole("button", { name: "Convert all ready" });
    await convert.click();
    await page.answer("Cancel");
    assert.equal(named("storage POST").length + named("storage PUT").length, 0);
    await convert.click();
    await page.answer("Convert");
    await page.toast("4 old image references optimized.");
    await page.waitForTimeout(900);
    assert.equal(
      await rows.locator(".sc-pill", { hasText: "Converted" }).count(),
      4,
      "the results stay, the new files are not analyzed again by themselves",
    );
    assert.equal(named("PATCH cms_media_assets").length, 4);

    await box.getByRole("button", { name: "Scan old originals" }).click();
    await box.getByText("Space to reclaim").waitFor();
    await box.getByText(/old-one\.png/).waitFor();
    await box.getByRole("button", { name: /^Delete 1 safe originals/ }).click();
    await page.answer("Delete");
    await page.toast(/^Deleted 1 safe old original/);
    await box.getByRole("button", { name: "Generate all missing thumbnails" }).click();
    await page.answer("Generate");
    await page.toast(/thumbnail/);
    await page.close();
  },

  async seo() {
    const page = await open("seo");
    const rows = page.locator("[data-seo-page]");
    await rows.first().waitFor();
    await page.getByText("3 pages, 2 connected to the storefront").waitFor();
    await page.getByRole("searchbox").fill("repair");
    await page.getByText("1 of 3 pages").waitFor();
    await page.getByRole("button", { name: "Clear search" }).click();

    await page.getByRole("button", { name: "Edit SEO page: repairs" }).click();
    const edit = page.getByRole("dialog", { name: "Edit SEO page" });
    assert.ok(await edit.getByLabel("Page slug").isDisabled(), "a saved page keeps its slug");
    await edit.getByLabel("Title — English").fill("Phone repair in Beirut");
    await edit.locator('[data-seo-preview="en"]').getByText("Phone repair in Beirut").waitFor();
    await edit.getByText("English: title 22 characters, description 0 characters").waitFor();
    await edit.getByLabel("JSON-LD object").fill("[]");
    await edit.getByRole("button", { name: "Save SEO" }).click();
    await page.toast("JSON-LD must be a valid JSON object.");
    await edit.getByLabel("JSON-LD object").fill('{"@type":"Service"}');
    await edit.getByLabel("Canonical URL").fill("not a link");
    await edit.getByRole("button", { name: "Save SEO" }).click();
    await page.toast("Canonical URL must be a valid URL.");
    await edit.getByLabel("Canonical URL").fill("https://shop.example/repairs");
    await edit.getByRole("switch").click();
    reply(page, false);
    await page.keyboard.press("Escape");
    assert.ok(await edit.isVisible());
    refuse = "POST cms_seo_pages";
    await edit.getByRole("button", { name: "Save SEO" }).click();
    await page.toast(/the server said no/);
    await allow();
    await edit.getByRole("button", { name: "Save SEO" }).click();
    await edit.waitFor({ state: "detached" });
    const sent = [named("POST cms_seo_pages").at(-1).args].flat()[0];
    assert.deepEqual(
      [sent.page_slug, sent.title_en, sent.is_public, sent.json_ld],
      ["repairs", "Phone repair in Beirut", true, { "@type": "Service" }],
    );
    await page.locator('[data-seo-page="repairs"]').getByText("Public", { exact: true }).waitFor();

    await page.getByRole("button", { name: "Add SEO page" }).click();
    const add = page.getByRole("dialog", { name: "Add SEO page" });
    await add.getByLabel("Page slug").fill("about");
    await add.getByLabel("Title — English").fill("About us");
    await add.getByRole("button", { name: "Save SEO" }).click();
    await add.waitFor({ state: "detached" });
    assert.equal(await rows.count(), 4);

    await page.getByRole("button", { name: "Actions: home" }).click();
    assert.equal(await page.getByRole("menuitem", { name: "Delete" }).count(), 0, "home stays");
    await page.keyboard.press("Escape");
    await page.menu("Actions: about", "Delete");
    await page.answer("Delete");
    await page.toast("SEO row deleted.");
    assert.equal(await rows.count(), 3);
    await page.close();
  },

  async editor() {
    // An editor changes content but deletes nothing, and sees no image tools.
    const staff = await createDashboardBrowser({
      role: "editor",
      fixtures: (url, request) => fixtures(url, request),
    });
    try {
      const page = await staff.context.newPage();
      await page.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
      for (const [path, menu] of [
        ["navigation", "Actions: Cart"],
        ["media", "Actions: violet-phone.webp"],
        ["seo", "Actions: brands"],
      ]) {
        reset();
        await page.goto(`${origin}/dashboard/${path}`);
        await page.getByRole("button", { name: menu, exact: true }).click();
        const items = await page.getByRole("menuitem").allInnerTexts();
        assert.ok(items.length === 1 && /^Edit/.test(items[0]), `${path}: ${items}`);
      }
      await page.goto(`${origin}/dashboard/media`);
      await page.locator("[data-media-asset]").first().waitFor();
      assert.equal(await page.locator("[data-image-optimizer]").count(), 0);
    } finally {
      await staff.browser.close();
    }
  },

  async phone() {
    for (const [path, ready, opener] of [
      ["homepage/hero", "[data-hero-slide]", "[data-hero-slide] .st-open"],
      ["homepage/section-banners", "[data-section-banner]", "[data-section-banner] .sc-link"],
      ["homepage/ad-cards", "[data-ad-card-row]", "[data-ad-card-row] .sc-link"],
      ["navigation", "[data-nav-item]", null],
      ["media", "[data-media-asset]", ".st-asset-open"],
      ["seo", "[data-seo-page]", null],
    ]) {
      const page = await open(path, { lang: "ar", width: 360, height: 780 });
      await page.locator(ready).first().waitFor();
      const check = async (where) => {
        const found = await page.evaluate(() => ({
          wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          small: [
            ...document.querySelectorAll(
              "main :is(button, [role=switch], select, input:not([type=file], [type=checkbox])), [role=dialog] button",
            ),
          ]
            .filter(
              (node) =>
                node.checkVisibility({ visibilityProperty: true }) &&
                !node.closest(".hero-scene-editor-root, .sr-only, .sc-list-tabs"),
            )
            .map((node) => [node.getBoundingClientRect(), node])
            .filter(([box]) => box.width && (box.width < 39.5 || box.height < 39.5))
            .map(
              ([box, node]) =>
                `${node.getAttribute("aria-label") || node.textContent} ${Math.round(box.width)}x${Math.round(box.height)}`,
            ),
        }));
        assert.equal(found.wide, 0, `${path} ${where}: no sideways scroll`);
        assert.deepEqual(found.small, [], `${path} ${where}: easy to press`);
      };
      await check("list");
      if (opener) await page.locator(opener).first().click();
      else {
        await page.locator(`${ready} .sc-more > button`).first().click();
        await page.getByRole("menuitem", { name: "تعديل" }).click();
      }
      await page.waitForTimeout(300);
      await check("open");
      if (path === "homepage/hero") {
        await page.getByRole("button", { name: "كل البنرات" }).click();
        await page.locator(ready).first().waitFor();
      }
      await page.close();
    }
  },
};

try {
  for (const [name, run] of Object.entries(parts)) {
    if (only && !only.includes(name)) continue;
    await run();
    console.log(`ok ${name}`);
  }
  assert.deepEqual(errors, []);
  console.log("store content pages: all checks passed");
} finally {
  await browser.close();
}
