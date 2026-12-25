import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const folder = new URL("public/section-banners/", root);
const SIZES = { mobile: [1200, 300], desktop: [2400, 320] };

/** Width and height from the header of a lossy WebP file. */
const webpSize = (bytes) => {
  assert.equal(bytes.subarray(8, 16).toString("latin1"), "WEBPVP8 ");
  return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
};

test("every section banner ships a light WebP in the exact mobile and desktop size", async () => {
  const files = (await readdir(folder)).sort();
  assert.deepEqual(
    files,
    ["anker", "apple", "samsung"].flatMap((name) => [
      `${name}-desktop.webp`,
      `${name}-mobile.webp`,
    ]),
  );
  for (const file of files) {
    const bytes = await readFile(new URL(file, folder));
    const device = file.replace(/^.*-(mobile|desktop)\.webp$/, "$1");
    assert.deepEqual(webpSize(bytes), SIZES[device], file);
    assert.ok(bytes.length < 80 * 1024, `${file} is ${bytes.length} bytes`);
  }
});

test("section banner pictures are cached like the hero ads", async () => {
  const headers = await readFile(new URL("public/_headers", root), "utf8");
  assert.match(headers, /\/section-banners\/\*\n {2}Cache-Control: public, max-age=604800/);
});
