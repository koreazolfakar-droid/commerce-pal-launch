#!/usr/bin/env bash
set -euo pipefail

apk=$1
output=$2
package=store.spacecallapp.app.debug
launcher=$package/store.spacecallapp.app.SpaceCallLauncherActivity
origin=https://www.spacecallapp.store
mkdir -p "$output"
trap 'adb logcat -b crash -d > "$output/crash.log"; adb logcat -d -s SpaceCallCatalog:W > "$output/catalog.log"' EXIT

adb install -r "$apk"
adb shell wm size 1080x2340
adb shell wm density 420
adb shell settings put system font_scale 1
adb shell wm dismiss-keyguard
adb logcat -c

capture() {
  local route=$1
  local activity=$2
  local name=$3
  local content_pattern=${4:-}
  if [[ "$route" == "/" ]]; then
    adb shell am start -W -n "$launcher"
  else
    adb shell am start -W -a android.intent.action.VIEW -d "$origin$route" -n "$launcher"
  fi
  local ready=0
  for _ in {1..20}; do
    adb shell dumpsys activity activities > "$output/$name-activity.txt"
    if grep -E 'mResumedActivity|topResumedActivity' "$output/$name-activity.txt" | grep -Fq "store.spacecallapp.app.$activity"; then
      ready=1
      break
    fi
    sleep 1
  done
  [[ $ready == 1 ]] || { echo "Native route did not open: $route"; return 1; }
  capture_visible "$route" "$name" "$content_pattern"
}

capture_visible() {
  local route=$1
  local name=$2
  local content_pattern=$3
  local scroll_for_content=${4:-false}
  adb shell dumpsys window displays > "$output/$name-insets.txt"
  # Android can report a resumed activity before its accessibility tree exists.
  # uiautomator can return zero with "null root node", so validate the artifact.
  local remote="/data/local/tmp/space-call-smoke-$name.xml"
  local xml="$output/$name-ui.xml"
  local dump_log="$output/$name-uiautomator.txt"
  local attempt
  for attempt in {1..8}; do
    printf 'Attempt %s for %s\n' "$attempt" "$route" >> "$dump_log"
    rm -f "$xml.tmp"
    if timeout 8s adb shell rm -f "$remote" >> "$dump_log" 2>&1 &&
      timeout 8s adb shell uiautomator dump "$remote" >> "$dump_log" 2>&1 &&
      timeout 8s adb pull "$remote" "$xml.tmp" >> "$dump_log" 2>&1 &&
      grep -q '<hierarchy' "$xml.tmp" &&
      grep -Fq "package=\"$package\"" "$xml.tmp" &&
      { [[ -z "$content_pattern" ]] || grep -Eq "$content_pattern" "$xml.tmp"; }; then
      mv "$xml.tmp" "$xml"
      adb exec-out screencap -p > "$output/$name.png"
      return 0
    fi
    if [[ "$scroll_for_content" == true && "$attempt" -lt 8 ]]; then
      # The workstation uses the fixed 1080 x 2340 A56 profile above.
      adb shell input swipe 540 1870 540 870 400
    fi
    sleep 1
  done
  if [[ -s "$xml.tmp" ]]; then mv "$xml.tmp" "$output/$name-last-ui.xml"; fi
  timeout 8s adb exec-out screencap -p > "$output/$name-diagnostic.png" || true
  echo "Native UI not ready: $route (see $dump_log)" >&2
  return 1
}

capture / ComposeStoreHomeActivity home 'Shop by Category|تسوّق حسب الفئة'
capture_visible /home-brand-shelf home-brand-shelf 'home-brand-product:[a-z0-9-]+:[a-z0-9-]+' true
capture /shop NativeStoreActivity shop 'catalog-product:[a-z0-9][a-z0-9-]*'
if ! grep -Eq 'Choose delivery location|اختر موقع التوصيل' "$output/shop-ui.xml"; then
  echo "Native shop is missing the shared storefront header." >&2
  exit 1
fi
capture /cart AndroidCartActivity cart 'Your bag is empty|سلتك فارغة'
capture /checkout AndroidCartActivity checkout 'There is nothing to check out|لا توجد منتجات لإتمام الطلب'
capture /my-orders AndroidOrdersActivity orders
capture /wishlist AndroidWishlistActivity wishlist
capture /categories StoreDirectoryActivity categories
capture /brands StoreDirectoryActivity brands
capture /collections StoreDirectoryActivity collections
adb logcat -b crash -d > "$output/crash.log"
if grep -Fq "Process: $package" "$output/crash.log"; then
  echo "Space Call crashed during the emulator smoke test."
  exit 1
fi
