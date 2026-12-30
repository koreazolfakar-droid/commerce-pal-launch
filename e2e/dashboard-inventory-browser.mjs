// Inventory control in a real browser with fixture data: folded one-line products,
// direct quantity editing, the -5/+5 menu, sticky search and touch-size controls.
// Nothing reaches a real backend.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const shots = process.env.SPACE_CALL_SCREENSHOTS || "";
const onlyShots = process.env.SPACE_CALL_SHOTS_ONLY === "1";
if (shots) mkdirSync(shots, { recursive: true });

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const picture = (fill) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect x="22" y="10" width="36" height="60" rx="8" fill="${fill}"/></svg>`)}`;
const variant = (n, stock, extra = {}) => ({
  variant_id: uuid(n),
  variant_title: "Default",
  sku: "",
  barcode: "",
  image: null,
  stock,
  track_inventory: true,
  variant_active: true,
  options: {},
  ...extra,
});
const product = (n, name, brand, category, image, variants) => ({
  product_id: uuid(n),
  product_name: name,
  brand,
  category_id: null,
  category,
  image,
  product_status: "active",
  variants,
});
const twin = "ACEFAST 30W GaN USB-C Fast Charger with LED Display & Cable – Black";
const catalog = [
  product(1, '"ACEFAST M34" 20000mAh power bank', "ACEFAST", "Power Bank", picture("#64748b"), [
    variant(101, 3, { options: { color: "Silver" } }),
  ]),
  product(2, twin, "", "", "", [variant(102, 1)]),
  product(3, twin, "ACEFAST", "Charger", picture("#111827"), [variant(103, 2)]),
  product(
    4,
    "ACEFAST A119 45W GaN USB-C Fast Charger Set + 1.2m Cable",
    "ACEFAST",
    "Charger",
    picture("#334155"),
    [
      variant(104, 3, {
        variant_title: "Default Title",
        options: { Title: "Default Title" },
        sku: "ACEFAST-A119",
        barcode: "6974316282457",
      }),
    ],
  ),
  product(
    5,
    "ACEFAST C24-03 USB-C to USB-C Fast Charging Data Cable (60W, 1.2m) - White",
    "ACEFAST",
    "Cable",
    picture("#cbd5e1"),
    [variant(105, 3)],
  ),
  product(6, "alfa", "", "Smartphone", "", [variant(106, 0)]),
  product(7, "Apple iPhone 17 Pro", "Apple", "Smartphone", picture("#c2410c"), [
    variant(107, 14, {
      variant_title: "256GB / Orange",
      options: { Storage: "256GB", Color: "Orange" },
      sku: "IP17P-256-OR",
    }),
    variant(108, 4, {
      variant_title: "256GB / Blue",
      options: { Storage: "256GB", Color: "Blue" },
      sku: "IP17P-256-BL",
    }),
    variant(109, 0, {
      variant_title: "512GB / Silver",
      options: { Storage: "512GB", Color: "Silver" },
    }),
  ]),
  product(8, "Screen repair service", "", "Service", "", [
    variant(110, 0, { track_inventory: false }),
  ]),
  ...Array.from({ length: 12 }, (_, i) =>
    product(20 + i, `Anker cable ${i + 1}`, "Anker", "Cable", picture("#0ea5e9"), [
      variant(120 + i, 12 + i),
    ]),
  ),
];
const variants = catalog.flatMap((item) => item.variants);
const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();
const movements = [
  { variant_id: uuid(101), created_at: "2025-11-28T10:58:00Z", quantity_delta: 1 },
  { variant_id: uuid(104), created_at: minutesAgo(125), quantity_delta: 6 },
  { variant_id: uuid(108), created_at: minutesAgo(3 * 1440), quantity_delta: -1 },
].map((row, index) => ({
  id: uuid(900 + index),
  product_id: uuid(1),
  movement_type: "adjustment",
  reference_type: "manual_dashboard",
  reference_id: null,
  note: null,
  created_by: null,
  ...row,
}));

const { browser, context } = await createDashboardBrowser();
const writes = [];
const pageRequests = [];
const rpc = (name, handler) =>
  context.route(
    (url) => url.pathname.endsWith(`/rest/v1/rpc/${name}`),
    async (route) => route.fulfill({ json: await handler(route.request().postDataJSON() ?? {}) }),
  );
