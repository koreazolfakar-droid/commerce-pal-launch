import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

// Pure modules under test import cleanly in Node 22 (type stripping).
const display = await import("../src/lib/brandLogoDisplay.ts");
const editor = await import("../src/dashboard/lib/imageEditor.ts");

test("logo display controls clamp to the database ranges", () => {
  assert.equal(display.clampLogoScale(0.1), 0.5);
  assert.equal(display.clampLogoScale(9), 2.5);
  assert.equal(display.clampLogoScale(1.75), 1.75);
  assert.equal(display.clampLogoOffset(-999), -50);
  assert.equal(display.clampLogoOffset(999), 50);
  assert.equal(display.clampLogoOffset(12), 12);
});

test("null, missing and NaN display values fall back to neutral defaults", () => {
  // Existing brands predate the columns and stale caches may omit them; a NaN
  // must never reach a CSS transform (it would hide the logo entirely).
  assert.deepEqual(display.brandLogoDisplay({}), { logoScale: 1, logoOffsetX: 0, logoOffsetY: 0 });
  assert.deepEqual(
    display.brandLogoDisplay({ logo_scale: null, logo_offset_x: null, logo_offset_y: null }),
    { logoScale: 1, logoOffsetX: 0, logoOffsetY: 0 },
  );
  assert.deepEqual(
    display.brandLogoDisplay({ logoScale: Number.NaN, logoOffsetX: Number.NaN, logoOffsetY: undefined }),
    { logoScale: 1, logoOffsetX: 0, logoOffsetY: 0 },
  );
  assert.deepEqual(
    display.brandLogoDisplay({ logo_scale: "2", logo_offset_x: "-10", logo_offset_y: 5 }),
    { logoScale: 2, logoOffsetX: -10, logoOffsetY: 5 },
  );
});

test("trimmedLogoFrame crops the transparent bands a wordmark gets in a square frame", () => {
  // A 4:1 wordmark auto-arranged into a 1200x1200 frame occupies the middle
  // ~300px vertically. Saving that frame as-is makes the visible logo tiny at
  // any storefront size; the crop must remove the empty bands.
  const frame = { width: 1200, height: 1200 };
  const bounds = { left: 0, top: 450, right: 1200, bottom: 750 };
  const crop = editor.trimmedLogoFrame(frame, bounds);
  assert.equal(crop.width, 1200);
  assert.equal(crop.height, 348); // 300px of artwork + 24px air top and bottom
  assert.ok(crop.height < frame.height / 3);
  assert.ok(crop.y >= 400 && crop.y + crop.height <= 800);
});

test("trimmedLogoFrame keeps full-frame and square artwork intact", () => {
  const frame = { width: 1200, height: 1200 };
  assert.deepEqual(
    editor.trimmedLogoFrame(frame, { left: 0, top: 0, right: 1200, bottom: 1200 }),
    { x: 0, y: 0, width: 1200, height: 1200 },
  );
  const square = editor.trimmedLogoFrame(frame, { left: 100, top: 100, right: 1100, bottom: 1100 });
  assert.equal(square.width, 1048);
  assert.equal(square.height, 1048);
  // Degenerate bounds never produce an empty canvas.
  assert.deepEqual(
    editor.trimmedLogoFrame(frame, { left: 10, top: 10, right: 10, bottom: 10 }),
    { x: 0, y: 0, width: 1200, height: 1200 },
  );
});

test("saved logo scale and offsets persist through the dashboard payload and directory merge", async () => {
  const dataLayer = await read("src/dashboard/data/brands.ts");
  assert.match(dataLayer, /logo_scale: display\.logoScale/);
  assert.match(dataLayer, /logo_offset_x: display\.logoOffsetX/);
  assert.match(dataLayer, /logo_offset_y: display\.logoOffsetY/);
  assert.match(dataLayer, /\.\.\.brandLogoDisplay\(row\)/);

  const directory = await read("src/lib/brandDirectory.ts");
  assert.match(directory, /\.\.\.\(override \? brandLogoDisplay\(override\) : \{\}\)/);
  assert.match(directory, /\.\.\.brandLogoDisplay\(brand\)/);

  const migration = await read("supabase/migrations/20261231190000_brand_logo_display_controls.sql");
  assert.match(migration, /logo_scale numeric\(4,2\) not null default 1/);
  assert.match(migration, /logo_scale between 0\.5 and 2\.5/);
});

