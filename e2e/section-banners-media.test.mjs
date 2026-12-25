// The media cleanup deletes files that nothing uses. An image of a section
// banner or an ad card must never be offered for deletion, whatever happens to
// the read.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../src/dashboard/data/globalImageOptimizer.ts", import.meta.url),
  "utf8",
);
const BASE = "https://store.example.test/storage/v1/object/public/cms-media/";
const FILES = ["mobile", "desktop", "forgotten"].map((name) => `${name}.webp`);

function optimizer(banners, cards = { data: [], error: null }) {
  const updates = [];
  const table = (name) => {
    const result =
      { cms_section_banners: banners, cms_ad_cards: cards }[name] ?? { data: [], error: null };
    const query = Object.assign(Promise.resolve(result), {
      update: (payload) => ({
        eq: async (_column, id) => {
          updates.push({ name, payload, id });
          return { error: null };
        },
      }),
    });
    for (const method of ["select", "eq", "order", "limit"]) query[method] = () => query;
    return query;
  };
  const bucket = {
    list: async (folder) => ({
      data: folder === "section-banners" ? FILES.map((name) => ({ name, id: name })) : [],
      error: null,
    }),
    upload: async () => ({ error: null }),
    getPublicUrl: (path) => ({ data: { publicUrl: BASE + path } }),
  };
  const dependencies = {
    supabase: { from: table, storage: { from: () => bucket } },
    getDashboardRole: async () => "admin",
    invalidateNativeStoreCache: () => {},
  };
  const js = ts.transpileModule(source.replace(/^import[\s\S]*?;\s*/gm, ""), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  new Function("exports", ...Object.keys(dependencies), js)(
    exports,
    ...Object.values(dependencies),
  );
  return { ...exports, updates };
}

const row = {
  id: "banner",
  section_slug: "apple",
  image_url: `${BASE}section-banners/mobile.webp`,
  desktop_image_url: `${BASE}section-banners/desktop.webp`,
};
const candidates = async (banners, cards) =>
  (await optimizer(banners, cards).scanSafeOldOriginals()).candidates.map((file) => file.fileName);

test("both images of a banner are kept, and only an unused file is offered for deletion", async () => {
  assert.deepEqual(await candidates({ data: [row], error: null }), ["forgotten.webp"]);
});

test("the media tools keep working before the banner table exists", async () => {
  const missing = { data: null, error: { code: "PGRST205", message: "table not found" } };
  assert.equal((await candidates(missing)).length, 3);
  assert.deepEqual(await optimizer(missing).loadGlobalLegacyImageAssets(), []);
});

test("a failed read stops the cleanup instead of treating the images as unused", async () => {
  await assert.rejects(
    candidates({ data: null, error: { code: "57014", message: "statement timeout" } }),
    /section banner images failed: statement timeout/,
  );
});

test("the optimizer lists both images and replaces the one it converted", async () => {
  const tools = optimizer({ data: [row], error: null });
  const assets = await tools.loadGlobalLegacyImageAssets();
  assert.deepEqual(
    assets.map((asset) => [asset.source, asset.field, asset.url]),
    [
      ["section_banner", "image_url", row.image_url],
      ["section_banner", "desktop_image_url", row.desktop_image_url],
    ],
  );
  const file = { type: "image/webp", size: 10, name: "desktop.webp" };
  const saved = await tools.replaceGlobalLegacyImageWithWebp(assets[1], file);
  assert.deepEqual(tools.updates, [
    { name: "cms_section_banners", payload: { desktop_image_url: saved.url }, id: "banner" },
  ]);
});

describe("ad cards", () => {
  const none = { data: [], error: null };
  const card = {
    id: "card",
    link_slug: "anker",
    image_url: `${BASE}section-banners/mobile.webp`,
    logo_url: `${BASE}section-banners/desktop.webp`,
  };

  test("the picture and the logo of a card are kept", async () => {
    assert.deepEqual(await candidates(none, { data: [card], error: null }), ["forgotten.webp"]);
  });

  test("a missing table changes nothing, and any other failure stops the cleanup", async () => {
    const missing = { data: null, error: { code: "PGRST205", message: "table not found" } };
    assert.equal((await candidates(none, missing)).length, 3);
    await assert.rejects(
      candidates(none, { data: null, error: { code: "57014", message: "statement timeout" } }),
      /ad card images failed: statement timeout/,
    );
  });

  test("uploads of ad cards are part of the cleanup, and the optimizer updates both fields", async () => {
    assert.match(source, /CLEANUP_PREFIXES = \[[^\]]*"ad-cards"/);
    const tools = optimizer(none, { data: [card], error: null });
    const assets = await tools.loadGlobalLegacyImageAssets();
    assert.deepEqual(
      assets.map((asset) => [asset.source, asset.field, asset.url]),
      [
        ["ad_card", "image_url", card.image_url],
        ["ad_card", "logo_url", card.logo_url],
      ],
    );
    const file = { type: "image/webp", size: 10, name: "logo.webp" };
    const saved = await tools.replaceGlobalLegacyImageWithWebp(assets[1], file);
    assert.deepEqual(tools.updates, [
      { name: "cms_ad_cards", payload: { logo_url: saved.url }, id: "card" },
    ]);
  });
});
