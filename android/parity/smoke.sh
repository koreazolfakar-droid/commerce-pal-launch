#!/usr/bin/env bash
set -euo pipefail

apk=$1
output=$2
package=store.spacecallapp.app.debug
launcher=$package/store.spacecallapp.app.SpaceCallLauncherActivity
origin=https://www.spacecallapp.store
mkdir -p "$output"
trap 'adb logcat -b crash -d > "$output/crash.log"' EXIT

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
  adb shell dumpsys window displays > "$output/$name-insets.txt"
  adb shell uiautomator dump /sdcard/space-call-smoke.xml
  adb pull /sdcard/space-call-smoke.xml "$output/$name-ui.xml"
  adb exec-out screencap -p > "$output/$name.png"
}

capture / ComposeStoreHomeActivity home
capture /cart AndroidCartActivity cart
capture /checkout AndroidCartActivity checkout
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
