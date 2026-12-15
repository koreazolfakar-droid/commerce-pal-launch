import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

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

const presetsUrl = dataUrl(
  transpile(await read("../src/lib/specificationPresets.ts"), "presets.ts"),
);
const types = await import(
  dataUrl(
    transpile(await read("../src/dashboard/lib/productTypes.ts"), "productTypes.ts").replace(
      '"@/lib/specificationPresets"',
      JSON.stringify(presetsUrl),
    ),
  )
);
const presets = await import(presetsUrl);
const examples = await import(
  dataUrl(transpile(await read("../src/lib/productFormExamples.ts"), "productFormExamples.ts"))
);
const { latinNumberInput } = await import(
  dataUrl(transpile(await read("../src/lib/numberInput.ts"), "numberInput.ts"))
);
const { friendlyProductSaveError } = await import(
  dataUrl(
    transpile(await read("../src/dashboard/lib/productSaveErrors.ts"), "productSaveErrors.ts"),
  )
);
const [page, picker, setup, categoriesData, editorFields] = await Promise.all([
  read("../src/dashboard/pages/ProductFormPage.tsx"),
  read("../src/dashboard/components/products/ProductTypePicker.tsx"),
  read("../src/dashboard/components/products/ProductSpecificationSetup.tsx"),
  read("../src/dashboard/data/categories.ts"),
  read("../src/dashboard/components/products/ProductEditorFields.tsx"),
]);

test("hardware types keep bilingual specification templates and services stay lightweight", () => {
  const ids = types.PRODUCT_TYPES.map((type) => type.id);
  assert.equal(new Set(ids).size, ids.length, "type ids are unique");
  for (const required of ["smartphones", "headphones", "tvs", "scales", "power-banks"]) {
    assert.ok(ids.includes(required), required);
  }
  const serviceIds = ["alfa-recharge", "touch-recharge", "internet-bundles", "streaming-subscriptions", "gift-cards"];
  for (const type of types.PRODUCT_TYPES) {
    assert.ok(type.label && type.labelAr && type.icon, `${type.id} is labelled in both languages`);
    const template = types.productTypeTemplate(type.id);
    if (serviceIds.includes(type.id)) {
      assert.equal(template, null, `${type.id} does not need hardware specification fields`);
      assert.equal(type.variantOption, null);
      assert.equal(type.serialTracking, false);
      continue;
    }
    assert.ok(template?.sections.length, `${type.id} has fields`);
    for (const field of template.sections.flatMap((section) => section.fields)) {
      assert.ok(field.labelAr, `${type.id}:${field.key} has an Arabic label`);
    }
  }
});

test("only devices that need them get storage options and IMEI tracking", () => {
  const byId = (id) => types.productTypeById(id);
  assert.ok(byId("smartphones").variantOption);
  assert.equal(byId("smartphones").serialTracking, true);
  assert.equal(byId("headphones").variantOption, null);
  assert.equal(byId("headphones").serialTracking, false);
  assert.equal(byId("power-banks").variantOption.label, "Capacity");
  assert.equal(byId("scales").serialTracking, false);
  assert.equal(byId("tvs").serialTracking, true);
  assert.match(page, /const showVariantStorage =\s*!selectedProductType \|\|/);
  assert.match(
    page,
    /const showSerialTracking =\s*!selectedProductType \|\| selectedProductType\.serialTracking \|\| serialTracking/,
  );
});

test("type names read naturally inside English sentences", () => {
  assert.equal(types.productTypeInSentence(types.productTypeById("tvs")), "TV");
  assert.equal(types.productTypeInSentence(types.productTypeById("power-banks")), "power bank");
});

test("categories resolve to product types in English and Arabic", () => {
  const cases = [
    [{ name: "Phones", slug: "phones" }, "smartphones"],
    [{ name: "سماعات", slug: "سماعات" }, "headphones"],
    [{ name: "Smart TVs", slug: "smart-tvs" }, "tvs"],
    [{ name: "ميزان", slug: "ميزان" }, "scales"],
    [{ name: "Power Bank", slug: "power-bank" }, "power-banks"],
    [{ name: "Alfa Recharge", slug: "alfa-recharge" }, "alfa-recharge"],
    [{ name: "Touch Recharge", slug: "touch-recharge" }, "touch-recharge"],
    [{ name: "Internet Bundles", slug: "internet-bundles" }, "internet-bundles"],
    [{ name: "Streaming Subscriptions", slug: "streaming-subscriptions" }, "streaming-subscriptions"],
    [{ name: "Gift Cards", slug: "gift-cards" }, "gift-cards"],
  ];
  for (const [category, expected] of cases) {
    assert.equal(types.productTypeForCategory(category)?.id, expected, category.name);
  }
  assert.equal(types.productTypeForCategory(null), null);
});

