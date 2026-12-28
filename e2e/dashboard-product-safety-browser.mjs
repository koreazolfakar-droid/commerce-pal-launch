// The product editor must never hide a product, overwrite a colleague or lose an edit silently.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const { browser, context, id: userId } = await createDashboardBrowser();
const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const evidence = process.env.SPACE_CALL_EDITOR_EVIDENCE || "/tmp/space-call-evidence/safety";
await mkdir(evidence, { recursive: true });
const id = "00000000-0000-4000-8000-000000000120";
const variantId = "00000000-0000-4000-8000-000000000121";
const now = new Date().toISOString();
const initial = () => ({
  id,
  handle: "qa-phone",
  title: "QA Phone",
  description: "Text",
  brand_id: null,
  category_id: null,
  product_type: "",
  tags: [],
  title_ar: "",
  description_ar: "",
  status: "active",
  base_price: 100,
  compare_at_price: null,
  stock_quantity: 5,
  sku: "QA",
  barcode: "",
  seo_title: "",
  seo_description: "",
  specifications: { values: {}, keySpecs: [] },
  average_cost: 0,
  catalog_details: null,
  serial_tracking: false,
  updated_at: now,
  product_kind: "general",
  attributes: {},
});
let product = initial();
const variantRow = () => ({
  id: variantId,
  product_id: id,
  title: "Default",
  sku: product.sku,
  barcode: product.barcode,
  price: product.base_price,
  compare_at_price: product.compare_at_price,
  stock_quantity: product.stock_quantity,
  track_inventory: true,
  allow_backorder: false,
  options: {},
  image_url: null,
  sort_order: 0,
  is_active: true,
  created_at: now,
});
let saves = [];
let failSave = "";
let saveDelay = 0;
const passed = [];

await context.route("**/rest/v1/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const name = url.pathname.split("/").at(-1);
  const json = (value) => route.fulfill({ json: value, headers: { "content-range": "0-0/1" } });
  if (name === "user_roles")
    return json({ user_id: userId, role: "admin", mfa_required: true, mfa_enrolled_at: now });
  if (Number(url.searchParams.get("offset") || 0) > 0) return json([]);
  if (
    ["cms_brands", "store_categories", "store_collections", "store_collection_products"].includes(
      name,
    )
  )
    return json([]);
  if (name === "save_store_advanced_variants") {
    product = { ...product, base_price: request.postDataJSON().p_batch[0].p_price };
    return json([variantRow()]);
  }
  if (name === "store_product_variants") return json([variantRow()]);
  if (name === "store_product_images")
    return json([
      {
        id: "image-1",
        product_id: id,
        url: "https://example.test/photo.svg",
        alt_text: "Front",
        sort_order: 0,
        is_primary: true,
        created_at: now,
      },
    ]);
  if (name === "store_products") return json(product);
  if (name === "store_receiving_serials")
    return route.fulfill({
      status: 200,
      headers: {
        "content-range": "*/2",
        "access-control-allow-origin": "*",
        "access-control-expose-headers": "content-range",
      },
      body: "",
    });
  if (name === "set_store_products_status") {
    saves.push({ status: request.postDataJSON().p_status });
    product = { ...product, status: request.postDataJSON().p_status };
    return json(1);
  }
  if (name === "save_store_typed_product" || name === "save_store_advanced_product") {
    const body = request.postDataJSON();
    if (saveDelay) await new Promise((done) => setTimeout(done, saveDelay));
    if (failSave) return route.fulfill({ status: 400, json: { message: failSave } });
    const p = body.p_editor,
      d = body.p_details;
    saves.push({ status: p.p_status, title: p.p_title });
    product = {
      ...product,
      title: p.p_title,
      description: p.p_description,
      status: p.p_status,
      base_price: p.p_price,
      compare_at_price: p.p_compare_at_price,
      sku: p.p_sku,
      barcode: p.p_barcode,
      seo_title: p.p_seo_title,
      seo_description: p.p_seo_description,
      title_ar: d.titleAr,
      description_ar: d.descriptionAr,
      tags: d.tags,
      product_type: d.productType,
      catalog_details: body.p_catalog_details,
      handle: body.p_slug || product.handle,
      serial_tracking: body.p_serial_tracking,
      product_kind: body.p_kind,
      attributes: body.p_attributes,
    };
    return json({
      id,
      handle: product.handle,
      stock: product.stock_quantity,
      variant_managed_separately: false,
    });
  }
  return route.fallback();
});
await context.route("https://example.test/**", (route) =>
  route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
  }),
);

