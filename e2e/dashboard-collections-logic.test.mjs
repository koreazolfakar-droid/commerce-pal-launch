// What the Collections pages decide in the browser: field rules, merging two
// people's edits, and what is sent again after a lost answer. The real modules
// run here against a stand-in for the Supabase client.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const stand = { calls: [], answers: [], refreshes: 0 };
globalThis.__collectionsStand = stand;
const STUBS = {
  "@/integrations/supabase/client": `
    const stand = globalThis.__collectionsStand;
    const next = (name, args) => {
      stand.calls.push({ name, args });
      return Promise.resolve(stand.answers.shift() ?? { data: null, error: null, status: 200 });
    };
    export const supabase = {
      rpc: next,
      from: (table) => {
        const query = { select: (columns) => ((query.columns = columns), query) };
        for (const step of ["eq", "order", "range", "limit"]) query[step] = () => query;
        query.maybeSingle = () => next(table, query.columns);
        query.then = (resolve, reject) => next(table, query.columns).then(resolve, reject);
        return query;
      },
    };`,
  "@/dashboard/data/catalog": `export const getDashboardRole = async () => "admin";`,
  "@/lib/nativeStore": `
    export const invalidateNativeStoreCache = () => {};
    export const broadcastStorefrontRefresh = () => { globalThis.__collectionsStand.refreshes += 1; };`,
};
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "~src": new URL("../src", import.meta.url).pathname } },
  plugins: [
    {
      name: "collections-stand",
      enforce: "pre",
      resolveId(id) {
        if (id in STUBS) return `\0${id}`;
        return id.startsWith("@/") ? this.resolve(id.replace("@/", "~src/")) : null;
      },
      load: (id) => STUBS[id.slice(1)] ?? null,
    },
  ],
});
test.after(() => server.close());

const load = (path) => server.ssrLoadModule(`/src/dashboard/${path}.ts`);
const form = await load("lib/collectionForm");
const edits = await load("lib/collectionEdits");
const errors = await load("lib/collectionErrors");
const workspace = await load("lib/collectionWorkspace");
const data = await load("data/collections");
const { localizeMessage } = await load("lib/toast");

const ID = "11111111-1111-4111-8111-111111111111";
const input = (patch = {}) => ({
  ...form.EMPTY_COLLECTION,
  title: "Travel",
  handle: "travel",
  ...patch,
});
const rowOf = (patch = {}) => ({
  id: ID,
  title: "Travel",
  handle: "travel",
  title_ar: null,
  description: "",
  image_url: null,
  sort_order: 0,
  version: 1,
  is_active: true,
  is_featured: false,
  seo_title: null,
  seo_description: null,
  created_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z",
  ...patch,
});
const ok = (value) => ({ data: value, error: null, status: 200 });
const refused = (message, code = "P0001") => ({
  data: null,
  error: { message, code },
  status: 400,
});
const NO_ANSWER = { data: null, error: { message: "TypeError: Failed to fetch" }, status: 0 };
const change = (ids, previous) =>
  ok({ changed: true, previous_product_ids: previous, product_ids: ids });
const sent = () => stand.calls.map((call) => call.name);
const fails = async (promise) => {
  const cause = await promise.then(
    () => assert.fail("expected an error"),
    (error) => error,
  );
  return { code: errors.collectionErrorCode(cause), message: cause.message, field: cause.field };
};

beforeEach(() => Object.assign(stand, { calls: [], answers: [], refreshes: 0 }));

