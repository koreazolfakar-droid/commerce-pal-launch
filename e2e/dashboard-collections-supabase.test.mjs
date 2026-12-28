import { assertDashboardRoute, assertDashboardNavigation } from "./helpers/dashboard-routes.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/dashboard/App.tsx", import.meta.url), "utf8");
const listPage = await readFile(
  new URL("../src/dashboard/pages/CollectionsPage.tsx", import.meta.url),
  "utf8",
);
const detailPage = await readFile(
  new URL("../src/dashboard/pages/CollectionDetailPage.tsx", import.meta.url),
  "utf8",
);
const data = await readFile(
  new URL("../src/dashboard/data/collections.ts", import.meta.url),
  "utf8",
);
const migration = await readFile(
  new URL(
    "../supabase/migrations/20260918221000_dashboard_collection_management.sql",
    import.meta.url,
  ),
  "utf8",
);

test("collections routes use real Supabase pages", () => {
  assertDashboardRoute("/dashboard/collections", "collectionsPage");
  assertDashboardRoute("/dashboard/collections/test-id", "collectionDetailPage");
});

test("collections pages contain no mock data source", () => {
  for (const source of [listPage, detailPage, data]) {
    assert.doesNotMatch(source, /@\/dashboard\/mock\//);
  }
});

// What each call sends, retries and reports runs for real in
// dashboard-collections-logic.test.mjs; the functions themselves in collections.stack.mjs.
test("collections are written only through functions the database defines", async () => {
  const integrity = await readFile(
    new URL(
      "../supabase/migrations/20261228110000_collection_management_integrity.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const called = [...data.matchAll(/\.rpc\(\s*"([a-z_]+)"/g)].map((match) => match[1]).sort();
  assert.deepEqual(called, [
    "add_store_collection_products",
    "create_store_collection",
    "delete_store_collection",
    "move_store_collection_product",
    "remove_store_collection_products",
    "reorder_store_collections",
    "search_collection_products",
    "set_store_collection_products",
    "update_store_collection",
  ]);
  for (const name of called) {
    const body = integrity.slice(integrity.indexOf(`create or replace function public.${name}(`));
    assert.ok(body.startsWith("create or replace function"), `${name} is not in the migration`);
    const head = body.slice(0, body.indexOf("$$"));
    // The caller's own rights and row rules decide, whoever calls it.
    assert.match(head, /security invoker/, name);
    assert.match(head, /set search_path/, name);
    assert.match(integrity, new RegExp(`revoke all on function public\\.${name}\\(`), name);
    assert.match(
      integrity,
      new RegExp(`grant execute on function public\\.${name}\\([^;]*to authenticated`),
      name,
    );
  }
  assert.doesNotMatch(data, /\.(insert|update|upsert|delete)\(/);
  for (const source of [listPage, detailPage])
    assert.doesNotMatch(source, /integrations\/supabase/);
});

test("collection management stores SEO and protects writes", () => {
  assert.match(migration, /add column if not exists seo_title/);
  assert.match(migration, /add column if not exists seo_description/);
  assert.match(migration, /dashboard staff required/);
  assert.match(migration, /revoke all on function public\.create_store_collection/);
  assert.match(migration, /grant execute on function public\.create_store_collection/);
});
