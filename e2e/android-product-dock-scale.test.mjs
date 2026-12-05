import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";

const source = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/AndroidProductActivity.kt", "utf8");
const dock = source.split("private fun ProductPurchaseBar(")[1].split("private fun ProductBreadcrumb(")[0];
const smoke = readFileSync("android/parity/smoke.sh", "utf8");

test("native product dock shortens the label, not the selected options, at narrow widths and large font", () => {
  assert.match(dock, /maxWidth < 328.dp \|\| LocalDensity.current.fontScale >= 1.25f/);
  assert.match(dock, /if \(compact\) contentDescription = l\("Edit options", "تعديل الخيارات"\) \+ ": " \+ selection/);
  assert.match(dock, /TextButton\(onClick = showOptions/);
  assert.match(dock, /containerColor = colors.primaryContainer, contentColor = colors.onPrimaryContainer/);
  assert.match(source, /PlatformTextStyle\(includeFontPadding = true\)/);
});

test("guest emulator opens product options at increased font size and restores the device", () => {
  assert.match(smoke, /settings put system font_scale 1\.3[\s\S]*product-dock-large-font[\s\S]*tap_owned_node "\$output\/product-dock-large-font-ui.xml"[\s\S]*product-dock-large-options[\s\S]*product-dock-normal-font/);
});
