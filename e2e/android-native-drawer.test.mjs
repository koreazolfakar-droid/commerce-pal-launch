import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const text = file => readFileSync(new URL("../android/app/src/main/kotlin/store/spacecallapp/app/" + file, import.meta.url), "utf8");
test("the shared header shows a responsive logical-start drawer instead of an anchored menu", () => {
  const header = text("StorefrontChromeUi.kt");
  const drawer = text("StorefrontDrawer.kt");
  assert.match(header, /if \(menuOpen\) StorefrontDrawer\(/);
  assert.doesNotMatch(header, /DropdownMenu\(expanded = menuOpen/);
  assert.match(drawer, /Alignment\.CenterStart/);
  assert.match(drawer, /minOf\(maxWidth \* 0\.88f, 368\.dp\)/);
  assert.match(drawer, /dismissOnBackPress = true/);
});
test("the drawer observes the verified session and reuses real native account, chat and preference actions", () => {
  const drawer = text("StorefrontDrawer.kt");
  const links = text("StorefrontScreenChrome.kt");
  assert.match(drawer, /AppCustomerSession\.state\.collectAsStateWithLifecycle/);
  assert.match(drawer, /onTheme =/);
  assert.match(drawer, /onLocale =/);
  assert.match(drawer, /Customer support chat/);
  assert.match(links, /onChat = links::chat/);
  assert.match(links, /onOrders = links::orders/);
});

test("the preferences footer stays outside the scrolling menu and exposes both actions", () => {
  const drawer = text("StorefrontDrawer.kt");
  assert.match(drawer, /Column\(Modifier\.weight\(1f\)\.fillMaxWidth\(\)\.verticalScroll\(rememberScrollState\(\)\)\)/);
  assert.match(drawer, /\n                    }\n                    DrawerPreferences\(ar, dark, onTheme = \{ go\(onTheme\) \}, onLocale = \{ go\(onLocale\) \}\)/);
});
