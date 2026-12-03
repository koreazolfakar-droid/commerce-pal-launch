import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const fakeAdb = String.raw`#!/usr/bin/env bash
set -eu
case "$*" in
  "shell am start "*)
    case "$*" in
      */shop*) echo NativeStoreActivity > "$STATE/activity"; echo "catalog-product:sample-product" > "$STATE/label" ;;
      */product/*) echo AndroidProductActivity > "$STATE/activity"; echo "Add to cart" > "$STATE/label" ;;
      */cart*) echo AndroidCartActivity > "$STATE/activity"; echo "Your bag is empty" > "$STATE/label" ;;
      */checkout*) echo AndroidCartActivity > "$STATE/activity"; echo "There is nothing to check out" > "$STATE/label" ;;
      */my-orders*) echo AndroidOrdersActivity > "$STATE/activity" ;;
      */wishlist*) echo AndroidWishlistActivity > "$STATE/activity" ;;
      */categories*|*/brands*|*/collections*) echo StoreDirectoryActivity > "$STATE/activity" ;;
      *) echo ComposeStoreHomeActivity > "$STATE/activity"; echo "Shop by Category" > "$STATE/label" ;;
    esac
    ;;
  "shell input tap 100 100") touch "$STATE/recovered" ;;
  "shell input swipe "*)
    if [[ "$SCENARIO" != no-brand ]]; then echo "home-brand-product:apple:sample-product" > "$STATE/label"; fi
    ;;
  "shell dumpsys activity activities")
    printf 'topResumedActivity: store.spacecallapp.app.debug/store.spacecallapp.app.%s\n' "$(cat "$STATE/activity")" ;;
  "shell uiautomator dump "*)
    echo dump >> "$STATE/attempts"
    if [[ "$(wc -l < "$STATE/attempts")" == 1 || "$SCENARIO" == null ]]; then
      echo 'ERROR: null root node returned by UiTestAutomationBridge.' >&2
    else
      touch "$STATE/remote"
    fi
    ;;
  "shell rm -f "*) rm -f "$STATE/remote" ;;
  "pull "*)
    [[ -f "$STATE/remote" ]] || exit 1
    app=store.spacecallapp.app.debug
    if [[ "$SCENARIO" == foreign ]]; then app=com.android.launcher3; fi
    if [[ ( "$SCENARIO" == quickstep || "$SCENARIO" == app-anr ) && ! -f "$STATE/recovered" ]]; then
      proc=Quickstep
      if [[ "$SCENARIO" == app-anr ]]; then proc="Space Call"; fi
      printf '<hierarchy><node package="android" resource-id="android:id/alertTitle" text="%s isn&#39;t responding"/><node package="android" resource-id="android:id/aerr_close" bounds="[50,80][150,120]"/></hierarchy>\n' "$proc" > "$3"
      exit 0
    fi
    label="$(cat "$STATE/label" 2>/dev/null || true)"
    if [[ "$SCENARIO" == no-products && "$label" == catalog-product:* ]]; then label='Loading products'; fi
    if [[ "$SCENARIO" == wrong-checkout && "$label" == "There is nothing to check out" ]]; then label='Your bag is empty'; fi
    shared=""
    if [[ "$label" == catalog-product:* && "$SCENARIO" != legacy-shop ]]; then
      shared='<node text="Choose delivery location"/>'
    fi
    if [[ "$label" == "Add to cart" && "$SCENARIO" == default-title ]]; then
      shared='<node text="Default Title"/>'
    fi
    printf '<?xml version="1.0"?><hierarchy><node package="%s" text="%s"/>%s</hierarchy>\n' "$app" "$label" "$shared" > "$3"
    ;;
  "exec-out screencap -p") printf '\211PNG\r\n\032\nmock' ;;
esac
`;

function run(t, scenario) {
  const dir = mkdtempSync(join(tmpdir(), "spacecall-smoke-"));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  writeFileSync(join(dir,"adb"), fakeAdb);
  writeFileSync(join(dir,"sleep"), "#!/bin/sh\nexit 0\n");
  for (const name of ["adb","sleep"]) chmodSync(join(dir,name),0o755);
  const out = join(dir,"out");
  return {out, ...spawnSync("bash",["android/parity/smoke.sh","dummy.apk",out],{
    env:{...process.env,PATH:dir+":"+process.env.PATH,STATE:dir,SCENARIO:scenario},
    encoding:"utf8"
  })};
}

test("the native smoke test retries a null hierarchy even when adb reports success", (t) => {
  const result = run(t,"recover");
  assert.equal(result.status,0,result.stderr);
  assert.match(readFileSync(join(result.out,"home-uiautomator.txt"),"utf8"), /null root node/);
  assert.ok(existsSync(join(result.out,"checkout.png")));
});

test("the smoke test fails on a permanently missing or foreign hierarchy", (t) => {
  for (const scenario of ["null","foreign"]) {
    const result = run(t,scenario);
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/Native UI not ready: \//);
    assert.equal(existsSync(join(result.out,"home.png")),false);
  }
});

test("cart and checkout must show different states within the shared activity", (t) => {
  const result = run(t,"wrong-checkout");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Native UI not ready: \/checkout/);
  assert.ok(existsSync(join(result.out,"cart.png")));
  assert.equal(existsSync(join(result.out,"checkout.png")),false);
});


test("opening the native shop is not a pass until a product is visible", (t) => {
  const result = run(t,"no-products");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Native UI not ready: \/shop/);
  assert.equal(existsSync(join(result.out,"shop.png")),false);
});


test("home only passes the brand shelf check when scrolling reveals a product", (t) => {
  const result = run(t,"no-brand");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Native UI not ready: \/home-brand-shelf/);
  assert.ok(existsSync(join(result.out,"home.png")));
  assert.equal(existsSync(join(result.out,"home-brand-shelf.png")),false);
});


test("a product card alone is not enough when shop renders the legacy header", (t) => {
  const result = run(t,"legacy-shop");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Native shop is missing the shared storefront header/);
});


test("product detail must not render Default Title as a selectable choice", (t) => {
  const result = run(t,"default-title");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/exposed a placeholder variant option/);
  assert.equal(readFileSync(join(result.out,"product-handle.txt"),"utf8").trim(),"sample-product");
});


test("the emulator launcher ANR is recoverable but an app ANR still fails", (t) => {
  const system = run(t,"quickstep");
  assert.equal(system.status,0,system.stderr);
  assert.ok(existsSync(join(system.out,"quickstep-system-anr.xml")));
  const app = run(t,"app-anr");
  assert.notEqual(app.status,0);
  assert.equal(existsSync(join(app.out,"quickstep-system-anr.xml")),false);
});