test("every storefront surface that shows a managed logo applies the saved display controls", async () => {
  const surfaces = [
    ["src/components/TopBrands.tsx", "homepage rail"],
    ["src/routes/brands.tsx", "brands directory"],
    ["src/routes/product.$handle.tsx", "product detail page"],
    ["src/components/SiteHeader.tsx", "header brands menu"],
  ];
  for (const [path, label] of surfaces) {
    const source = await read(path);
    assert.match(source, /logoScale=/, `${label} must pass logoScale`);
    assert.match(source, /logoOffsetX=/, `${label} must pass logoOffsetX`);
    assert.match(source, /logoOffsetY=/, `${label} must pass logoOffsetY`);
  }
});

test("product-card logos stay small and never receive the enlarged display scale", async () => {
  for (const path of ["src/components/ProductCard.tsx", "src/components/CompactProductCard.tsx"]) {
    const source = await read(path);
    assert.doesNotMatch(source, /logoScale|logoOffset/, `${path} must not apply logo display controls`);
    const sizes = [...source.matchAll(/<BrandLogo[^>]*size=\{(\d+)\}/gs)].map((m) => Number(m[1]));
    assert.ok(sizes.length > 0 && sizes.every((size) => size <= 20), `${path} brand logo stays a small badge`);
  }
});

test("BrandLogo clamps through the shared helper so NaN cannot hide a logo", async () => {
  const source = await read("src/components/BrandLogo.tsx");
  assert.match(source, /clampLogoScale\(logoScale\)/);
  assert.match(source, /clampLogoOffset\(logoOffsetX\)/);
  assert.match(source, /clampLogoOffset\(logoOffsetY\)/);
  assert.doesNotMatch(source, /Math\.min\(2\.5, Math\.max\(0\.5, logoScale\)\)/);
});

test("dashboard previews apply the saved scale and offsets", async () => {
  const mark = await read("src/dashboard/components/brands/BrandMark.tsx");
  assert.match(mark, /brandLogoDisplay\(brand\)/);
  assert.match(mark, /scale\(\$\{logoScale\}\)/);

  const form = await read("src/dashboard/components/brands/BrandForm.tsx");
  // The editor preview uses the wide rail frame, not a square.
  assert.match(form, /h-\[68px\] w-full max-w-\[260px\]/);
  // Duplicate names are rejected, not only duplicate slugs.
  assert.match(form, /A brand with that name already exists/);
});

test("logo uploads go through the trimming editor export", async () => {
  const editorDialog = await read("src/dashboard/components/SmartImageEditor.tsx");
  assert.match(editorDialog, /trimToContent: preset === "logo"/);
  const canvas = await read("src/dashboard/lib/imageEditorCanvas.ts");
  assert.match(canvas, /trimmedLogoFrame\(frame, contentBounds\(pixels\)\)/);
});

test("unauthorized writes stay blocked by staff RLS and storage policies", async () => {
  const brandsPolicy = await read("supabase/migrations/20260916064000_restore_dashboard_admin_cms.sql");
  assert.match(brandsPolicy, /dashboard_staff_brands[\s\S]*?private\.is_dashboard_staff\(\)/);
  assert.match(brandsPolicy, /bucket_id = 'cms-media' and \(select private\.is_dashboard_staff\(\)\)/);
});

test("database and storage errors surface instead of being hidden", async () => {
  const dataLayer = await read("src/dashboard/data/brands.ts");
  assert.match(dataLayer, /throwIfError\(error, `Uploading brand \$\{kind\} failed`\)/);
  assert.match(dataLayer, /throwIfError\(error, "Creating brand failed"\)/);
  assert.match(dataLayer, /throwIfError\(error, "Updating brand failed"\)/);
  assert.match(dataLayer, /throwIfError\(error, "Deleting brand failed"\)/);
});
