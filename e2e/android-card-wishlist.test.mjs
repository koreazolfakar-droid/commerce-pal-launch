import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const ui = readFileSync('android/app/src/main/java/store/spacecallapp/app/NativeStoreActivity.java', 'utf8');
const store = readFileSync('android/app/src/main/kotlin/store/spacecallapp/app/AndroidWishlistActivity.kt', 'utf8');
const web = readFileSync('src/components/CompactProductCard.tsx', 'utf8');

test('native shop and search cards expose independent, mirrored wishlist actions', () => {
  assert.match(web, /aria-pressed=\{wishlisted\}/);
  assert.match(ui, /if \(\(SHOP\.equals\(screen\) \|\| SEARCH\.equals\(screen\)\) && NativeProduct\.safeHandle\(product\.handle\)\)/);
  assert.match(ui, /int touchSize = dp\(StorefrontLayout\.MIN_TOUCH_DP\);\s*FrameLayout\.LayoutParams position = new FrameLayout\.LayoutParams\(touchSize, touchSize, Gravity\.TOP \| Gravity\.END\)/);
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

test('wishlist emulator taps the current fully visible heart, not its stale screen position', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'spacecall-wish-'));
  const owner = 'store.spacecallapp.app.debug';
  const old = join(dir, 'before.xml');
  const latest = join(dir, 'after.xml');
  function frame(y, height = 116, pkg = owner) {
    return `<hierarchy><node class="android.widget.ImageButton" package="${pkg}" enabled="true" clickable="true" selected="false" content-desc="حفظ في المفضلة: منتج" bounds="[580,${y}][696,${y+height}]"/></hierarchy>`;
  }
  try {
    writeFileSync(old, frame(1131));
    const run = data => {
      writeFileSync(latest, data);
      return spawnSync('python3',['android/parity/stable-wishlist-action.py',old,latest,owner], {encoding:'utf8'});
    };
    assert.equal(run(frame(1131)).stdout.trim(), 'منتج');
    assert.equal(run(frame(1283)).status, 1);
    assert.equal(run(frame(1131,37)).status, 1);
    assert.equal(run(frame(1131,116,'other.app')).status, 1);
    assert.equal(run('<hierarchy/>').status, 1);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});

test('saved products keep a separate 48dp remove action at the top of their image', () => {
  assert.match(store, /FilledTonalIconButton\(onClick = \{ remove\(handle\) \}[\s\S]*?Alignment.TopEnd[\s\S]*?size\(48.dp\)/);
  assert.match(store, /contentDescription = l\("Remove from wishlist", "إزالة من المفضلة"\)/);
});
