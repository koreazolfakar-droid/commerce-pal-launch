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
  assert.deepEqual(
    types.PRODUCT_TYPES.filter((type) => types.isServiceType(type)).map((type) => type.id),
    serviceIds,
    "exactly these types are digital services",
  );
  for (const type of types.PRODUCT_TYPES) {
    assert.ok(type.label && type.labelAr && type.icon, `${type.id} is labelled in both languages`);
    const template = types.productTypeTemplate(type.id);
    if (types.isServiceType(type)) {
      assert.notEqual(type.icon, "Package", `${type.id} has its own icon, not the fallback box`);
      assert.match(picker, new RegExp(`^  ${type.icon},$`, "m"), `${type.icon} is drawn by the picker`);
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
    // A kind with its own rule (phone: offered; card/headphones: hidden)
    // decides first; "general" keeps the product type's rule.
    /const showSerialTracking =\s*kind\.serialTracking !== undefined\s*\? kind\.serialTracking \|\| serialTracking\s*: !selectedProductType \|\| selectedProductType\.serialTracking \|\| serialTracking/,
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
});

test("existing service categories are recognised by Arabic or English names, so picking never duplicates them", () => {
  const cases = [
    [{ name: "تعبئة ألفا", slug: "تعبئة-ألفا" }, "alfa-recharge"],
    [{ name: "كروت الفا", slug: "cat-17" }, "alfa-recharge"],
    [{ name: "Alfa credit", slug: "alfa-credit" }, "alfa-recharge"],
    [{ name: "تشريج تاتش", slug: "x" }, "touch-recharge"],
    [{ name: "Touch Cards", slug: "touch-cards" }, "touch-recharge"],
    [{ name: "باقات انترنت", slug: "باقات-انترنت" }, "internet-bundles"],
    [{ name: "Data bundles", slug: "data-bundles" }, "internet-bundles"],
    [{ name: "اشتراكات رقمية", slug: "subs" }, "streaming-subscriptions"],
    [{ name: "Streaming", slug: "streaming" }, "streaming-subscriptions"],
    [{ name: "بطاقات هدايا", slug: "بطاقات-هدايا" }, "gift-cards"],
    [{ name: "Gift Cards", slug: "giftcards" }, "gift-cards"],
    // A category created next to an existing slug gets a numeric suffix.
    [{ name: "Something else", slug: "gift-cards-2" }, "gift-cards"],
    [{ name: "Something else", slug: "Alfa-Recharge" }, "alfa-recharge"],
    // The live store's active category is named just "Alfa" with the slug "a".
    [{ name: "Alfa", slug: "a" }, "alfa-recharge"],
    [{ name: "ألفا", slug: "ألفا" }, "alfa-recharge"],
    [{ name: "الفا", slug: "cat-3" }, "alfa-recharge"],
    [{ name: "تاتش", slug: "تاتش" }, "touch-recharge"],
  ];
  for (const [category, expected] of cases) {
    assert.equal(types.productTypeForCategory(category)?.id, expected, category.name);
  }
  const existing = [
    { id: "phones", name: "Smartphones", slug: "smartphones", active: true, specTemplate: { sections: [] } },
    { id: "gifts", name: "بطاقات هدايا", slug: "بطاقات-هدايا", active: true, specTemplate: { sections: [] } },
  ];
  assert.equal(types.categoryForProductType("gift-cards", existing)?.id, "gifts");
  assert.equal(types.categoryForProductType("alfa-recharge", existing), null);
  // An active "Alfa" category wins over an inactive "Alfa recharge" one.
  const alfa = [
    { id: "old", name: "Alfa recharge", slug: "alfa-recharge", active: false, specTemplate: { sections: [] } },
    { id: "live", name: "Alfa", slug: "a", active: true, specTemplate: { sections: [] } },
  ];
  assert.equal(types.categoryForProductType("alfa-recharge", alfa)?.id, "live");
});

const emptyTemplate = { sections: [] };
const telecom = { id: "telecom", name: "Telecom", slug: "a", active: true, specTemplate: emptyTemplate };

test("a product in a shared telecom category keeps the service type it was saved with", () => {
  // The saved product type is the only thing that tells the services apart there.
  assert.equal(types.productTypeForProduct(telecom, "Alfa recharge")?.id, "alfa-recharge");
  assert.equal(types.productTypeForProduct(telecom, "Touch recharge")?.id, "touch-recharge");
  assert.equal(types.productTypeForProduct(telecom, "Internet bundle")?.id, "internet-bundles");
  assert.equal(
    types.productTypeForProduct({ name: "اتصالات", slug: "اتصالات" }, "Alfa recharge")?.id,
    "alfa-recharge",
  );
  assert.equal(types.productTypeForProduct(telecom, ""), null);
  assert.equal(types.productTypeForProduct(telecom, "Smartphones"), null);
});

test("outside a telecom category the category alone decides the type", () => {
  assert.equal(
    types.productTypeForProduct({ name: "Smartphones", slug: "smartphones" }, "Alfa recharge")?.id,
    "smartphones",
  );
  assert.equal(types.productTypeForProduct({ name: "Offers", slug: "offers" }, "Alfa recharge"), null);
  assert.equal(types.productTypeForProduct(null, "Alfa recharge"), null);
});

test("picking a telecom service uses the visible telecom category, not a hidden leftover one", () => {
  const hiddenAlfa = { id: "old", name: "Alfa recharge", slug: "alfa-recharge", active: false, specTemplate: emptyTemplate };
  const visibleAlfa = { ...hiddenAlfa, id: "own", active: true };
  assert.equal(types.categoryForProductType("alfa-recharge", [hiddenAlfa, telecom])?.id, "telecom");
  assert.equal(types.categoryForProductType("touch-recharge", [telecom])?.id, "telecom");
  // A visible category of its own still wins over the shared one.
  assert.equal(types.categoryForProductType("alfa-recharge", [telecom, visibleAlfa])?.id, "own");
  assert.equal(types.categoryForProductType("gift-cards", [telecom]), null);
});

