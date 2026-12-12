import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

async function moduleFunctions(path) {
  const js = ts.transpileModule(await read(path), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

const { planAiBatches } = await moduleFunctions("../src/dashboard/ai/formFill.ts");
const edgeSource = await read("../supabase/functions/dashboard-ai-assist/index.ts");
const edge = ts.transpileModule(
  edgeSource.replace(/^import .*;\n/gm, "") +
    "\nexport { cleanFields, cleanCurrentData, buildGeminiRequest, riskFor };",
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;
const sandbox = { exports: {}, Deno: { serve() {} }, URL, console };
vm.runInNewContext(edge, sandbox);
const engine = sandbox.exports;
const [form, panel, fields, css] = await Promise.all([
  read("../src/dashboard/pages/ProductFormPage.tsx"),
  read("../src/dashboard/components/ai/AiAssistPanel.tsx"),
  read("../src/dashboard/components/products/ProductEditorFields.tsx"),
  read("../src/dashboard/workspace.css"),
]);

const field = (key) => ({ key, label: key, maxLength: 500 });

test("every AI batch keeps the product identity even when those fields are filled", () => {
  const batches = planAiBatches({
    entity: "product",
    action: "research_fill",
    query: "Galaxy S25 Ultra 256GB",
    fillMode: "empty",
    language: "en",
    sourceText: "",
    referenceUrls: [],
    currentData: {
      title: "Samsung Galaxy S25 Ultra 256GB",
      brandName: "Samsung",
      categoryName: "Smartphones",
      description: "",
    },
    fields: [
      field("title"),
      field("brandName"),
      field("categoryName"),
      field("description"),
      field("tags"),
    ],
    context: {},
  });
  assert.equal(batches.length, 1);
  assert.deepEqual(
    batches[0].fields.map((item) => item.key),
    ["description", "tags"],
  );
  assert.equal(batches[0].currentData.title, "Samsung Galaxy S25 Ultra 256GB");
  assert.equal(batches[0].currentData.brandName, "Samsung");
  assert.equal(batches[0].currentData.categoryName, "Smartphones");
});

test("server accepts Arabic copy, product type and tags but keeps identity read-only", () => {
  const requested = engine.cleanFields(
    ["titleAr", "descriptionAr", "productType", "tags", "price", "stock"].map(field),
    "product",
    {},
  );
  assert.equal(
    JSON.stringify(requested.map((item) => item.key)),
    JSON.stringify(["titleAr", "descriptionAr", "productType", "tags"]),
  );
  assert.equal(engine.riskFor("product", "titleAr"), "medium");
  assert.equal(engine.riskFor("product", "tags"), "low");

  const current = engine.cleanCurrentData(
    { title: "Phone 25", brandName: "Acme", categoryName: "Phones", price: "99", tags: "" },
    requested,
    "product",
  );
  assert.equal(current.title, "Phone 25");
  assert.equal(current.brandName, "Acme");
  assert.equal(current.price, undefined, "operational values never reach the model");
  assert.ok(
    !requested.some((item) => item.key === "title"),
    "identity is context, not a suggestion target",
  );

  const prompt = engine.buildGeminiRequest({
    entity: "product",
    action: "research_fill",
    query: "Phone 25",
    currentData: current,
    sourceText: "",
    referenceUrls: [],
    language: "en",
    fields: requested,
    context: {},
  });
  assert.match(
    prompt.systemInstruction,
    /titleAr and descriptionAr are the Arabic storefront copy/,
  );
  assert.match(prompt.input, /"brandName":"Acme"/);
});

test("product page offers a page-level AI start and applies the new AI fields safely", () => {
  assert.match(form, /data-testid="product-ai-start"/);
  assert.match(form, /openSignal=\{aiOpenSignal\}/);
  assert.match(form, /setAiOpenSignal\(\(value\) => value \+ 1\)/);
  for (const key of ["titleAr", "descriptionAr", "productType", "tags"]) {
    assert.ok(form.includes(`key: "${key}"`), key + " missing from AI fields");
    assert.ok(form.includes(`values.${key} !== undefined`), key + " missing from applyAiPatch");
  }
  assert.match(form, /tags: normalizeAiTags\(values\.tags\)/);
  assert.match(form, /matchCatalogReference\(brands, brandName\)/);
  assert.match(form, /return loose\.length === 1 \? loose\[0\] : undefined/);
  assert.match(panel, /openSignal === lastOpenSignalRef\.current/);
  assert.match(panel, /categoryName: categoryTemplate\.name/);
});

test("section headers, filters and example hints no longer clutter the editor", () => {
  assert.match(fields, /filter\?: React\.ReactNode/);
  assert.match(fields, /<label htmlFor=\{selectId\}/);
  assert.ok(
    form.indexOf('label={t("Brand")}') < form.indexOf('aria-label={t("Search brands...")}'),
  );
  assert.match(css, /summary\.dashboard-editor-panel-heading::-webkit-details-marker/);
  assert.match(css, /:focus-within \.dashboard-field-hint/);
});

test("AI results log counts only and pre-select draft copy", async () => {
  assert.match(edgeSource, /\[dashboard-ai\] result entity=/);
  assert.match(panel, /if \(suggestion\.field === "brandName"\) return knownBrands\.has\(value\)/);
  assert.match(
    panel,
    /!suggestion\.field\.startsWith\("spec__"\) &&\s*suggestion\.risk !== "high"/,
  );
  assert.match(panel, /spacecall-ai-empty-result/);
});
