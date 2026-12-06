#!/usr/bin/env bash
set -euo pipefail

apk=$1
output=$2
package=store.spacecallapp.app.debug
launcher=$package/store.spacecallapp.app.SpaceCallLauncherActivity
origin=https://www.spacecallapp.store
quickstep_recovered=false
mkdir -p "$output"
trap '[[ -s "$output/crash.log" ]] || timeout 8s adb logcat -b crash -d > "$output/crash.log" || true; timeout 8s adb logcat -d -s SpaceCallCatalog:W > "$output/catalog.log" || true' EXIT

adb install -r "$apk"
adb shell wm size 1080x2340
adb shell wm density 420
adb shell settings put system font_scale 1
adb shell wm dismiss-keyguard
adb logcat -c


wait_for_catalog_dns() {
  # Android needs a working device resolver, not merely a booted activity.
  # Keep the probe tied to the same fixed HTTPS catalog host as the APK.
  local project host probe attempt
  project=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
  host=$(sed -nE 's/^[[:space:]]*static final String HOST = "([a-zA-Z0-9.-]+)";$/\1/p' \
    "$project/app/src/main/java/store/spacecallapp/app/NativeCatalog.java")
  [[ "$host" =~ ^[a-zA-Z0-9.-]+$ ]] || { echo "Could not read Android catalog host." >&2; return 1; }
  for attempt in {1..8}; do
    probe=$(timeout 6s adb shell ping -c 1 -W 1 "$host" 2>&1 || true)
    printf 'Attempt %s (device DNS)\n%s\n' "$attempt" "$probe" >> "$output/catalog-dns.log"
    # Toybox prints the resolved address before sending ICMP. A missing
    # echo reply does not mean DNS failed and must not gate the test.
    if [[ "$probe" == "PING $host ("* || "$probe" == *$'\n'"PING $host ("* ]]; then return 0; fi
    if [[ "$attempt" -lt 8 ]]; then sleep 2; fi
  done
  adb shell dumpsys connectivity > "$output/catalog-connectivity.txt" || true
  echo "Emulator could not resolve the catalog host (see catalog-dns.log)." >&2
  return 1
}
wait_for_catalog_dns

# Retry only read-only diagnostics after a short ADB disconnection.
# Never reissue a tap or suppress a failed UI/assertion/crash gate.
read_device() {
  local attempt
  for attempt in {1..3}; do
    if timeout 8s adb "$@"; then return 0; fi
    if [[ "$attempt" -lt 3 ]]; then sleep 1; fi
  done
  echo "Could not read Android emulator state after 3 attempts: $*" >&2
  return 1
}

capture() {
  local route=$1
  local activity=$2
  local name=$3
  local content_pattern=${4:-}
  local scroll_for_content=${5:-false}
  if [[ "$route" == "/" ]]; then
    adb shell am start -W -n "$launcher"
  else
    adb shell am start -W -a android.intent.action.VIEW -d "$origin$route" -n "$launcher"
  fi
  local ready=0
  for _ in {1..20}; do
    read_device shell dumpsys activity activities > "$output/$name-activity.txt"
    if grep -E 'mResumedActivity|topResumedActivity' "$output/$name-activity.txt" | grep -Fq "store.spacecallapp.app.$activity"; then
      ready=1
      break
    fi
    sleep 1
  done
  [[ $ready == 1 ]] || { echo "Native route did not open: $route"; return 1; }
  capture_visible "$route" "$name" "$content_pattern" "$scroll_for_content"
}

