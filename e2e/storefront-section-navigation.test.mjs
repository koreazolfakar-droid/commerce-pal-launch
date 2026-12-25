import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { createServer } from "vite";
import { fixtureResponse } from "./helpers/storefront-fixture-fetch.mjs";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "@": new URL("../src", import.meta.url).pathname } },
});
test.after(() => server.close());

async function setup(t) {
  const original = globalThis.fetch;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const requests = [];
  t.after(() => {
    globalThis.fetch = original;
    client.clear();
  });
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    requests.push(url);
    const response = fixtureResponse(input, init);
    assert.ok(response, "unexpected request " + url.pathname);
    return response;
  };
  const { sectionNavigation, sectionCatalog } = await server.ssrLoadModule("/src/lib/sectionCatalog.ts");
  const navigation = await sectionNavigation(client);
  assert.ok(navigation?.members);
  requests.length = 0;
  return { client, requests, navigation, sectionCatalog };
}

test("warm brand uses one scoped read, preserves variants, and deduplicates taps", async (t) => {
  const { client, requests } = await setup(t);
  const { Route } = await server.ssrLoadModule("/src/routes/brand.$slug.tsx");
  const load = (slug) => Route.options.loader({ context: { queryClient: client }, params: { slug } });
  const [first, second] = await Promise.all([load("samsung"), load("samsung")]);
  assert.deepEqual(first, second);
  assert.deepEqual(first.products.map((p) => p.node.id), ["fixture-product-1", "fixture-product-4"]);
  assert.equal(first.products[0].node.variants.edges.length, 2);
  assert.equal(first.products[0].node.images.edges.length, 3);
  assert.equal(requests.length, 2, "one metadata + one data request");
  const query = requests.find((url) => url.pathname.endsWith("/store_products")).searchParams;
  assert.equal(query.get("id"), "in.(fixture-product-1,fixture-product-4)");
  assert.equal(query.get("status"), "eq.active");
  assert.equal(query.get("brand.is_visible"), "eq.true");
  assert.equal(query.get("variants.is_active"), "eq.true");
  await load("samsung");
  assert.equal(requests.length, 2);
  const other = await load("apple");
  assert.deepEqual(other.products.map((p) => p.node.id), ["fixture-product-2", "fixture-product-6"]);
  await client.invalidateQueries({ queryKey: ["supabase"] });
  const before = requests.length;
  await load("samsung");
  assert.ok(requests.length > before);
});

test("managed category respects UUID assignment, includes legacy rows and avoids empty reads", async (t) => {
  const { client, navigation, requests, sectionCatalog } = await setup(t);
  const category = (id, name) => sectionCatalog(client, navigation, {
    kind: "category", slug: "smartphone", managed: { id, name },
  });
  assert.deepEqual((await category("absent", "Smartphone")).products, []);
  assert.equal(requests.length, 0);
  navigation.members[0].node.categoryId = null;
  const rows = (await category("category-0", "Smartphone")).products;
  assert.equal(rows.length, 6);
  assert.equal(rows[0].node.id, "fixture-product-1");
  assert.equal(requests.length, 1);
  assert.ok(!requests[0].searchParams.get("id").includes("fixture-product-7"));
});

test("large selections bound URL size, deduplicate IDs and restore input order", async (t) => {
  const { requests } = await setup(t);
  const { fetchSectionProducts } = await server.ssrLoadModule("/src/lib/nativeStore.ts");
  const ids = ["fixture-product-4", ...Array.from({ length: 130 }, (_, i) => "absent-" + i),
    "fixture-product-1", "fixture-product-4"];
  const result = await fetchSectionProducts(ids);
  assert.deepEqual(result.map((p) => p.node.id), ["fixture-product-4", "fixture-product-1"]);
  assert.equal(requests.length, 3);
  for (const url of requests) assert.ok(url.searchParams.get("id").split(",").length <= 64);
});
