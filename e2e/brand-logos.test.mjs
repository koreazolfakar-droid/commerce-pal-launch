import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const source = await readFile(new URL("src/lib/brands.ts", root), "utf8");
const map = source.slice(
  source.indexOf("const LOCAL_LOGOS"),
  source.indexOf("export interface BrandMeta"),
);
const logos = new Map(
  [...map.matchAll(/^\s+"?([a-z-]+)"?: "\/brand-logos\/([^"]+)"/gm)].map((match) => [
    match[1],
    match[2],
  ]),
);

test("stocked brands show a logo instead of their name in plain text", () => {
  for (const slug of [
    "acefast",
    "anker",
    "apple",
    "bange",
    "black-shark",
    "cmf",
    "dell",
    "honor",
    "infinix",
    "lenovo",
    "mark-ryden",
    "mlehubl",
    "oneplus",
    "oppo",
    "poco",
    "powerology",
    "realme",
    "redmagic",
    "redmi",
    "samsung",
    "sony",
    "tecno",
    "ugreen",
    "vention",
    "wiwu",
    "xiaomi",
  ]) {
    assert.ok(logos.has(slug), `${slug} has no logo`);
  }
});

test("every mapped logo file exists and SVG logos are self-contained outlines", async () => {
  const files = new Set(await readdir(new URL("public/brand-logos/", root)));
  for (const [slug, file] of logos) {
    assert.ok(files.has(file), `${slug} points to missing ${file}`);
    if (!file.endsWith(".svg")) continue;
    const svg = await readFile(new URL(`public/brand-logos/${file}`, root), "utf8");
    assert.match(svg, /<svg[^>]*viewBox=/, file);
    // Text would fall back to whatever font the visitor has, which is not the brand's lettering.
    assert.doesNotMatch(svg, /<text|<script|href="https?:/i, file);
  }
});

test("the homepage rail never enlarges a logo past its clipped slot", async () => {
  const component = await readFile(new URL("src/components/BrandLogo.tsx", root), "utf8");
  const scale = component.slice(
    component.indexOf("function railOpticalScale"),
    component.indexOf("export function BrandLogo"),
  );
  const factors = [...scale.matchAll(/\b\w+: ([\d.]+),/g)].map((match) => Number(match[1]));
  assert.ok(factors.length > 0);
  assert.ok(factors.every((factor) => factor <= 1));
  assert.match(scale, /return knownScale\[key\] \?\? 1;/);
});
