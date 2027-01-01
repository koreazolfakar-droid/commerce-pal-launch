// Work pages and record pages (order, invoice, product, customer, purchase
// order, receiving scan, POS, repair, billing settings) in a real browser on
// real rows of the LOCAL stack: every width, both directions, light and dark.
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:record-pages
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { BASE_URL, snap, startCareUi } from "./care/ui-harness.mjs";
import {
  dashboardRole,
  elevateToAal2,
  idem,
  prefix,
  rpc,
  setSettings,
  signedInUser,
  sql,
} from "./care/stack.mjs";

const LONG_NAME = `${prefix} iPhone 17 Pro Max 512GB Natural Titanium — Dual SIM (eSIM + Nano)`;
/** The till this run opens a shift on; a new database has no "Main" shift. */
const REGISTER = `Register ${prefix}`;
const SUPPLIER = `${prefix} Al-Mashreq Telecom Distribution & Trading S.A.L.`;
const PHONE_WIDTHS = [320, 390, 768];
const DESKTOP_WIDTHS = [1024, 1280, 1536, 1920];

const ui = {};
const ids = {};
let session;

/** path, plus the record name its breadcrumb must show. */
const pages = () => ({
  home: [""],
  orders: ["orders"],
  order: [`orders/${ids.order}`, `#${ids.orderNumber}`],
  products: ["products"],
  product: [`products/${ids.product}`, LONG_NAME],
  inventory: ["inventory"],
  "purchase-orders": ["purchase-orders"],
  "purchase-order-new": ["purchase-orders/new"],
  "purchase-order": [`purchase-orders/${ids.po}`, ids.poNumber],
  "purchase-order-edit": [`purchase-orders/${ids.draft}/edit`, ids.draftNumber],
  receiving: ["receiving"],
  "receiving-scan": [`receiving-scan/${ids.po}`, ids.poNumber],
  pos: ["pos"],
  invoices: ["invoices"],
  invoice: [`invoices/${ids.invoice}`, ids.invoiceNumber],
  customer: [`customers/${ids.customer}`, `${prefix} Mohammad Abdel Rahman Al-Khatib`],
  messages: ["messages"],
  care: ["care"],
  repair: [`care/repairs/${ids.repair}`, ids.repairReference],
  "billing-settings": ["billing-settings"],
  settings: ["settings"],
});

