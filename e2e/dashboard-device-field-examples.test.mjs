import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// The add-product form takes its specification fields from each category's
// saved template. These are the field keys and units of the store's active
// categories (read from the live database on 2026-12-16), which are named
// differently from the starter presets ("screen", not "display_size").
const LIVE_CATEGORIES = [
  { slug: "tablet", name: "Tablet", fields: [["screen", "inches"], ["resolution", ""], ["refresh_rate", "Hz"], ["chipset", ""], ["ram", "GB"], ["storage", "GB"], ["battery", "mAh"], ["charging", "W"], ["connectivity", ""], ["stylus", ""]] },
  { slug: "wireless-earbuds", name: "Wireless Earbuds", fields: [["driver", ""], ["noise_cancellation", ""], ["microphones", ""], ["bluetooth", "Bluetooth"], ["codecs", ""], ["compatibility", ""], ["battery_life", ""], ["charging", ""], ["water_resistance", ""], ["fit", ""]] },
  { slug: "backpack", name: "Backpack", fields: [["capacity", ""], ["device_fit", "inches"], ["material", ""], ["dimensions", ""], ["pockets", ""], ["water_resistance", ""]] },
  { slug: "smart-watch", name: "Smart Watch", fields: [["screen", "inches"], ["case_size", ""], ["water_resistance", ""], ["sensors", ""], ["connectivity", ""], ["compatibility", ""], ["battery_life", ""]] },
  { slug: "smartphone", name: "Smartphone", fields: [["screen", "inches"], ["resolution", ""], ["refresh_rate", "Hz"], ["chipset", ""], ["ram", "GB"], ["storage", "GB"], ["rear_camera", ""], ["front_camera", ""], ["battery", "mAh"], ["charging", "W"], ["network", ""], ["bluetooth", "Bluetooth"]] },
  { slug: "laptops", name: "Laptops", fields: [["screen", "inches"], ["resolution", ""], ["refresh_rate", "Hz"], ["processor", ""], ["ram", "GB"], ["storage", "GB"], ["graphics", ""], ["battery", ""], ["ports", ""], ["weight", ""], ["os", ""]] },
  { slug: "charger", name: "Charger", fields: [["output", "W"], ["ports", ""], ["input", ""], ["protocols", ""], ["compatibility", ""], ["plug", ""]] },
  { slug: "gaming-console", name: "Gaming Console", fields: [["platform", ""], ["storage", "GB"], ["resolution", ""], ["frame_rate", "Hz"], ["controller", ""], ["ports", ""], ["network", ""], ["disc_drive", ""]] },
  { slug: "accessories", name: "Accessories", fields: [["accessory_type", ""], ["compatibility", ""], ["material", ""], ["dimensions", ""], ["connection", ""]] },
  { slug: "cable", name: "Cable", fields: [["connector_a", ""], ["connector_b", ""], ["length", ""], ["power", "W"], ["data_rate", ""], ["compatibility", ""], ["material", ""]] },
  { slug: "power-bank", name: "Power Bank", fields: [["capacity", "mAh"], ["output", "W"], ["input", ""], ["ports", ""], ["display", ""], ["weight", ""], ["compatibility", ""]] },
  { slug: "playstation-games", name: "PlayStation Games", fields: [["platform", ""], ["genre", ""], ["edition", ""], ["players", ""], ["format", ""], ["region", ""], ["languages", ""], ["age_rating", ""]] },
];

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
const presets = await import(presetsUrl);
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
const [page, seoPanel, editorFields, specEditor, picker] = await Promise.all([
  read("../src/dashboard/pages/ProductFormPage.tsx"),
  read("../src/dashboard/components/products/ProductSeoPanel.tsx"),
  read("../src/dashboard/components/products/ProductEditorFields.tsx"),
  read("../src/dashboard/components/products/ProductSpecificationEditor.tsx"),
  read("../src/dashboard/components/products/ProductTypePicker.tsx"),
]);

const typeOf = (slug) => {
  const category = LIVE_CATEGORIES.find((entry) => entry.slug === slug);
  return types.productTypeForCategory(category)?.id ?? null;
};
const spec = (slug, key, lang = "en") => {
  const category = LIVE_CATEGORIES.find((entry) => entry.slug === slug);
  const [, unit] = category.fields.find(([fieldKey]) => fieldKey === key);
  return examples.specificationFieldExample({ key, unit: unit || undefined }, lang, typeOf(slug));
};

