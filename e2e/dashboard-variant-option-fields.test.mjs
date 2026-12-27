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
const typesUrl = dataUrl(
  transpile(await read("../src/dashboard/lib/productTypes.ts"), "productTypes.ts").replace(
    '"@/lib/specificationPresets"',
    JSON.stringify(presetsUrl),
  ),
);
const { PRODUCT_TYPES, isServiceType } = await import(typesUrl);
const fields = await import(
  dataUrl(
    transpile(await read("../src/dashboard/lib/variantOptionFields.ts"), "variantOptionFields.ts"),
  )
);

const keys = (typeId) => fields.variantOptionFields(typeId)?.map((field) => field.key) ?? null;

test("each type asks for what tells its versions apart", () => {
  assert.deepEqual(keys("smartphones"), ["RAM", "Region", "SIM Type", "Network Type"]);
  assert.deepEqual(keys("laptops"), [
    "RAM",
    "Processor",
    "Graphics",
    "Screen size",
    "Keyboard layout",
  ]);
  assert.deepEqual(keys("tablets"), ["RAM", "Connectivity"]);
  assert.deepEqual(keys("headphones"), ["Connection type", "Noise cancellation", "Charging port"]);
  assert.deepEqual(keys("smartwatches"), ["Case size", "Band color", "Band size", "Connectivity"]);
  assert.deepEqual(keys("chargers"), ["Power", "Plug type", "Cable included"]);
  assert.deepEqual(keys("cables"), ["Length", "Power", "Connector"]);
  assert.deepEqual(keys("power-banks"), ["Power"]);
  assert.deepEqual(keys("accessories"), ["Model", "Material"]);
  for (const id of ["tvs", "monitors", "projectors"])
    assert.deepEqual(keys(id), ["Screen size", "Resolution"], id);
  assert.deepEqual(keys("consoles"), ["Edition"]);
  assert.deepEqual(keys("games"), ["Platform", "Edition", "Region"]);
  assert.deepEqual(keys("storage-media"), ["Interface"]);
  assert.deepEqual(keys("bags"), ["Size"]);
  assert.deepEqual(keys("peripherals"), ["Keyboard layout", "Switch type"]);
  for (const id of ["cameras", "routers", "speakers", "scales", "personal-care"])
    assert.deepEqual(keys(id), ["Edition"], id);
});

test("every hardware type has bilingual fields with values the database accepts", () => {
  for (const type of PRODUCT_TYPES.filter((entry) => !isServiceType(entry))) {
    const list = fields.variantOptionFields(type.id);
    assert.ok(list?.length, `${type.id} has fields`);
    assert.equal(new Set(list.map((field) => field.key.toLowerCase())).size, list.length, type.id);
    for (const field of list) {
      assert.match(field.label, /[A-Za-z]/, `${type.id} ${field.key}`);
      assert.match(field.labelAr, /[\u0600-\u06ff]/, `${type.id} ${field.key}`);
      assert.ok(field.key.length <= 64);
      assert.ok(
        field.suggestions.length > 0 && field.suggestions.length <= 5,
        `${type.id} ${field.key}`,
      );
      assert.ok(field.suggestions.every((value) => value.trim() && value.length <= 160));
    }
    // The storage field follows the type's own setting; its examples must follow it too.
    assert.equal(
      fields.variantStorageSuggestions(type.id).length > 0,
      Boolean(type.variantOption),
      type.id,
    );
  }
});

test("services and unknown types have no list of their own", () => {
  assert.equal(fields.variantOptionFields(null), null);
  assert.equal(fields.variantOptionFields(undefined), null);
  assert.equal(fields.variantOptionFields("power-stations"), null);
  for (const type of PRODUCT_TYPES.filter(isServiceType))
    assert.equal(fields.variantOptionFields(type.id), null);
  assert.deepEqual(
    fields.GENERAL_VARIANT_OPTION_FIELDS.map((field) => field.key),
    ["RAM", "Region", "SIM Type", "Network Type"],
  );
});

test("color shows for every type except video games and memory", () => {
  const without = PRODUCT_TYPES.filter(
    (type) => !isServiceType(type) && !fields.variantTypeHasColor(type.id),
  );
  assert.deepEqual(without.map((type) => type.id).sort(), ["games", "storage-media"]);
  assert.equal(fields.variantTypeHasColor(null), true);
});

test("one option whatever its spelling: reading and writing ignore letter case", () => {
  const saved = { length: "1m", color: "Black" };
  assert.equal(fields.readVariantOption(saved, "Length"), "1m");
  assert.equal(fields.readVariantOption({ RAM: 12 }, "RAM"), "12");
  assert.equal(fields.readVariantOption(saved, "Power"), "");
  assert.deepEqual(fields.writeVariantOption(saved, "Length", "2m"), {
    color: "Black",
    Length: "2m",
  });
  assert.deepEqual(fields.writeVariantOption(saved, "Length", ""), { color: "Black" });
  assert.deepEqual(
    saved,
    { length: "1m", color: "Black" },
    "the saved options are not changed in place",
  );
});

test("a saved value outside the type's fields stays visible, even after it is emptied", () => {
  const savedHeadphone = {
    color: "White",
    RAM: "8GB",
    Configuration: "A",
    condition: "used",
    "Model Number": "X1",
  };
  const shown = keys("headphones");
  assert.deepEqual(fields.otherVariantOptionNames([savedHeadphone, savedHeadphone], shown), [
    "RAM",
    "Configuration",
  ]);
  assert.deepEqual(fields.otherVariantOptionNames([savedHeadphone, { color: "White" }], shown), [
    "RAM",
    "Configuration",
  ]);
  assert.deepEqual(fields.otherVariantOptionNames([{ ram: "8GB" }], keys("laptops")), []);
});

test("blank values are dropped before saving because the database refuses them", () => {
  assert.deepEqual(
    fields.cleanVariantOptions({
      Length: " 2m ",
      Power: "   ",
      Connector: "",
      RAM: 12,
      Wireless: true,
    }),
    { Length: "2m", RAM: 12, Wireless: true },
  );
});

test("an empty title names the version from its own fields", () => {
  const list = fields.variantOptionFields("cables");
  assert.equal(
    fields.variantTitleFromOptions(
      { color: "Black", Power: "60W", length: "2m", condition: "used" },
      list,
    ),
    "Black / 2m / 60W",
  );
  assert.equal(
    fields.variantTitleFromOptions(
      { color: "Black", storage: "256GB" },
      fields.variantOptionFields("smartphones"),
    ),
    "Black / 256GB",
  );
  assert.equal(fields.variantTitleFromOptions({ condition: "used" }, list), "");
  assert.ok(
    fields.variantTitleFromOptions({ color: "x".repeat(160), Length: "y".repeat(160) }, list)
      .length <= 180,
  );
});

test("the generator example is about the product's own type", () => {
  assert.equal(fields.variantGeneratorExample("cables"), "color: Black, White\nLength: 1m, 2m");
  assert.equal(
    fields.variantGeneratorExample("laptops"),
    "color: Black, White\nstorage: 256GB, 512GB",
  );
  assert.equal(fields.variantGeneratorExample("games"), "Platform: PS5, PS4");
  assert.equal(fields.variantGeneratorExample(null), "color: Black, White\nstorage: 128GB, 256GB");
});
