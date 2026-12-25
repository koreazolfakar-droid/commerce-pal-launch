import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { removeProductImageFileIfUnused } from "../src/dashboard/lib/productImageFiles.ts";

const catalog = await readFile(new URL("../src/dashboard/data/catalog.ts", import.meta.url), "utf8");

const OWNED = "https://x.supabase.co/storage/v1/object/public/cms-media/products/p1/a.webp";
const storagePath = (url) => (url.includes("/cms-media/products/") ? url.split("/cms-media/")[1] : null);

function deps(references) {
  const removed = [];
  return {
    removed,
    deps: {
      storagePath,
      countReferences: async () => {
        if (references instanceof Error) throw references;
        return references;
      },
      removeObject: async (path) => {
        removed.push(path);
      },
    },
  };
}

test("a file still used by another product image or variant (duplicated product) is kept", async () => {
  const { removed, deps: d } = deps(1);
  assert.equal(await removeProductImageFileIfUnused(OWNED, d), "kept-in-use");
  assert.deepEqual(removed, []);
});

test("a file no row uses any more is removed (existing clean-up keeps working)", async () => {
  const { removed, deps: d } = deps(0);
  assert.equal(await removeProductImageFileIfUnused(OWNED, d), "removed");
  assert.deepEqual(removed, ["products/p1/a.webp"]);
});

test("when the reference check fails or is unknown, the file is kept", async () => {
  for (const value of [null, Number.NaN, -1, new Error("network")]) {
    const { removed, deps: d } = deps(value);
    assert.equal(await removeProductImageFileIfUnused(OWNED, d), "kept-unverified");
    assert.deepEqual(removed, []);
  }
});

test("URLs outside the product folder or empty URLs are never removed", async () => {
  for (const url of [undefined, null, "", "  ", "https://cdn.example.com/a.webp",
    "https://x.supabase.co/storage/v1/object/public/cms-media/brands/logo.webp"]) {
    const { removed, deps: d } = deps(0);
    assert.equal(await removeProductImageFileIfUnused(url, d), "not-owned");
    assert.deepEqual(removed, []);
  }
});

test("a storage error on removal still surfaces to the caller", async () => {
  await assert.rejects(
    removeProductImageFileIfUnused(OWNED, {
      storagePath,
      countReferences: async () => 0,
      removeObject: async () => {
        throw new Error("Deleting product image file failed");
      },
    }),
    /Deleting product image file failed/,
  );
});

test("catalog.ts checks image url, thumbnail_url and variant image_url before removing a file", () => {
  const body = catalog.slice(
    catalog.indexOf("async function countProductImageFileReferences"),
    catalog.indexOf("export async function uploadDashboardProductImage"),
  );
  assert.match(body, /from\("store_product_images"\)[\s\S]*\.eq\("url", url\)/);
  assert.match(body, /from\("store_product_images"\)[\s\S]*\.eq\("thumbnail_url", url\)/);
  assert.match(body, /from\("store_product_variants"\)[\s\S]*\.eq\("image_url", url\)/);
  assert.match(body, /if \(images\.error \|\| thumbnails\.error \|\| variants\.error\) return null;/);
  assert.match(body, /removeProductImageFileIfUnused\(url, \{/);
  assert.doesNotMatch(body, /async function removeOwnedProductImageFile[^}]*storage\.from\(PRODUCT_IMAGE_BUCKET\)\.remove\(\[objectPath\]\);\s*throwIfError\(error, "Deleting product image file failed"\);\s*\}/);
});

test("replace and delete still clean up the old image and thumbnail files", () => {
  const replace = catalog.slice(catalog.indexOf("export async function replaceDashboardProductImage"), catalog.indexOf("export async function updateDashboardProductImageAlt"));
  const remove = catalog.slice(catalog.indexOf("export async function deleteDashboardProductImage"), catalog.indexOf("export async function reorderDashboardProductImages"));
  for (const body of [replace, remove]) {
    assert.match(body, /removeOwnedProductImageFile\(image\.url\)/);
    assert.match(body, /removeOwnedProductImageFile\(image\.thumbnailUrl\)/);
  }
  // the row is updated/deleted BEFORE the file check, so it no longer counts itself
  assert.ok(replace.indexOf(".update({") < replace.indexOf("removeOwnedProductImageFile(image.url)"));
  assert.ok(remove.indexOf('"delete_store_product_image"') < remove.indexOf("removeOwnedProductImageFile(image.url)"));
});
