import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);

test("hero ads load on both storefront hosts", async () => {
  const csp = await readFile(new URL("src/lib/contentSecurityPolicy.ts", root), "utf8");
  assert.match(
    csp,
    /STOREFRONT_IMAGE_ORIGINS = "https:\/\/spacecallapp\.store https:\/\/www\.spacecallapp\.store"/,
  );
  assert.match(csp, /`img-src [^`]*\$\{STOREFRONT_IMAGE_ORIGINS\}/);
});

test("every hero ad ships a light desktop and mobile WebP", async () => {
  const folder = new URL("public/hero-ads/", root);
  const files = await readdir(folder);
  const names = new Set(files.map((file) => file.replace(/-(desktop|mobile)\.webp$/, "")));
  assert.equal(files.length, names.size * 2);
  for (const name of names) {
    for (const variant of ["desktop", "mobile"]) {
      const bytes = await readFile(new URL(`${name}-${variant}.webp`, folder));
      assert.equal(bytes.subarray(8, 12).toString("latin1"), "WEBP");
      assert.ok(bytes.length < 150 * 1024, `${name}-${variant} is ${bytes.length} bytes`);
    }
  }
});
