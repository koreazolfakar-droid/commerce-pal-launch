import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (name) => readFileSync(new URL(
  `../android/app/src/main/kotlin/store/spacecallapp/app/${name}.kt`, import.meta.url), "utf8");

test("pilot screens share a 16dp content gutter and a bilingual scalable type hierarchy", () => {
  const controls = source("StorefrontControls");
  assert.match(controls, /val gutter = 16\.dp/);
  const theme = source("StorefrontTheme");
  for (const [role, size] of [["headlineSmall", 24], ["titleLarge", 20], ["bodyLarge", 16]]) {
    assert.match(theme, new RegExp(`${role} = base\\.${role}\\.copy\\([^)]*fontSize = ${size}\\.sp`));
  }
  for (const screen of ["ComposeStoreHomeActivity", "AndroidProductActivity", "AndroidCartActivity"]) {
    assert.match(source(screen), /StorefrontLayout\.gutter/);
  }
});

test("pilot purchase and empty-bag buttons use one primary control without changing callbacks", () => {
  const controls = source("StorefrontControls");
  assert.match(controls, /val minTouch = 48\.dp/);
  assert.match(controls, /StorefrontPrimaryAction[\s\S]*shape = MaterialTheme\.shapes\.medium[\s\S]*heightIn\(min = StorefrontLayout\.minTouch\)/);
  assert.match(source("AndroidProductActivity"), /StorefrontPrimaryAction\([\s\S]*onClick = \{ variant\?\.let\(onAdd\) \}, enabled = ready/);
  const cart = source("AndroidCartActivity");
  assert.match(cart, /StorefrontPrimaryAction\(l\("Continue to checkout"[\s\S]*onClick = checkout, enabled = subtotal != null/);
  assert.match(cart, /StorefrontPrimaryAction\(l\("Start shopping"[\s\S]*onClick = shop/);
});
