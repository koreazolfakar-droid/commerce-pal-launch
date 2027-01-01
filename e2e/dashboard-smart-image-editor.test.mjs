import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const [
  editor,
  stage,
  brands,
  categories,
  settings,
  products,
  variants,
  hero,
  media,
  picker,
  storefrontProductImage,
  storefrontProductCard,
  storefrontProductGallery,
] = await Promise.all([
  read("src/dashboard/components/SmartImageEditor.tsx"),
  read("src/dashboard/components/image-editor/ImageStage.tsx"),
  read("src/dashboard/components/brands/BrandForm.tsx"),
  read("src/dashboard/components/categories/CategoryForm.tsx"),
  read("src/dashboard/pages/SettingsPage.tsx"),
  read("src/dashboard/components/products/ProductMediaManager.tsx"),
  read("src/dashboard/components/products/ProductVariantManager.tsx"),
  read("src/dashboard/pages/HeroBannersPage.tsx"),
  read("src/dashboard/pages/MediaLibraryPage.tsx"),
  read("src/dashboard/components/DashboardMediaPicker.tsx"),
  read("src/components/ProductImage.tsx"),
  read("src/components/CompactProductCard.tsx"),
  read("src/components/product/ProductGallery.tsx"),
]);

// What the editor does is covered by dashboard-image-editor-logic.test.mjs
// (geometry, background, colours, undo) and dashboard-image-editor-browser.mjs.
test("the shared editor keeps the interface every form relies on", () => {
  assert.match(editor, /editFile: \(file: File, options\?: EditorOptions\)/);
  assert.match(editor, /editUrl: \(url: string, options\?: EditorOptions\)/);
  assert.match(editor, /outputFormat === "webp" \? "image\/webp" : "image\/png"/);
  assert.match(editor, /-adjusted\.\$\{outputFormat\}/);
});

test("editor has storefront-aware presets for logos, cards and responsive hero media", () => {
  assert.match(editor, /logo: \[1200, 1200\]/);
  assert.match(editor, /square: \[1400, 1400\]/);
  assert.match(editor, /"hero-desktop": \[1920, 1080\]/);
  assert.match(editor, /"hero-mobile": \[1080, 608\]/);
  assert.match(editor, /const initialPadding = preset === "square" && !isProduct \? 5 : 0/);
  assert.doesNotMatch(editor, /preset === "logo" \? 10/);
});

test("brand, category and store identity uploads use the shared smart editor", () => {
  assert.match(brands, /useSmartImageEditor/);
  assert.match(brands, /Adjust brand logo/);
  assert.match(brands, /Adjust brand cover/);
  assert.match(categories, /useSmartImageEditor/);
  assert.match(categories, /Adjust category image/);
  assert.match(settings, /useSmartImageEditor/);
  assert.match(settings, /Adjust store logo/);
});

test("product and variant images can adjust both new and already-uploaded media", () => {
  assert.match(products, /useSmartImageEditor/);
  assert.match(products, /Adjust existing product image/);
  assert.match(products, /editUrl\(image\.url/);
  assert.match(variants, /useSmartImageEditor/);
  assert.match(variants, /Adjust existing variant image/);
  assert.match(variants, /editUrl\(draft\.imageUrl/);
});

test("product editor mirrors the live storefront media geometry without double padding", () => {
  assert.match(storefrontProductImage, /object-contain/);
  assert.match(storefrontProductCard, /!p-\[7%\]/);
  assert.match(storefrontProductGallery, /aspect-\[1\/0\.82\]/);
  assert.match(storefrontProductGallery, /object-contain p-2 transition/);
  assert.match(storefrontProductGallery, /lg:p-7/);

  assert.match(editor, /previewContext\?: "product"/);
  assert.match(stage, /id: "card"[\s\S]*padding: "5%"/);
  assert.match(stage, /id: "mobile"[\s\S]*height: 0\.82[\s\S]*padding: "8px"/);
  assert.match(stage, /id: "desktop"[\s\S]*padding: "28px"/);
  assert.match(editor, /preset === "square" && !isProduct \? 5 : 0/);

  assert.match(products, /previewContext: "product"/);
  assert.match(variants, /previewContext: "product"/);
});

test("hero images have separate desktop and mobile smart crops and can be re-edited", () => {
  assert.match(hero, /useSmartImageEditor/);
  assert.match(hero, /preset: target === "desktop" \? "hero-desktop" : "hero-mobile"/);
  assert.match(hero, /Adjust existing desktop hero/);
  assert.match(hero, /Adjust existing mobile hero/);
  assert.match(hero, /setPendingHeroImages/);
  assert.match(hero, /setPreviewMode\(target\)/);
});

test("hero, section banner and ad card pictures are treated as frame-filling", () => {
  assert.match(editor, /const isHeroPreset = preset === "hero-desktop" \|\| preset === "hero-mobile"/);
  assert.match(editor, /const isSectionBanner = preset\.startsWith\("section-banner-"\) \|\| preset === "ad-card"/);
  assert.match(editor, /const fillsFrame = isHeroPreset \|\| isSectionBanner/);
  assert.match(editor, /const minZoom = fillsFrame \? 1 : ZOOM_MIN/);
  assert.match(editor, /fillsFrame \? t\("Use this crop"\) : t\("Save adjustment"\)/);
});

test("shared media surfaces support smart adjustment without breaking existing links", () => {
  assert.match(media, /useSmartImageEditor/);
  assert.match(media, /replaceDashboardMediaAssetWithWebp/);
  assert.match(media, /outputFormat: "webp"/);
  assert.match(media, /without changing its media URL/);
  assert.match(picker, /useSmartImageEditor/);
  assert.match(picker, /Adjust image/);
  assert.match(picker, /Adjusted copy saved to the media library/);
});
