import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const source = await read("../src/lib/servicePackages.ts");
const { outputText, diagnostics } = ts.transpileModule(source, {
  fileName: "servicePackages.ts",
  reportDiagnostics: true,
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
assert.equal(diagnostics?.length ?? 0, 0);
// Only type imports may remain in the shared module, so both bundles can use it.
assert.doesNotMatch(outputText, /^import /m);
const packages = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
const { valuesForHiddenSections } = await import(
  `data:text/javascript;base64,${Buffer.from(
    ts.transpileModule(await read("../src/dashboard/lib/productFormSections.ts"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  ).toString("base64")}`
);

const draft = (overrides = {}) => ({
  key: overrides.key ?? `k-${Math.random()}`,
  label: "30 Days + $1 Credit",
  group: "",
  price: "3.34",
  compareAt: "",
  available: true,
  imageUrl: "",
  ...overrides,
});

const variant = (overrides = {}) => ({
  id: "v1",
  title: "Default",
  sku: "",
  barcode: "",
  price: 10,
  compareAt: null,
  stock: 0,
  trackInventory: false,
  allowBackorder: false,
  options: {},
  imageUrl: "",
  sortOrder: 0,
  isActive: true,
  ...overrides,
});

test("prices accept Arabic digits and reject ambiguous input", () => {
  assert.equal(packages.parsePackagePrice("3.34"), 3.34);
  assert.equal(packages.parsePackagePrice("٣٫٣٤"), 3.34);
  assert.equal(packages.parsePackagePrice("۱۰"), 10);
  assert.equal(packages.parsePackagePrice("$11.33"), 11.33);
  assert.equal(packages.parsePackagePrice("1,000"), null);
  assert.equal(packages.parsePackagePrice("3.345"), null);
  assert.equal(packages.parsePackagePrice("-3"), null);
  assert.equal(packages.parsePackagePrice("abc"), null);
});

test("validation explains every broken package field", () => {
  assert.deepEqual(packages.validateServicePackages([]).listIssue, "empty");
  const rows = [
    draft({ key: "a" }),
    draft({ key: "b", label: "  30 days  +  $1 credit " }),
    draft({ key: "c", label: "", price: "" }),
    draft({ key: "d", label: "Gold", price: "0" }),
    draft({ key: "e", label: "Silver", compareAt: "3" }),
    draft({ key: "f", label: "Bronze", compareAt: "x" }),
    draft({ key: "g", label: "x".repeat(121) }),
  ];
  const { valid, issues } = packages.validateServicePackages(rows);
  assert.equal(valid, false);
  const codes = issues.map(({ key, field, code }) => `${key}.${field}.${code}`);
  assert.deepEqual(codes, [
    "b.label.duplicate",
    "c.label.required",
    "c.price.required",
    "d.price.invalid",
    "e.compareAt.compare_at_not_higher",
    "f.compareAt.invalid",
    "g.label.too_long",
  ]);
  // The same line under two different tabs is two packages.
  assert.equal(
    packages.validateServicePackages([draft({ group: "Prepaid" }), draft({ group: "Airtime" })]).valid,
    true,
  );
  const tooMany = Array.from({ length: packages.SERVICE_PACKAGE_LIMIT + 1 }, (_, index) =>
    draft({ label: `Package ${index}` }),
  );
  assert.equal(packages.validateServicePackages(tooMany).listIssue, "too_many");
});

test("starting price prefers available packages", () => {
  assert.equal(
    packages.servicePackageStartingPrice([
      draft({ price: "2", available: false }),
      draft({ price: "5" }),
      draft({ price: "4.44" }),
    ]),
    4.44,
  );
  assert.equal(packages.servicePackageStartingPrice([draft({ price: "2", available: false })]), 2);
  assert.equal(packages.servicePackageStartingPrice([draft({ price: "" })]), null);
});

test("the first package image is the service image, and any package image is enough to publish", () => {
  assert.equal(
    packages.servicePackageCoverImage([
      draft({ imageUrl: "https://cdn.test/off.webp", available: false }),
      draft({ imageUrl: "" }),
      draft({ imageUrl: " https://cdn.test/first.webp " }),
      draft({ imageUrl: "https://cdn.test/second.webp" }),
    ]),
    "https://cdn.test/first.webp",
  );
  // With no available package pictured, a hidden package's picture still serves.
  assert.equal(
    packages.servicePackageCoverImage([draft({ imageUrl: "https://cdn.test/off.webp", available: false })]),
    "https://cdn.test/off.webp",
  );
  assert.equal(packages.servicePackageCoverImage([draft()]), "");
  assert.equal(packages.servicePackagesHaveImage([draft()]), false);
  assert.equal(packages.servicePackagesHaveImage([draft({ key: "a" })], ["a"]), true);
  // A pending image for a package that was removed does not count.
  assert.equal(packages.servicePackagesHaveImage([draft({ key: "a" })], ["gone"]), false);
  assert.equal(packages.servicePackagesHaveImage([draft({ imageUrl: "https://cdn.test/a.webp" })]), true);
});

const STORE = "https://shop.supabase.co/storage/v1/object/public/cms-media";
const galleryImage = (overrides = {}) => ({
  id: "img-1",
  url: `${STORE}/products/product-id/photo.webp`,
  isPrimary: true,
  sortOrder: 0,
  ...overrides,
});

test("a service with no gallery image gets its first package picture as one", () => {
  const cover = `${STORE}/variants/product-id/v1.webp?v=1`;
  assert.deepEqual(packages.planServiceGalleryImage([], cover, "product-id"), { action: "insert", url: cover });
  // Nothing to add without a package picture.
  assert.deepEqual(packages.planServiceGalleryImage([], "  ", "product-id"), { action: "none" });
  // A blank gallery row does not count as an image (the store refuses to publish).
  assert.deepEqual(
    packages.planServiceGalleryImage([galleryImage({ url: " " })], cover, "product-id"),
    { action: "update", imageId: "img-1", url: cover },
  );
});

test("a service gallery image already showing the package picture is kept", () => {
  const cover = `${STORE}/variants/product-id/v1.webp?v=1`;
  assert.deepEqual(
    packages.planServiceGalleryImage([galleryImage({ url: cover })], ` ${cover} `, "product-id"),
    { action: "none" },
  );
  // Any row with that picture is enough, primary or not.
  assert.deepEqual(
    packages.planServiceGalleryImage(
      [galleryImage({ id: "a" }), galleryImage({ id: "b", url: cover, isPrimary: false, sortOrder: 1 })],
      cover,
      "product-id",
    ),
    { action: "none" },
  );
});

test("a service image that came from an older package picture follows the new one", () => {
  const old = `${STORE}/variants/product-id/v1.webp?v=1`;
  const cover = `${STORE}/variants/product-id/v2.webp?v=2`;
  assert.deepEqual(
    packages.planServiceGalleryImage(
      [galleryImage({ id: "late", url: "x", isPrimary: false, sortOrder: 3 }), galleryImage({ id: "first", url: old })],
      cover,
      "product-id",
    ),
    { action: "update", imageId: "first", url: cover },
  );
});

test("a photo the merchant uploaded, or another product's picture, is never replaced", () => {
  const cover = `${STORE}/variants/product-id/v2.webp?v=2`;
  assert.deepEqual(packages.planServiceGalleryImage([galleryImage()], cover, "product-id"), { action: "none" });
  assert.deepEqual(
    packages.planServiceGalleryImage(
      [galleryImage({ url: `${STORE}/variants/other-product/v1.webp?v=1` })],
      cover,
      "product-id",
    ),
    { action: "none" },
  );
  assert.deepEqual(
    packages.planServiceGalleryImage([galleryImage({ url: "https://elsewhere.test/variants/product-id/v1.webp" })], cover, "product-id"),
    { action: "none" },
  );
});

test("the first save turns the default variant into the first package", () => {
  const plan = packages.planServicePackageSync(
    [variant({ id: "default", sku: "ALFA-1", stock: 4, options: { color: "Red" } })],
    [
      draft({ key: "first", group: "Prepaid", compareAt: "3.5", imageUrl: "https://cdn/x.webp" }),
      draft({ key: "second", label: "10 Days + $3.79 Credits", price: "4.44", available: false }),
    ],
  );
  assert.deepEqual(plan.deactivate, []);
  assert.deepEqual(plan.updates, [
    {
      key: "first",
      id: "default",
      input: {
        title: "Prepaid · 30 Days + $1 Credit",
        sku: "ALFA-1",
        barcode: "",
        price: 3.34,
        compareAt: 3.5,
        stock: 4,
        trackInventory: false,
        allowBackorder: false,
        options: { Group: "Prepaid", Package: "30 Days + $1 Credit" },
        imageUrl: "https://cdn/x.webp",
        sortOrder: 0,
        isActive: true,
      },
    },
  ]);
  assert.equal(plan.creates.length, 1);
  assert.deepEqual(plan.creates[0].input, {
    title: "10 Days + $3.79 Credits",
    sku: "",
    barcode: "",
    price: 4.44,
    compareAt: null,
    stock: 0,
    trackInventory: true,
    allowBackorder: false,
    options: { Package: "10 Days + $3.79 Credits" },
    imageUrl: "",
    sortOrder: 10,
    isActive: true,
  });
});

test("later saves update, reorder and deactivate without deleting", () => {
  const existing = [
    variant({ id: "a", options: { Package: "A" }, sortOrder: 0 }),
    variant({ id: "b", options: { Package: "B" }, sortOrder: 10 }),
    variant({ id: "old", options: { Package: "Old" }, isActive: false }),
    variant({ id: "hw", options: { color: "Blue" }, sortOrder: 20 }),
  ];
  const plan = packages.planServicePackageSync(existing, [
    draft({ key: "b", variantId: "b", label: "B" }),
    draft({ key: "new", label: "C" }),
  ]);
  // "hw" is a leftover non-package row, so the new package reuses it.
  assert.deepEqual(
    plan.updates.map(({ id, input }) => [id, input.options.Package, input.sortOrder]),
    [
      ["b", "B", 0],
      ["hw", "C", 10],
    ],
  );
  assert.deepEqual(plan.creates, []);
  assert.deepEqual(
    plan.deactivate.map(({ id, input }) => [id, input.isActive, input.options]),
    [["a", false, { Package: "A" }]],
  );
});

test("the editor reads only active package rows, in order", () => {
  const drafts = packages.servicePackagesFromVariants([
    variant({ id: "2", options: { package: " Gold ", GROUP: "Airtime" }, sortOrder: 10, price: 5, compareAt: 6 }),
    variant({ id: "1", options: { Package: "Silver" }, sortOrder: 0, trackInventory: true, stock: 0 }),
    variant({ id: "3", options: { Package: "Gone" }, isActive: false }),
    variant({ id: "4", options: { color: "Red" } }),
  ]);
  assert.deepEqual(
    drafts.map(({ variantId, label, group, price, compareAt, available }) => [
      variantId,
      label,
      group,
      price,
      compareAt,
      available,
    ]),
    [
      ["1", "Silver", "", "10", "", false],
      ["2", "Gold", "Airtime", "5", "6", true],
    ],
  );
});

test("the storefront groups packages into tabs only when every variant is a package", () => {
  const node = (variants) => ({ variants: { edges: variants.map((v) => ({ node: v })) } });
  const storeVariant = (id, options) => ({
    id,
    title: id,
    price: { amount: "1", currencyCode: "USD" },
    availableForSale: true,
    selectedOptions: options,
  });
  const groups = packages.storefrontServicePackages(
    node([
      storeVariant("1", [{ name: "Group", value: "Prepaid" }, { name: "Package", value: "A" }]),
      storeVariant("2", [{ name: "Group", value: "Airtime" }, { name: "Package", value: "B" }]),
      storeVariant("3", [{ name: "Group", value: "Prepaid" }, { name: "Package", value: "C" }, { name: "Condition", value: "New" }]),
    ]),
  );
  assert.deepEqual(
    groups.map((group) => [group.name, group.packages.map((entry) => entry.variant.id)]),
    [
      ["Prepaid", ["1", "3"]],
      ["Airtime", ["2"]],
    ],
  );
  assert.equal(
    packages.storefrontServicePackages(
      node([storeVariant("1", [{ name: "Package", value: "A" }]), storeVariant("2", [{ name: "Color", value: "Red" }])]),
    ),
    null,
  );
  assert.equal(packages.storefrontServicePackages(node([])), null);
});

test("the product form edits services as packages and saves them on purpose", async () => {
  const page = await read("../src/dashboard/pages/ProductFormPage.tsx");
  assert.match(page, /const servicePackagesMode = isServiceType\(selectedProductType\);/);
  // Digital service providers are inferred for Alfa/Touch; package names are
  // entered once in Packages & Prices and mirrored to the legacy DB attribute.
  assert.match(page, /const fixedServiceProvider =/);
  assert.match(page, /package: servicePackages\[0\]\?\.label\?\.trim\(\) \?\? ""/);
  assert.match(page, /hiddenFields=\{hiddenKindFields\}/);
  assert.match(page, /\["package", \.\.\.\(fixedServiceProvider \? \["provider"\] : \[\]\)\]/);
  // Hardware-only condition, warranty, specifications and the product gallery
  // follow the central section list, which hides them for every service.
  assert.match(page, /\{showSection\("condition"\) \? \(\s+<OptionalPanel\s+id="product-condition"/);
  assert.match(page, /\{showSection\("warranty"\) \? \(\s+<OptionalPanel id="product-warranty"/);
  assert.match(page, /\{showSection\("specifications"\) \? \(\s+<OptionalPanel\s+id="product-specifications"/);
  assert.match(page, /\{showSection\("media"\) \? \(\s+<div id="product-media"/);
  assert.match(page, /for \(const section of showSection\("specifications"\) \? specificationTemplate\.sections : \[\]\)/);
  // A service has no product gallery: it needs a package image to publish, and
  // the first package image becomes the product image the store requires.
  assert.match(page, /hasPublishImage: servicePackagesMode\s+\? packageImageReady/);
  assert.match(page, /publishImageSource: servicePackagesMode \? "package" : "product"/);
  assert.match(page, /invalidSpecifications: \(showSection\("specifications"\) \? specificationTemplate\.sections : \[\]\)/);
  assert.match(page, /<ServicePackagesEditor/);
  // Packages are validated before any write and never written by autosave.
  assert.match(page, /if \(automatic && packagesNeedSync\) return;\s+const packageCheck = validateServicePackages\(servicePackages\);/);
  assert.match(page, /const syncPackages = servicePackagesMode && !automatic && packagesNeedSync;/);
  // A new service is saved as a draft and published only after its packages exist.
  assert.match(page, /createWithImages \|\| createWithVariantOptions \|\| createWithPackages/);
  const sync = page.indexOf("if (syncPackages) {");
  const publish = page.indexOf("if (createAsDraft && status === \"Active\") {");
  assert.ok(sync > 0 && publish > sync);
  // Product-level price, stock and colour variants are hidden for services.
  assert.match(page, /servicePackagesMode \? null : \(\s+<div\s+id="product-inventory"/);
  assert.match(page, /data-testid="service-pricing-note"/);
  assert.match(page, /servicePackagesMode && selectedProductType \? \(/);
  // Removed packages are deactivated, never deleted.
  assert.doesNotMatch(page, /deleteDashboardProductVariant/);
});

test("the product page shows package cards instead of variant chips for services", async () => {
  const route = await read("../src/routes/product.$handle.tsx");
  const picker = await read("../src/components/product/ServicePackagePicker.tsx");
  assert.match(route, /const servicePackageGroups = useMemo\(\(\) => storefrontServicePackages\(node\), \[node\]\);/);
  assert.match(route, /<ServicePackagePicker/);
  assert.match(route, /servicePackageGroups \? null : \(\s+<VariantPicker/);
  assert.match(picker, /role="radiogroup"/);
  assert.match(picker, /role="radio"\s+aria-checked=\{selected\}\s+disabled=\{!available\}/);
  assert.match(picker, /aria-pressed=\{active\}/);
});

function extract(source, name) {
  const file = ts.createSourceFile("source.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let result;
  (function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === name) {
      result = `const ${node.getText(file)};`;
    }
    ts.forEachChild(node, visit);
  })(file);
  assert.ok(result, `Missing production function: ${name}`);
  return result;
}
function evaluate(source, dependencies, result) {
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function("exports", ...Object.keys(dependencies), `${js}\nreturn ${result};`)(
    {},
    ...Object.values(dependencies),
  );
}

async function serviceSave({
  id = null, drafts, existingVariants, status = "Active", automatic = false,
  existingStatus = "Active", withImage = true, uploadFails = false, formImage = "https://cdn.test/p.webp",
  title = "Touch", needSync = true, db = null, uploadBase = "https://cdn.test",
}) {
  const page = await read("../src/dashboard/pages/ProductFormPage.tsx");
  const calls = { sequence: [], payloads: [], writes: [], errors: [], state: {} };
  const images = withImage ? { [drafts[0].key]: { file: { name: "card.png" }, preview: "blob:card" } } : {};
  const syncDependencies = {
    servicePackages: drafts,
    packageImages: images,
    packageVariantIdsRef: { current: new Map() },
    planServicePackageSync: packages.planServicePackageSync,
    loadDashboardProductVariants: async () => ({ variants: existingVariants }),
    saveAdvancedVariantBatch: async (productId, batch, options) => {
      calls.sequence.push(`batch:${productId}`);
      calls.writes.push(["batch", batch, options]);
      return batch.map((entry, index) => ({
        ...entry.input,
        id: entry.id ?? `created-${index}`,
        productId,
        createdAt: "",
        updatedAt: "",
      }));
    },
    refreshDashboardProductVariantCache: () => calls.sequence.push("refresh"),
    chunkVariantBatch: packages.chunkVariantBatch,
    servicePackageImagesToClear: packages.servicePackageImagesToClear,
    clearDashboardVariantImage: async (_productId, variantId, options) => {
      calls.sequence.push(`clear:${variantId}`);
      calls.writes.push(["clear", variantId, options]);
    },
    uploadDashboardVariantImage: async (_productId, variantId) => {
      calls.sequence.push(`image:${variantId}`);
      if (uploadFails) throw new Error("upload failed");
      return { url: `${uploadBase}/${variantId}.webp` };
    },
  };
  const syncServicePackages = evaluate(extract(page, "syncServicePackages"), syncDependencies, "syncServicePackages");
  const record = (name) => (value) => {
    calls.state[name] = typeof value === "function" ? value(calls.state[name]) : value;
  };
  const validation = packages.validateServicePackages(drafts);
  const dependencies = {
    id,
    existing: id ? { status: existingStatus, price: 1, compareAt: null, sku: "", barcode: "", stock: 0 } : null,
    variantCount: existingVariants.length,
    variantLocked: existingVariants.length > 1,
    stockBaseline: 0,
    form: { title, description: "", brandId: "", categoryId: "c", status, price: "", compareAt: "", sku: "", barcode: "", stock: "", imageUrl: formImage, seoTitle: "", seoDescription: "", productType: "", tags: "", titleAr: "", descriptionAr: "" },
    pendingImages: [],
    partialDraftIdRef: { current: null },
    uploadedPreviewsRef: { current: new Set() },
    primaryUploadedUrlRef: { current: "" },
    newVariantColor: "",
    newVariantStorage: "",
    variantColorValue: "",
    variantStorageValue: "",
    // A service follows the general kind: each package holds its own value.
    kind: { id: "general" },
    attributes: {},
    effectiveAttributes: {},
    kindFieldVisibility: { multiVariant: false },
    attributeCheck: { valid: true, errors: [] },
    setShowAttributeErrors: () => {},
    productAttributesForSave: (_kind, values) => values,
    supplierChoice: null,
    supplierId: "",
    saveProductPreferredSupplier: async () => {},
    setSupplierChoice: () => {},
    productKindFieldNames: () => ({}),
    kindFeature: true,
    setKindsAvailable: () => {},
    specificationTemplate: { sections: [] },
    specifications: {},
    catalogDetails: {},
    // Touch recharge hides brand, condition, warranty, specifications and shipping.
    showSection: (section) => !["brand", "condition", "warranty", "specifications", "shipping"].includes(section),
    valuesForHiddenSections,
    EMPTY_CATALOG_DETAILS: {},
    expectedCost: "",
    productSlug: "",
    canonicalUrl: "",
    SITE_URL: "https://example.test",
    canonicalProductPath: () => "",
    setCatalogDetails: () => {},
    serialTracking: false,
    optionalNumber: () => null,
    setSaveProblem: () => {},
    collectionIds: [],
    persistedCollectionIds: [],
    brands: [],
    categories: [],
    validateProductDraft: (draft, _unpriced, variantManaged) => {
      calls.variantManaged = variantManaged;
      calls.validatedTitle = draft.title;
      return { valid: true, errors: {} };
    },
    validateSpecificationValue: () => null,
    normalizeProductSpecifications: (value) => value,
    saveDashboardProduct: async (input) => {
      calls.sequence.push(`save:${input.status}`);
      calls.payloads.push(input);
      if (db) {
        // The live database: the editor adds a gallery image only for a new
        // product, and publishing needs a gallery image (deferred trigger).
        if (!input.id && input.imageUrl.trim()) {
          db.gallery.push({ id: `g-${db.gallery.length}`, url: input.imageUrl.trim(), isPrimary: true, sortOrder: 0 });
        }
        if (input.status === "Active" && !db.gallery.some((image) => image.url.trim())) {
          throw new Error("publication requires a title, an image and positive prices for active variants");
        }
      }
      return { id: "product-id", handle: "touch", stock: 0, variantManagedSeparately: true };
    },
    loadDashboardProductVariants: async () => ({ variants: existingVariants }),
    updateDashboardProductVariant: async () => {},
    uploadDashboardProductImage: async () => ({ image: { url: "" } }),
    getProductImageResolution: () => "standard",
    t: (value) => value,
    ar: true,
    friendlyProductSaveError: (message) => ({ message }),
    isSerialStockError: () => false,
    setStockBaseline: () => {},
    setLastSaved: () => {},
    setListRevision: () => {},
    revealSection: () => ({ scrollIntoView: () => {} }),
    setForm: () => {},
    setExisting: () => {},
    markDraftSaved: () => {},
    setPersistedCollectionIds: () => {},
    setSpecifications: () => {},
    setAiSpecificationKeys: () => {},
    setSaved: () => {},
    setPublishReviewExpanded: () => {},
    setFieldErrors: () => {},
    setPublishError: (message) => { if (message) calls.errors.push(message); },
    setUploadedImageCount: () => {},
    setVariantRevision: () => {},
    setSaving: () => {},
    toast: { success: () => {}, error: (message) => calls.errors.push(message) },
    navigate: (path) => calls.sequence.push(`navigate:${path}`),
    document: { getElementById: () => ({ scrollIntoView: () => {} }) },
    URL: { revokeObjectURL: (url) => calls.sequence.push(`revoke:${url}`) },
    servicePackagesMode: true,
    packagesNeedSync: needSync,
    ensureDashboardServiceProductImage: async (productId, url) => {
      calls.sequence.push(`gallery:${url}`);
      if (!db) return;
      const plan = packages.planServiceGalleryImage(db.gallery, url, productId);
      calls.writes.push(["gallery", plan]);
      if (plan.action === "insert") {
        db.gallery.push({ id: `g-${db.gallery.length}`, url: plan.url, isPrimary: db.gallery.length === 0, sortOrder: 0 });
      } else if (plan.action === "update") {
        db.gallery = db.gallery.map((image) => image.id === plan.imageId ? { ...image, url: plan.url } : image);
      }
    },
    serviceDefaultTitle: "Alfa recharge",
    serviceDefaultTitleAr: "تعبئة ألفا",
    servicePackages: drafts,
    packageStartingPrice: packages.servicePackageStartingPrice(drafts),
    packageImages: images,
    packageImageReady: packages.servicePackagesHaveImage(drafts, Object.keys(images)),
    servicePackageCoverImage: packages.servicePackageCoverImage,
    validateServicePackages: () => validation,
    parsePackagePrice: packages.parsePackagePrice,
    syncServicePackages,
    setPackageValidation: record("validation"),
    setServicePackages: record("packages"),
    setPackageImages: record("images"),
    setPackagesDirty: record("dirty"),
    setVariantCount: record("variantCount"),
  };
  const handleSave = evaluate(extract(page, "handleSave"), dependencies, "handleSave");
  await handleSave(status, automatic);
  return calls;
}

test("a new service saves as a draft, writes its packages, then publishes", async () => {
  const drafts = [
    draft({ key: "touch-1", price: "4.44", compareAt: "5" }),
    draft({ key: "touch-2", label: "10 Days + $3.79 Credits", price: "3.34" }),
  ];
  const calls = await serviceSave({
    drafts,
    existingVariants: [variant({ id: "default", price: 3.34 })],
  });
  assert.deepEqual(calls.errors, []);
  assert.equal(calls.variantManaged, true);
  assert.deepEqual(calls.sequence, [
    "save:Draft",
    "batch:product-id",
    "image:default",
    "refresh",
    "revoke:blob:card",
    // The store needs a gallery image to publish: the first package picture.
    "gallery:https://cdn.test/default.webp",
    "save:Active",
    "navigate:/dashboard/products/product-id",
  ]);
  assert.equal(calls.writes.filter(([kind]) => kind === "batch").length, 1);
  assert.equal(calls.writes.find(([kind]) => kind === "batch")[1].length, 2);
  // The product price is the cheapest package, with that package's compare-at.
  assert.equal(calls.payloads[0].price, 3.34);
  assert.equal(calls.payloads[0].compareAt, null);
  assert.deepEqual(
    calls.state.packages.map(({ variantId, imageUrl }) => [variantId, imageUrl]),
    [
      ["default", "https://cdn.test/default.webp"],
      ["created-1", ""],
    ],
  );
  assert.equal(calls.state.dirty, false);
  assert.deepEqual(calls.state.images, {});
  assert.equal(calls.state.variantCount, 2);
  // The store only publishes a product with an image: the first package image
  // (uploaded just before) becomes the product image in the publishing save.
  assert.equal(calls.payloads[1].imageUrl, "https://cdn.test/default.webp");
});

test("a service saved with no product name takes its type's name", async () => {
  const calls = await serviceSave({
    title: "",
    drafts: [draft({ key: "touch-1" })],
    existingVariants: [variant({ id: "default", price: 3.34 })],
  });
  assert.deepEqual(calls.errors, []);
  assert.equal(calls.validatedTitle, "Alfa recharge");
  assert.equal(calls.payloads[0].title, "Alfa recharge");
  assert.equal(calls.payloads[0].organization.titleAr, "تعبئة ألفا");
});

test("a published service takes its new first package picture as the product image", async () => {
  const calls = await serviceSave({
    id: "product-id",
    existingStatus: "Active",
    drafts: [draft({ key: "touch-1", variantId: "default" })],
    existingVariants: [variant({ id: "default", price: 3.34 })],
  });
  assert.deepEqual(calls.errors, []);
  assert.deepEqual(calls.sequence.filter((step) => step.startsWith("save:") || step.startsWith("batch:") || step.startsWith("image:") || step === "refresh"), [
    "save:Active",
    "batch:product-id",
    "image:default",
    "refresh",
    "save:Active",
  ]);
  assert.equal(calls.payloads[1].imageUrl, "https://cdn.test/default.webp");
});

test("a service whose package picture did not save stays a draft", async () => {
  const calls = await serviceSave({
    drafts: [draft({ key: "touch-1" })],
    existingVariants: [variant({ id: "default" })],
    uploadFails: true,
    formImage: "",
  });
  assert.deepEqual(calls.sequence.filter((step) => step.startsWith("save:")), ["save:Draft"]);
  assert.equal(calls.errors.length, 1);
});

test("a service with no package image is not published, and nothing is written", async () => {
  const calls = await serviceSave({
    drafts: [draft({ key: "touch-1" })],
    existingVariants: [variant({ id: "default" })],
    withImage: false,
  });
  assert.deepEqual(calls.sequence, []);
  assert.equal(calls.errors.length, 1);
  assert.match(calls.errors[0], /صورة لباقة/);
});

test("a saved draft service is published only after its package images are saved", async () => {
  const calls = await serviceSave({
    id: "product-id",
    existingStatus: "Draft",
    drafts: [draft({ key: "touch-1", variantId: "default" })],
    existingVariants: [variant({ id: "default", price: 3.34 })],
  });
  assert.deepEqual(calls.errors, []);
  assert.deepEqual(calls.sequence.filter((step) => step.startsWith("save:") || step.startsWith("batch:") || step.startsWith("image:") || step === "refresh"), [
    "save:Draft",
    "batch:product-id",
    "image:default",
    "refresh",
    "save:Active",
  ]);
  assert.equal(calls.payloads[1].imageUrl, "https://cdn.test/default.webp");
});

test("a new service publishes under the store's real image rule", async () => {
  const db = { gallery: [] };
  const calls = await serviceSave({
    drafts: [draft({ key: "touch-1" }), draft({ key: "touch-2", label: "10 Days + $3.79 Credits", price: "5" })],
    existingVariants: [variant({ id: "default", price: 3.34 })],
    formImage: "",
    uploadBase: `${STORE}/variants/product-id`,
    db,
  });
  assert.deepEqual(calls.errors, []);
  const cover = `${STORE}/variants/product-id/default.webp`;
  assert.deepEqual(calls.sequence, [
    "save:Draft",
    "batch:product-id",
    "image:default",
    "refresh",
    "revoke:blob:card",
    `gallery:${cover}`,
    "save:Active",
    "navigate:/dashboard/products/product-id",
  ]);
  assert.deepEqual(db.gallery.map(({ url, isPrimary }) => [url, isPrimary]), [[cover, true]]);
});

test("a draft service saved before the fix publishes from its saved package picture", async () => {
  const cover = `${STORE}/variants/product-id/default.webp?v=1`;
  const db = { gallery: [] };
  const calls = await serviceSave({
    id: "product-id",
    existingStatus: "Draft",
    drafts: [draft({ key: "touch-1", variantId: "default", imageUrl: cover })],
    existingVariants: [variant({ id: "default", price: 3.34, imageUrl: cover })],
    withImage: false,
    needSync: false,
    formImage: "",
    db,
  });
  assert.deepEqual(calls.errors, []);
  assert.deepEqual(calls.sequence.filter((step) => !step.startsWith("navigate:")), [
    "save:Draft",
    `gallery:${cover}`,
    "save:Active",
  ]);
  assert.equal(db.gallery.length, 1);
  assert.equal(db.gallery[0].url, cover);
});

test("a published service that already shows its package picture writes no image", async () => {
  // Alfa Recharge Cards: its gallery image is its first package picture.
  const cover = `${STORE}/variants/product-id/default.webp?v=1`;
  const db = { gallery: [galleryImage({ id: "alfa", url: cover })] };
  const calls = await serviceSave({
    id: "product-id",
    existingStatus: "Active",
    drafts: [draft({ key: "touch-1", variantId: "default", imageUrl: cover })],
    existingVariants: [variant({ id: "default", price: 3.34, imageUrl: cover })],
    withImage: false,
    needSync: false,
    formImage: "",
    db,
  });
  assert.deepEqual(calls.errors, []);
  assert.deepEqual(calls.writes.filter(([kind]) => kind === "gallery"), [["gallery", { action: "none" }]]);
  assert.deepEqual(db.gallery, [galleryImage({ id: "alfa", url: cover })]);
});

test("a published service's image follows a new first package picture", async () => {
  const old = `${STORE}/variants/product-id/default.webp?v=1`;
  const db = { gallery: [galleryImage({ id: "alfa", url: old })] };
  const calls = await serviceSave({
    id: "product-id",
    existingStatus: "Active",
    drafts: [draft({ key: "touch-1", variantId: "default", imageUrl: old })],
    existingVariants: [variant({ id: "default", price: 3.34, imageUrl: old })],
    formImage: "",
    uploadBase: `${STORE}/variants/product-id`,
    db,
  });
  assert.deepEqual(calls.errors, []);
  assert.deepEqual(db.gallery.map(({ id, url }) => [id, url]), [["alfa", `${STORE}/variants/product-id/default.webp`]]);
});

test("autosave and broken packages never touch the service image", async () => {
  const db = { gallery: [] };
  const autosave = await serviceSave({
    id: "product-id",
    existingStatus: "Draft",
    status: "Draft",
    drafts: [draft({ key: "ok", variantId: "default", imageUrl: `${STORE}/variants/product-id/default.webp` })],
    existingVariants: [variant({ id: "default" })],
    automatic: true,
    needSync: false,
    db,
  });
  assert.equal(autosave.sequence.some((step) => step.startsWith("gallery:")), false);
  assert.deepEqual(db.gallery, []);
});

test("broken packages stop the save before anything is written", async () => {
  const calls = await serviceSave({
    id: "product-id",
    drafts: [draft({ key: "bad", price: "" })],
    existingVariants: [variant({ id: "default" })],
  });
  assert.deepEqual(calls.sequence, []);
  assert.equal(calls.errors.length, 1);
  assert.equal(calls.state.validation.issues[0].field, "price");
});

test("autosave never writes unsaved package edits", async () => {
  const calls = await serviceSave({
    id: "product-id",
    drafts: [draft({ key: "ok" })],
    existingVariants: [variant({ id: "default" })],
    automatic: true,
  });
  assert.deepEqual(calls.sequence, []);
});

test("batches never exceed the 100 rows the database accepts", () => {
  assert.deepEqual(packages.chunkVariantBatch([]), []);
  const rows = Array.from({ length: 230 }, (_, index) => index);
  assert.deepEqual(packages.chunkVariantBatch(rows).map((chunk) => chunk.length), [100, 100, 30]);
  assert.deepEqual(packages.chunkVariantBatch(rows).flat(), rows);
});

test("a removed saved package picture is listed for clearing, a replaced one is not", () => {
  const existing = [
    variant({ id: "a", imageUrl: "https://cdn.test/a.webp" }),
    variant({ id: "b", imageUrl: "https://cdn.test/b.webp" }),
    variant({ id: "c", imageUrl: "" }),
    variant({ id: "d", imageUrl: "https://cdn.test/d.webp" }),
  ];
  const plan = packages.planServicePackageSync(existing, [
    draft({ key: "removed", variantId: "a", label: "A", imageUrl: "" }),
    draft({ key: "replaced", variantId: "b", label: "B", imageUrl: "" }),
    draft({ key: "never-had", variantId: "c", label: "C", imageUrl: "" }),
    draft({ key: "kept", variantId: "d", label: "D", imageUrl: "https://cdn.test/d.webp" }),
  ]);
  assert.deepEqual(packages.servicePackageImagesToClear(plan.updates, existing, ["replaced"]), ["a"]);
});

test("removing a saved package picture clears it in the store", async () => {
  const calls = await serviceSave({
    id: "product-id",
    drafts: [
      draft({ key: "touch-1", variantId: "v2", label: "A", imageUrl: "https://cdn.test/v2.webp" }),
      draft({ key: "touch-2", variantId: "default", label: "B", imageUrl: "" }),
    ],
    existingVariants: [
      variant({ id: "v2", options: { Package: "A" }, imageUrl: "https://cdn.test/v2.webp" }),
      variant({ id: "default", options: { Package: "B" }, imageUrl: "https://cdn.test/old.webp" }),
    ],
  });
  assert.deepEqual(calls.errors, []);
  assert.deepEqual(calls.sequence.filter((step) => /^(batch|clear|image):|^refresh$/.test(step)), [
    "batch:product-id",
    "clear:default",
    "image:v2",
    "refresh",
  ]);
  // One storefront refresh at the end, not one per cleared picture.
  assert.deepEqual(calls.writes.find(([kind]) => kind === "clear")[2], { refresh: false });
});

test("a failed package picture upload still refreshes the store once", async () => {
  const calls = await serviceSave({
    drafts: [draft({ key: "touch-1" })],
    existingVariants: [variant({ id: "default" })],
    uploadFails: true,
    formImage: "",
  });
  assert.equal(calls.errors.length, 1);
  assert.deepEqual(calls.sequence.filter((step) => /^(batch|image):|^refresh$/.test(step)), [
    "batch:product-id",
    "image:default",
    "refresh",
  ]);
});

test("a service that replaces many old variants saves in batches the database accepts", async () => {
  const drafts = Array.from({ length: 60 }, (_, index) =>
    draft({ key: `p-${index}`, label: `Package ${index}`, price: "2" }),
  );
  const existingVariants = Array.from({ length: 110 }, (_, index) =>
    variant({ id: `old-${index}`, sortOrder: index }),
  );
  const calls = await serviceSave({ id: "product-id", drafts, existingVariants });
  assert.deepEqual(calls.errors, []);
  const batches = calls.writes.filter(([kind]) => kind === "batch").map(([, rows]) => rows);
  assert.deepEqual(batches.map((rows) => rows.length), [100, 10]);
  // Every package is in the first batch; later batches only switch old rows off.
  assert.equal(batches[0].filter((row) => row.key).length, 60);
  assert.ok(batches[1].every((row) => row.input.isActive === false));
});

test("the service image is written only as a gallery row, never by moving or deleting files", async () => {
  const catalog = await read("../src/dashboard/data/catalog.ts");
  const start = catalog.indexOf("export async function ensureDashboardServiceProductImage(");
  assert.ok(start > 0, "catalog exports ensureDashboardServiceProductImage");
  const body = catalog.slice(start, catalog.indexOf("\nexport async function", start + 10));
  assert.match(body, /await requireDashboardRole\(\)/);
  assert.match(body, /planServiceGalleryImage\(images, coverUrl, productId\)/);
  assert.match(body, /\.from\("store_product_images"\)\s*\.insert\(/);
  // An update is scoped to this product's own row.
  assert.match(body, /\.eq\("id", plan\.imageId\)\s*\.eq\("product_id", productId\)/);
  assert.doesNotMatch(body, /\.storage|\.remove\(|\.delete\(/);
  const form = await read("../src/dashboard/pages/ProductFormPage.tsx");
  const ensure = form.indexOf("await ensureDashboardServiceProductImage(savedProduct.id, packageCoverImage, saveTitle)");
  const publish = form.indexOf('status: "Active",\n          imageUrl: servicePackagesMode');
  assert.ok(ensure > 0 && publish > ensure, "the gallery image is saved before the publishing save");
});
