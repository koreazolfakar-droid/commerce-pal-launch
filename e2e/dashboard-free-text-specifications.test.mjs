import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

// Free-text specifications (2026-12-27): values like "12 GB LPDDR5X" save as
// written, phones get the ready-made fields their category lacks, and a pasted
// spec sheet keeps rows that have no field as the product's own rows.

async function loadModule(file) {
  const source = await readFile(new URL(file, import.meta.url), "utf8");
  const emitted = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  assert.equal(emitted.diagnostics?.length ?? 0, 0);
  return import("data:text/javascript;base64," + Buffer.from(emitted.outputText).toString("base64"));
}
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

const [specs, merge, imports, presets, advanced] = await Promise.all([
  loadModule("../src/lib/productSpecifications.ts"),
  loadModule("../src/lib/specificationTemplateMerge.ts"),
  loadModule("../src/lib/specificationImport.ts"),
  loadModule("../src/lib/specificationPresets.ts"),
  loadModule("../src/lib/advancedProduct.ts"),
]);

// The live "Smartphone" category template as read on 2026-12-27.
const livePhone = { sections: [
  { title: "Display", titleAr: "الشاشة", fields: [
    { key: "screen", unit: "inches", label: "Screen size", labelAr: "حجم الشاشة" },
    { key: "resolution", label: "Resolution", labelAr: "الدقة" },
    { key: "refresh_rate", unit: "Hz", label: "Refresh rate", labelAr: "معدل التحديث" },
  ] },
  { title: "Performance", titleAr: "الأداء", fields: [
    { key: "chipset", label: "Chipset", labelAr: "المعالج" },
    { key: "ram", unit: "GB", label: "RAM", labelAr: "الذاكرة العشوائية" },
    { key: "storage", unit: "GB", label: "Storage", labelAr: "سعة التخزين" },
  ] },
  { title: "Cameras", titleAr: "الكاميرات", fields: [
    { key: "rear_camera", label: "Rear camera", labelAr: "الكاميرا الخلفية" },
    { key: "front_camera", label: "Front camera", labelAr: "الكاميرا الأمامية" },
  ] },
  { title: "Power & Connectivity", titleAr: "الطاقة والاتصال", fields: [
    { key: "battery", unit: "mAh", label: "Battery", labelAr: "البطارية" },
    { key: "charging", unit: "W", label: "Charging", labelAr: "الشحن" },
    { key: "network", label: "Network", labelAr: "الشبكة" },
    { key: "bluetooth", unit: "Bluetooth", label: "Bluetooth", labelAr: "بلوتوث" },
  ] },
] };

test("any text is a valid specification value, whatever the field's unit", () => {
  const field = (unit) => ({ key: "x", label: "X", unit });
  for (const [unit, value] of [
    ["GB", "12 GB LPDDR5X"],
    ["inches", "6.83 inches AMOLED, 1.5K"],
    ["W", "100W wired HyperCharge, 50W wireless"],
    ["Hz", "Up to 144 Hz adaptive"],
    ["Bluetooth", "Bluetooth 6.0 LE Audio"],
    ["mAh", "Silicon-carbon battery, about seven thousand mAh"],
  ]) assert.equal(specs.validateSpecificationValue(field(unit), value), "", `${unit}: ${value}`);
  assert.notEqual(specs.validateSpecificationValue(field("GB"), "x".repeat(501)), "");
});

test("the store adds a unit only to a bare number", () => {
  assert.equal(specs.displaySpecificationValue("6.7", "inches"), "6.7 in");
  assert.equal(specs.displaySpecificationValue("5000", "mAh"), "5000 mAh");
  assert.equal(specs.displaySpecificationValue("5.3", "Bluetooth"), "Bluetooth 5.3");
  assert.equal(specs.displaySpecificationValue("Not supported", "W"), "Not supported");
  assert.equal(specs.displaySpecificationValue("12 GB LPDDR5X", "GB"), "12 GB LPDDR5X");
  assert.equal(specs.displaySpecificationValue("Up to 8K at 30fps", "Hz"), "Up to 8K at 30fps");
});

test("phones get the ready-made fields their live category lacks, without doubles", () => {
  const before = JSON.stringify(livePhone);
  const result = merge.expandSpecificationTemplate(livePhone, presets.specificationPresetById("smartphones").template);
  assert.equal(JSON.stringify(livePhone), before, "the category passed in is not changed");
  const keys = result.template.sections.flatMap((section) => section.fields.map((field) => field.key));
  assert.equal(new Set(keys).size, keys.length, "every key appears once");
  // The 12 live fields keep their keys, units and order.
  assert.deepEqual(
    result.template.sections.slice(0, 4).map((section, index) =>
      section.fields.slice(0, livePhone.sections[index].fields.length)),
    livePhone.sections.map((section) => section.fields),
  );
  for (const concept of ["display_size", "battery_capacity", "charging_power", "bluetooth_version", "display_resolution"]) {
    assert.ok(!keys.includes(concept), `${concept} is the same as a live field`);
  }
  for (const wanted of ["display_protection", "graphics", "operating_system", "weight", "ports", "sim_type",
    "water_resistance", "wireless_charging", "video_recording", "camera_features", "nfc", "wifi"]) {
    assert.ok(keys.includes(wanted), `adds ${wanted}`);
  }
  const display = result.template.sections.find((section) => section.title === "Display");
  assert.ok(display.fields.some((field) => field.key === "display_protection"), "screen protection joins the live Display group");
  assert.equal(result.added, keys.length - 12);
  assert.equal(merge.expandSpecificationTemplate(result.template, presets.specificationPresetById("smartphones").template).added, 0);
  assert.deepEqual(specs.normalizeSpecificationTemplate(result.template), result.template);
});

