import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Digital services (Alfa, Touch, internet bundles, streaming, gift cards) are
// sold by package. Their add-product page must not ask for phone-style
// details, and its publish review must agree with what publishing accepts.

function transpile(source, fileName) {
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  assert.equal(diagnostics?.length ?? 0, 0);
  return outputText;
}
const dataUrl = (js) => `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`;
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const presetsUrl = dataUrl(transpile(await read("../src/lib/specificationPresets.ts"), "presets.ts"));
const types = await import(
  dataUrl(
    transpile(await read("../src/dashboard/lib/productTypes.ts"), "productTypes.ts").replace(
      '"@/lib/specificationPresets"',
      JSON.stringify(presetsUrl),
    ),
  ),
);
const examples = await import(
  dataUrl(transpile(await read("../src/lib/productFormExamples.ts"), "productFormExamples.ts")),
);
const readiness = await import(
  dataUrl(transpile(await read("../src/dashboard/lib/productPublishReadiness.ts"), "readiness.ts")),
);
const [page, editorFields, packagesEditor, productManagement] = await Promise.all([
  read("../src/dashboard/pages/ProductFormPage.tsx"),
  read("../src/dashboard/components/products/ProductEditorFields.tsx"),
  read("../src/dashboard/components/products/ServicePackagesEditor.tsx"),
  read("../src/dashboard/data/productManagement.ts"),
]);

const SERVICES = ["alfa-recharge", "touch-recharge", "internet-bundles", "streaming-subscriptions", "gift-cards"];
const PHONE = /Samsung|Galaxy|Android|256 ?GB|Smartphone|هواتف|هاتف/i;

// Collection titles in the store on 2026-12-16 (read-only query).
const LIVE_COLLECTIONS = [
  "Samsung", "ACEFAST", "Anker UGREEN Chargers", "Chargers", "OnePlus Phones", "Smartphones", "Backpacks",
  "Home page", "Laptop - Dell", "Laptops", "Smart Watches", "Tablets", "Anker Power Banks", "Apple",
  "Laptop - Lenovo", "Apple iPhone", "Power Banks", "Redmi", "Xiaomi • Redmi • POCO (All)", "Charging Cables",
  "iPhone 17 Series", "Xiaomi Phones", "Homepage Hero", "iPhone 16 Series", "POCO", "UGREEN",
  "الأجهزة المستعملة", "Wireless Earbuds", "Xiaomi", "Anker", "هواتف TECNO الجديدة", "Anker Earbuds", "Oppo", "Alfa",
];

const baseReview = {
  validationErrors: {},
  invalidSpecifications: [],
  isNew: true,
  hasPublishImage: true,
  hasAnyImage: true,
  publishImageSource: "package",
  description: "",
  brandId: "",
  brandApplies: false,
  categoryId: "alfa",
  sku: "service",
  barcode: "",
  seoTitle: "",
  seoDescription: "",
  stock: "1",
  specificationFields: 0,
  filledSpecifications: 0,
};

test("a package with no name or price is a publish blocker, as publishing refuses it", () => {
  const result = readiness.buildProductPublishReadiness({
    ...baseReview,
    isService: true,
    servicePackages: {
      listIssue: null,
      invalid: [
        { index: 0, field: "label", message: "Name the package.", messageAr: "اكتب اسم الباقة." },
        { index: 0, field: "price", message: "Set the package price.", messageAr: "حطّ سعر الباقة." },
      ],
    },
  });
  assert.equal(result.canPublish, false);
  assert.deepEqual(result.blockers.map((issue) => [issue.titleEn, issue.sectionId, issue.fieldKey, issue.detailAr]), [
    ["Package 1 · Name", "product-variants", "package:0:label", "اكتب اسم الباقة."],
    ["Package 1 · Price", "product-variants", "package:0:price", "حطّ سعر الباقة."],
  ]);
  assert.equal(result.checksPassed, result.checksTotal - 1);
});

test("a service with no package at all cannot publish", () => {
  const result = readiness.buildProductPublishReadiness({
    ...baseReview,
    isService: true,
    servicePackages: { listIssue: "empty", invalid: [] },
  });
  assert.equal(result.canPublish, false);
  assert.equal(result.blockers[0].titleEn, "Packages");
});

