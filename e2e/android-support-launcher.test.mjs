import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const src = name => readFileSync(new URL(`../android/app/src/main/kotlin/store/spacecallapp/app/${name}.kt`, import.meta.url), "utf8");

test("the storefront Home and public browse chrome use a localized native floating support action", () => {
  const launcher = src("SupportChatLauncher");
  assert.match(launcher, /SmallFloatingActionButton\(/);
  assert.match(launcher, /محادثة دعم العملاء/);
  assert.match(launcher, /Customer support chat/);
  assert.match(src("ComposeStoreHomeActivity"), /floatingActionButton = \{\s*SupportChatLauncher\(ar = arabic, open = openChat\)/);
  assert.match(src("StorefrontScreenChrome"), /showChat: Boolean = false/);
  assert.match(src("StorefrontScreenChrome"), /if \(showChat\) SupportChatLauncher\(ar, links::chat/);
  assert.match(src("StorefrontScreenChrome"), /fun chat\(\) = start\(AndroidSupportChatActivity::class.java\)/);
  assert.match(src("ShopChrome"), /showChat = !searching/);

  assert.doesNotMatch(src("AndroidCartActivity"), /showChat\s*=\s*true|SupportChatLauncher\(/);
});

test("product support is a 48dp native action in the purchase bar, not over the product body", () => {
  const product = src("AndroidProductActivity");
  assert.doesNotMatch(product, /SupportChatLauncher\(/);
  assert.match(product, /ProductPurchaseBar\(ar,[^\n]+openChat,/);
  assert.match(product, /private fun ProductPurchaseBar[\s\S]+?FilledTonalIconButton\(onClick = openChat, modifier = Modifier.size\(48.dp\),\s*colors = IconButtonDefaults.filledTonalIconButtonColors/);
  assert.match(product, /l\("Customer support chat", "محادثة دعم العملاء"\)/);
});