async function seed(admin) {
  const [product] = await sql`insert into store_products
      (title, handle, status, base_price, sku, stock_quantity, track_inventory, published_at)
    values (${LONG_NAME}, ${`${prefix}-phone`}, 'active', 1549, ${`${prefix}-IP17PM-512`}, 40, true, now())
    returning id`;
  const [variant] = await sql`insert into store_product_variants
      (product_id, title, sku, price, stock_quantity, track_inventory, options, is_active)
    values (${product.id}, 'Default Title', ${`${prefix}-IP17PM-512`}, 1549, 40, true, '{}'::jsonb, true)
    returning id`;
  ids.product = product.id;
  ids.variant = variant.id;

  const digits = () => String(Math.floor(10_000 + Math.random() * 89_999));
  ids.orderNumber = `${digits()}-${digits()}`;
  const [order] = await sql`insert into store_orders
      (status, payment_status, customer_name, customer_phone, delivery_address, city, currency,
       subtotal, shipping_total, total, source, payment_method, public_order_number)
    values ('new', 'unpaid', ${`${prefix} Mohammad Abdel Rahman Al-Khatib`},
      ${`+961 71 ${Math.floor(100000 + Math.random() * 899999)}`},
      'Hamra street, Building 12, 4th floor', 'Beirut', 'USD', 3098, 4, 3102, 'website', 'cash',
      ${ids.orderNumber}) returning id`;
  await sql`insert into store_order_items
      (order_id, product_id, variant_id, title, sku, unit_price, quantity, line_total)
    values (${order.id}, ${product.id}, ${variant.id}, ${LONG_NAME}, ${`${prefix}-IP17PM-512`}, 1549, 2, 3098)`;
  ids.order = order.id;
  const [customer] =
    await sql`select id from store_customers where name like ${`${prefix}%`} limit 1`;
  ids.customer = customer.id;

  const [location] = await sql`select id from store_procurement_locations limit 1`;
  const [supplier] = await sql`insert into store_suppliers (name, code)
    values (${SUPPLIER}, ${prefix}) returning id`;
  for (const [key, status] of [
    ["po", "ordered"],
    ["draft", "draft"],
  ]) {
    const number = `PO-${prefix}-${key}`;
    const [po] = await sql`insert into store_purchase_orders
        (supplier_id, po_number, status, ordered_at, expected_at, location_id, created_by)
      values (${supplier.id}, ${number}, ${status}, now(), now() + interval '5 days',
        ${location?.id ?? null}, ${admin.user.id}) returning id`;
    await sql`insert into store_purchase_order_items
        (purchase_order_id, product_id, variant_id, sku_snapshot, title_snapshot,
         expected_quantity, unit_cost, foc_quantity)
      values (${po.id}, ${product.id}, ${variant.id}, ${`${prefix}-IP17PM-512`}, ${LONG_NAME}, 12, 1239.2, 2)`;
    ids[key] = po.id;
    ids[`${key}Number`] = number;
  }

  await setSettings({ care_enabled: true });
  await rpc(admin.client, "care_save_staff", {
    p_user_id: admin.user.id,
    p_display_name: "Record pages",
    p_capabilities: ["care.manage"],
    p_is_active: true,
  });
  const [category] = await sql`insert into repair_device_categories (slug, name_en, name_ar)
    values (${`${prefix}-phones`}, 'Phones', 'هواتف') returning id`;
  const [type] = await sql`insert into repair_device_types
      (category_id, slug, name_en, name_ar, imei_policy)
    values (${category.id}, ${`${prefix}-phone`}, 'Smartphone', 'هاتف ذكي', 'optional') returning id`;
  const repair = await rpc(admin.client, "care_create_repair_request", {
    p_payload: {
      device: { category_id: category.id, device_type_id: type.id, custom_name: "Galaxy S24" },
      contact: { name: "رنا عبد الرحمن الحسيني", phone: "+961 70 111 220" },
      problem: { description: "Touch does not respond on the lower half" },
      priority: "high",
    },
    p_idempotency_key: idem(),
  });
  ids.repair = repair.id;
  const [saved] = await sql`select reference from repair_requests where id = ${repair.id}`;
  ids.repairReference = saved.reference;

  const shift = await rpc(admin.client, "pos_open_shift", {
    p_register_label: REGISTER,
    p_opening_usd: 200,
    p_opening_secondary: 0,
  });
  ids.shift = shift.id ?? shift.shift.id;
  const invoice = await rpc(admin.client, "pos_create_sale", {
    p_payload: {
      idempotency_key: idem(),
      shift_id: ids.shift,
      customer_name: "",
      expected_total: 1549,
      items: [{ variant_id: variant.id, quantity: 1, unit_price: 1549 }],
      payments: [{ method: "cash", currency: "USD", amount: 1549 }],
    },
  });
  ids.invoice = invoice.id;
  const [row] = await sql`select display_number from store_invoices where id = ${invoice.id}`;
  ids.invoiceNumber = row.display_number;
}

async function open({ lang = "en", phone = false, theme = "light" } = {}) {
  const context = await ui.browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 } },
  );
  await context.addInitScript(
    ({ session, lang, theme, register }) => {
      sessionStorage.setItem("sb-localhost-auth-token", JSON.stringify(session));
      localStorage.setItem("spacecall-language", lang);
      localStorage.setItem("spacecall-dashboard-theme", theme);
      localStorage.setItem("space-call:pos-register", register);
    },
    { session, lang, theme, register: REGISTER },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.crashes = [];
  page.on("pageerror", (error) => page.crashes.push(error.message));
  return page;
}

async function visit(page, path) {
  await page.goto(`${BASE_URL}/dashboard/${path}`, { waitUntil: "domcontentloaded" });
  await page
    .locator("#dashboard-main :is(h1, .scm-page)")
    .filter({ visible: true })
    .first()
    .waitFor({ timeout: 90_000 });
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
}