test("a ready service passes every check, and gets no barcode or search tips", () => {
  const result = readiness.buildProductPublishReadiness({
    ...baseReview,
    isService: true,
    servicePackages: { listIssue: null, invalid: [] },
  });
  assert.equal(result.canPublish, true);
  assert.equal(result.checksPassed, result.checksTotal);
  const tips = result.recommendations.map((issue) => issue.id);
  assert.ok(!tips.includes("barcode"), "a service has no barcode");
  assert.ok(!tips.includes("seo"), "the store uses the service name when SEO is empty");
});

test("devices keep their barcode and search tips", () => {
  const result = readiness.buildProductPublishReadiness({
    ...baseReview,
    publishImageSource: "product",
    brandApplies: true,
    sku: "SKU-1",
  });
  const tips = result.recommendations.map((issue) => issue.id);
  assert.ok(tips.includes("barcode"));
  assert.ok(tips.includes("seo"));
});

test("every service's examples fit the service, not a phone", () => {
  for (const id of SERVICES) {
    for (const lang of ["ar", "en"]) {
      for (const key of ["seoTitle", "seoDescription", "tags", "productType", "categoryId", "categorySearch", "collectionSearch", "packageLabel", "packageGroup", "packagePrice"]) {
        const value = examples.productFormExample(key, lang, id);
        assert.ok(value, `${id} ${lang} ${key} has an example`);
        assert.doesNotMatch(value, PHONE, `${id} ${lang} ${key}: ${value}`);
      }
    }
  }
  assert.match(examples.productFormExample("seoDescription", "en", "streaming-subscriptions"), /Netflix/);
  assert.match(examples.productFormExample("packageLabel", "en", "gift-cards"), /\$25/);
  assert.match(examples.productFormExample("packageLabel", "ar", "internet-bundles"), /10 GB/);
  // Alfa and Touch have no brand section, so no brand example either.
  assert.match(examples.productFormExample("brandSearch", "en", "streaming-subscriptions"), /Netflix/);
});

test("services list the collections about them first; device collections wait", () => {
  const fits = (typeId, categoryName) =>
    LIVE_COLLECTIONS.filter((title) => types.collectionFitsType(title, types.productTypeById(typeId), categoryName));
  assert.deepEqual(fits("alfa-recharge", "Alfa"), ["Alfa"]);
  assert.deepEqual(fits("internet-bundles", "Internet bundles"), []);
  assert.deepEqual(fits("gift-cards", "Digital gift cards"), []);
  assert.ok(types.collectionFitsType("Touch", types.productTypeById("touch-recharge"), null));
  assert.ok(types.collectionFitsType("بطاقات هدايا", types.productTypeById("gift-cards"), null));
  assert.ok(!types.collectionFitsType("Apple", types.productTypeById("gift-cards"), null));
});

test("the form wires the service examples, optional name and hidden type field", () => {
  assert.match(page, /required=\{!servicePackagesMode\}/);
  assert.match(page, /const saveTitle = form\.title\.trim\(\) \? form\.title : serviceDefaultTitle;/);
  assert.match(page, /validateProductDraft\(\{ \.\.\.form, title: effectiveTitle \}/);
  assert.match(page, /id: "product-information", label: "General", complete: Boolean\(effectiveTitle\.trim\(\)\)/);
  assert.match(page, /for \(const chunk of chunkVariantBatch\(batchEntries\)\)/);
  assert.match(page, /saveAdvancedVariantBatch\(productId, chunk, \{ refresh: false \}\)/);
  assert.match(page, /finally \{[\s\S]*?if \(wrote\) refreshDashboardProductVariantCache\(\);/);
  assert.match(productManagement, /save_store_advanced_variants/);
  assert.match(productManagement, /options: \{ refresh\?: boolean \}/);
  assert.match(packagesEditor, /data-product-field=\{fieldKey\}/);
  assert.match(page, /servicePackagesMode \? null : \(\s+<Field\s+label=\{t\("Product type"\)\}/);
  assert.match(page, /typeExample\("categorySearch"\)/);
  assert.match(page, /typeExample\("brandSearch"\)/);
  assert.match(page, /typeExample\("collectionSearch"\)/);
  assert.match(page, /typeExample\("packageLabel"\)/);
  assert.match(page, /isService: servicePackagesMode,\s+servicePackages: servicePackagesMode \? servicePackageReview : undefined,/);
  assert.match(page, /Show all collections/);
  assert.match(editorFields, /const isRequired = required \?\? \["title", "price", "stock"\]/);
  assert.match(packagesEditor, /examples\?\.label/);
  assert.doesNotMatch(page, /Search e\.g\. Smartphones/);
});