test("a pasted spec sheet with labels and fenced values fills fields and keeps the rest", () => {
  const template = merge.expandSpecificationTemplate(livePhone, presets.specificationPresetById("smartphones").template).template;
  const sheet = [
    "### Display", "", "Screen Size", "", "```text", "6.83 inches", "```", "",
    "Display Protection", "```text", "Corning Gorilla Glass 7i", "```",
    "RAM", "```text", "12 GB LPDDR5X", "```",
    "Charging", "```text", "100W Wired HyperCharge, 50W Wireless HyperCharge", "```",
    "Camera Technology", "```text", "Leica Summilux", "```",
    "Satellite messaging", "```text", "Not supported", "```",
    "SEO Title", "```text", "Xiaomi 17T Pro | Space Call", "```",
    "Weight: 219 g",
  ].join("\n");
  const result = imports.parseSpecificationImport(sheet, template);
  assert.deepEqual(Object.fromEntries(result.matches.map((row) => [row.key, row.value])), {
    screen: "6.83 inches",
    display_protection: "Corning Gorilla Glass 7i",
    ram: "12 GB LPDDR5X",
    charging: "100W Wired HyperCharge, 50W Wireless HyperCharge",
    camera_features: "Leica Summilux",
    weight: "219 g",
  });
  const unmatched = result.skipped.find((row) => row.reason === "unmatched");
  assert.deepEqual([unmatched.label, unmatched.value], ["Satellite messaging", "Not supported"]);
  assert.equal(result.skipped.find((row) => row.label === "SEO Title").reason, "not_spec");
});

test("half-filled or repeated custom rows are dropped before the save, not sent to fail", () => {
  assert.deepEqual(advanced.customSpecificationsForSave([
    { name: " Camera technology ", value: " Leica " },
    { name: "", value: "orphan value" },
    { name: "Empty", value: "  " },
    { name: "camera technology", value: "duplicate" },
    { name: "Satellite", value: "No" },
  ]), [{ name: "Camera technology", value: "Leica" }, { name: "Satellite", value: "No" }]);
});

test("the dashboard wires free text, more fields and custom rows", async () => {
  const [page, editor, panel, catalog, categories] = await Promise.all([
    read("../src/dashboard/pages/ProductFormPage.tsx"),
    read("../src/dashboard/components/products/ProductSpecificationEditor.tsx"),
    read("../src/dashboard/components/products/ProductSpecificationImportPanel.tsx"),
    read("../src/dashboard/data/catalog.ts"),
    read("../src/dashboard/data/categories.ts"),
  ]);
  assert.match(page, /extendDashboardCategorySpecTemplate\(/);
  assert.match(page, /onAddCustom=\{addCustomSpecifications\}/);
  assert.match(editor, /moreFields\.onAdd/);
  assert.doesNotMatch(editor, /\(\{field\.unit\}\)/, "the unit is no longer shown as a rule beside the label");
  assert.match(panel, /onAddCustom\(unmatchedRows\)/);
  assert.match(catalog, /customSpecificationsForSave\(/);
  assert.match(categories, /expandSpecificationTemplate\(current\.specTemplate, incoming\)/);
});

test("the database accepts free text and still guards keys, blanks and length", async () => {
  const migration = await read("../supabase/migrations/20261227184905_free_text_product_specifications.sql");
  assert.doesNotMatch(migration, /Invalid unit|Invalid Bluetooth version|unit_name/);
  assert.match(migration, /length\(spec_value\) > 500/);
  assert.match(migration, /revoke all on function private\.validate_store_product_specifications\(\) from public, anon, authenticated;/);

  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema private;
    create table public.store_categories (id uuid primary key, spec_template jsonb not null);
    create table public.store_products (id serial primary key, category_id uuid, specifications jsonb not null default '{}');
  `);
  await db.exec(migration);
  await db.exec(`
    create trigger validate_store_product_specifications before insert or update on public.store_products
      for each row execute function private.validate_store_product_specifications();
  `);
  await db.query("insert into public.store_categories values ($1, $2)", [
    "00000000-0000-4000-8000-000000000001", JSON.stringify(livePhone),
  ]);
  const save = (values) => db.query(
    "insert into public.store_products (category_id, specifications) values ($1, $2)",
    ["00000000-0000-4000-8000-000000000001", JSON.stringify({ values, keySpecs: [] })],
  );
  await save({ ram: "12 GB LPDDR5X", screen: "6.83 inches AMOLED", charging: "100W wired, 50W wireless", bluetooth: "Bluetooth 6.0" });
  await save({ refresh_rate: "x".repeat(500) });
  await assert.rejects(save({ refresh_rate: "x".repeat(501) }), /Invalid specification field/);
  await assert.rejects(save({ not_a_field: "anything" }), /Invalid specification field/);
  await assert.rejects(save({ ram: "   " }), /Invalid specification field/);
  await db.close();
});
