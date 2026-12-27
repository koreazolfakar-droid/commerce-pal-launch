import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/brandColor.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { brandPalette, normalizeBrandColor } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

function luminance(hex) {
  const values = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}

function ratio(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test("only six-digit hex values are accepted", () => {
  assert.equal(normalizeBrandColor(" #AABBCC "), "#aabbcc");
  for (const value of ["", "#fff", "red", "url(javascript:alert(1))", "#123456; color:red", null, {}]) {
    assert.equal(brandPalette(value), null);
  }
});

test("custom colors remain readable on light and dark surfaces", () => {
  for (const color of ["#000000", "#ffffff", "#111111", "#ffff00", "#2563eb", "#ef4444", "#15803d", "#7c3aed"]) {
    const p = brandPalette(color);
    assert.ok(ratio(p.light, "#f5f5f5") >= 4.5);
    assert.ok(ratio(p.dark, "#373737") >= 4.5);
    assert.ok(ratio(p.light, p.lightText) >= 4.5);
    assert.ok(ratio(p.dark, p.darkText) >= 4.5);
  }
});

test("black and grey brands turn white on dark surfaces instead of a flat grey", () => {
  for (const color of ["#000000", "#111111", "#6b6b6b"]) {
    const p = brandPalette(color);
    assert.equal(p.dark, "#ffffff");
    assert.equal(p.darkText, "#000000");
  }
  // A coloured brand keeps its own hue on dark surfaces.
  assert.notEqual(brandPalette("#2563eb").dark, "#ffffff");
});