test("the best matching category is active and already has fields", () => {
  const empty = { sections: [] };
  const filled = presets.specificationPresetById("headphones").template;
  const categories = [
    {
      id: "a",
      name: "Headphones (old)",
      slug: "headphones-old",
      active: false,
      specTemplate: filled,
    },
    { id: "b", name: "Headphones", slug: "headphones", active: true, specTemplate: empty },
    { id: "c", name: "Earbuds", slug: "earbuds", active: true, specTemplate: filled },
    { id: "d", name: "Phones", slug: "phones", active: true, specTemplate: filled },
  ];
  assert.equal(types.categoryForProductType("headphones", categories)?.id, "c");
  assert.equal(types.categoryForProductType("scales", categories), null);
});

test("picking a type prepares fields before they can be saved", () => {
  assert.match(page, /<ProductTypePicker/);
  assert.match(page, /attachDashboardCategorySpecTemplate\(categoryId, template\)/);
  assert.match(page, /createDashboardCategory\(\{/);
  assert.match(page, /changeCategory\(category\.id, template\)/);
  // An existing category template is never replaced from the product page.
  assert.match(categoriesData, /if \(current\.specTemplate\.sections\.length\) return current;/);
  assert.match(picker, /aria-pressed=/);
  assert.match(picker, /const serviceTypes = PRODUCT_TYPES\.filter/);
  assert.match(picker, /\.\.\.serviceTypes/);
  assert.match(picker, /More product types/);
  assert.match(setup, /data-state="ready"/);
  assert.match(page, /<ProductSpecificationSetup/);
});

test("Arabic digits are kept in number fields instead of silently dropped", () => {
  assert.equal(latinNumberInput("١٥٠"), "150");
  assert.equal(latinNumberInput("۱۲۳"), "123");
  assert.equal(latinNumberInput("٩٩٫٥"), "99.5");
  assert.equal(latinNumberInput("١٬٠٠٠"), "1000");
  assert.equal(latinNumberInput("-1"), "-1");
  assert.equal(latinNumberInput("12abc"), "12abc", "invalid input still reaches validation");
  assert.match(editorFields, /type=\{type === "number" \? "text" : type\}/);
  assert.match(editorFields, /latinNumberInput\(event\.target\.value\)/);
});

test("save failures are explained in merchant language", () => {
  const sku = friendlyProductSaveError(
    'Saving product failed: duplicate key value violates unique constraint "store_products_sku_key"',
    true,
  );
  assert.equal(sku.field, "sku");
  assert.match(sku.message, /SKU/);
  assert.doesNotMatch(sku.message, /duplicate key|constraint/);
  assert.match(friendlyProductSaveError("JWT expired", false).message, /session expired/);
  assert.match(friendlyProductSaveError("TypeError: Failed to fetch", true).message, /اتصال/);
  assert.equal(
    friendlyProductSaveError("Saving product failed: Save unavailable. Retry.", false).message,
    "Saving product failed: Save unavailable. Retry.",
  );
});

test("the editor speaks product language and saves with Ctrl/Cmd+S", () => {
  assert.doesNotMatch(
    page,
    /saved to Supabase|live Supabase catalog|Live Supabase product gallery/,
  );
  assert.match(page, /event\.ctrlKey \|\| event\.metaKey/);
  assert.match(page, /submitProduct\(id \? undefined : "Draft"\)/);
});

test("specification examples fit the product type instead of always describing a phone", () => {
  const example = (key, type, unit) =>
    examples.specificationFieldExample({ key, unit }, "en", type);
  assert.equal(example("display_size", undefined, "inches"), "6.7", "phones keep their examples");
  assert.equal(example("display_size", "tvs", "inches"), "55");
  assert.equal(example("display_resolution", "tvs"), "3840 × 2160 (4K)");
  assert.equal(example("display_size", "monitors", "inches"), "27");
  assert.doesNotMatch(example("operating_system", "laptops"), /Android/);
  const phone = presets.specificationPresetById("smartphones").template;
  const phoneScreen = new Set(
    ["display_size", "display_resolution", "display_type"].map((key) =>
      example(key, "smartphones"),
    ),
  );
  for (const id of ["tablets", "laptops", "monitors", "tvs", "smartwatches"]) {
    const keys = presets
      .specificationPresetById(id)
      .template.sections.flatMap((section) => section.fields.map((field) => field.key));
    for (const key of ["display_size", "display_resolution"]) {
      if (!keys.includes(key)) continue;
      assert.ok(
        !phoneScreen.has(example(key, id)),
        `${id}:${key} must not reuse the phone example`,
      );
    }
  }
  assert.ok(phone.sections.length);
});