const page = await context.newPage();
page.setDefaultTimeout(12000);
await page.setViewportSize({ width: 1440, height: 900 });
await page.emulateMedia({ reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const button = (name) => page.getByRole("button", { name, exact: true });
const dialog = (name) => page.getByRole("dialog", { name, exact: true });
const title = page.locator('[data-product-field="title"]').first();
const state = page.getByTestId("product-save-state");
const openSaved = async (changes = {}) => {
  product = { ...initial(), ...changes };
  saves = [];
  failSave = "";
  await page.goto(`${origin}/dashboard/products/${id}`);
  await title.waitFor();
};
const actions = () =>
  page.getByRole("group", { name: "Product save actions" }).getByRole("button").allInnerTexts();
const step = async (name, run) => {
  await run();
  passed.push(name);
  console.log("ok", name);
};

try {
  await step("a published product offers one save button and no publish or draft", async () => {
    await openSaved();
    assert.deepEqual(
      (await actions()).map((text) => text.trim()),
      ["Save changes"],
    );
    assert.equal(await page.getByText("Ready to publish", { exact: true }).count(), 0);
    assert.equal(await button("Save draft").count(), 0);
  });

  await step("hiding asks first, and cancel changes nothing", async () => {
    await page.getByText("More Actions", { exact: true }).click();
    await button("Hide from store").click();
    await dialog("Hide this product from the store?")
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    assert.equal(product.status, "active");
    await button("Hide from store").click();
    await dialog("Hide this product from the store?")
      .getByRole("button", { name: "Hide from store", exact: true })
      .click();
    await button("Publish").waitFor();
    assert.equal(product.status, "draft");
    assert.deepEqual(
      (await actions()).map((text) => text.trim()),
      ["Save draft", "Publish"],
    );
  });

  await step(
    "the menu and its dialog fit on phones and computers, in both directions",
    async () => {
      for (const [width, lang] of [
        [1440, "en"],
        [390, "en"],
        [390, "ar"],
        [320, "ar"],
      ]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate((value) => localStorage.setItem("spacecall-language", value), lang);
        await openSaved();
        await page.locator(".dashboard-product-more > summary").click();
        const fits = (locator) =>
          locator.evaluate((element) => {
            const { left, right, width: size } = element.getBoundingClientRect();
            return { inside: left >= 0 && right <= innerWidth, size, center: (left + right) / 2 };
          });
        const menu = await fits(page.locator(".dashboard-product-more-menu"));
        assert.equal(menu.inside, true, `menu at ${width}px ${lang}`);
        await page.locator(".dashboard-product-more-menu button:has(.lucide-eye-off)").click();
        const box = await fits(page.getByRole("dialog"));
        assert.ok(box.size <= 520, `dialog is ${box.size}px wide at ${width}px`);
        assert.ok(
          Math.abs(box.center - width / 2) <= 1,
          `dialog is off centre at ${width}px ${lang}`,
        );
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(() => localStorage.setItem("spacecall-language", "en"));
    },
  );

  await step("the status field cannot hide a published product without asking", async () => {
    await openSaved();
    await page.locator("#product-publishing select").selectOption("Draft");
    await button("Save changes").click();
    const ask = dialog("Hide this product from the store?");
    await ask.waitFor();
    assert.deepEqual(saves, []);
    await ask.getByRole("button", { name: "Hide from store", exact: true }).click();
    await button("Publish").waitFor();
    assert.equal(product.status, "draft");
  });

  await step("one save state, from saved to unsaved to saved", async () => {
    await openSaved();
    assert.match(await state.innerText(), /^Saved/);
    await title.fill("QA Phone 2");
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="product-save-state"]').textContent ===
        "Unsaved changes",
    );
    await button("Save changes").click();
    await page.waitForFunction(() =>
      /^Saved at \d/.test(document.querySelector('[data-testid="product-save-state"]').textContent),
    );
    assert.equal(await page.getByText("Not saved yet", { exact: true }).count(), 0);
    assert.equal(product.title, "QA Phone 2");
    await title.fill("QA Phone 3");
    await button("Save changes").click();
    await page.waitForFunction(() =>
      /^Saved at \d/.test(document.querySelector('[data-testid="product-save-state"]').textContent),
    );
    assert.equal(product.title, "QA Phone 3", "a second save is not a conflict with the first");
  });

  await step("a failed save says so until it is retried", async () => {
    failSave = "Save unavailable. Retry.";
    await title.fill("QA Phone 4");
    await button("Save changes").click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="product-save-state"]').dataset.state === "error",
    );
    failSave = "";
    await button("Save changes").click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="product-save-state"]').dataset.state === "saved",
    );
  });

  await step("a colleague's edit is never overwritten silently", async () => {
    await openSaved();
    await page.getByRole("textbox", { name: "Description", exact: true }).fill("My text");
    product = { ...product, title: "Colleague title" };
    await button("Save changes").click();
    const ask = dialog("Someone else changed this product");
    await ask.waitFor();
    await ask.getByText("Title", { exact: true }).waitFor();
    assert.deepEqual(saves, []);
    await ask.getByRole("button", { name: "Keep editing", exact: true }).click();
    assert.equal(
      await page.getByRole("textbox", { name: "Description", exact: true }).inputValue(),
      "My text",
    );
    await button("Save changes").click();
    await ask.getByRole("button", { name: "Load latest version", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector('[data-product-field="title"]')?.value === "Colleague title",
    );
    assert.equal(product.title, "Colleague title");
    assert.deepEqual(saves, []);
  });

  await step("saving over a colleague happens only on request", async () => {
    await openSaved();
    await title.fill("My title");
    product = { ...product, title: "Colleague title" };
    await button("Save changes").click();
    await dialog("Someone else changed this product")
      .getByRole("button", { name: "Save my version", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="product-save-state"]').dataset.state === "saved",
    );
    assert.equal(product.title, "My title");
  });

  await step("a sale while editing is not a conflict", async () => {
    await openSaved();
    await title.fill("After a sale");
    product = {
      ...product,
      stock_quantity: 4,
      updated_at: new Date(Date.now() + 5000).toISOString(),
    };
    await button("Save changes").click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="product-save-state"]').dataset.state === "saved",
    );
    assert.equal(product.title, "After a sale");
  });

  await step(
    "refresh shows a colleague's edit, and keeps unsaved work until told otherwise",
    async () => {
      await openSaved();
      product = { ...product, title: "Colleague title" };
      await button("Refresh data").click();
      await page.waitForFunction(
        () => document.querySelector('[data-product-field="title"]')?.value === "Colleague title",
      );
      await title.fill("My title");
      await button("Refresh data").click();
      await page.getByText("Up to date. What you typed is unchanged.", { exact: true }).waitFor();
      assert.equal(await title.inputValue(), "My title");
      product = { ...product, description: "Colleague text" };
      await button("Refresh data").click();
      await dialog("Someone else changed this product")
        .getByRole("button", { name: "Keep editing", exact: true })
        .click();
      assert.equal(await title.inputValue(), "My title");
    },
  );

  await step(
    "leaving with unsaved changes asks, inside the dashboard and on tab close",
    async () => {
      const asked = [];
      const answer = async (event) => {
        asked.push(event.type());
        await event.dismiss();
      };
      page.on("dialog", answer);
      await button("Back to products").click();
      await page.waitForTimeout(300);
      assert.match(page.url(), new RegExp(id));
      await page.close({ runBeforeUnload: true });
      await page.waitForTimeout(500);
      assert.deepEqual(asked, ["confirm", "beforeunload"]);
      assert.equal(page.isClosed(), false);
      page.off("dialog", answer);
      page.on("dialog", (event) => event.accept());
    },
  );

  await step("publishing with gaps marks every field and focuses the first", async () => {
    await page.goto(`${origin}/dashboard/products/new`);
    await title.waitFor();
    assert.equal(await state.innerText(), "Not saved");
    await title.fill(" ");
    await button("Publish").click();
    await page.waitForFunction(() =>
      document.activeElement?.matches("#product-media [data-add-image]"),
    );
    assert.equal(await page.getByTestId("product-review-drawer").count(), 0);
    assert.equal(await title.getAttribute("aria-invalid"), "true");
    assert.equal(
      await page.getByLabel("Price", { exact: true }).getAttribute("aria-invalid"),
      "true",
    );
    await page.getByText("Add at least one image before publishing.", { exact: true }).waitFor();
    const focusedVisible = await page.evaluate(() => {
      const field = document.activeElement.getBoundingClientRect();
      return (
        field.top >= 0 &&
        field.top < document.querySelector(".dashboard-product-footer").getBoundingClientRect().top
      );
    });
    assert.equal(focusedVisible, true);
    assert.deepEqual(saves, []);
  });

  await step("typing while a draft auto-saves loses nothing", async () => {
    await openSaved({ status: "draft" });
    saveDelay = 700;
    const saving = () =>
      page.waitForFunction(
        () =>
          document.querySelector('[data-testid="product-save-state"]').dataset.state === "saving",
      );
    await title.fill("Draft one");
    await saving();
    await page.keyboard.type(" two", { delay: 40 });
    assert.equal(await title.inputValue(), "Draft one two");
    const price = page.getByLabel("Price", { exact: true });
    await price.fill("120");
    await saving();
    await price.press("End");
    await page.keyboard.type("5");
    // The variant list reloads after the save and must not put the saved price back.
    await page.waitForTimeout(1800);
    assert.equal(await price.inputValue(), "1205");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="product-save-state"]').dataset.state === "saved",
    );
    saveDelay = 0;
    assert.deepEqual([product.title, product.base_price], ["Draft one two", 1205]);
  });

  await step("a variant price edit wins over an older price that is no longer typed", async () => {
    await openSaved();
    const price = page.getByLabel("Price", { exact: true });
    await price.fill("130");
    product = { ...product, title: "Colleague title" };
    await button("Refresh data").click();
    await dialog("Someone else changed this product")
      .getByRole("button", { name: "Load latest version", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelector('[data-product-field="title"]')?.value === "Colleague title",
    );
    await page.locator("#product-variants").evaluate((section) => {
      section.open = true;
    });
    await button("Edit Default").click();
    const variant = dialog("Edit variant");
    await variant.getByLabel("Price", { exact: true }).fill("90");
    await variant.getByRole("button", { name: "Save variant", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector('#product-pricing [data-product-field="price"]').value === "90",
    );
    assert.match(await state.innerText(), /^Saved/);
  });

  await step("auto-save waits while a dialog is open", async () => {
    await openSaved({ status: "draft" });
    await title.fill("Waiting");
    await page.getByTestId("product-review-open").click();
    await page.waitForTimeout(4500);
    assert.deepEqual(saves, []);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() =>
      /^Saved at/.test(document.querySelector('[data-testid="product-save-state"]').textContent),
    );
    assert.equal(product.title, "Waiting");
  });

  await step("a serial stock refusal gives both numbers and the way to receiving", async () => {
    await openSaved();
    failSave = "serialized stock must match received devices and cannot be backordered";
    await title.fill("Serial");
    await button("Save changes").click();
    await page.getByText(/Stock is 5, but 2 devices are received/).waitFor();
    await button("Open Receiving").waitFor();
  });

  await step("every folded section and its fields are reachable with Tab", async () => {
    await openSaved();
    await page.evaluate(() => {
      document.querySelectorAll(".pf-editor details").forEach((el) => {
        el.open = false;
      });
      document.querySelector(".pf-back").focus();
    });
    const reached = new Set();
    for (let press = 0; press < 90; press += 1) {
      await page.keyboard.press("Tab");
      const at = await page.evaluate(() => {
        const el = document.activeElement;
        if (el.closest(".pf-savebar")) return "bar";
        return el.tagName === "SUMMARY" ? el.parentElement.id : "";
      });
      if (at === "bar") break;
      if (at) reached.add(at);
    }
    const folded = await page
      .locator(".pf-editor details[data-product-section]")
      .evaluateAll((all) => all.filter((el) => el.offsetParent).map((el) => el.id));
    assert.ok(folded.length >= 5);
    assert.deepEqual(
      folded.filter((section) => !reached.has(section)),
      [],
    );
    await page.locator("#product-seo > summary").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => Boolean(document.activeElement.closest("#product-seo"))),
      true,
    );
  });

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: passed.length, errors }));
} catch (error) {
  console.error("Failed after:", passed.at(-1) ?? "start", "\n", error);
  if (!page.isClosed())
    await page.screenshot({ path: `${evidence}/failure.png`, timeout: 5000 }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
