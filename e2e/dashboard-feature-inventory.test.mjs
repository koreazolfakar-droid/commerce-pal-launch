// Guards the dashboard against losing a page while it is reorganised.
// Every route and every navigation label that exists today is listed here;
// a change that drops one fails until this list is updated on purpose.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const routes = readFileSync(new URL("src/dashboard/config/routes.tsx", root), "utf8");
const i18n = readFileSync(new URL("src/dashboard/i18n.ts", root), "utf8");
const uiArabic = readFileSync(new URL("src/dashboard/uiTranslations.ts", root), "utf8");
const careArabic = readFileSync(new URL("src/dashboard/care/i18n.ts", root), "utf8");

const DASHBOARD_ROUTES = [
  "/dashboard",
  "/dashboard/analytics",
  "/dashboard/orders",
  "/dashboard/sales",
  "/dashboard/pos",
  "/dashboard/invoices",
  "/dashboard/billing-settings",
  "/dashboard/products/new",
  "/dashboard/products",
  "/dashboard/collections",
  "/dashboard/categories",
  "/dashboard/inventory",
  "/dashboard/procurement",
  "/dashboard/purchase-orders/new",
  "/dashboard/purchase-orders",
  "/dashboard/receiving",
  "/dashboard/receiving-scan",
  "/dashboard/suppliers",
  "/dashboard/customers",
  "/dashboard/homepage",
  "/dashboard/deals",
  "/dashboard/homepage/hero",
  "/dashboard/homepage/section-banners",
  "/dashboard/homepage/ad-cards",
  "/dashboard/brands",
  "/dashboard/navigation",
  "/dashboard/promotions",
  "/dashboard/marketing",
  "/dashboard/coupons",
  "/dashboard/seo",
  "/dashboard/messages",
  "/dashboard/reviews",
  "/dashboard/media",
  "/dashboard/users",
  "/dashboard/activity",
  "/dashboard/security",
  "/dashboard/settings",
  "/dashboard/care",
  "/dashboard/care/new",
  "/dashboard/care/setup",
  "/dashboard/care/settings",
];

// Detail and edit pages reached from a list rather than the menu.
const DETAIL_PAGES = [
  "OrderDetailPage",
  "InvoiceDetailPage",
  "CustomerDetailPage",
  "CollectionDetailPage",
  "PurchaseOrderDetailPage",
  "PurchaseOrderEditPage",
  "ReceivingDetailPage",
  "ProductFormPage",
];

const NAVIGATION_LABELS = [
  "Dashboard",
  "Analytics",
  "Point of sale",
  "Orders",
  "Invoices",
  "Customers",
  "Messages",
  "Sales",
  "Inventory",
  "Purchase Orders",
  "Receiving",
  "Suppliers",
  "Procurement",
  "Add New Product",
  "Products",
  "Brands",
  "Collections",
  "Categories",
  "Homepage",
  "Deals",
  "Hero banners",
  "Section banners",
  "Ad cards",
  "Navigation",
  "Media library",
  "Promotions",
  "Campaigns",
  "Coupons",
  "SEO",
  "Reviews",
  "Users",
  "Activity logs",
  "Security",
  "Billing settings",
  "Settings",
  "Repairs",
  "New repair",
  "Repair setup",
  "Repair settings",
];

const arabicEntry = (label) => {
  const key = /^[A-Za-z]+$/.test(label)
    ? `(?:${label}|"${label}")`
    : `"${label.replace(/[&]/g, "\\$&")}"`;
  const pattern = new RegExp(`^\\s*${key}:\\s*"([^"]*)"`, "m");
  const arabicBlock = i18n.slice(i18n.indexOf("  ar: {"));
  return (
    arabicBlock.match(pattern)?.[1] ??
    uiArabic.match(pattern)?.[1] ??
    careArabic.match(pattern)?.[1] ??
    null
  );
};

test("every dashboard route still exists", () => {
  const paths = new Set(
    [...routes.matchAll(/\bpath:\s*"(\/dashboard[^"]*)"/g)].map((match) => match[1]),
  );
  for (const path of DASHBOARD_ROUTES) assert.ok(paths.has(path), `route ${path} was removed`);
});

test("every detail and edit page still exists", () => {
  for (const name of DETAIL_PAGES)
    assert.ok(existsSync(new URL(`src/dashboard/pages/${name}.tsx`, root)), `${name} was removed`);
});

test("every navigation label is still reachable", () => {
  const labels = new Set([...routes.matchAll(/label:\s*"([^"]+)"/g)].map((match) => match[1]));
  for (const label of NAVIGATION_LABELS)
    assert.ok(labels.has(label), `navigation item ${label} was removed`);
});

test("every navigation label has an Arabic name", () => {
  const missing = NAVIGATION_LABELS.filter((label) => {
    const arabic = arabicEntry(label);
    return !arabic || !/[\u0600-\u06FF]/.test(arabic);
  });
  assert.deepEqual(missing, []);
});

// The Brands page sat behind the group's "+2" while "Categories & brands" opened
// only the categories, so it looked deleted.
test("Brands shows in the menu without opening a group, and no entry borrows its name", () => {
  const group = routes.match(/label: "Products & stock",\s*visible: (\d+),\s*items: (\[[^\]]*\])/);
  assert.ok(group, "Products & stock group not found");
  const shown = JSON.parse(group[2]).slice(0, Number(group[1]));
  for (const label of ["Products", "Inventory", "Categories", "Brands", "Collections"])
    assert.ok(shown.includes(label), `${label} is hidden behind the group's "+N"`);
  const sidebar = readFileSync(
    new URL("src/dashboard/components/layout/DashboardSidebar.tsx", root),
    "utf8",
  );
  assert.doesNotMatch(sidebar, /"\/dashboard\/categories": "[^"]*brands/i);
});
