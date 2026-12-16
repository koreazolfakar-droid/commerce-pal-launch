import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import {
  BEGIN,
  END,
  definitionsSql,
  loadProductKinds,
} from "../scripts/generate-product-kind-migration.mjs";

const kinds = await loadProductKinds();

test("each kind lists its own fields and required flags from one config", () => {
  const fields = (id) =>
    kinds.productKindById(id).fields.map((field) => `${field.key}${field.required ? "*" : ""}`);
  assert.deepEqual(fields("internet-card"), ["provider*", "package*", "validity"]);
  assert.deepEqual(fields("phone"), ["model", "storage", "color"]);
  assert.deepEqual(fields("headphones"), ["connection*", "color"]);
  assert.deepEqual(fields("general"), []);
  // Unknown ids fall back to general, never to another kind's fields.
  assert.equal(kinds.productKindById("tablet").id, "general");
  // IMEI is per device (receiving), never a product field.
  for (const kind of kinds.PRODUCT_KINDS)
    assert.ok(!kind.fields.some((field) => /imei|serial/i.test(field.key)), kind.id);
});

test("product types start with the matching kind", () => {
  assert.equal(kinds.productKindForProductType("smartphones"), "phone");
  assert.equal(kinds.productKindForProductType("headphones"), "headphones");
  // Digital services: their packages hold each value, so no provider/value fields.
  for (const service of ["alfa-recharge", "touch-recharge", "internet-bundles", "streaming-subscriptions", "gift-cards"])
    assert.equal(kinds.productKindForProductType(service), "general");
  assert.equal(kinds.productKindForProductType("chargers"), "general");
  assert.equal(kinds.productKindForProductType(null), "general");
});

test("the page asks for the type once: the kind follows it, or the saved kind without a type", () => {
  assert.equal(kinds.productKindForForm("smartphones", "general"), "phone");
  assert.equal(kinds.productKindForForm("alfa-recharge", "internet-card"), "general");
  // A category that matches no type (e.g. an old custom one) keeps the saved kind.
  assert.equal(kinds.productKindForForm(null, "headphones"), "headphones");
  assert.equal(kinds.productKindForForm(undefined, "not-a-kind"), "general");
  assert.equal(kinds.productKindForForm(null, null), "general");
});

test("only the chosen kind's visible fields are checked and sent", () => {
  const card = { provider: "alfa", package: "$10", storage: "128 GB", connection: "wired" };
  assert.deepEqual(kinds.productAttributesForSave("internet-card", card), {
    provider: "alfa",
    package: "$10",
  });
  assert.deepEqual(kinds.validateProductAttributes("internet-card", {}).errors.map((e) => e.key), [
    "provider",
    "package",
  ]);
  assert.equal(kinds.validateProductAttributes("internet-card", { provider: "alfa" }).errors[0].ar, "القيمة / الباقة مطلوب.");
  // Headphones never ask for IMEI or storage, phones never require anything.
  assert.deepEqual(kinds.validateProductAttributes("headphones", { storage: "1" }).errors.map((e) => e.key), [
    "connection",
  ]);
  assert.ok(kinds.validateProductAttributes("phone", {}).valid);
  assert.ok(!kinds.validateProductAttributes("headphones", { connection: "bluetooth" }).valid);
  // With several variants, colour and storage are hidden, so not sent.
  assert.deepEqual(
    kinds.productAttributesForSave("phone", { model: "iPhone 15", color: "Black", storage: "128" }, { multiVariant: true }),
    { model: "iPhone 15" },
  );
  assert.ok(kinds.validateProductAttributes("general", { color: "x" }).valid);
  assert.deepEqual(kinds.productAttributesForSave("general", { color: "x" }), {});
});

test("fields that also live on variants are never required", () => {
  // The database cannot see how many variants a hidden field belongs to.
  for (const kind of kinds.PRODUCT_KINDS)
    for (const field of kind.fields) assert.ok(!(field.variantOption && field.required), field.key);
});

test("the database copy of the kinds matches the config", async () => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  let latest = "";
  for (const name of files) {
    const text = await readFile(new URL(name, dir), "utf8");
    if (text.includes(BEGIN)) latest = text;
  }
  assert.ok(latest, "a migration defines private.store_product_kind_definitions()");
  const block = latest.slice(latest.indexOf(BEGIN), latest.indexOf(END) + END.length + 1);
  assert.equal(
    block,
    definitionsSql(kinds.productKindServerDefinitions()),
    "src/lib/productKinds.ts changed: run node scripts/generate-product-kind-migration.mjs",
  );
});

test("server messages about kind fields become plain Arabic and English", async () => {
  const ts = (await import("typescript")).default;
  const source = await readFile(new URL("../src/dashboard/lib/productSaveErrors.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const { friendlyProductSaveError } = await import(
    `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
  );
  const names = kinds.productKindFieldNames;
  assert.equal(
    friendlyProductSaveError("product attribute package is required for kind internet-card", true, names).message,
    "القيمة / الباقة مطلوب لـبطاقة نت.",
  );
  assert.equal(
    friendlyProductSaveError("product attribute connection is required for kind headphones", false, names).message,
    "Wired / wireless is required for Headphones.",
  );
  assert.match(
    friendlyProductSaveError("product attribute imei is not allowed for kind internet-card", true, names).message,
    /مش من حقول بطاقة نت/,
  );
  assert.match(
    friendlyProductSaveError("product attribute provider has an unknown option", true, names).message,
    /^اختر .* من القائمة\.$/,
  );
  // Other messages are untouched.
  assert.equal(friendlyProductSaveError("boom", true, names).message, "boom");
});