test("each field reports its own problem, at the length the database refuses", () => {
  const problems = (patch, saved) => form.collectionFieldErrors(input(patch), saved);
  assert.deepEqual(problems(), {});
  for (const [name, limit] of Object.entries(form.COLLECTION_LIMITS)) {
    const text = (length) =>
      name === "imageUrl" ? `https://a.b/${"x".repeat(length - 12)}` : "x".repeat(length);
    assert.deepEqual(problems({ [name]: text(limit) }), {}, `${name} at its limit`);
    assert.deepEqual(Object.keys(problems({ [name]: text(limit + 1) })), [name]);
  }
  assert.deepEqual(problems({ title: "😀".repeat(160) }), {}, "an emoji is one character");
  assert.deepEqual(Object.keys(problems({ title: " a ", handle: "عروض" })), ["title", "handle"]);
  for (const address of [
    "not an address",
    "//evil.example/x.png",
    "javascript:alert(1)",
    "https://",
  ])
    assert.ok(problems({ imageUrl: address }).imageUrl, address);
  for (const address of ["", "https://a.b/c.png", "/images/c.png"])
    assert.equal(problems({ imageUrl: address }).imageUrl, undefined, address);

  // What an older version stored is not an error until someone edits it.
  const old = input({ handle: "هواتف-مستعملة", imageUrl: "old picture" });
  assert.deepEqual(form.collectionFieldErrors({ ...old, title: "Used phones" }, old), {});
  assert.equal(form.storedCollectionInput(old, old).handle, "هواتف-مستعملة");
});

test("two people's edits are merged field by field and overlaps are named", () => {
  const opened = input({ description: "Old", seoTitle: "Old" });
  const mine = { ...opened, title: "Mine", description: "Mine" };
  const latest = { ...opened, description: "Theirs", titleAr: "سفر", isFeatured: true };
  assert.deepEqual(edits.mergeCollectionEdits(opened, mine, latest), {
    merged: { ...latest, title: "Mine", description: "Mine" },
    theirs: ["titleAr", "description", "isFeatured"].sort(
      (a, b) =>
        Object.keys(form.EMPTY_COLLECTION).indexOf(a) -
        Object.keys(form.EMPTY_COLLECTION).indexOf(b),
    ),
    both: ["description"],
  });
  const same = edits.mergeCollectionEdits(
    opened,
    { ...opened, title: "Same" },
    { ...opened, title: "Same" },
  );
  assert.deepEqual([same.theirs, same.both], [["title"], []], "the same edit is no conflict");
});

test("a page is redrawn from the saved order only when every product on it is known", () => {
  const known = ["a", "b", "c"].map((id, index) => ({ id, position: index + 1 }));
  const page = (ids, offset = 0, limit = 3) =>
    edits.pageFromOrder(ids, { offset, limit }, known)?.map((item) => [item.id, item.position]);
  assert.deepEqual(page(["b", "a", "c", "d"]), [
    ["b", 1],
    ["a", 2],
    ["c", 3],
  ]);
  assert.equal(page(["b", "c", "d", "a"]), undefined, "d comes from the next page");
  assert.equal(
    edits.pageFromOrder(["b", "c", "d", "a"], { offset: 0, limit: 3 }, known.slice(1)),
    null,
  );
  assert.deepEqual(
    page(["x", "a", "b"], 1),
    [
      ["a", 2],
      ["b", 3],
    ],
    "a short last page is complete",
  );
});

test("moves in a row are undone together, but never a colleague's change between them", () => {
  const change = (before, after) => ({
    changed: before !== after,
    previousIds: [...before],
    ids: [...after],
  });
  const first = change("abcd", "abdc");
  assert.deepEqual(edits.joinChanges(null, first), first);
  assert.deepEqual(edits.joinChanges(first, change("abdc", "adbc")), change("abcd", "adbc"));
  assert.deepEqual(
    edits.joinChanges(first, change("abdc", "abcd")),
    { ...change("abcd", "abcd"), changed: false },
    "back where it started: nothing to undo",
  );
  const afterColleague = change("abdcx", "adbcx");
  assert.deepEqual(edits.joinChanges(first, afterColleague), afterColleague);
});

test("a new address avoids the ones in use", () => {
  const taken = new Set(["cases", "cases-2"]);
  assert.equal(edits.freeCollectionHandle("cases", taken), "cases-3");
  assert.equal(edits.freeCollectionHandle("cables", taken), "cables");
  assert.equal(edits.freeCollectionHandle("", taken), "");
});

