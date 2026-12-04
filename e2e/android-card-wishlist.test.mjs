import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const ui = readFileSync('android/app/src/main/java/store/spacecallapp/app/NativeStoreActivity.java', 'utf8');
const store = readFileSync('android/app/src/main/kotlin/store/spacecallapp/app/AndroidWishlistActivity.kt', 'utf8');
const web = readFileSync('src/components/CompactProductCard.tsx', 'utf8');

test('native shop and search cards expose independent, mirrored wishlist actions', () => {
  assert.match(web, /aria-pressed=\{wishlisted\}/);
  assert.match(ui, /if \(\(SHOP\.equals\(screen\) \|\| SEARCH\.equals\(screen\)\) && NativeProduct\.safeHandle\(product\.handle\)\)/);
  assert.match(ui, /FrameLayout\.LayoutParams\(dp\(44\), dp\(44\), Gravity\.TOP \| Gravity\.END\)/);
  assert.match(ui, /save\.setOnClickListener/);
  assert.match(ui, /tile\.setOnClickListener[\s\S]*?AndroidProductActivity\.class/);
  assert.match(ui, /button\.setSelected\(saved\)/);
  assert.match(ui, /l\("Save to wishlist", "حفظ في المفضلة"\)/);
  assert.match(ui, /l\("Remove from wishlist", "إزالة من المفضلة"\)/);
});

test('the card reuses the existing validated device-local list and refreshes on return', () => {
  assert.match(ui, /wishlist = new NativeWishlist\(this\)/);
  assert.match(ui, /onResume\(\)[\s\S]*?refreshWishlistButtons\(wishlist\.handles\(\)\)/);
  assert.match(ui, /refreshWishlistButtons\(wishlist\.set\(product\.handle, shouldSave\)\)/);
  assert.match(ui, /showResults\(\) \{[\s\S]*?wishlistButtons\.clear\(\)/);
  assert.match(store, /if \(!CartRules\.validHandle\(handle\)\) return@synchronized current/);
});

test('emulator verifies the saved card is readable and removable from the shared wishlist screen', () => {
  const smoke = readFileSync('android/parity/smoke.sh', 'utf8');
  assert.match(smoke, /NativeStoreActivity card-wishlist-saved[\s\S]*capture \/wishlist AndroidWishlistActivity card-wishlist-list[\s\S]*tap_owned_node "\$output\/card-wishlist-list-ui.xml"[\s\S]*AndroidWishlistActivity card-wishlist-list-empty[\s\S]*adb shell input keyevent 4[\s\S]*NativeStoreActivity card-wishlist-cleared/);
});