test("every live category has a product type, including Backpack and PlayStation Games", () => {
  const expected = {
    tablet: "tablets", "wireless-earbuds": "headphones", backpack: "bags", "smart-watch": "smartwatches",
    smartphone: "smartphones", laptops: "laptops", charger: "chargers", "gaming-console": "consoles",
    accessories: "accessories", cable: "cables", "power-bank": "power-banks", "playstation-games": "games",
  };
  for (const category of LIVE_CATEGORIES) assert.equal(typeOf(category.slug), expected[category.slug], category.slug);
  assert.equal(types.productTypeForCategory({ slug: "bags", name: "Bags" })?.id, "bags");
  // A games category is not a console, and consoles still match.
  assert.equal(types.productTypeForCategory({ slug: "gaming-console", name: "Gaming Console" })?.id, "consoles");
  for (const id of ["bags", "games"]) {
    const type = types.productTypeById(id);
    assert.ok(type && !types.isServiceType(type) && type.examples, id);
    assert.equal(type.serialTracking, false, id);
    assert.match(picker, new RegExp(`^  ${type.icon},$`, "m"), `${type.icon} is drawn by the picker`);
  }
});

test("every field of every live category has a concrete example in both languages", () => {
  for (const category of LIVE_CATEGORIES) {
    for (const [key, unit] of category.fields) {
      for (const lang of ["ar", "en"]) {
        const example = examples.specificationFieldExample({ key, unit: unit || undefined }, lang, typeOf(category.slug));
        assert.doesNotMatch(example, /manufacturer|الشركة/i, `${category.slug}:${key}:${lang} needs a concrete example`);
        assert.ok(example.trim(), `${category.slug}:${key}:${lang}`);
      }
    }
  }
});

test("live fields no longer borrow examples from other devices", () => {
  assert.equal(spec("power-bank", "capacity"), "20000");
  assert.equal(spec("cable", "power"), "100");
  for (const [slug, size] of [["tablet", "11"], ["smart-watch", "1.9"], ["laptops", "14"], ["smartphone", "6.7"]])
    assert.equal(spec(slug, "screen"), size, slug);
  assert.equal(spec("smartphone", "charging"), "45");
  assert.equal(spec("tablet", "charging"), "25");
  assert.equal(spec("tablet", "battery"), "8000");
  assert.equal(spec("laptops", "battery"), "56 Wh");
  assert.equal(spec("gaming-console", "network"), "Wi-Fi 6, Ethernet");
  assert.equal(spec("smart-watch", "water_resistance"), "5ATM");
  assert.equal(spec("wireless-earbuds", "fit"), "In-ear");
  assert.equal(spec("wireless-earbuds", "water_resistance"), "IPX4");
  assert.equal(spec("backpack", "capacity"), "25 L");
  assert.equal(spec("backpack", "device_fit"), "15.6");
  assert.doesNotMatch(spec("backpack", "water_resistance"), /IP\d/);
  assert.doesNotMatch(spec("accessories", "material"), /nylon/i);
  assert.doesNotMatch(spec("accessories", "connection"), /3\.5/);
  // A field saved without a unit names the unit in its example.
  assert.equal(spec("power-bank", "weight"), "350 g");
  assert.equal(spec("cable", "length"), "1 m");
  // Earbuds keep "USB-C" for a charging field without a unit.
  assert.equal(spec("wireless-earbuds", "charging"), "USB-C");
});

test("starter presets keep their examples, and the two new ones match the live keys", () => {
  assert.equal(examples.specificationFieldExample({ key: "battery_capacity", unit: "mAh" }, "en", "power-banks"), "20000");
  assert.equal(examples.specificationFieldExample({ key: "display_size", unit: "inches" }, "en", "tvs"), "55");
  assert.equal(examples.specificationFieldExample({ key: "power", unit: "W" }, "en", "personal-care"), "2000");
  const keys = (id) => presets.specificationPresetById(id).template.sections.flatMap((s) => s.fields.map((f) => f.key));
  for (const slug of ["backpack", "playstation-games"]) {
    const live = LIVE_CATEGORIES.find((entry) => entry.slug === slug).fields.map(([key]) => key);
    const preset = keys(typeOf(slug));
    for (const key of live) assert.ok(preset.includes(key), `${slug}:${key} is in the ${typeOf(slug)} preset`);
  }
});