await rpc("dashboard_inventory_products_page", (args) => {
  pageRequests.push(args);
  const search = (args.p_search || "").toLowerCase();
  const rows = catalog.filter(
    (item) =>
      item.product_name.toLowerCase().includes(search) &&
      (!args.p_only_low ||
        item.variants.some((row) => row.track_inventory && row.stock <= args.p_threshold)),
  );
  return rows.map((item) => ({
    ...item,
    product_stock: item.variants.reduce((sum, row) => sum + row.stock, 0),
    total_count: rows.length,
  }));
});
await rpc("dashboard_inventory_summary", ({ p_threshold }) => {
  const tracked = variants.filter((row) => row.track_inventory);
  return [
    {
      total_units: variants.reduce((sum, row) => sum + row.stock, 0),
      variant_count: variants.length,
      low_count: tracked.filter((row) => row.stock > 0 && row.stock <= p_threshold).length,
      out_count: tracked.filter((row) => row.stock <= 0).length,
    },
  ];
});
const write = (kind, apply) => (args) => {
  writes.push({ kind, ...args });
  const row = variants.find((item) => item.variant_id === args.p_variant_id);
  row.stock = apply(row, args);
  return [{ new_stock: row.stock }];
};
await rpc(
  "adjust_store_inventory",
  write("delta", (row, args) => row.stock + args.p_quantity_delta),
);
await rpc(
  "set_store_inventory_stock_v2",
  write("set", (_row, args) => args.p_stock),
);
const table = (name, json) =>
  context.route(
    (url) => url.pathname.endsWith(`/rest/v1/${name}`),
    (route) => route.fulfill({ json }),
  );
await table("store_inventory_movements", movements);
await table("store_stock_levels", [
  { variant_id: uuid(101), min_quantity: 5, max_quantity: 20 },
  { variant_id: uuid(108), min_quantity: 2, max_quantity: 10 },
]);

