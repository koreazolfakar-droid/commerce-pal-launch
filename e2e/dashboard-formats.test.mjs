import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Arabic dashboard numbers use Western digits and money reads $1,149.00", () => {
  const ar = "ar-u-nu-latn";
  assert.equal((1234.5).toLocaleString(ar), "1,234.5");
  const date = new Date("2026-12-21T18:00:00Z").toLocaleString(ar, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Beirut",
  });
  assert.match(date, /^21 \S+ 2026$/);
  assert.doesNotMatch(date, /[\u0660-\u0669]/);
  assert.equal(
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(1149),
    "$1,149.00",
  );
});

test("dashboard pages share one formatter instead of per-page Arabic locales", async () => {
  const format = await read("src/dashboard/lib/format.ts");
  assert.match(format, /lang === "ar" \? "ar-u-nu-latn" : "en-US"/);
  assert.match(format, /export const MONEY_LOCALE = "en-US";/);
  for (const file of [
    "src/dashboard/pages/DashboardHomePage.tsx",
    "src/dashboard/pages/AnalyticsPage.tsx",
    "src/dashboard/pages/CustomersPage.tsx",
    "src/dashboard/pages/CustomerDetailPage.tsx",
    "src/dashboard/pages/SalesPage.tsx",
    "src/dashboard/pages/ProductsPage.tsx",
    "src/dashboard/pages/ProcurementAnalyticsPage.tsx",
    "src/dashboard/components/analytics/AnalyticsContext.tsx",
    "src/dashboard/components/analytics/AnalyticsCharts.tsx",
    "src/dashboard/components/analytics/ProductPerformance.tsx",
  ]) {
    const source = await read(file);
    assert.doesNotMatch(source, /lang === "ar" \? "ar(-LB)?" : "en-US"/, file);
    assert.doesNotMatch(source, /NumberFormat\(locale, \{\s*style: "currency"/, file);
  }
  const orders = await read("src/dashboard/lib/orderWorkspace.ts");
  assert.match(orders, /formatDate\(value: string, lang: "en" \| "ar" = "en"\)/);
  assert.match(orders, /lang === "ar" \? "ar-u-nu-latn" : "en-US"/);
  assert.doesNotMatch(orders, /toLocaleString\(\[\]/);
});

test("recent movements read as relative time, older ones as a short date", async () => {
  const { formatShortTime } = await import("../src/dashboard/lib/format.ts");
  const now = Date.parse("2026-12-27T12:00:00Z");
  const at = (value) => formatShortTime(value, "en", now);
  assert.equal(at("2026-12-27T10:00:00Z"), "2h ago");
  assert.equal(at("2026-12-24T12:00:00Z"), "3d ago");
  assert.equal(at("2026-11-28T12:00:00Z"), "Nov 28");
  assert.equal(at("2025-11-28T12:00:00Z"), "Nov 28, 2025");
  // A device clock slightly behind the server never shows a future time.
  assert.equal(at("2026-12-27T12:01:00Z"), "now");
  assert.doesNotMatch(formatShortTime("2026-11-28T12:00:00Z", "ar", now), /[\u0660-\u0669]/);
  assert.equal(at("not a date"), "not a date");
});