test("unfinished collections are counted and filtered, and rows move to an exact place", () => {
  const rows = [
    {
      id: "a",
      title: "A",
      titleAr: "أ",
      handle: "a",
      imageUrl: "/a.png",
      isActive: true,
      isFeatured: false,
      productCount: 0,
      sortOrder: 0,
    },
    {
      id: "b",
      title: "B",
      titleAr: " ",
      handle: "b",
      imageUrl: "",
      isActive: false,
      isFeatured: true,
      productCount: 2,
      sortOrder: 1,
    },
    {
      id: "c",
      title: "C",
      titleAr: "ج",
      handle: "c",
      imageUrl: "/c.png",
      isActive: true,
      isFeatured: false,
      productCount: 1,
      sortOrder: 2,
    },
  ];
  assert.deepEqual(workspace.countCollectionGaps(rows), { products: 1, arabic: 1, image: 1 });
  const ids = (...query) => workspace.filterCollections(rows, ...query).map((item) => item.id);
  assert.deepEqual(ids("", "all", "products"), ["a"]);
  assert.deepEqual(ids("", "active", "arabic"), []);
  assert.deepEqual(ids("", "draft", "image"), ["b"]);
  const moved = (id, place) => workspace.moveCollectionTo(rows, id, place)?.map((item) => item.id);
  assert.deepEqual(moved("c", 0), ["c", "a", "b"]);
  assert.deepEqual(moved("a", 2), ["b", "c", "a"]);
  assert.equal(moved("a", 0), undefined, "it is there already");
  assert.equal(moved("a", 3), undefined);
});

test("a lost answer is asked for once more, then reported as not confirmed", async () => {
  stand.answers = [NO_ANSWER, change(["b", "a"], ["a", "b"])];
  assert.deepEqual(await data.moveCollectionProduct(ID, "b", { before: "a" }), {
    changed: true,
    previousIds: ["a", "b"],
    ids: ["b", "a"],
  });
  assert.deepEqual(sent(), ["move_store_collection_product", "move_store_collection_product"]);
  assert.deepEqual(stand.calls[0].args, stand.calls[1].args, "the same request");
  assert.equal(stand.refreshes, 1);

  stand.calls = [];
  stand.answers = [NO_ANSWER, { ...NO_ANSWER, status: 504 }];
  assert.equal((await fails(data.removeCollectionProducts(ID, ["a"]))).code, "unconfirmed");
  assert.equal(sent().length, 2, "never a third time on its own");

  // A refusal is an answer: it is not sent again.
  stand.calls = [];
  stand.answers = [refused("collection products were changed by someone else")];
  assert.equal(
    (await fails(data.saveDashboardCollectionProducts(ID, ["a"], ["b"]))).code,
    "conflict",
  );
  assert.equal(sent().length, 1);
  assert.equal(stand.refreshes, 1, "nothing changed, so the store is not told");
});

test("product changes name only their own products, never the whole list", async () => {
  stand.answers = [change(["a", "b"], ["a"]), change(["a"], ["a", "b"])];
  await data.addCollectionProducts(ID, ["b"]);
  await data.removeCollectionProducts(ID, ["b"]);
  assert.deepEqual(
    stand.calls.map(({ name, args }) => [name, args]),
    [
      ["add_store_collection_products", { p_collection_id: ID, p_product_ids: ["b"] }],
      ["remove_store_collection_products", { p_collection_id: ID, p_product_ids: ["b"] }],
    ],
  );
  // Undo stores a whole list, but names the list it expects to replace.
  stand.answers = [change(["a", "b"], ["a"])];
  await data.saveDashboardCollectionProducts(ID, ["a", "b"], ["a"]);
  assert.deepEqual(stand.calls.at(-1).args.p_expected_product_ids, ["a"]);
});

test("creating twice with the same draft adds one collection and keeps the later text", async () => {
  // The first attempt was stored without its Arabic title; its answer was lost.
  stand.answers = [ok(rowOf()), ok(rowOf({ title_ar: "سفر", version: 2 }))];
  const created = await data.createDashboardCollection(input({ titleAr: "سفر" }), ID);
  assert.deepEqual(sent(), ["create_store_collection", "update_store_collection"]);
  assert.equal(stand.calls[0].args.p_id, ID);
  assert.deepEqual(
    [stand.calls[1].args.p_title_ar, stand.calls[1].args.p_expected_version],
    ["سفر", 1],
  );
  assert.equal(created.titleAr, "سفر");

  Object.assign(stand, { calls: [], answers: [ok(rowOf())] });
  await data.createDashboardCollection(input(), ID);
  assert.deepEqual(sent(), ["create_store_collection"], "one request when nothing was lost");
});

