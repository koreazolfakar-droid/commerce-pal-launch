import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const src = name => readFileSync(new URL(`../android/app/src/main/kotlin/store/spacecallapp/app/${name}.kt`, import.meta.url), "utf8");

test("Home and public browse chrome open native support from the header without covering cards", () => {
  const header = src("StorefrontChromeUi");
  assert.match(header, /if \(onChat != null && showChatShortcut\)[\s\S]+?IconButton\(onClick = onChat, modifier = Modifier.size\(48.dp\)/);
  assert.match(header, /l\("Customer support chat", "محادثة دعم العملاء"\)/);
  assert.match(src("ComposeStoreHomeActivity"), /onChat = openChat, onSettings = links::settings, showChatShortcut = true/);
  assert.doesNotMatch(src("ComposeStoreHomeActivity"), /floatingActionButton/);
  assert.match(src("StorefrontScreenChrome"), /showChatShortcut = showChat/);
  assert.match(src("StorefrontScreenChrome"), /fun chat\(\) = start\(AndroidSupportChatActivity::class.java\)/);
  assert.match(src("ShopChrome"), /showChat = !searching/);
  assert.doesNotMatch(src("AndroidCartActivity"), /showChat\s*=\s*true/);
});

test("product support is a 48dp native action in the purchase bar, not over the product body", () => {
  const product = src("AndroidProductActivity");
  assert.doesNotMatch(product, /SupportChatLauncher\(/);
  assert.match(product, /ProductPurchaseBar\(ar,[^\n]+openChat,/);
  assert.match(product, /private fun ProductPurchaseBar[\s\S]+?FilledTonalIconButton\(onClick = openChat, modifier = Modifier.size\(48.dp\),\s*colors = IconButtonDefaults.filledTonalIconButtonColors/);
  assert.match(product, /l\("Customer support chat", "محادثة دعم العملاء"\)/);
});
