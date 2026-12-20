// Before/after evidence for the add-product fixes (hidden categories, the
// "fields added" message, the phone header). Synthetic data only; every
// request to the backend is intercepted, nothing reaches a real store.
import { mkdir } from "node:fs/promises";
import { createDashboardBrowser } from "../helpers/dashboard-browser.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const out = process.env.SHOTS_DIR || "/tmp/add-product-shots";
await mkdir(out, { recursive: true });
const { browser, context, id: userId } = await createDashboardBrowser();
const now = new Date().toISOString();
const categories = [
  { id: "00000000-0000-4000-8000-0000000000a1", name: "Smartphone", slug: "smartphone", is_active: true, sort_order: 1, spec_template: { sections: [] } },
  { id: "00000000-0000-4000-8000-0000000000a2", name: "Alfa", name_ar: "الفا", slug: "a", is_active: true, sort_order: 2, spec_template: { sections: [] } },
  { id: "00000000-0000-4000-8000-0000000000a3", name: "Internet bundles", name_ar: "باقات إنترنت", slug: "internet-bundles", is_active: false, sort_order: 3, spec_template: { sections: [] } },
];
const writes = [];
await context.route("**/rest/v1/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const name = url.pathname.split("/").at(-1);
  const json = (value) => route.fulfill({ json: value, headers: { "content-range": "0-0/1" } });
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
  if (name.startsWith("update_store_category")) {
    writes.push(name);
    return json(null);
  }
  return json([]);
});
const page = await context.newPage();
await page.emulateMedia({ reducedMotion: "reduce" });
const open = async () => {
  await page.goto(`${origin}/dashboard/products/new`);
  await page.getByLabel("Title", { exact: true }).waitFor();
  await page.waitForTimeout(400);
};

// 1-2. Phone: top of the page, then the save bar above the bottom navigation.
await page.setViewportSize({ width: 390, height: 844 });
await open();
await page.screenshot({ path: `${out}/1-phone-top.png` });
await page.evaluate(() => scrollTo(0, 700));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/2-phone-save-bar.png` });

// 3. Internet bundle: its only category is hidden from the store.
await page.setViewportSize({ width: 1280, height: 900 });
await open();
await page.getByRole("button", { name: /^Internet bundle/ }).click();
await page.waitForTimeout(800);
await page.locator("#product-type-picker").screenshot({ path: `${out}/3-internet-hidden-category.png` });

// 4. Alfa recharge: a service without ready-made fields. Shows any toast.
await open();
await page.getByRole("button", { name: /^Alfa recharge/ }).click();
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/4-alfa-message.png` });

console.log(JSON.stringify({ out, writes }));
await browser.close();