test("a save names its version and does not read the collection again", async () => {
  stand.answers = [ok(rowOf({ version: 8, title: "Trips" }))];
  const saved = await data.updateDashboardCollection(ID, input({ title: "Trips" }), 7);
  assert.deepEqual(sent(), ["update_store_collection"]);
  assert.equal(stand.calls[0].args.p_expected_version, 7);
  assert.deepEqual([saved.version, saved.title], [8, "Trips"]);

  stand.answers = [refused("collection was changed by someone else")];
  assert.equal((await fails(data.updateDashboardCollection(ID, input(), 7))).code, "conflict");
  stand.answers = [refused("collection handle already exists", "23505")];
  const taken = await fails(data.updateDashboardCollection(ID, input(), 8));
  assert.deepEqual([taken.code, taken.field], ["field", "handle"]);
});

test("deleting: a repeated request that finds nothing left is a success, a first one is not", async () => {
  stand.answers = [NO_ANSWER, refused("collection not found")];
  await data.deleteDashboardCollection(ID);
  stand.answers = [refused("collection not found")];
  assert.equal((await fails(data.deleteDashboardCollection(ID))).code, "missing");
});

test("the list counts products without reading them, and a wrong id is simply not found", async () => {
  stand.answers = [ok([{ ...rowOf(), products: [{ count: 60 }], cover: [] }])];
  const [item] = await data.listDashboardCollections();
  assert.equal(item.productCount, 60);
  assert.deepEqual(sent(), ["store_collections"]);
  assert.match(stand.calls[0].args, /store_collection_products\(count\)/);
  assert.equal(item.coverUrl, "", "no product has a picture");
  stand.answers = [refused("invalid input syntax for type uuid", "22P02")];
  assert.equal(await data.getDashboardCollection("not-an-id"), null);
});

test("the list borrows a small product picture, and keeps the collection's own apart", async () => {
  const cover = (image) => [{ product: { images: [image] } }];
  const products = [{ count: 1 }];
  const [small, large] = ["https://a.b/small.webp", "https://a.b/large.webp"];
  stand.answers = [
    ok([
      { ...rowOf(), products, cover: cover({ url: large, thumbnail_url: small }) },
      { ...rowOf(), products, cover: cover({ url: large, thumbnail_url: null }) },
    ]),
  ];
  const items = await data.listDashboardCollections();
  assert.deepEqual(
    items.map((item) => [item.imageUrl, item.coverUrl]),
    [
      ["", small],
      ["", large],
    ],
  );
  // A borrowed picture is not in the store: the collection still counts as unfinished.
  assert.equal(workspace.countCollectionGaps(items).image, 2);
});

test("every refusal of the database has a clear sentence, in Arabic too", () => {
  const refusals = [
    "collection was changed by someone else",
    "collection products were changed by someone else",
    "product is not in this collection",
    "collection list was changed by someone else",
    "one or more products do not exist",
    "collection not found",
    "collection handle already exists",
    "valid collection handle required",
    "collection handle too long",
    "collection title required",
    "collection title too long",
    "collection arabic title too long",
    "collection description too long",
    "collection seo title too long",
    "collection seo description too long",
    "collection image url too long",
    "collection image url invalid",
    "dashboard admin required to delete a collection",
    "dashboard admin required to remove products",
    "dashboard staff required",
  ];
  const sentences = refusals.map((message) => {
    const error = errors.collectionError(refused(message), "Saving failed");
    assert.notEqual(error.code, "other", message);
    return error.message;
  });
  sentences.push(
    errors.collectionError(NO_ANSWER, "x").message,
    errors.collectionError(refused("function not found", "PGRST202"), "x").message,
    ...Object.values(form.collectionFieldErrors(input({ title: "", handle: "", imageUrl: "x y" }))),
  );
  for (const sentence of sentences) {
    const arabic = localizeMessage(sentence, "ar");
    assert.match(arabic, /[\u0600-\u06ff]/, `not translated: ${sentence}`);
    assert.equal(localizeMessage(sentence, "en"), sentence);
  }
  assert.equal(
    errors.collectionError(refused("something new"), "Saving failed").message,
    "Saving failed: something new",
    "an unknown refusal keeps its own words",
  );
});