/** Lists drawn once as cards and once as a table: one of the two must show at any width. */
const PAGES_WITH_ITEMS = new Set([
  "order",
  "products",
  "purchase-order",
  "receiving-scan",
  "invoice",
]);
const showsProduct = (page) =>
  page
    .locator("#dashboard-main")
    .evaluate(
      (main, title) =>
        [...main.querySelectorAll("*")].some(
          (element) =>
            element.children.length === 0 &&
            element.tagName !== "OPTION" &&
            element.textContent.includes(title) &&
            element.getBoundingClientRect().height > 1 &&
            element.checkVisibility({ visibilityProperty: true }) &&
            !element.closest("h1, .sr-only, .dashboard-breadcrumb"),
        ),
      LONG_NAME,
    );

/** What is wrong with the page at its current width, in words. */
const layoutProblems = (page) =>
  page.evaluate(() => {
    const box = (element) => element.getBoundingClientRect();
    const visible = (element) => {
      const { width, height } = box(element);
      return width > 0 && height > 0 && element.checkVisibility({ visibilityProperty: true });
    };
    const name = (element) =>
      (
        element.getAttribute("aria-label") ||
        element.innerText ||
        element.placeholder ||
        element.tagName
      )
        .trim()
        .slice(0, 50);
    // Wide tables and tab strips may scroll inside themselves; the page may not.
    const inOwnScroller = (element) => {
      for (
        let node = element.parentElement;
        node && node !== document.body;
        node = node.parentElement
      )
        if (
          /auto|scroll/.test(getComputedStyle(node).overflowX) &&
          node.scrollWidth > node.clientWidth
        )
          return true;
      return false;
    };
    const problems = [];
    const sideways = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (sideways > 1) problems.push(`page scrolls sideways by ${sideways}px`);
    const controls = document.querySelectorAll(
      "#dashboard-main :is(a, button, input:not([type=hidden], [type=file], .sr-only), select, textarea)",
    );
    for (const control of controls) {
      if (!visible(control) || inOwnScroller(control)) continue;
      const { left, right } = box(control);
      if (left < -1 || right > innerWidth + 1) problems.push(`off screen: ${name(control)}`);
    }
    const header = document.querySelector(".dashboard-theme-scope header");
    const title = document.querySelector("#dashboard-main h1");
    if (
      header &&
      title &&
      visible(title) &&
      scrollY === 0 &&
      box(title).top < box(header).bottom - 1
    )
      problems.push(`title under the header: ${name(title)}`);
    return problems;
  });

before(async () => {
  const admin = await signedInUser("record-pages");
  await dashboardRole(admin.user.id, "admin");
  await elevateToAal2(admin.client);
  await seed(admin);
  session = (await admin.client.auth.getSession()).data.session;
  Object.assign(ui, await startCareUi());
  // The first sign-in creates the account's profile; the pages below open side by side.
  await visit(await open({ lang: "en", phone: false, theme: "light" }), "");
});

after(async () => {
  await ui.close?.();
  await sql.end();
});

describe("work and record pages", { concurrency: 2 }, () => {
  // Every page in Arabic and English; each is loaded once and resized.
  for (const [lang, phone, theme] of [
    ["ar", true, "light"],
    ["en", true, "dark"],
    ["ar", false, "dark"],
    ["en", false, "light"],
  ]) {
    test(`${lang}, ${phone ? "phone and tablet" : "desktop"}, ${theme}`, async (t) => {
      const page = await open({ lang, phone, theme });
      for (const [name, [path, record]] of Object.entries(pages())) {
        await t.test(name, async () => {
          await visit(page, path);
          assert.equal(
            await page.evaluate(() => document.documentElement.dir),
            lang === "ar" ? "rtl" : "ltr",
          );
          if (record) {
            // The trail names the record; phones show its own top bar, or the line under it.
            const names = page.locator(
              ".dashboard-breadcrumb [aria-current=page], main h1, header h1, .sc-od-meta",
            );
            await names.getByText(record).filter({ visible: true }).first().waitFor();
          }
          for (const width of phone ? PHONE_WIDTHS : DESKTOP_WIDTHS) {
            await page.setViewportSize({ width, height: phone && width < 768 ? 844 : 900 });
            await page.waitForTimeout(120);
            assert.deepEqual(await layoutProblems(page), [], `${name} at ${width}px`);
            if (PAGES_WITH_ITEMS.has(name))
              assert.ok(await showsProduct(page), `${name} at ${width}px lists its product`);
            await snap(page, `${name}-${lang}-${theme}-${width}`);
          }
        });
      }
      assert.deepEqual(page.crashes, []);
      await page.context().close();
    });
  }
});

