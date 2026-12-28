import assert from "node:assert/strict";
import { openVariantWindow, openVariantWindowFixture } from "./helpers/variant-window-fixture.mjs";

// The variant window asks for the options of the product's own type. All requests are intercepted.
const errors = [];
const shown = (dialog, label) =>
  dialog.getByLabel(label, { exact: true }).filter({ visible: true }).count();

async function check(name, fixture, run) {
  const opened = await openVariantWindowFixture(fixture);
  opened.page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  try {
    await opened.page.goto(opened.url);
    const dialog = await openVariantWindow(opened.page);
    await run({ ...opened, dialog });
    console.log(`ok - ${name}`);
  } finally {
    await opened.browser.close();
  }
}

await Promise.all([
  check(
    "earbuds: own fields, no phone fields, the saved RAM stays, and all of it is saved",
    { category: "wireless-earbuds", title: "AirPods 4", options: { color: "White", RAM: "8GB" } },
    async ({ page, dialog, batches }) => {
      for (const label of ["Connection type", "Noise cancellation", "Charging port"])
        assert.equal(await shown(dialog, label), 1, label);
      for (const label of ["Storage / capacity", "SIM Type", "Network Type", "Region"])
        assert.equal(await shown(dialog, label), 0, label);
      assert.equal(
        await shown(dialog, "RAM"),
        1,
        "a saved value outside the type is visible without opening a section",
      );
      await dialog.getByLabel("RAM", { exact: true }).fill("");
      assert.equal(await shown(dialog, "RAM"), 1, "an emptied field does not vanish while typing");
      await dialog.getByLabel("RAM", { exact: true }).fill("8GB");

      await dialog.getByLabel("Connection type", { exact: true }).focus();
      await dialog.getByRole("button", { name: "Wireless", exact: true }).click();
      assert.equal(
        await dialog.getByLabel("Connection type", { exact: true }).inputValue(),
        "Wireless",
      );
      await dialog.getByLabel("Charging port", { exact: true }).fill("My own port");
      await dialog.getByLabel("Noise cancellation", { exact: true }).fill("   ");
      await dialog.getByLabel("Variant title", { exact: true }).fill("");

      // A custom name that already has a field is refused aloud; one without a field is accepted.
      await dialog.getByLabel("Custom option name", { exact: true }).fill("charging port");
      await dialog.getByLabel("Custom option value", { exact: true }).fill("Lightning");
      await dialog.getByRole("button", { name: "Add option", exact: true }).click();
      await page
        .getByText("This option already has its own field above.", { exact: true })
        .first()
        .waitFor();
      await dialog.getByLabel("Custom option name", { exact: true }).fill("storage");
      await dialog.getByLabel("Custom option value", { exact: true }).fill("4GB");
      await dialog.getByRole("button", { name: "Add option", exact: true }).click();
      assert.equal(
        await dialog.getByLabel("Storage / capacity", { exact: true }).inputValue(),
        "4GB",
      );
      await dialog.getByLabel("Storage / capacity", { exact: true }).fill("");

      await dialog.getByRole("button", { name: "Save variant", exact: true }).click();
      await page.getByText("Variant updated.", { exact: true }).first().waitFor();
      assert.deepEqual(batches[0][0].p_options, {
        color: "White",
        RAM: "8GB",
        "Connection type": "Wireless",
        "Charging port": "My own port",
      });
      assert.equal(batches[0][0].p_title, "White / Wireless / My own port");
    },
  ),
  check(
    "cable: one Length whatever its spelling",
    { category: "cable", title: "Anker cable", options: { color: "Black", length: "1m" } },
    async ({ page, dialog, batches }) => {
      assert.equal(await dialog.getByLabel("Length", { exact: true }).inputValue(), "1m");
      await dialog.getByLabel("Length", { exact: true }).fill("2m");
      await dialog.getByRole("button", { name: "Save variant", exact: true }).click();
      await page.getByText("Variant updated.", { exact: true }).first().waitFor();
      assert.deepEqual(batches[0][0].p_options, { color: "Black", Length: "2m" });
      await dialog.getByRole("button", { name: "Close variant editor", exact: true }).click();
      await page.locator("#product-variants").getByText("Length: 2m", { exact: true }).waitFor();
    },
  ),
  check(
    "laptop in Arabic",
    { category: "laptops", title: "IdeaPad", options: { color: "Silver" }, lang: "ar" },
    async ({ dialog }) => {
      for (const label of [
        "التخزين / السعة",
        "الذاكرة RAM",
        "المعالج",
        "بطاقة الرسوميات",
        "حجم الشاشة",
        "توزيع لوحة المفاتيح",
      ])
        assert.equal(await shown(dialog, label), 1, label);
      assert.equal(await shown(dialog, "نوع الشريحة"), 0);
      await dialog.getByText("الخانات حسب نوع المنتج: لابتوب", { exact: true }).waitFor();
    },
  ),
  check(
    "phone keeps storage, RAM, region, SIM and network, and fits a 360px screen",
    {
      category: "smartphone",
      title: "Galaxy",
      options: { Color: "Black", Storage: "256GB", Configuration: "256GB / 8GB RAM" },
    },
    async ({ page, dialog }) => {
      for (const label of [
        "Storage / capacity",
        "RAM",
        "Region",
        "SIM Type",
        "Network Type",
        "Configuration",
      ])
        assert.equal(await shown(dialog, label), 1, label);
      assert.equal(
        await dialog.getByLabel("Storage / capacity", { exact: true }).inputValue(),
        "256GB",
      );
      await page.setViewportSize({ width: 360, height: 780 });
      await dialog.getByLabel("SIM Type", { exact: true }).focus();
      assert.ok(
        await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
        "no sideways scroll at 360px",
      );
    },
  ),
  check(
    "video game: no color or storage",
    { category: "playstation-games", title: "FC 27", options: { Title: "Default Title" } },
    async ({ dialog }) => {
      for (const label of ["Platform", "Edition", "Region"])
        assert.equal(await shown(dialog, label), 1, label);
      assert.equal(await shown(dialog, "Storage / capacity"), 0);
      assert.equal(await dialog.getByText("Color", { exact: true }).count(), 0);
    },
  ),
  check(
    "power bank asks for capacity",
    { category: "power-bank", title: "Anker", options: { storage: "10,000" } },
    async ({ dialog }) => {
      assert.equal(await dialog.getByLabel("Capacity", { exact: true }).inputValue(), "10,000");
      assert.equal(await shown(dialog, "Power"), 1);
    },
  ),
  check(
    "unknown type keeps today's fields",
    { category: "power-stations", title: "EcoFlow", options: { Title: "Default Title" } },
    async ({ dialog }) => {
      assert.equal(await shown(dialog, "Storage / capacity"), 1);
      assert.equal(await shown(dialog, "RAM"), 0, "still folded, as before");
      await dialog.getByText("Condition and additional options", { exact: true }).click();
      for (const label of ["RAM", "Region", "SIM Type", "Network Type"])
        assert.equal(await shown(dialog, label), 1, label);
    },
  ),
]);
assert.deepEqual(errors, []);