const page = await context.newPage();
page.setDefaultTimeout(12_000);
const problems = [];
page.on("pageerror", (error) => problems.push(error.message));
const shot = async (name) => {
  if (!shots) return;
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${shots}/${name}.png` });
};
const open = async (query = "") => {
  await page.goto(`${origin}/dashboard/inventory${query}`);
  await page.getByText("ACEFAST M34").first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(400);
};
const setLanguage = async (lang) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const button = page.getByRole("button", { name: lang, exact: true });
  if (await button.count()) await button.click();
};

try {
  for (const lang of ["EN", "AR"]) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await open();
    await setLanguage(lang);
    for (const [width, height] of [
      [320, 844],
      [390, 844],
      [768, 1024],
      [984, 1990],
      [1440, 1000],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 1, `${lang} ${width} has no sideways scroll (${wide}px)`);
      await shot(`${lang.toLowerCase()}-${width}`);
    }
  }
  await setLanguage("EN");
  if (!onlyShots) {
    const row = (name) => page.locator(".sc-inv-group").filter({ hasText: name });
    const quantity = (scope) => scope.getByRole("spinbutton");
    await page.setViewportSize({ width: 390, height: 844 });
    await open();

    // Folded by default; a one-variant product shows its stock and its state once.
    assert.equal(await page.locator('.sc-inv-group-toggle[aria-expanded="true"]').count(), 0);
    const bank = row("ACEFAST M34");
    assert.equal(await bank.getByText("Low stock").count(), 1);
    await bank.getByText("Below min 5").waitFor();
    assert.equal(await quantity(bank).inputValue(), "3");
    assert.equal(await page.getByText("Default Title").count(), 0);
    assert.equal(await page.getByRole("region", { name: "List views" }).count(), 0);
    await page.getByText("22 variants").waitFor();

    // Finger-size controls on phones, tablets and a phone showing the desktop site.
    for (const width of [390, 984]) {
      await page.setViewportSize({ width, height: 844 });
      const small = await page
        .locator(".sc-inv-step, .sc-inv-more")
        .evaluateAll(
          (items) =>
            items
              .map((item) => item.getBoundingClientRect())
              .filter((box) => box.width < 44 || box.height < 44).length,
        );
      assert.equal(small, 0, `stock controls are at least 44px at ${width}px`);
    }
    await page.setViewportSize({ width: 390, height: 844 });

    // + writes one unit; the menu writes five.
    await bank.getByRole("button", { name: /^Increase stock for/ }).click();
    await page.waitForFunction(() => document.querySelector(".sc-inv-group input").value === "4");
    await bank.getByRole("button", { name: /^More actions/ }).click();
    assert.ok(await page.getByRole("menuitem", { name: /^Decrease stock by five/ }).isDisabled());
    await shot("en-390-menu");
    await page.getByRole("menuitem", { name: /^Increase stock by five/ }).click();
    await page.waitForFunction(() => document.querySelector(".sc-inv-group input").value === "9");
    assert.deepEqual(
      writes.map((item) => item.p_quantity_delta),
      [1, 5],
    );

    // Typing shows Save, and one click on it writes exactly once.
    await quantity(bank).fill("12");
    await shot("en-390-edit");
    await bank.getByRole("button", { name: /^Save quantity/ }).click();
    await bank.getByText("In stock").waitFor();
    assert.equal(writes.length, 3);
    assert.equal(writes[2].p_stock, 12);
    assert.equal(writes[2].p_expected_stock, 9);
    // Leaving the field saves too; an empty field never writes.
    await quantity(bank).fill("11");
    await quantity(bank).press("Enter");
    await bank.getByRole("button", { name: /^More actions/ }).waitFor();
    assert.equal(writes.length, 4);
    await quantity(bank).fill("");
    await quantity(bank).press("Enter");
    await page.getByText("Your edit has not been saved").waitFor();
    assert.equal(writes.length, 4);
    await page.getByRole("button", { name: "Discard edits" }).click();

    // Opening a row shows codes, levels and the last movement in short form.
    const charger = row("ACEFAST A119");
    await charger.locator(".sc-inv-group-toggle").click();
    await charger.getByText("2h ago").waitFor();
    await charger.getByText("6974316282457").waitFor();
    const phone = row("iPhone 17 Pro");
    await phone.locator(".sc-inv-group-toggle").click();
    assert.equal(await phone.getByRole("spinbutton").count(), 3);
    await phone.locator(".sc-inv-group-toggle").scrollIntoViewIfNeeded();
    await shot("en-390-open");
    await charger.getByRole("button", { name: /^View inventory history/ }).click();
    await page.getByRole("dialog").getByText("+6").first().waitFor();
    await page.keyboard.press("Escape");

    // The search stays reachable under the top bar.
    for (const width of [390, 984, 1440]) {
      await page.setViewportSize({ width, height: 700 });
      await page.evaluate(() => window.scrollTo(0, 700));
      await page.waitForTimeout(150);
      // Wide screens have no top bar, so the search sticks to the screen's edge.
      const gap = await page.evaluate(() => {
        const header = document.querySelector(".dashboard-header");
        const edge = header.getClientRects().length ? header.getBoundingClientRect().bottom : 0;
        return document.querySelector(".sc-inv-toolbar").getBoundingClientRect().top - edge;
      });
      assert.ok(gap >= -4 && gap <= 0.5, `search sticks under the header at ${width}px (${gap}px)`);
      await shot(`en-${width}-scrolled`);
    }

    // The tabs are the only stock filter and keep a limit typed by the user.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("spinbutton", { name: "Low stock threshold" }).fill("5");
    await page.getByRole("button", { name: /^Low stock/ }).click();
    await page.waitForTimeout(400);
    assert.deepEqual([pageRequests.at(-1).p_only_low, pageRequests.at(-1).p_threshold], [true, 5]);
    await page.getByRole("button", { name: /^Out of stock/ }).click();
    await page.waitForTimeout(400);
    assert.equal(pageRequests.at(-1).p_threshold, 0);
    await row("alfa").waitFor();
    await open();
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await shot("en-1440-dark");
  }
  assert.deepEqual(problems, []);
  console.log("PASS: inventory control");
} catch (error) {
  await page.screenshot({ path: `${shots || "/tmp"}/failure.png` });
  console.error(problems, page.url());
  throw error;
} finally {
  await browser.close();
}