test("the phone bar reaches every main place, POS and messages included, and covers no save button", async () => {
  const page = await open({ lang: "ar", phone: true });
  await visit(page, "orders");
  const bar = page.locator(".dashboard-mobile-nav");
  // Approved mockup: Home, Orders, New, Products, More. Messages sits in the
  // top bar; the point of sale is "New sale" in the New sheet (and in More).
  for (const label of ["الرئيسية", "الطلبات", "المنتجات", "المزيد"])
    await bar.getByText(label, { exact: true }).waitFor();
  await page.locator(".dashboard-header-messages").waitFor();
  await bar.getByRole("button", { name: "إنشاء جديد" }).click();
  await page.getByRole("menuitem", { name: /بيع بالكاشير/ }).waitFor();
  await page.keyboard.press("Escape");
  for (const [path, button] of [
    [`purchase-orders/new`, "حفظ مسودة أمر الشراء"],
    [`purchase-orders/${ids.draft}/edit`, "حفظ تعديلات المسودة"],
  ]) {
    await visit(page, path);
    const save = page.getByRole("button", { name: button }).filter({ visible: true }).last();
    await save.scrollIntoViewIfNeeded();
    const reachable = await save.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      return element === hit || element.contains(hit);
    });
    assert.ok(reachable, `${path}: something covers "${button}"`);
  }
  await page.context().close();
});

test("a sale at the counter on an Arabic phone: amounts readable, change due shown", async () => {
  const page = await open({ lang: "ar", phone: true });
  await visit(page, "pos");
  // The register's name is in the shift's details, behind the "open" mark.
  await page.getByRole("button", { name: /^تفاصيل الوردية/ }).click();
  await page.getByRole("dialog").getByText(REGISTER).waitFor();
  await page.keyboard.press("Escape");
  await page.getByTestId("pos-scan").fill(`${prefix}-IP17PM`);
  await page.locator("#pos-results button:not([disabled])").first().click();
  await page
    .locator('[data-testid="pos-charge"], .pos-charge-bar button')
    .filter({ visible: true })
    .first()
    .click();
  await page.getByTestId("tender-due").waitFor();
  // The currency sits in the field's own padding, never on top of the digits.
  const overlap = await page.getByTestId("tender-amount").evaluate((input) => {
    const field = input.getBoundingClientRect();
    const style = getComputedStyle(input);
    const start = field.left + parseFloat(style.paddingLeft);
    const end = field.right - parseFloat(style.paddingRight);
    return [...input.parentElement.children]
      .filter((node) => node !== input && node.textContent.trim())
      .map((node) => node.getBoundingClientRect())
      .filter((label) => label.top < field.bottom && label.bottom > field.top)
      .some((label) => label.left < end && label.right > start);
  });
  assert.equal(overlap, false, "the currency label overlaps the amount");
  await page.getByTestId("tender-amount").fill("1600");
  await page.getByRole("button", { name: "إضافة", exact: true }).click();
  assert.deepEqual(await layoutProblems(page), []);
  await page.getByTestId("pos-complete").click();
  await page.getByTestId("receipt-change").getByText("51").waitFor();
  const [{ stock_quantity: left }] =
    await sql`select stock_quantity from store_product_variants where id = ${ids.variant}`;
  assert.equal(left, 38, "both sales took one unit each");
  await page.context().close();
});

test("the sidebar opens at the current section and shows it as current", async () => {
  const page = await open();
  await page.setViewportSize({ width: 1280, height: 720 });
  // The last destination of the scrolling list, and Settings in the footer below it.
  for (const path of ["seo", "settings"]) {
    await visit(page, path);
    const seen = await page
      .locator('#dashboard-sidebar-navigation [aria-current="page"]')
      .evaluate((item) => {
        const area = item.closest(".dashboard-sidebar-scroll") ?? item.closest("aside");
        const list = area.getBoundingClientRect();
        const { top, bottom } = item.getBoundingClientRect();
        return bottom > top && top >= list.top && bottom <= Math.min(list.bottom, innerHeight);
      });
    assert.ok(seen, `${path} is scrolled out of the sidebar`);
  }
  await page.context().close();
});