test("suggestion chips follow the product type", () => {
  assert.ok(presets.specificationFieldSuggestions("water_resistance", "smartwatches").includes("5ATM"));
  assert.ok(presets.specificationFieldSuggestions("water_resistance", "smartphones").includes("IP68"));
  assert.ok(!presets.specificationFieldSuggestions("water_resistance", "bags").some((choice) => /IP/.test(choice)));
  assert.ok(presets.specificationFieldSuggestions("hdr", "tvs").includes("Dolby Vision"));
  assert.ok(!presets.specificationFieldSuggestions("connectivity", "tvs").includes("3.5 mm wired"));
  assert.ok(!presets.specificationFieldSuggestions("network", "consoles").includes("5G"));
  assert.deepEqual(presets.specificationFieldSuggestions("network"), ["4G LTE", "5G"]);
  assert.match(specEditor, /specificationFieldSuggestions\(field\.key, productTypeId\)/);
});

test("general examples (SKU, tags, SEO, price, brand, category) follow the product type", () => {
  const general = ["productType", "tags", "price", "compareAt", "sku", "seoTitle", "seoDescription", "brandId", "categoryId"];
  for (const type of types.PRODUCT_TYPES.filter((entry) => !types.isServiceType(entry) && entry.id !== "smartphones")) {
    for (const key of general) {
      for (const lang of ["ar", "en"]) {
        const example = examples.productFormExample(key, lang, type.id);
        assert.ok(example.trim(), `${type.id}:${key}:${lang}`);
        assert.doesNotMatch(example, /Galaxy S25|GALAXY|هاتف ذكي/, `${type.id}:${key}:${lang} is not a phone example`);
      }
    }
    if (type.variantOption)
      assert.doesNotMatch(examples.productFormExample("variantStorage", "en", type.id), /^256 GB$/, type.id);
  }
  assert.equal(examples.productFormExample("variantStorage", "en", "power-banks"), "10000 mAh");
  assert.equal(examples.productFormExample("sku", "en", "cables"), "CABLE-USBC-LTN-1M");
  // Phones and products without a type keep the general examples.
  assert.equal(examples.productFormExample("sku", "en", "smartphones"), "GALAXY-S25-256-BLK");
  assert.equal(examples.productFormExample("sku", "en"), "GALAXY-S25-256-BLK");
  assert.equal(examples.productFormExample("barcode", "en", "cables"), examples.productFormExample("barcode", "en"));
});

test("the form passes the chosen type to every general example", () => {
  assert.match(page, /productFormExample\(key, key\.endsWith\("Ar"\) \|\| ar \? "ar" : "en", selectedProductType\?\.id\)/);
  for (const key of ["brandId", "categoryId", "variantStorage", "price", "compareAt", "sku", "productType", "tags"])
    assert.match(page, new RegExp(`example=\\{typeExample\\("${key}"\\)\\}`), key);
  assert.match(page, /productTypeId=\{selectedProductType\?\.id\}/);
  assert.match(seoPanel, /productFormExample\("seoTitle", ar \? "ar" : "en", productTypeId\)/);
  assert.match(seoPanel, /productFormExample\("seoDescription", ar \? "ar" : "en", productTypeId\)/);
  assert.match(editorFields, /const example = exampleText \?\? productFormExample\(exampleKey \?\? ""/);
});

test("review fixes: toys are not video games, and unit-less fields keep their unit", () => {
  // "ألعاب" alone also means toys, so it does not pick the video-game type.
  assert.equal(types.productTypeForCategory({ slug: "toys", name: "ألعاب" })?.id ?? null, null);
  assert.equal(types.productTypeForCategory({ slug: "ps5-games", name: "PS5 Games" })?.id, "games");
  assert.equal(types.productTypeForCategory({ slug: "sleeves", name: "Sleeves" })?.id ?? null, null);
  assert.equal(examples.specificationFieldExample({ key: "weight" }, "en", "accessories"), "1.5 kg");
  assert.equal(examples.specificationFieldExample({ key: "weight", unit: "g" }, "en", "accessories"), "30");
  assert.equal(examples.specificationFieldExample({ key: "weight" }, "en", "power-banks"), "350 g");
});