test("the product form and the type picker read the type from the product, not only its category", async () => {
  const form = await read("../src/dashboard/pages/ProductFormPage.tsx");
  const picker = await read("../src/dashboard/components/products/ProductTypePicker.tsx");
  assert.match(form, /productTypeForProduct\(selectedCategory, form\.productType\)/);
  assert.match(form, /selectedProductType=\{form\.productType/);
  assert.match(picker, /productTypeForProduct\(selectedCategory, selectedProductType\)/);
});

test("service matching never takes over hardware categories", () => {
  const hardware = [
    [{ name: "Chargers", slug: "chargers" }, "chargers"],
    [{ name: "شواحن", slug: "شواحن" }, "chargers"],
    [{ name: "Memory cards", slug: "memory-cards" }, "storage-media"],
    [{ name: "Routers", slug: "routers" }, "routers"],
  ];
  for (const [category, expected] of hardware) {
    assert.equal(types.productTypeForCategory(category)?.id, expected, category.name);
  }
  for (const name of ["Touch screen protectors", "Internet routers", "Alfa internet", "Touch", "Cards", "Subscriptions"]) {
    assert.equal(types.productTypeForCategory({ name, slug: name })?.id ?? null, null, name);
  }
  for (const type of types.PRODUCT_TYPES.filter((entry) => types.isServiceType(entry))) {
    for (const alias of type.aliases ?? []) {
      assert.equal(presets.recommendSpecificationPreset(alias), null, `${alias} is not a hardware preset`);
    }
    assert.ok(type.categoryLabel || type.label, `${type.id} names its category`);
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
  // One labelled field opens a popup of icon tiles; services sit in their own
  // group and every type is offered.
  assert.match(picker, /<label htmlFor=\{selectId\}>/);
  assert.match(picker, /data-testid="product-type-select"\s+aria-haspopup="dialog"/);
  assert.match(picker, /const SERVICE_TYPES = PRODUCT_TYPES\.filter\(\(type\) => isServiceType\(type\)\)/);
  assert.match(picker, /const HARDWARE_TYPES = PRODUCT_TYPES\.filter\(\(type\) => !isServiceType\(type\)\)/);
  assert.match(picker, /aria-label=\{ar \? "منتجات" : "Products"\} className="dashboard-type-grid">\s+\{HARDWARE_TYPES\.map\(tile\)\}/);
  assert.match(picker, /aria-label=\{ar \? "خدمات رقمية" : "Digital services"\} className="dashboard-type-grid">\s+\{SERVICE_TYPES\.map\(tile\)\}/);
  assert.match(picker, /<ProductTypeIcon name=\{type\.icon\} className="dashboard-type-tile-icon" \/>/);
  assert.match(picker, /role="radio"\s+aria-checked=\{selected\}/);
  // The service hint is shown only for services, never for a hardware type without fields.
  assert.match(picker, /selectedType && selectedCategory && selectedService && !locked \?/);
  assert.match(setup, /data-state="service"/);
  assert.match(page, /type\.categoryLabel \?\? type\.label/);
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

test("each type shows only its own sections of the add-product page", () => {
  const hidden = (id) => [...(types.productTypeById(id).hiddenSections ?? [])].sort();
  // Packages carry their own images, so services hide the product gallery too.
  const serviceOnly = ["condition", "media", "shipping", "specifications", "warranty"];
  // Alfa and Touch: the operator is the type, so no brand either.
  assert.deepEqual(hidden("alfa-recharge"), ["brand", ...serviceOnly]);
  assert.deepEqual(hidden("touch-recharge"), ["brand", ...serviceOnly]);
  // Bundles, streaming and gift cards can name a brand (Alfa, Netflix, Apple).
  for (const id of ["internet-bundles", "streaming-subscriptions", "gift-cards"])
    assert.deepEqual(hidden(id), serviceOnly);
  // Every physical type keeps every section.
  for (const type of types.PRODUCT_TYPES.filter((entry) => !types.isServiceType(entry)))
    assert.deepEqual(hidden(type.id), [], type.id);
  // Products without a type keep everything.
  assert.equal(types.productFormSectionVisible(null, "condition"), true);
  assert.equal(types.productFormSectionVisible(types.productTypeById("alfa-recharge"), "condition"), false);
});

test("each type has its own name and description examples", () => {
  for (const type of types.PRODUCT_TYPES) {
    assert.ok(type.examples, type.id);
    for (const pair of [type.examples.title, type.examples.description])
      assert.ok(pair[0].trim() && pair[1].trim(), type.id);
  }
  const alfa = types.productTypeById("alfa-recharge");
  assert.equal(types.productTypeExample(alfa, "title", "en"), "Alfa recharge");
  assert.equal(types.productTypeExample(alfa, "titleAr", "en"), "تعبئة ألفا");
  assert.doesNotMatch(types.productTypeExample(alfa, "description", "en"), /Samsung|AMOLED|Smartphone/);
  // Other fields and untyped products keep the general examples.
  assert.equal(types.productTypeExample(alfa, "sku", "en"), null);
  assert.equal(types.productTypeExample(null, "title", "en"), null);
});

test("used-phone and wireless-earbuds categories match their types", () => {
  assert.equal(types.productTypeForCategory({ slug: "used-phone", name: "Used Phone" })?.id, "smartphones");
  assert.equal(types.productTypeForCategory({ slug: "wireless-earbuds", name: "Wireless Earbuds" })?.id, "headphones");
});