/** Opens a three-dot menu, asks for all its entries within reach, and closes it from outside. */
async function useMenu(page, name, at) {
  await page
    .locator(`button:is([aria-label="Actions for ${name}"], [aria-label="إجراءات ${name}"])`)
    .filter({ visible: true })
    .click();
  const menu = page.getByRole("menu");
  await menu.waitFor();
  // Every entry is inside the window and on top, so a finger reaches it. The page may
  // still be scrolling to the end of the menu.
  const outOfReach = () =>
    menu.evaluate((element) =>
      [...element.querySelectorAll('[role="menuitem"]')]
        .filter((item) => {
          const { left, top, width, height } = item.getBoundingClientRect();
          return ![0.1, 0.5, 0.9].every((part) =>
            item.contains(document.elementFromPoint(left + width * part, top + height / 2)),
          );
        })
        .map((item) => item.textContent.trim()),
    );
  for (let turn = 0; turn < 20 && (await outOfReach()).length; turn++)
    await page.waitForTimeout(100);
  assert.deepEqual(await outOfReach(), [], `${at}: entries of "${name}" out of reach`);
  assert.ok((await menu.boundingBox()).width >= 200, `${at}: the menu is squeezed`);
  // Below the see-through backdrop the bar at the top still lies over the list.
  // Wide screens have no such bar: search and the account menu are in the sidebar.
  const wide = page.viewportSize().width >= 1024;
  assert.equal(await page.locator(".dashboard-header").isVisible(), !wide, `${at}: top bar`);
  const covered = !wide && await page.locator(".dashboard-header").evaluate((header) => {
    const { left, top, width, height } = header.getBoundingClientRect();
    return [0.05, 0.15, 0.25, 0.5, 0.75, 0.95].some((part) => {
      const layers = document.elementsFromPoint(left + width * part, top + height / 2);
      return !header.contains(layers.find((item) => getComputedStyle(item).position !== "fixed"));
    });
  });
  assert.equal(covered, false, `${at}: the page covers the bar at the top`);
  // A press anywhere else closes it, so two are never open at once.
  await page.mouse.click(page.viewportSize().width / 2, 90);
  await menu.waitFor({ state: "detached", timeout: 2000 }).catch(() => {
    assert.fail(`${at}: a press outside leaves the menu of "${name}" open`);
  });
}

test("the three-dot menus of categories, brands and their products open whole", async () => {
  const rows = [1, 2, 3].map((n) => ({
    name: `${prefix} Row ${n}`,
    slug: `${prefix}-row-${n}`,
    sort_order: 9000 + n,
  }));
  const [category] = await sql`insert into store_categories ${sql(rows)} returning id`;
  const [brand] = await sql`insert into cms_brands ${sql(rows)} returning id`;
  const [before] =
    await sql`select category_id, brand_id from store_products where id = ${ids.product}`;
  await sql`update store_products set category_id = ${category.id}, brand_id = ${brand.id}
    where id = ${ids.product}`;
  try {
    const everyMenu = async (lang, path) => {
      const page = await open({ lang, phone: true });
      page.setDefaultTimeout(10_000);
      await visit(page, path);
      for (const [width, height] of [
        [360, 740],
        [980, 1100],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height });
        const at = `${path} in ${lang} at ${width}px`;
        // Phones show the list or one record: go back to the list first.
        const back = page.getByRole("button", { name: /^(Back to|العودة)/ });
        if (await back.isVisible()) await back.click();
        for (const { name } of [rows[2], rows[0]]) await useMenu(page, name, at);
        // The first one's product, in the panel beside or below the list.
        await page
          .locator("#dashboard-main")
          .getByText(rows[0].name, { exact: true })
          .filter({ visible: true })
          .first()
          .click();
        await useMenu(page, LONG_NAME, at);
      }
      assert.deepEqual(page.crashes, []);
      await page.context().close();
    };
    await Promise.all([everyMenu("en", "categories"), everyMenu("ar", "brands")]);
    await Promise.all([everyMenu("ar", "categories"), everyMenu("en", "brands")]);
  } finally {
    await sql`update store_products set ${sql(before)} where id = ${ids.product}`;
    await sql`delete from store_categories where slug like ${`${prefix}-row-%`}`;
    await sql`delete from cms_brands where slug like ${`${prefix}-row-%`}`;
  }
});