test("the editor and the create form offer every field, labelled, in both languages", async () => {
  const { LanguageContext, translations } = await load("i18n");
  const component = async (name) =>
    (await server.ssrLoadModule(`/src/dashboard/components/collections/${name}.tsx`)).default;
  const Details = await component("CollectionDetails");
  const render = (lang, element) =>
    renderToStaticMarkup(
      createElement(
        LanguageContext.Provider,
        { value: { lang, setLang: () => {}, t: (key) => translations[lang][key] || key } },
        element,
      ),
    );
  const details = (lang, patch = {}, showAllErrors = false) =>
    render(
      lang,
      createElement(Details, {
        form: input(patch),
        saved: input(),
        errors: form.collectionFieldErrors(input(patch)),
        showAllErrors,
        disabled: false,
        onChange: () => {},
      }),
    );
  const labels = (html) =>
    [...html.matchAll(/<label[^>]*for="([^"]+)"[^>]*>(.*?)<\/label>/gs)].map(([, id, text]) => {
      assert.match(html, new RegExp(`id="${id}"`), "the label belongs to a field");
      return text.replace(/<[^>]+>/g, "").trim();
    });
  const english = details("en");
  for (const label of [
    "Title",
    "Arabic title",
    "Description",
    "Handle",
    "SEO title",
    "SEO description",
  ])
    assert.ok(labels(english).includes(label), `${label} in ${labels(english)}`);
  assert.equal(english.match(/role="switch"/g).length, 2, "active and featured");
  assert.match(english, /Collection image/);

  const arabic = details("ar");
  assert.equal(labels(arabic).length, labels(english).length);
  for (const label of labels(arabic)) assert.match(label, /[\u0600-\u06ff]/);

  // A problem stands beside its field and is announced with it.
  const refusedForm = details("en", { title: "" }, true);
  const described = refusedForm.match(/aria-invalid="true"[^>]*aria-describedby="([^"]+)"/)?.[1];
  assert.ok(described, "the field says it is wrong");
  assert.ok(described.split(" ").every((id) => refusedForm.includes(`id="${id}"`)));
  assert.doesNotMatch(
    details("en", { title: "" }),
    /aria-invalid="true"/,
    "not before it was used",
  );
});

test("a collection page gives search engines its own text, or a full default one", async () => {
  const { Route } = await server.ssrLoadModule("/src/routes/collections.$handle.tsx");
  const head = (patch) =>
    Route.options.head({
      params: { handle: "travel" },
      loaderData: { collection: { handle: "travel", title: "Travel", ...patch }, products: [] },
    });
  const meta = (result, name) =>
    result.meta.find((tag) =>
      name === "title" ? "title" in tag : tag.name === name || tag.property === name,
    );

  const own = head({
    seoTitle: "Travel gear",
    seoDescription: "Own words",
    image: { url: "/t.png" },
  });
  assert.equal(meta(own, "title").title, "Travel gear");
  assert.equal(meta(own, "description").content, "Own words");
  assert.match(meta(own, "og:image").content, /t\.png$/);
  assert.match(own.links.find((link) => link.rel === "canonical").href, /\/collections\/travel$/);

  const standard = head({ description: "Short" });
  assert.match(meta(standard, "title").title, /^Travel in Lebanon \| /);
  assert.match(meta(standard, "description").content, /Travel in Lebanon/);
  assert.equal(meta(head({ description: "d".repeat(300) }), "description").content.length, 155);

  // The dashboard preview is this same text.
  const { collectionSeo, collectionTitle } = await server.ssrLoadModule(
    "/src/lib/collectionText.ts",
  );
  assert.equal(
    collectionSeo({ title: "Travel", description: "Short" }).title,
    meta(standard, "title").title,
  );
  assert.equal(collectionTitle({ title: "Travel", titleAr: "سفر" }, "ar"), "سفر");
  assert.equal(collectionTitle({ title: "Travel", titleAr: "سفر" }, "en"), "Travel");
  assert.equal(collectionTitle({ title: "Travel", titleAr: " " }, "ar"), "Travel");

  const missing = Route.options.head({ params: { handle: "gone" }, loaderData: undefined });
  assert.equal(meta(missing, "robots").content, "noindex");
});
