import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const source = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/AndroidCartActivity.kt", "utf8");

test("cart title has room for its real bilingual text and its own native product action", () => {
  const title = source.split("private fun CartItemTitle(")[1].split("private fun EmptyCart")[0];
  assert.match(title, /Modifier.fillMaxWidth\(\).heightIn\(min = 48.dp\).clickable/);
  assert.match(title, /includeFontPadding = true/);
  assert.match(title, /LineBreak.Paragraph/);
  assert.doesNotMatch(title, /maxLines|Ellipsis|TextButton/);
  assert.match(source, /CartItemTitle\(product.displayTitle\(ar\), ar\) \{ open\(line.handle\)/);
  assert.match(source, /VariantPicker.visibleOption\(it\) && !it.equals\("Default"/);
});

test("emulator evidence distinguishes a full wrapped Lenovo label from a clipped accessibility label", () => {
  const root = mkdtempSync(join(tmpdir(), "cart-title-"));
  const frame = join(root, "ui.xml");
  const owner = "store.spacecallapp.app.debug";
  const title = "Lenovo V15 – Core i7-13620H / 8GB / 512GB";
  const check = (tag, clickable = true) => {
    writeFileSync(frame, `<hierarchy><node package="${owner}" resource-id="${tag}" text="${title}" clickable="${clickable}"/></hierarchy>`);
    return spawnSync("python3", ["android/parity/check-cart-title.py", frame, owner, title, "2"]).status;
  };
  try {
    assert.equal(check("cart-title-fits-2"), 0);
    assert.equal(check("cart-title-fits-3"), 0);
    assert.equal(check("cart-title-overflow"), 1);
    assert.equal(check("cart-title-fits-1"), 1);
    assert.equal(check("cart-title-fits-2", false), 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