dismiss_quickstep_dialog() {
  local xml=$1
  local coords
  [[ "$quickstep_recovered" == false && -s "$xml" ]] || return 1
  # Only the exact emulator launcher ANR is recoverable, and only once.
  # Space Call ANRs and any other unexpected window remain failures.
  coords=$(python3 - "$xml" <<'PYCODE'
import re
import sys
import xml.etree.ElementTree as ET
try:
    root = ET.parse(sys.argv[1]).getroot()
    title = root.find(".//node[@package='android'][@resource-id='android:id/alertTitle']")
    close = root.find(".//node[@package='android'][@resource-id='android:id/aerr_close']")
except (ET.ParseError, OSError):
    raise SystemExit(1)
if title is None or title.get("text") != "Quickstep isn't responding" or close is None:
    raise SystemExit(1)
m = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", close.get("bounds", ""))
if m is None:
    raise SystemExit(1)
x1, y1, x2, y2 = map(int, m.groups())
print((x1 + x2)//2, (y1 + y2)//2)
PYCODE
  ) || return 1
  local x y
  read -r x y <<< "$coords"
  quickstep_recovered=true
  cp "$xml" "$output/quickstep-system-anr.xml"
  echo "Restarting the emulator launcher after one Quickstep system ANR."
  adb shell input tap "$x" "$y"
  adb shell am start -W -n "$launcher"
}

capture_visible() {
  local route=$1
  local name=$2
  local content_pattern=$3
  local scroll_for_content=${4:-false}
  read_device shell dumpsys window displays > "$output/$name-insets.txt"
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
      grep -Fq "package=\"$package\"" "$xml.tmp"; then
      if [[ "$name" == product && ! -s "$output/product-top.png" ]] &&
        { grep -q 'scrollable="true"' "$xml.tmp" || grep -Eq "$content_pattern" "$xml.tmp"; }; then
        cp "$xml.tmp" "$output/product-top-ui.xml"
        adb exec-out screencap -p > "$output/product-top.png"
      fi
      if [[ "$name" == checkout-filled-top ]] &&
         ! python3 "$(dirname "${BASH_SOURCE[0]}")/check-filled-checkout.py" "$package" "$xml.tmp" >> "$dump_log" 2>&1; then
        # The guest action exists while fees load, but its total and clickability do not.
        sleep 1
        continue
      fi
      if [[ -z "$content_pattern" ]] || grep -Eq "$content_pattern" "$xml.tmp"; then
        mv "$xml.tmp" "$xml"
        adb exec-out screencap -p > "$output/$name.png"
        return 0
      fi
    fi
    if [[ "$route" == "/" ]] && dismiss_quickstep_dialog "$xml.tmp"; then
      sleep 1
      continue
    fi
    if [[ "$scroll_for_content" == true && "$attempt" -lt 8 ]] &&
      { [[ "$name" != product ]] || { [[ -s "$xml.tmp" ]] && grep -q 'scrollable="true"' "$xml.tmp"; }; }; then
      # Checkout's sticky action rail can move above the generic swipe start.
      # Only swipe in the native form bounds found in this frame's hierarchy.
      if [[ "$name" == checkout-filled-delivery || "$name" == checkout-filled-name ]]; then
        local gesture
        if [[ -s "$xml.tmp" ]] && gesture=$(python3 "$(dirname "${BASH_SOURCE[0]}")/check-filled-checkout.py" \
            --scroll "$package" "$xml.tmp" 2>> "$dump_log"); then
          local x1 y1 x2 y2
          read -r x1 y1 x2 y2 <<< "$gesture"
          printf 'Checkout form swipe: %s\n' "$gesture" >> "$dump_log"
          adb shell input swipe "$x1" "$y1" "$x2" "$y2" 400
        fi
      elif [[ "$route" == /product/* ]]; then
        # The sticky purchase rail leaves a smaller body above it.
        # Do not swipe the rail or the nested horizontal gallery.
        local gesture
        if [[ -s "$xml.tmp" ]] && gesture=$(python3 "$(dirname "${BASH_SOURCE[0]}")/product-body-scroll.py" \
            "$package" "$xml.tmp" "${5:-down}" 2>> "$dump_log"); then
          local x1 y1 x2 y2
          read -r x1 y1 x2 y2 <<< "$gesture"
          printf 'Product body swipe: %s\n' "$gesture" >> "$dump_log"
          adb shell input swipe "$x1" "$y1" "$x2" "$y2" 400
        fi
      # Other pages still use the fixed 1080 x 2340 A56 profile above.
      elif [[ ${5:-down} == short-up ]]; then
        adb shell input swipe 540 1570 540 1870 400
      elif [[ ${5:-down} == up ]]; then
        adb shell input swipe 540 870 540 1870 400
      elif [[ ${5:-down} == short ]]; then
        adb shell input swipe 540 1870 540 1570 400
      else
        adb shell input swipe 540 1870 540 870 400
      fi
    fi
    sleep 1
  done
  if [[ -s "$xml.tmp" ]]; then mv "$xml.tmp" "$output/$name-last-ui.xml"; fi
  timeout 8s adb exec-out screencap -p > "$output/$name-diagnostic.png" || true
  echo "Native UI not ready: $route (see $dump_log)" >&2
  return 1
}

tap_owned_node() {
  local xml=$1
  shift
  local coords x y
  coords=$(python3 - "$xml" "$package" "$@" <<'PYCODE'
import re, sys, xml.etree.ElementTree as ET
file, owner, *labels = sys.argv[1:]
try:
    nodes = ET.parse(file).getroot().iter('node')
    candidates = []
    for node in nodes:
        if node.get('package') != owner or node.get('enabled') == 'false':
            continue
        if node.get('text') not in labels and node.get('content-desc') not in labels:
            continue
        m = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.get('bounds', ''))
        if m:
            l, t, r, b = map(int, m.groups())
            if r > l and b > t:
                candidates.append((node.get('clickable') != 'true', (l+r)//2, (t+b)//2))
    if not candidates:
        raise ValueError('no enabled matching node')
    _, x, y = min(candidates)
    print(x, y)
except (ET.ParseError, OSError, ValueError) as e:
    print(f'Could not locate native label {labels}: {e}', file=sys.stderr)
    raise SystemExit(1)
PYCODE
  ) || return 1
  read -r x y <<< "$coords"
  adb shell input tap "$x" "$y"
}

capture_native_destination() {
  local activity=$1 name=$2 pattern=$3 scroll_for_content=${4:-false} attempt
  for attempt in {1..20}; do
    read_device shell dumpsys activity activities > "$output/$name-activity.txt"
    if grep -E 'mResumedActivity|topResumedActivity' "$output/$name-activity.txt" | grep -Fq "$package/store.spacecallapp.app.$activity"; then
      if [[ "$activity" == AndroidProductActivity ]]; then
        capture_visible "/product/$name" "$name" "$pattern" "$scroll_for_content"
      else
        capture_visible "/$name" "$name" "$pattern" "$scroll_for_content"
      fi
      return
    fi
    sleep 1
  done
  echo "Guest navigation did not open native $activity" >&2
  return 1
}

assert_google_sign_in_ready() {
  local xml=$1
  python3 - "$xml" "$package" <<'PYCODE'
import sys, xml.etree.ElementTree as ET
root = ET.parse(sys.argv[1]).getroot()
owner = sys.argv[2]
parents = {child: node for node in root.iter() for child in node}
actions = {
    "native": ("Continue with Google", "المتابعة عبر Google"),
    "browser": ("Sign in with Google in browser", "الدخول بحساب Google عبر المتصفح"),
}
ready = set()
for node in root.iter("node"):
    if node.get("package") != owner:
        continue
    if "SC-G01" in node.get("text", ""):
        sys.exit("Customer build reported SC-G01: the public Google Web client is missing")
    action = next((key for key, labels in actions.items() if node.get("text") in labels), None)
    if action is None:
        continue
    button = node
    while button is not None and button.get("clickable") != "true":
        button = parents.get(button)
    if button is not None and button.get("package") == owner and button.get("enabled") == "true":
        ready.add(action)
if ready != actions.keys():
    sys.exit("Google sign-in is not actionable on the native account sheet: " + ", ".join(sorted(actions.keys() - ready)))
PYCODE
}

smoke_guest_chat() {
  capture_visible /home-open-menu home-open-menu '(text|content-desc)="(Open menu|افتح القائمة)"'
  tap_owned_node "$output/home-open-menu-ui.xml" 'Open menu' 'افتح القائمة'
  capture_visible /home-menu-top home-menu-top '(text|content-desc)="(Profile|الملف الشخصي)"'
  grep -Eq 'text="(Preferences|التفضيلات)"' "$output/home-menu-top-ui.xml" || {
    echo "Drawer preferences are not visible before scrolling" >&2; return 1;
  }
  capture_visible /home-support-drawer home-support-drawer '(text|content-desc)="(Customer support chat|محادثة دعم العملاء)"' true
  grep -Eq 'text="(Preferences|التفضيلات)"' "$output/home-support-drawer-ui.xml" || {
    echo "Drawer preferences disappeared after scrolling" >&2; return 1;
  }
  tap_owned_node "$output/home-support-drawer-ui.xml" 'Customer support chat' 'محادثة دعم العملاء'
  capture_native_destination AndroidSupportChatActivity chat-guest 'How can we help\?|كيف يمكننا مساعدتك؟'
  tap_owned_node "$output/chat-guest-ui.xml" 'Sign in' 'تسجيل الدخول'
  capture_native_destination AndroidAccountActivity chat-account-guest 'Sign in to contact support|سجّل الدخول للتواصل مع الدعم'
  if grep -Eq 'Welcome to Space Call|follow your orders|متابعة طلباتك' "$output/chat-account-guest-ui.xml"; then
    echo "Support entry unexpectedly showed account-only sign-in copy." >&2; return 1
  fi
  # Cancel using the app-owned close button; never call external Google sign-in.
  assert_google_sign_in_ready "$output/chat-account-guest-ui.xml"
  tap_owned_node "$output/chat-account-guest-ui.xml" 'Close sign-in' 'إغلاق تسجيل الدخول'
  capture_native_destination AndroidSupportChatActivity chat-after-cancel 'How can we help\?|كيف يمكننا مساعدتك؟'
}

smoke_support_launcher() {
  local source=$1 surface=$2 activity=$3 expected=$4
  tap_owned_node "$output/$source-ui.xml" 'Customer support chat' 'محادثة دعم العملاء'
  capture_native_destination AndroidSupportChatActivity "$surface-support-guest" 'How can we help\?|كيف يمكننا مساعدتك؟'
  adb shell input keyevent KEYCODE_BACK
  capture_native_destination "$activity" "$surface-after-support" "$expected"
}

if [[ ${SPACE_CALL_QA_PERF_BASELINE:-0} == 1 ]]; then
  [[ ${SPACE_CALL_QA_FILLED_CHECKOUT:-0} == 1 ]] || { echo "Performance baseline needs filled guest checkout." >&2; exit 1; }
  mkdir -p "$output/performance"
  # Three cold process launches, then return to the existing Home smoke.
  for sample in 1 2 3; do
    adb shell am force-stop "$package"
    timeout 20s adb shell am start -W -n "$launcher" > "$output/performance/cold-home-$sample.txt"
  done
fi
capture / ComposeStoreHomeActivity home 'Shop by Category|تسوّق حسب الفئة'
if [[ ${SPACE_CALL_QA_STORE_SETTINGS:-0} == 1 ]]; then
  tap_owned_node "$output/home-ui.xml" 'Open menu'
  capture_visible /home-settings-menu home-settings-menu 'text="Settings"'
  tap_owned_node "$output/home-settings-menu-ui.xml" 'Settings'
  capture_native_destination StoreSettingsActivity store-settings-top 'text="Settings"'
  grep -Fq 'text="Preferences"' "$output/store-settings-top-ui.xml"
  tap_owned_node "$output/store-settings-top-ui.xml" 'Appearance'
  capture_native_destination StoreSettingsActivity store-settings-appearance 'text="System default"'
  grep -Fq 'text="Light"' "$output/store-settings-appearance-ui.xml"
  grep -Fq 'text="Dark"' "$output/store-settings-appearance-ui.xml"
  tap_owned_node "$output/store-settings-appearance-ui.xml" 'Close'
  capture_visible /store-settings store-settings-support 'text="Shipping"' true
  tap_owned_node "$output/store-settings-support-ui.xml" 'Shipping'
  capture_native_destination StoreInfoActivity store-settings-shipping 'text="Shipping"'
  adb shell input keyevent KEYCODE_BACK
  capture_native_destination StoreSettingsActivity store-settings-back 'text="Settings"'
  capture_visible /store-settings store-settings-company 'text="Terms"' true
  grep -Fq 'text="Privacy"' "$output/store-settings-company-ui.xml"
  adb shell input keyevent KEYCODE_BACK
  capture_native_destination ComposeStoreHomeActivity home-settings-return 'text="Choose delivery location"'
fi
if [[ ${SPACE_CALL_QA_HOME_SCROLL_CHROME:-0} == 1 ]]; then
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-home-scroll-chrome.py" "$output/home-ui.xml" "$package" top en
fi
# The launcher resumes its task; exercise the banner before opening any child screen.
capture_visible /home-campaign home-campaign 'content-desc="(Shop products|تصفّح المنتجات)"'
tap_owned_node "$output/home-campaign-ui.xml" 'Shop products' 'تصفّح المنتجات'
capture_native_destination NativeStoreActivity shop-from-campaign 'catalog-product:[a-z0-9][a-z0-9-]*'
adb shell input keyevent KEYCODE_BACK
capture_native_destination ComposeStoreHomeActivity home-after-campaign 'Shop by Category|تسوّق حسب الفئة'
tap_owned_node "$output/home-after-campaign-ui.xml" 'Account' 'الحساب'
capture_native_destination AndroidAccountActivity home-account-guest 'Welcome to Space Call|مرحبًا بك في Space Call'
assert_google_sign_in_ready "$output/home-account-guest-ui.xml"
account_ui="$output/home-account-guest-ui.xml"
# Never request a credential on a Play-enabled image. This lane exercises only the
# native error/copy path on the account-free default AOSP emulator used by CI.
if [[ ${SPACE_CALL_QA_GOOGLE_DIAGNOSTICS:-1} == 1 ]]; then
  read_device shell pm list packages com.google.android.gms > "$output/google-provider-packages.txt"
  if ! grep -Eq '^package:com\.google\.android\.gms[[:space:]]*$' "$output/google-provider-packages.txt"; then
    tap_owned_node "$account_ui" 'Continue with Google' 'المتابعة عبر Google'
    capture_visible /google-diagnostics google-diagnostics '(Copy sign-in diagnostics|نسخ تشخيص تسجيل الدخول)'
    grep -Eq '\(SC-G(02|03|09|10)\)' "$output/google-diagnostics-ui.xml"
    tap_owned_node "$output/google-diagnostics-ui.xml" 'Copy sign-in diagnostics' 'نسخ تشخيص تسجيل الدخول'
    capture_native_destination AndroidAccountActivity google-diagnostics-copied '(Copy sign-in diagnostics|نسخ تشخيص تسجيل الدخول)'
    account_ui="$output/google-diagnostics-copied-ui.xml"
  fi
fi
tap_owned_node "$account_ui" 'Close sign-in' 'إغلاق تسجيل الدخول'
capture_native_destination ComposeStoreHomeActivity home-after-sign-in 'Shop by Category|تسوّق حسب الفئة'
smoke_support_launcher home-after-sign-in home ComposeStoreHomeActivity 'Shop by Category|تسوّق حسب الفئة'
capture_visible /home-brand-shelf home-brand-shelf 'home-brand-product:[a-z0-9-]+:[a-z0-9-]+' true
if [[ ${SPACE_CALL_QA_HOME_QUICK_ADD:-0} == 1 ]]; then
  capture_visible /home-brand-shelf home-quick-add 'content-desc="(Add .+ to cart|أضف .+ إلى السلة)"' true short
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-home-quick-add.py" "$output/home-quick-add-ui.xml" "$package"
  if [[ ${SPACE_CALL_QA_HOME_QUICK_ADD_CART:-0} == 1 ]]; then
    # Both observed in the live New arrivals shelf. Only a fresh, signed-out
    # emulator is used; the single item is removed before the main cart checks.
    single=apple-magsafe-battery-pack-for-iphone-magnetic-wireless-power-bank-white
    multiple=mlehubl-titan-armor-camera-lens-protector-iphone-18-pro-pro-max
    quick_target="$(dirname "${BASH_SOURCE[0]}")/home-quick-add-target.py"
    local_home_title='text="The latest additions to Space Call"'
    capture_visible /home-new-arrivals home-new-arrivals-heading "$local_home_title" true short-up
    grep -Fq 'text="View all"' "$output/home-new-arrivals-heading-ui.xml"
    if [[ ${SPACE_CALL_QA_HOME_SCROLL_CHROME:-0} == 1 ]]; then
      chrome_check="$(dirname "${BASH_SOURCE[0]}")/check-home-scroll-chrome.py"
      python3 "$chrome_check" "$output/home-new-arrivals-heading-ui.xml" "$package" shelf en
      tap_owned_node "$output/home-new-arrivals-heading-ui.xml" 'Search'
      capture_visible /home-shelf-search home-shelf-search 'content-desc="Close search"'
      tap_owned_node "$output/home-shelf-search-ui.xml" 'Close search'
      capture_native_destination ComposeStoreHomeActivity home-shelf-search-closed "$local_home_title"
      python3 "$chrome_check" "$output/home-shelf-search-closed-ui.xml" "$package" shelf en
    fi
    capture_visible /home-new-arrivals home-quick-add 'content-desc="Add Apple MagSafe Battery Pack[^"]* to cart"' true short
    button=$(python3 "$quick_target" "$output/home-quick-add-ui.xml" "$package" "$single" preview)
    IFS=$'	' read -r x y _ <<< "$button"
    adb shell input tap "$x" "$y"
    capture_visible /home-quick-preview home-quick-preview 'text="Full details"'
    adb shell input keyevent KEYCODE_BACK
    capture_native_destination ComposeStoreHomeActivity home-quick-preview-closed "home-product:$single"
    button=$(python3 "$quick_target" "$output/home-quick-preview-closed-ui.xml" "$package" "$single" save)
    IFS=$'	' read -r x y _ <<< "$button"
    adb shell input tap "$x" "$y"
    capture_visible /home-wishlist home-quick-wishlist-saved 'content-desc="Remove from wishlist: Apple MagSafe Battery Pack[^"]*"'
    button=$(python3 "$quick_target" "$output/home-quick-wishlist-saved-ui.xml" "$package" "$single" remove)
    IFS=$'	' read -r x y _ <<< "$button"
    adb shell input tap "$x" "$y"
    capture_visible /home-wishlist home-quick-wishlist-restored 'content-desc="Save to wishlist: Apple MagSafe Battery Pack[^"]*"'
    tap_owned_node "$output/home-quick-wishlist-restored-ui.xml" 'Cart' 'السلة'
    capture_native_destination AndroidCartActivity home-quick-cart-before 'Your bag is empty'
    adb shell input keyevent KEYCODE_BACK
    capture_native_destination ComposeStoreHomeActivity home-quick-single "home-product:$single"
    selection=$(python3 "$quick_target" "$output/home-quick-single-ui.xml" "$package" "$single")
    IFS=$'	' read -r x y title <<< "$selection"
    adb shell input tap "$x" "$y"
    # Use the durable number on the cart tab, not the short-lived snackbar.
    cart_badge_ready=false
    for _ in {1..5}; do
      capture_visible /home-quick-single home-quick-cart-badge 'text="Cart"'
      if python3 - "$output/home-quick-cart-badge-ui.xml" "$package" <<'PYCODE'
import sys, xml.etree.ElementTree as ET
path, owner = sys.argv[1:]
for node in ET.parse(path).iter("node"):
    if node.get("package") != owner or node.get("clickable") != "true":
        continue
    text = {n.get("text") for n in node.iter("node") if n.get("package") == owner}
    if {"Cart", "1"} <= text:
        sys.exit(0)
sys.exit(1)
PYCODE
      then cart_badge_ready=true; break; fi
    done
    [[ "$cart_badge_ready" == true ]] || { echo "Home quick-add never produced a cart count of one." >&2; exit 1; }
    tap_owned_node "$output/home-quick-cart-badge-ui.xml" 'Cart'
    capture_native_destination AndroidCartActivity home-quick-cart-after 'text="Remove"'
    python3 - "$output/home-quick-cart-after-ui.xml" "$package" "$title" <<'PYCODE'
import sys, xml.etree.ElementTree as ET
path, owner, title = sys.argv[1:]
nodes = [n for n in ET.parse(path).iter("node") if n.get("package") == owner]
if [n.get("text") for n in nodes].count("Remove") != 1 or not any(n.get("text") == title for n in nodes):
    sys.exit("Expected precisely the Home item in the local cart")
parents = {c: n for n in nodes for c in n}
decrease = [n for n in nodes if n.get("content-desc") == "Decrease quantity"]
if len(decrease) != 1:
    sys.exit("Expected one cart quantity control")
button = decrease[0]
while button in parents and button.get("clickable") != "true":
    button = parents[button]
stepper = parents.get(button)
if (button.get("enabled") != "false" or stepper is None or
        not any(n.get("text") == "1" and n.get("package") == owner for n in stepper)):
    sys.exit("Expected quantity one with Decrease disabled")
PYCODE
    cart_ui="$output/home-quick-cart-after-ui.xml"
    if [[ ${SPACE_CALL_QA_CART_TITLE:-0} == 1 ]]; then
      cart_title_check="$(dirname "${BASH_SOURCE[0]}")/check-cart-title.py"
      python3 "$cart_title_check" "$cart_ui" "$package" "$title" 2
      system_font=$(adb shell settings get system font_scale | tr -d '\r')
      adb shell settings put system font_scale 1.3
      capture_native_destination AndroidCartActivity home-quick-cart-large-font 'resource-id="[^"]*cart-title-fits-[2-9][0-9]*"'
      python3 "$cart_title_check" "$output/home-quick-cart-large-font-ui.xml" "$package" "$title" 2
      if [[ -z "$system_font" || "$system_font" == null ]]; then
        adb shell settings delete system font_scale
      else
        adb shell settings put system font_scale "$system_font"
      fi
      capture_native_destination AndroidCartActivity home-quick-cart-restored 'resource-id="[^"]*cart-title-fits-[2-9][0-9]*"'
      cart_ui="$output/home-quick-cart-restored-ui.xml"
    fi
    tap_owned_node "$cart_ui" 'Remove'
    capture_native_destination AndroidCartActivity home-quick-cart-removed 'Your bag is empty'
    adb shell input keyevent KEYCODE_BACK
    capture_native_destination ComposeStoreHomeActivity home-quick-variant "home-product:$multiple"
    selection=$(python3 "$quick_target" "$output/home-quick-variant-ui.xml" "$package" "$multiple")
    IFS=$'	' read -r x y _ <<< "$selection"
    adb shell input tap "$x" "$y"
    capture_native_destination AndroidProductActivity home-quick-variant-detail "product-detail:$multiple"
    adb shell input keyevent KEYCODE_BACK
    capture_native_destination ComposeStoreHomeActivity home-quick-variant-return 'text="Cart"'
    tap_owned_node "$output/home-quick-variant-return-ui.xml" 'Cart'
    capture_native_destination AndroidCartActivity home-quick-variant-no-add 'Your bag is empty'
    adb shell input keyevent KEYCODE_BACK
    capture_native_destination ComposeStoreHomeActivity home-quick-finished 'text="Cart"'
    echo "Home quick-add added one matching item; multi-variant Home button opened native details without adding."
  fi
fi
if [[ ${SPACE_CALL_QA_HOME_SCROLL_CHROME:-0} == 1 ]]; then
  capture_visible /home-reset-to-top home-reset-to-top 'text="Home"'
  tap_owned_node "$output/home-reset-to-top-ui.xml" 'Home'
  capture_native_destination ComposeStoreHomeActivity home-top-restored 'text="Choose delivery location"'
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-home-scroll-chrome.py" "$output/home-top-restored-ui.xml" "$package" top en
fi
smoke_guest_chat
capture /shop NativeStoreActivity shop 'catalog-product:[a-z0-9][a-z0-9-]*'
if ! grep -Eq 'Choose delivery location|اختر موقع التوصيل' "$output/shop-ui.xml"; then
  echo "Native shop is missing the shared storefront header." >&2
  exit 1
fi
capture_visible /shop-quick-categories shop-quick-categories 'text="(All|الكل)"'
shop_entry="$output/shop-quick-categories-ui.xml"
if [[ ${SPACE_CALL_QA_LISTING_CARD:-0} == 1 ]]; then
  tap_owned_node "$shop_entry" 'Laptops'
  capture_native_destination NativeStoreActivity shop-quick-category-active 'catalog-product:[a-z0-9][a-z0-9-]*'
  grep -Fq 'text="Filters (1)"' "$output/shop-quick-category-active-ui.xml"
  tap_owned_node "$output/shop-quick-category-active-ui.xml" 'Remove filter: Laptops'
  capture_native_destination NativeStoreActivity shop-quick-category-cleared 'catalog-product:[a-z0-9][a-z0-9-]*'
  shop_entry="$output/shop-quick-category-cleared-ui.xml"
  grep -Fq 'text="Filters"' "$shop_entry"
fi
tap_owned_node "$shop_entry" 'Filters' 'الفلاتر'
capture_visible /shop-filter-drawer-top shop-filter-drawer-top 'content-desc="(Close filters|إغلاق الفلاتر)"'
grep -Eq 'text="(All categories|كل التصنيفات)"' "$output/shop-filter-drawer-top-ui.xml" || {
  echo "Filter drawer did not expose catalog categories"; exit 1;
}
tap_owned_node "$output/shop-filter-drawer-top-ui.xml" 'Close filters' 'إغلاق الفلاتر'
capture_native_destination NativeStoreActivity shop-filter-drawer-closed 'catalog-product:[a-z0-9][a-z0-9-]*'
tap_owned_node "$output/shop-filter-drawer-closed-ui.xml" 'Filters' 'الفلاتر'
capture_visible /shop-filters shop-filters 'text="(In stock only|متوفر فقط)"' true
tap_owned_node "$output/shop-filters-ui.xml" 'In stock only' 'متوفر فقط'
capture_visible /shop-stock-checked shop-stock-checked 'checked="true"'
tap_owned_node "$output/shop-stock-checked-ui.xml" 'APPLY FILTERS' 'Apply filters' 'تطبيق'
capture_native_destination NativeStoreActivity shop-in-stock 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'text="(Filters|الفلاتر) \(1\)"' "$output/shop-in-stock-ui.xml" || {
  echo "Native shop did not apply the stock filter." >&2; exit 1;
}
python3 - "$output/shop-in-stock-ui.xml" "$package" <<'PYCODE'
import sys, xml.etree.ElementTree as ET
nodes = [n for n in ET.parse(sys.argv[1]).iter("node") if n.get("package") == sys.argv[2]]
available = [n for n in nodes if "catalog-product:" in n.get("content-desc", "")]
sold_out = [n for n in nodes if n.get("text") in ("Out of stock", "نفد المخزون")
            or ", Out of stock" in n.get("content-desc", "") or ", نفد المخزون" in n.get("content-desc", "")]
if not available or sold_out:
    sys.exit("Stock filter did not show available products only")
PYCODE
tap_owned_node "$output/shop-in-stock-ui.xml" 'Filters (1)' 'الفلاتر (1)'
capture_visible /shop-filters-reset shop-filters-reset 'text="(CLEAR ALL|Clear all|مسح الكل)"'
tap_owned_node "$output/shop-filters-reset-ui.xml" 'CLEAR ALL' 'Clear all' 'مسح الكل'
capture_native_destination NativeStoreActivity shop-filters-cleared 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'text="(Filters|الفلاتر)"' "$output/shop-filters-cleared-ui.xml" || {
  echo "Native shop did not clear the stock filter." >&2; exit 1;
}
verify_grid_columns() {
  local xml=$1 expected=$2
  python3 - "$xml" "$expected" "$package" <<'PYCODE'
import re, sys, xml.etree.ElementTree as ET
xml, expected, package = sys.argv[1:]
expected = int(expected)
labels = {2: ("2-column view", "عرض عمودين"), 3: ("3-column view", "عرض 3 أعمدة")}
rows = {}
selected = False
for node in ET.parse(xml).iter("node"):
    if node.get("package") != package:
        continue
    desc = node.get("content-desc", "")
    if desc in labels[expected] and node.get("selected") == "true":
        selected = True
    if "catalog-product:" not in desc:
        continue
    box = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
    if box:
        l, t, r, b = map(int, box.groups())
        if r > l and b > t:
            rows.setdefault(t, set()).add((l, r))
if not selected or not rows or len(rows[min(rows)]) != expected:
    sys.exit(f"Expected visible {expected}-column Shop row and selected control; got {rows}")
PYCODE
}
verify_grid_columns "$output/shop-filters-cleared-ui.xml" 2
tap_owned_node "$output/shop-filters-cleared-ui.xml" '3-column view' 'عرض 3 أعمدة'
capture_native_destination NativeStoreActivity shop-three-columns 'content-desc="(3-column view|عرض 3 أعمدة)"[^>]*selected="true"'
verify_grid_columns "$output/shop-three-columns-ui.xml" 3
if [[ ${SPACE_CALL_QA_LISTING_CARD:-0} == 1 ]]; then
  python3 android/parity/check-listing-card.py "$output/shop-three-columns-ui.xml" "$package"
fi
tap_owned_node "$output/shop-three-columns-ui.xml" '2-column view' 'عرض عمودين'
capture_native_destination NativeStoreActivity shop-two-columns 'content-desc="(2-column view|عرض عمودين)"[^>]*selected="true"'
verify_grid_columns "$output/shop-two-columns-ui.xml" 2
if [[ ${SPACE_CALL_QA_LISTING_CARD:-0} == 1 ]]; then
  python3 android/parity/check-listing-card.py "$output/shop-two-columns-ui.xml" "$package"
fi
tap_owned_node "$output/shop-two-columns-ui.xml" 'Sort: Featured' 'ترتيب: مميزة'
capture_visible /shop-sort-menu shop-sort-menu 'text="(Newest|الأحدث)"'
tap_owned_node "$output/shop-sort-menu-ui.xml" 'Newest' 'الأحدث'
capture_native_destination NativeStoreActivity shop-newest 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'content-desc="(Sort: Newest|ترتيب: الأحدث)"' "$output/shop-newest-ui.xml" || {
  echo "Native shop did not select Newest." >&2; exit 1;
}
verify_price_order() {
  local xml=$1 direction=$2
  python3 - "$xml" "$direction" "$package" <<'PYCODE'
import re, sys, xml.etree.ElementTree as ET
from decimal import Decimal
path, direction, package = sys.argv[1:]
prices = []
for node in ET.parse(path).iter("node"):
    desc = node.get("content-desc", "")
    if node.get("package") != package or "catalog-product:" not in desc:
        continue
    match = re.search(r", \$([0-9,]+(?:\.[0-9]+)?),", desc)
    if match:
        prices.append(Decimal(match[1].replace(",", "")))
if len(prices) < 2 or prices != sorted(prices, reverse=direction == "desc"):
    sys.exit(f"Expected at least two visible USD product prices in {direction} order; got {prices}")
PYCODE
}

tap_owned_node "$output/shop-newest-ui.xml" 'Sort: Newest' 'ترتيب: الأحدث'
capture_visible /shop-price-sort-menu shop-price-sort-menu 'text="(Price: low to high|السعر: من الأقل إلى الأعلى)"'
tap_owned_node "$output/shop-price-sort-menu-ui.xml" 'Price: low to high' 'السعر: من الأقل إلى الأعلى'
capture_native_destination NativeStoreActivity shop-price-low 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'content-desc="(Sort: Price: low to high|ترتيب: السعر: من الأقل إلى الأعلى)"' "$output/shop-price-low-ui.xml" || {
  echo "Native shop did not select ascending price." >&2; exit 1;
}
verify_price_order "$output/shop-price-low-ui.xml" asc
tap_owned_node "$output/shop-price-low-ui.xml" 'Sort: Price: low to high' 'ترتيب: السعر: من الأقل إلى الأعلى'
capture_visible /shop-price-high-menu shop-price-high-menu 'text="(Price: high to low|السعر: من الأعلى إلى الأقل)"'
tap_owned_node "$output/shop-price-high-menu-ui.xml" 'Price: high to low' 'السعر: من الأعلى إلى الأقل'
capture_native_destination NativeStoreActivity shop-price-high 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'content-desc="(Sort: Price: high to low|ترتيب: السعر: من الأعلى إلى الأقل)"' "$output/shop-price-high-ui.xml" || {
  echo "Native shop did not select descending price." >&2; exit 1;
}
verify_price_order "$output/shop-price-high-ui.xml" desc
tap_owned_node "$output/shop-price-high-ui.xml" 'Sort: Price: high to low' 'ترتيب: السعر: من الأعلى إلى الأقل'
capture_visible /shop-discount-menu shop-discount-menu 'text="(Biggest discount|أكبر خصم)"'
tap_owned_node "$output/shop-discount-menu-ui.xml" 'Biggest discount' 'أكبر خصم'
capture_native_destination NativeStoreActivity shop-discount 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'content-desc="(Sort: Biggest discount|ترتيب: أكبر خصم)"' "$output/shop-discount-ui.xml"
tap_owned_node "$output/shop-discount-ui.xml" 'Filters' 'الفلاتر'
capture_visible /shop-sale-filter shop-sale-filter 'text="(On sale|عليه عرض)"' true
tap_owned_node "$output/shop-sale-filter-ui.xml" 'On sale' 'عليه عرض'
capture_visible /shop-sale-selected shop-sale-selected 'checked="true"'
tap_owned_node "$output/shop-sale-selected-ui.xml" 'APPLY FILTERS' 'Apply filters' 'تطبيق'
capture_native_destination NativeStoreActivity shop-sale 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'text="(Filters|الفلاتر) \(1\)"' "$output/shop-sale-ui.xml"
python3 - "$output/shop-sale-ui.xml" "$package" <<'PYCODE'
import math, re, sys, xml.etree.ElementTree as ET
discounts = []
for node in ET.parse(sys.argv[1]).iter("node"):
    desc = node.get("content-desc", "")
    if node.get("package") != sys.argv[2] or "catalog-product:" not in desc:
        continue
    pair = re.search(r", \$([0-9,.]+), (?:In stock|متوفر), (?:Was|السعر السابق) \$([0-9,.]+),", desc)
    if not pair:
        sys.exit("A visible sale card does not expose both prices")
    current, previous = (float(x.replace(",", "")) for x in pair.groups())
    if not 0 <= current < previous:
        sys.exit("A sale card does not have a genuine previous price")
    discounts.append(math.floor(((previous - current) / previous) * 100 + 0.5))
if len(discounts) < 2 or discounts != sorted(discounts, reverse=True):
    sys.exit(f"Expected at least two visible sales ordered by biggest discount; got {discounts}")
PYCODE
tap_owned_node "$output/shop-sale-ui.xml" 'Filters (1)' 'الفلاتر (1)'
capture_visible /shop-sale-reset shop-sale-reset 'text="(CLEAR ALL|Clear all|مسح الكل)"'
tap_owned_node "$output/shop-sale-reset-ui.xml" 'CLEAR ALL' 'Clear all' 'مسح الكل'
capture_native_destination NativeStoreActivity shop-sale-cleared 'catalog-product:[a-z0-9][a-z0-9-]*'
tap_owned_node "$output/shop-sale-cleared-ui.xml" 'Sort: Biggest discount' 'ترتيب: أكبر خصم'
capture_visible /shop-sort-reset-menu shop-sort-reset-menu 'text="(Featured|مميزة)"'
tap_owned_node "$output/shop-sort-reset-menu-ui.xml" 'Featured' 'مميزة'
capture_native_destination NativeStoreActivity shop-featured 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'content-desc="(Sort: Featured|ترتيب: مميزة)"' "$output/shop-featured-ui.xml" || {
  echo "Native shop did not restore Featured." >&2; exit 1;
}
# Apply a real published brand by its exact checkbox label, independent of its current count.
tap_owned_node "$output/shop-featured-ui.xml" 'Filters' 'الفلاتر'
capture_visible /shop-brand-drawer shop-brand-drawer 'text="(Brands|الماركات)"' true
tap_owned_node "$output/shop-brand-drawer-ui.xml" 'Brands' 'الماركات'
capture_visible /shop-brand-open shop-brand-open 'text="Apple \([1-9][0-9]*\)"' true
apple_label=$(python3 - "$output/shop-brand-open-ui.xml" "$package" <<'PYCODE'
import re, sys, xml.etree.ElementTree as ET
matches = [n.get("text") for n in ET.parse(sys.argv[1]).iter("node")
           if n.get("package") == sys.argv[2] and n.get("checkable") == "true"
           and n.get("checked") == "false" and re.fullmatch(r"Apple \([1-9][0-9]*\)", n.get("text", ""))]
if len(matches) != 1:
    sys.exit("Missing exactly one unselected Apple checkbox with a positive count")
print(matches[0])
PYCODE
)
tap_owned_node "$output/shop-brand-open-ui.xml" "$apple_label"
capture_visible /shop-brand-selected shop-brand-selected 'checked="true"'
python3 - "$output/shop-brand-selected-ui.xml" "$package" "$apple_label" <<'PYCODE'
import sys, xml.etree.ElementTree as ET
if not any(n.get("package") == sys.argv[2] and n.get("text") == sys.argv[3]
           and n.get("checked") == "true" for n in ET.parse(sys.argv[1]).iter("node")):
    sys.exit("Apple checkbox did not become selected")
PYCODE
tap_owned_node "$output/shop-brand-selected-ui.xml" 'APPLY FILTERS' 'Apply filters' 'تطبيق'
capture_native_destination NativeStoreActivity shop-brand-apple 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'text="(Filters|الفلاتر) \(1\)"' "$output/shop-brand-apple-ui.xml"
python3 - "$output/shop-brand-apple-ui.xml" "$package" <<'PYCODE'
import sys, xml.etree.ElementTree as ET
cards = [n.get("content-desc", "") for n in ET.parse(sys.argv[1]).iter("node")
         if n.get("package") == sys.argv[2] and "catalog-product:" in n.get("content-desc", "")]
if not cards:
    sys.exit("Brand filter did not render any available product")
if any(not desc.startswith("Apple, ") for desc in cards):
    sys.exit("Brand filter returned a non-Apple product")
PYCODE
tap_owned_node "$output/shop-brand-apple-ui.xml" 'Filters (1)' 'الفلاتر (1)'
capture_visible /shop-brand-reset shop-brand-reset 'text="(CLEAR ALL|Clear all|مسح الكل)"'
tap_owned_node "$output/shop-brand-reset-ui.xml" 'CLEAR ALL' 'Clear all' 'مسح الكل'
capture_native_destination NativeStoreActivity shop-brand-cleared 'catalog-product:[a-z0-9][a-z0-9-]*'
grep -Eq 'text="(Filters|الفلاتر)"' "$output/shop-brand-cleared-ui.xml"
# The live-catalog check runs by default; only isolated offline ADB fixtures opt out.
if [[ ${SPACE_CALL_QA_COLLECTIONS:-1} == 1 ]]; then
  evidence="$(dirname "${BASH_SOURCE[0]}")/collection-evidence.py"
  snapshot="$output/shop-collections-membership.json"
  python3 "$evidence" snapshot "$snapshot"
  titles=$(python3 "$evidence" titles "$snapshot")
  mapfile -t collection_title <<< "$titles"
  [[ ${#collection_title[@]} == 2 ]]
  tap_owned_node "$output/shop-brand-cleared-ui.xml" 'Filters' 'الفلاتر'
  capture_visible /shop-collections-drawer shop-collections-drawer 'text="(Collections|المجموعات)"' true
  tap_owned_node "$output/shop-collections-drawer-ui.xml" 'Collections' 'المجموعات'
  for index in 0 1; do
    label=${collection_title[$index]}
    pattern=$(python3 -c 'import html, re, sys; print(re.escape(html.escape(sys.argv[1], quote=True)))' "$label")
    capture_visible "/shop-collections-option-$index" "shop-collections-option-$index" "text=\"$pattern\"" true short
    tap_owned_node "$output/shop-collections-option-$index-ui.xml" "$label"
  done
  capture_visible /shop-collections-selected shop-collections-selected 'checked="true"'
  python3 "$evidence" checked "$snapshot" "$package" "$output/shop-collections-selected-ui.xml"
  tap_owned_node "$output/shop-collections-selected-ui.xml" 'APPLY FILTERS' 'Apply filters' 'تطبيق'
  capture_native_destination NativeStoreActivity shop-collections-filtered 'catalog-product:[a-z0-9][a-z0-9-]*'
  grep -Eq 'text="(Filters|الفلاتر) \(2\)"' "$output/shop-collections-filtered-ui.xml"
  collection_xml=("$output/shop-collections-filtered-ui.xml")
  collection_complete=false
  for scan in {0..8}; do
    if python3 "$evidence" visible "$snapshot" "$package" "${collection_xml[@]}"; then
      collection_complete=true
      break
    else
      status=$?
      [[ $status == 3 ]] || exit "$status"
    fi
    [[ $scan -lt 8 ]] || break
    adb shell input swipe 540 1840 540 1110 400
    capture_visible "/shop-collections-scan-$scan" "shop-collections-scan-$scan" 'catalog-product:[a-z0-9][a-z0-9-]*'
    collection_xml+=("$output/shop-collections-scan-$scan-ui.xml")
  done
  [[ $collection_complete == true ]] || { echo "Did not observe an exclusive product from both collections." >&2; exit 1; }
  capture_visible /shop-collections-active shop-collections-active 'text="(Filters|الفلاتر) \(2\)"' true up
  tap_owned_node "$output/shop-collections-active-ui.xml" "Remove filter: ${collection_title[1]}" "إزالة الفلتر: ${collection_title[1]}"
  capture_native_destination NativeStoreActivity shop-collections-first-only 'catalog-product:[a-z0-9][a-z0-9-]*'
  grep -Eq 'text="(Filters|الفلاتر) \(1\)"' "$output/shop-collections-first-only-ui.xml"
  grep -Fq "Remove filter: ${collection_title[0]}" "$output/shop-collections-first-only-ui.xml" ||
    grep -Fq "إزالة الفلتر: ${collection_title[0]}" "$output/shop-collections-first-only-ui.xml"
  python3 "$evidence" first-only "$snapshot" "$package" "$output/shop-collections-first-only-ui.xml"
  tap_owned_node "$output/shop-collections-first-only-ui.xml" 'Filters (1)' 'الفلاتر (1)'
  capture_visible /shop-collections-reset shop-collections-reset 'text="(CLEAR ALL|Clear all|مسح الكل)"'
  tap_owned_node "$output/shop-collections-reset-ui.xml" 'CLEAR ALL' 'Clear all' 'مسح الكل'
  capture_native_destination NativeStoreActivity shop-collections-cleared 'catalog-product:[a-z0-9][a-z0-9-]*'
  grep -Eq 'text="(Filters|الفلاتر)"' "$output/shop-collections-cleared-ui.xml"
  python3 "$evidence" cleared "$snapshot" "$package" "$output/shop-collections-cleared-ui.xml"
fi
smoke_support_launcher shop-featured shop NativeStoreActivity 'catalog-product:[a-z0-9][a-z0-9-]*'
# Run the search and help journeys before the independent recommendation grid flow.
if [[ ${SPACE_CALL_QA_STOREFRONT_PARITY:-0} == 1 ]]; then
  capture /help StoreInfoActivity native-help 'text="(Help &amp; Support|المساعدة والدعم)"'
  capture /faq StoreInfoActivity native-faq 'text="(Are the products genuine\?|هل المنتجات أصلية؟)"' true
  tap_owned_node "$output/native-faq-ui.xml" 'Are the products genuine?' 'هل المنتجات أصلية؟'
  capture_visible /faq native-faq-answer 'text="(Product condition and available warranty|تظهر حالة المنتج ومعلومات الضمان)[^"]*"'
  capture /category/smartphone NativeStoreActivity native-category-link 'catalog-product:[a-z0-9][a-z0-9-]*'
  capture_visible /category/smartphone native-search-entry 'text="(Search products and brands|ابحث عن منتج أو علامة تجارية)"'
  tap_owned_node "$output/native-search-entry-ui.xml" 'Search products and brands' 'ابحث عن منتج أو علامة تجارية'
  capture_visible /category/smartphone native-search-preview 'content-desc="(Close search|إغلاق البحث)"'
  tap_owned_node "$output/native-search-preview-ui.xml" 'Close search' 'إغلاق البحث'
  capture_native_destination NativeStoreActivity native-search-closed 'catalog-product:[a-z0-9][a-z0-9-]*'
  capture_visible /category/smartphone native-search-reopen 'text="(Search products and brands|ابحث عن منتج أو علامة تجارية)"'
  tap_owned_node "$output/native-search-reopen-ui.xml" 'Search products and brands' 'ابحث عن منتج أو علامة تجارية'
  capture_visible /category/smartphone native-search-before-query 'content-desc="(Close search|إغلاق البحث)"'
  adb shell input text Honor%sWatch%s4
  capture_visible /category/smartphone native-search-live-result 'content-desc="search-suggestion:honor-watch-4"'
  grep -Eq 'text="(View all results|عرض كل النتائج)"' "$output/native-search-live-result-ui.xml"
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-search-overlay-ime.py" "$output/native-search-live-result-ui.xml" \
    "$output/native-search-live-result-insets.txt" "$package"
  tap_owned_node "$output/native-search-live-result-ui.xml" 'search-suggestion:honor-watch-4'
  capture_native_destination AndroidProductActivity native-search-opened-product 'content-desc="product-detail:honor-watch-4"' true
  if [[ ${SPACE_CALL_QA_PRODUCT_SUPPORT_DOCK:-0} == 1 ]]; then
    python3 "$(dirname "${BASH_SOURCE[0]}")/check-product-support-dock.py" "$package" \
      "$output/native-search-opened-product-ui.xml"
  fi
  # Re-run the keyboard geometry at enlarged system type; restore the scale for later checks.
  search_font=$(adb shell settings get system font_scale | tr -d '\r')
  adb shell settings put system font_scale 1.3
  capture /category/smartphone NativeStoreActivity native-shop-large-font 'catalog-product:[a-z0-9][a-z0-9-]*'
  grep -Eq 'content-desc="(Sort: Featured|ترتيب: مميزة)"' "$output/native-shop-large-font-ui.xml"
  if grep -Eq 'content-desc="(2-column view|3-column view|عرض عمودين|عرض 3 أعمدة)"' "$output/native-shop-large-font-ui.xml"; then
    echo "Shop showed a grid selector when only one layout was available." >&2; exit 1
  fi
  capture_visible /category/smartphone native-search-large-entry 'text="(Search products and brands|ابحث عن منتج أو علامة تجارية)"'
  tap_owned_node "$output/native-search-large-entry-ui.xml" 'Search products and brands' 'ابحث عن منتج أو علامة تجارية'
  capture_visible /category/smartphone native-search-large-before 'content-desc="(Close search|إغلاق البحث)"'
  adb shell input text Honor%sWatch%s4
  capture_visible /category/smartphone native-search-large-result 'content-desc="search-suggestion:honor-watch-4"'
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-search-overlay-ime.py" "$output/native-search-large-result-ui.xml" \
    "$output/native-search-large-result-insets.txt" "$package"
  tap_owned_node "$output/native-search-large-result-ui.xml" 'search-suggestion:honor-watch-4'
  capture_native_destination AndroidProductActivity native-search-large-opened 'content-desc="product-detail:honor-watch-4"' true
  if [[ -z "$search_font" || "$search_font" == null ]]; then
    adb shell settings delete system font_scale
  else
    adb shell settings put system font_scale "$search_font"
  fi
  capture_visible /product/honor-watch-4 native-inquiry-entry 'text="(Ask in Space Call chat|اسألنا في محادثة Space Call)"' true short
  tap_owned_node "$output/native-inquiry-entry-ui.xml" 'Ask in Space Call chat' 'اسألنا في محادثة Space Call'
  capture_native_destination AndroidSupportChatActivity native-inquiry-chat 'text="(Sign in|تسجيل الدخول)"'
  adb shell input keyevent KEYCODE_BACK
  capture_native_destination AndroidProductActivity native-inquiry-return 'text="(Ask in Space Call chat|اسألنا في محادثة Space Call)"' true
fi
shop_product=$(grep -o -m1 'catalog-product:[a-z0-9][a-z0-9-]*' "$output/shop-ui.xml" | sed -n '1s/^catalog-product://p')
[[ -n "$shop_product" ]] || { echo "No product handle in native Shop" >&2; exit 1; }
printf '%s\n' "$shop_product" > "$output/product-handle.txt"
capture "/product/$shop_product" AndroidProductActivity product 'Add to cart|أضف إلى السلة|Sold out|نفد المخزون' true
if grep -Eq 'content-desc="(Product image|صورة المنتج) 2"' "$output/product-top-ui.xml" &&
  ! grep -Eq 'text="1 / ([2-9]|[1-9][0-9]+)"' "$output/product-top-ui.xml"; then
  echo "Gallery counter is missing for a product with multiple images." >&2
  exit 1
fi
if grep -Eq 'text="Default Title"|text="عنوان افتراضي"' "$output/product-ui.xml"; then
  echo "The product detail exposed a placeholder variant option." >&2
  exit 1
fi
smoke_support_launcher product product AndroidProductActivity 'Add to cart|أضف إلى السلة|Sold out|نفد المخزون'
capture /product/honor-watch-4 AndroidProductActivity honor-watch-product 'Add to cart|أضف إلى السلة|Sold out|نفد المخزون' true
if [[ ${SPACE_CALL_QA_PRODUCT_DOCK_SCALE:-0} == 1 ]]; then
  system_font=$(adb shell settings get system font_scale | tr -d '\r')
  adb shell settings put system font_scale 1.3
  capture_native_destination AndroidProductActivity product-dock-large-font 'text="(Edit options|تعديل الخيارات)"'
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-product-support-dock.py" "$package" "$output/product-dock-large-font-ui.xml"
  tap_owned_node "$output/product-dock-large-font-ui.xml" 'Edit options' 'تعديل الخيارات'
  capture_native_destination AndroidProductActivity product-dock-large-options 'text="(Quantity|الكمية)"'
  if [[ -z "$system_font" || "$system_font" == null ]]; then
    adb shell settings delete system font_scale
  else
    adb shell settings put system font_scale "$system_font"
  fi
  capture_native_destination AndroidProductActivity product-dock-normal-font 'text="(Add to cart|أضف إلى السلة)"'
fi
capture_visible /product/honor-watch-4 honor-watch-suggestions 'text="(You may also like|منتجات قد تعجبك)"' true
capture_visible /product/honor-watch-4 honor-watch-suggestion-card 'suggested-product:[a-z0-9][a-z0-9-]*' true short
python3 "$(dirname "${BASH_SOURCE[0]}")/check-suggestion-actions.py" "$output/honor-watch-suggestion-card-ui.xml" "$package" 2
tap_owned_node "$output/honor-watch-suggestion-card-ui.xml" '3-column view' 'عرض 3 أعمدة'
capture_visible /product/honor-watch-4 honor-watch-three-columns 'suggested-product:[a-z0-9][a-z0-9-]*'
python3 "$(dirname "${BASH_SOURCE[0]}")/check-suggestion-actions.py" "$output/honor-watch-three-columns-ui.xml" "$package" 3
tap_owned_node "$output/honor-watch-three-columns-ui.xml" '2-column view' 'عرض عمودين'
capture_visible /product/honor-watch-4 honor-watch-two-columns 'suggested-product:[a-z0-9][a-z0-9-]*'
python3 "$(dirname "${BASH_SOURCE[0]}")/check-suggestion-actions.py" "$output/honor-watch-two-columns-ui.xml" "$package" 2
if grep -q 'suggested-product:honor-watch-4"' "$output/honor-watch-suggestion-card-ui.xml"; then
  echo "Product recommendations included the open product." >&2; exit 1
fi
capture_visible /product/honor-watch-4 honor-watch-more-from-brand 'text="(More from HONOR|المزيد من HONOR)"' true
capture_visible /product/honor-watch-4 honor-watch-brand-card 'suggested-product:(honor-[a-z0-9-]+)' true short
suggested_handle=$(grep -o -m1 'suggested-product:honor-[a-z0-9-]*' "$output/honor-watch-brand-card-ui.xml" |
  sed -n '1s/^suggested-product://p')
[[ -n "$suggested_handle" && "$suggested_handle" != honor-watch-4 ]] || exit 1
tap_owned_node "$output/honor-watch-brand-card-ui.xml" "suggested-product:$suggested_handle"
capture_native_destination AndroidProductActivity honor-watch-opened-suggestion "product-detail:$suggested_handle" true

capture /cart AndroidCartActivity cart 'Your bag is empty|سلتك فارغة'
capture /checkout AndroidCartActivity checkout 'There is nothing to check out|لا توجد منتجات لإتمام الطلب'
if grep -Eq 'content-desc="(Customer support chat|محادثة دعم العملاء)"' "$output/cart-ui.xml" "$output/checkout-ui.xml"; then
  echo "Floating support must not cover the cart or checkout." >&2; exit 1
fi
if [[ ${SPACE_CALL_QA_FILLED_CHECKOUT:-0} == 1 ]]; then
  # Exercise the guest's real native cart. This button changes only the local
  # cart; never tap Buy Now, a sign-in action, or Confirm order in this phase.
  capture /product/honor-watch-4 AndroidProductActivity checkout-fill-product 'text="(Add to cart|أضف إلى السلة)"' true
  tap_owned_node "$output/checkout-fill-product-ui.xml" 'Add to cart' 'أضف إلى السلة'
  capture /cart AndroidCartActivity checkout-fill-cart 'text="(Continue to checkout|المتابعة لإتمام الطلب)"' true
  grep -Eiq 'HONOR Watch 4' "$output/checkout-fill-cart-ui.xml"
  tap_owned_node "$output/checkout-fill-cart-ui.xml" 'Continue to checkout' 'المتابعة لإتمام الطلب'
  capture_native_destination AndroidCartActivity checkout-filled-top 'text="(Sign in to confirm order|سجّل الدخول لتأكيد الطلب)"'
  # Focus only a local field; never tap checkout confirmation or sign-in in guest QA.
  capture_visible /checkout checkout-filled-name 'content-desc="(Full name \*|الاسم الكامل \*)"' true
  tap_owned_node "$output/checkout-filled-name-ui.xml" 'Full name *' 'الاسم الكامل *'
  sleep 1
  capture_native_destination AndroidCartActivity checkout-filled-ime 'content-desc="(Full name \*|الاسم الكامل \*)"'
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-filled-checkout.py" --ime "$package" \
    "$output/checkout-filled-ime-ui.xml" "$output/checkout-filled-ime-insets.txt" "$output/checkout-filled-top-ui.xml"
  adb shell input keyevent KEYCODE_BACK
  if [[ ${SPACE_CALL_QA_PERF_BASELINE:-0} == 1 ]]; then
    read_device shell dumpsys gfxinfo "$package" reset > "$output/performance/checkout-reset.txt"
  fi
  capture_visible /checkout checkout-filled-delivery 'text="(Total to pay|المبلغ المطلوب)"' true
  if [[ ${SPACE_CALL_QA_PERF_BASELINE:-0} == 1 ]]; then
    read_device shell dumpsys gfxinfo "$package" framestats > "$output/performance/checkout-framestats.txt"
    python3 "$(dirname "${BASH_SOURCE[0]}")/summarize-storefront-perf.py" "$package" "$output/performance" \
      | tee "$output/performance/baseline.json"
  fi
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-filled-checkout.py" "$package" \
    "$output/checkout-filled-delivery-ui.xml" "$output/checkout-filled-top-ui.xml"
  if [[ ${SPACE_CALL_QA_CHECKOUT_TOTAL_SCALE:-0} == 1 ]]; then
    system_font=$(adb shell settings get system font_scale | tr -d '\r')
    adb shell settings put system font_scale 1.3
    capture_native_destination AndroidCartActivity checkout-filled-large-font 'text="(Total to pay|المبلغ المطلوب)"'
    python3 "$(dirname "${BASH_SOURCE[0]}")/check-filled-checkout.py" "$package" "$output/checkout-filled-large-font-ui.xml"
    python3 "$(dirname "${BASH_SOURCE[0]}")/check-bottom-nav-layout.py" "$package" "$output/checkout-filled-large-font-ui.xml" ltr
    if [[ -z "$system_font" || "$system_font" == null ]]; then
      adb shell settings delete system font_scale
    else
      adb shell settings put system font_scale "$system_font"
    fi
    capture_native_destination AndroidCartActivity checkout-filled-normal-font 'text="(Total to pay|المبلغ المطلوب)"'
  fi
fi
capture /my-orders AndroidOrdersActivity orders "Sign in to view your orders|سجّل الدخول لعرض طلباتك"
capture /wishlist AndroidWishlistActivity wishlist 'Your wishlist is empty|قائمتك المفضلة فارغة'
grep -Eq 'content-desc="(Customer support chat|محادثة دعم العملاء)"' "$output/wishlist-ui.xml" || {
  echo "Native wishlist is missing the Support shortcut." >&2; exit 1;
}
tap_owned_node "$output/wishlist-ui.xml" 'Browse products' 'تصفّح المنتجات'
capture_native_destination NativeStoreActivity wishlist-shop 'catalog-product:[a-z0-9][a-z0-9-]*'
capture /categories StoreDirectoryActivity categories
if [[ ${SPACE_CALL_QA_HEADER_CATEGORY_NAV:-1} == 1 ]]; then
  capture_visible /categories-header categories-header 'content-desc="(Open category: Smartphone|افتح التصنيف: هواتف ذكية)"'
  tap_owned_node "$output/categories-header-ui.xml" 'Open category: Smartphone' 'افتح التصنيف: هواتف ذكية'
  capture_native_destination NativeStoreActivity category-from-header 'catalog-product:[a-z0-9][a-z0-9-]*'
  python3 - "$output/category-from-header-ui.xml" "$package" <<'PYCODE'
import sys, xml.etree.ElementTree as ET
path, package = sys.argv[1:]
root = ET.parse(path).getroot()
parents = {child: parent for parent in root.iter("node") for child in parent}

def selected_category_control(label):
    # Compose selectable with a button role can expose checked on the action
    # node, with the content description on a separate virtual child.
    node = label
    while node is not None and node.get("package") == package and node.get("enabled") != "false":
        if node.get("clickable") == "true":
            return node.get("selected") == "true" or (
                node.get("checkable") == "true" and node.get("checked") == "true"
            )
        node = parents.get(node)
    return False

labels = ("Open category: Smartphone", "افتح التصنيف: هواتف ذكية")
if not any(selected_category_control(n) for n in root.iter("node") if n.get("content-desc") in labels):
    sys.exit("The opened category was not selected in the native header")
PYCODE
  tap_owned_node "$output/category-from-header-ui.xml" 'Browse all products' 'عرض كل المنتجات'
  capture_native_destination NativeStoreActivity all-from-category-header 'catalog-product:[a-z0-9][a-z0-9-]*'
  grep -Eq 'text="(Shop all products|تصفّح كل المنتجات)"' "$output/all-from-category-header-ui.xml"
  if grep -Eq 'content-desc="(Product categories|تصنيفات المنتجات)"' \
    "$output/home-ui.xml" "$output/shop-ui.xml" "$output/all-from-category-header-ui.xml"; then
    echo "Category header duplicated the Home or all-products navigation." >&2; exit 1
  fi
fi
capture /brands StoreDirectoryActivity brands
capture /collections StoreDirectoryActivity collections
if [[ ${SPACE_CALL_QA_CATEGORY_RTL:-0} == 1 ]]; then
  capture /categories StoreDirectoryActivity categories-rtl-start 'content-desc="(Open menu|افتح القائمة)"'
  if ! grep -Fq 'content-desc="افتح القائمة"' "$output/categories-rtl-start-ui.xml"; then
    tap_owned_node "$output/categories-rtl-start-ui.xml" 'Open menu'
    capture_visible /categories-rtl-drawer categories-rtl-drawer 'content-desc="العربية"'
    tap_owned_node "$output/categories-rtl-drawer-ui.xml" 'العربية'
  fi
  capture_visible /categories-ar-mode categories-ar-mode 'content-desc="الوضع (الداكن|الفاتح)"'
  if ! grep -Fq 'content-desc="الوضع الفاتح"' "$output/categories-ar-mode-ui.xml"; then
    tap_owned_node "$output/categories-ar-mode-ui.xml" 'الوضع الداكن'
  fi
  capture_visible /categories-ar-theme-ready categories-ar-theme-ready 'content-desc="الوضع الفاتح"'
  capture_visible /categories-ar-dark categories-ar-dark 'content-desc="عرض كل المنتجات"'
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-category-rtl.py" "$output/categories-ar-dark-ui.xml" "$package"
  tap_owned_node "$output/categories-ar-dark-ui.xml" 'عرض كل المنتجات'
  capture_native_destination NativeStoreActivity categories-ar-dark-shop 'catalog-product:[a-z0-9][a-z0-9-]*'
  grep -Fq 'text="تصفّح كل المنتجات"' "$output/categories-ar-dark-shop-ui.xml"
  if grep -Fq 'content-desc="تصنيفات المنتجات"' "$output/categories-ar-dark-shop-ui.xml"; then
    echo "Arabic all-products screen duplicated the category rail." >&2; exit 1
  fi
  # Test the card action without sending data or leaving a saved item behind.
  saved_title=""
  previous_card_snapshot="$output/categories-ar-dark-shop-ui.xml"
  for _ in 1 2 3 4; do
    capture_visible /card-wishlist-ready card-wishlist-ready 'content-desc="حفظ في المفضلة: [^"]+"'
    if saved_title=$(python3 "$(dirname "${BASH_SOURCE[0]}")/stable-wishlist-action.py"         "$previous_card_snapshot" "$output/card-wishlist-ready-ui.xml" "$package"); then break; fi
    previous_card_snapshot="$output/card-wishlist-previous.xml"
    cp "$output/card-wishlist-ready-ui.xml" "$previous_card_snapshot"
  done
  [[ -n "$saved_title" ]] || { echo "Wishlist card position never settled." >&2; exit 1; }
  tap_owned_node "$output/card-wishlist-ready-ui.xml" "حفظ في المفضلة: $saved_title"
  capture_native_destination NativeStoreActivity card-wishlist-saved 'content-desc="إزالة من المفضلة: [^"]+"'
  capture /wishlist AndroidWishlistActivity card-wishlist-list 'content-desc="إزالة من المفضلة"'
  python3 "$(dirname "${BASH_SOURCE[0]}")/check-bottom-nav-layout.py" "$package" "$output/card-wishlist-list-ui.xml" rtl
  tap_owned_node "$output/card-wishlist-list-ui.xml" 'إزالة من المفضلة'
  capture_native_destination AndroidWishlistActivity card-wishlist-list-empty 'text="قائمتك المفضلة فارغة"'
  adb shell input keyevent 4
  capture_native_destination NativeStoreActivity card-wishlist-cleared 'catalog-product:[a-z0-9][a-z0-9-]*'
  python3 - "$output/card-wishlist-cleared-ui.xml" "$package" "$saved_title" <<'PYCODE'
import sys, xml.etree.ElementTree as ET
file, owner, title = sys.argv[1:]
if not any(n.get("package") == owner and n.get("enabled") == "true" and n.get("clickable") == "true"
           and n.get("selected") == "false" and n.get("content-desc") == "حفظ في المفضلة: " + title
           for n in ET.parse(file).iter("node")):
    sys.exit("The same card did not refresh its wishlist state after removal")
PYCODE
fi

if [[ ${SPACE_CALL_QA_HOME_SCROLL_CHROME:-0} == 1 && ${SPACE_CALL_QA_CATEGORY_RTL:-0} == 1 ]]; then
  # The launcher resumes the foreground task after a plain am start.
  # Use the actual Arabic Home tab from the scrolled Shop instead.
  tap_owned_node "$output/card-wishlist-cleared-ui.xml" 'الرئيسية'
  capture_native_destination ComposeStoreHomeActivity home-ar-dark-top 'اختر موقع التوصيل'
  chrome_check="$(dirname "${BASH_SOURCE[0]}")/check-home-scroll-chrome.py"
  python3 "$chrome_check" "$output/home-ar-dark-top-ui.xml" "$package" top ar
  capture_visible /home-ar-dark home-ar-dark-shelf 'home-brand-product:[a-z0-9-]+:[a-z0-9-]+' true
  python3 "$chrome_check" "$output/home-ar-dark-shelf-ui.xml" "$package" shelf ar
  tap_owned_node "$output/home-ar-dark-shelf-ui.xml" 'بحث' 'البحث'
  capture_visible /home-ar-shelf-search home-ar-shelf-search 'content-desc="إغلاق البحث"'
  tap_owned_node "$output/home-ar-shelf-search-ui.xml" 'إغلاق البحث'
  capture_native_destination ComposeStoreHomeActivity home-ar-shelf-search-closed 'text="الرئيسية"'
  tap_owned_node "$output/home-ar-shelf-search-closed-ui.xml" 'الرئيسية'
  capture_native_destination ComposeStoreHomeActivity home-ar-dark-restored 'text="اختر موقع التوصيل"'
  python3 "$chrome_check" "$output/home-ar-dark-restored-ui.xml" "$package" top ar
  if [[ ${SPACE_CALL_QA_STORE_SETTINGS:-0} == 1 ]]; then
    tap_owned_node "$output/home-ar-dark-restored-ui.xml" 'افتح القائمة'
    capture_visible /home-settings-ar home-settings-menu-ar 'text="الإعدادات"'
    tap_owned_node "$output/home-settings-menu-ar-ui.xml" 'الإعدادات'
    capture_native_destination StoreSettingsActivity store-settings-ar-dark 'text="الإعدادات"'
    grep -Fq 'text="التفضيلات"' "$output/store-settings-ar-dark-ui.xml"
    grep -Fq 'text="داكن"' "$output/store-settings-ar-dark-ui.xml"
    adb shell input keyevent KEYCODE_BACK
    capture_native_destination ComposeStoreHomeActivity home-ar-support-trigger 'content-desc="محادثة دعم العملاء"'
    tap_owned_node "$output/home-ar-support-trigger-ui.xml" 'محادثة دعم العملاء'
    capture_native_destination AndroidSupportChatActivity chat-ar-guest 'كيف يمكننا مساعدتك؟'
    tap_owned_node "$output/chat-ar-guest-ui.xml" 'تسجيل الدخول'
    capture_native_destination AndroidAccountActivity chat-ar-account-guest 'سجّل الدخول للتواصل مع الدعم'
    grep -Fq 'سجّل الدخول لتراسل فريق دعم Space Call.' "$output/chat-ar-account-guest-ui.xml"
    assert_google_sign_in_ready "$output/chat-ar-account-guest-ui.xml"
    tap_owned_node "$output/chat-ar-account-guest-ui.xml" 'إغلاق تسجيل الدخول'
    capture_native_destination AndroidSupportChatActivity chat-ar-after-cancel 'كيف يمكننا مساعدتك؟'
    adb shell input keyevent KEYCODE_BACK
    capture_native_destination ComposeStoreHomeActivity home-ar-after-support-cancel 'اختر موقع التوصيل'
  fi
fi

read_device logcat -b crash -d > "$output/crash.log"
if grep -Fq "Process: $package" "$output/crash.log"; then
  echo "Space Call crashed during the emulator smoke test."
  exit 1
fi
