import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const fakeAdb = String.raw`#!/usr/bin/env bash
set -eu
case "$*" in
  "shell ping -c 1 -W 1 "*)
    echo probe >> "$STATE/dns-probes"
    if [[ "$SCENARIO" == no-dns ]] || { [[ "$SCENARIO" == slow-dns ]] && [[ "$(wc -l < "$STATE/dns-probes")" -lt 3 ]]; }; then
      echo "ping: unknown host" >&2; exit 2
    fi
    echo "PING rtwyankpxtffqqrasyzw.supabase.co (192.0.2.1) 56(84) bytes of data."
    exit 1 # DNS succeeded; ICMP was filtered.
    ;;
  "shell am start "*)
    case "$*" in
      */shop*) echo NativeStoreActivity > "$STATE/activity"; echo "catalog-product:sample-product" > "$STATE/label" ;;
      */product/honor-watch-4*)
        echo AndroidProductActivity > "$STATE/activity"
        echo "Add to cart" > "$STATE/label"
        echo 0 > "$STATE/honor-scroll"; rm -f "$STATE/honor-dense" ;;
      */product/*) echo AndroidProductActivity > "$STATE/activity"; echo "Add to cart" > "$STATE/label" ;;
      */cart*) echo AndroidCartActivity > "$STATE/activity"; echo "Your bag is empty" > "$STATE/label" ;;
      */checkout*) echo AndroidCartActivity > "$STATE/activity"; echo "There is nothing to check out" > "$STATE/label" ;;
      */my-orders*) echo AndroidOrdersActivity > "$STATE/activity"; echo "Sign in to view your orders" > "$STATE/label" ;;
      */wishlist*) echo AndroidWishlistActivity > "$STATE/activity"; echo "Your wishlist is empty" > "$STATE/label" ;;
      */brands*) echo StoreDirectoryActivity > "$STATE/activity"; touch "$STATE/brands-launched" ;;
      */categories*|*/collections*) echo StoreDirectoryActivity > "$STATE/activity" ;;
      *)
        # The real launcher restores the task's foreground activity; it does not reset it.
        if [[ ! -f "$STATE/activity" ]]; then
          echo ComposeStoreHomeActivity > "$STATE/activity"
          echo "Shop by Category" > "$STATE/label"
        fi ;;
    esac
    ;;
  "shell input tap 100 100") touch "$STATE/recovered" ;;
  "shell input tap 45 45") touch "$STATE/drawer" ;;
  "shell input tap 530 600")
    [[ "$(cat "$STATE/activity")" == ComposeStoreHomeActivity ]] || exit 1
    touch "$STATE/from-campaign"
    if [[ "$SCENARIO" == campaign-opens-browser ]]; then echo BrowserActivity > "$STATE/activity"
    else echo NativeStoreActivity > "$STATE/activity"; fi
    echo "catalog-product:sample-product" > "$STATE/label" ;;
  "shell input tap 720 780") touch "$STATE/shop-three-columns" ;;
  "shell input tap 1000 780") rm -f "$STATE/shop-three-columns" ;;
  "shell input tap 1015 45")
    echo AndroidAccountActivity > "$STATE/activity"
    touch "$STATE/from-home"
    echo 'Welcome to Space Call' > "$STATE/label" ;;
  "shell input tap 230 780")
    [[ "$(cat "$STATE/activity")" == NativeStoreActivity ]] || exit 1
    touch "$STATE/shop-filter-dialog"; rm -f "$STATE/shop-brand-expanded" "$STATE/shop-brand-tick" "$STATE/shop-collections-expanded" "$STATE/shop-collections-one" "$STATE/shop-collections-two" ;;
  "shell input tap 905 125")
    [[ -f "$STATE/shop-filter-dialog" ]] || exit 1
    rm -f "$STATE/shop-filter-dialog" ;;
  "shell input tap 375 1010") touch "$STATE/shop-brand-expanded" ;;
  "shell input tap 375 1220")
    [[ -f "$STATE/shop-brand-expanded" ]] || exit 1
    touch "$STATE/shop-brand-tick" ;;
  "shell input tap 375 1300") touch "$STATE/shop-collections-expanded" ;;
  "shell input tap 375 1340") touch "$STATE/shop-collections-one" ;;
  "shell input tap 375 1390") touch "$STATE/shop-collections-two" ;;
  "shell input tap 375 845")
    [[ -f "$STATE/shop-collections-live" ]] || exit 1
    rm -f "$STATE/shop-collections-live"; touch "$STATE/shop-first-collection-live" ;;
  "shell input tap 375 1050") touch "$STATE/shop-stock-tick" ;;
  "shell input tap 375 1140") touch "$STATE/shop-sale-tick" ;;
  "shell input tap 850 1450")
    [[ -f "$STATE/shop-filter-dialog" ]] || exit 1
    if [[ -f "$STATE/shop-brand-tick" ]]; then touch "$STATE/shop-brand-live"
    elif [[ -f "$STATE/shop-collections-one" && -f "$STATE/shop-collections-two" ]]; then touch "$STATE/shop-collections-live"
    elif [[ -f "$STATE/shop-sale-tick" ]]; then touch "$STATE/shop-sale-live"
    elif [[ -f "$STATE/shop-stock-tick" ]]; then touch "$STATE/shop-stock-live"
    else exit 1; fi
    rm -f "$STATE/shop-filter-dialog" "$STATE/shop-stock-tick" "$STATE/shop-sale-tick" ;;
  "shell input tap 275 1450")
    [[ -f "$STATE/shop-filter-dialog" ]] || exit 1
    rm -f "$STATE/shop-filter-dialog" "$STATE/shop-stock-live" "$STATE/shop-sale-live" "$STATE/shop-brand-live" "$STATE/shop-collections-live" "$STATE/shop-first-collection-live" ;;
  "shell input tap 900 780")
    [[ "$(cat "$STATE/activity")" == NativeStoreActivity ]] || exit 1
    touch "$STATE/shop-sort-popup" ;;
  "shell input tap 900 850")
    [[ -f "$STATE/shop-sort-popup" ]] || exit 1
    rm -f "$STATE/shop-sort-popup"
    rm -f "$STATE/shop-newest" "$STATE/shop-price" "$STATE/shop-discount" ;;
  "shell input tap 900 910")
    [[ -f "$STATE/shop-sort-popup" ]] || exit 1
    rm -f "$STATE/shop-sort-popup"
    if [[ "$SCENARIO" != ignored-newest ]]; then touch "$STATE/shop-newest"; fi ;;
  "shell input tap 900 960"|"shell input tap 900 1010")
    [[ -f "$STATE/shop-sort-popup" ]] || exit 1
    rm -f "$STATE/shop-sort-popup" "$STATE/shop-newest"
    if [[ "$*" == "shell input tap 900 960" ]]; then echo low > "$STATE/shop-price"
    else echo high > "$STATE/shop-price"; fi ;;
  "shell input tap 900 1060")
    [[ -f "$STATE/shop-sort-popup" ]] || exit 1
    rm -f "$STATE/shop-sort-popup" "$STATE/shop-price"
    touch "$STATE/shop-discount" ;;
  "shell input tap 1000 1800")
    cp "$STATE/activity" "$STATE/support-caller"
    cp "$STATE/label" "$STATE/support-label"
    if [[ "$SCENARIO" == floating-opens-browser ]]; then echo BrowserActivity > "$STATE/activity"; else echo AndroidSupportChatActivity > "$STATE/activity"; fi
    echo 'How can we help?' > "$STATE/label" ;;
  "shell input keyevent KEYCODE_BACK")
    if [[ -f "$STATE/from-campaign" && "$(cat "$STATE/activity")" == NativeStoreActivity ]]; then
      rm -f "$STATE/from-campaign"
      echo ComposeStoreHomeActivity > "$STATE/activity"
      echo "Shop by Category" > "$STATE/label"
      exit 0
    fi
    [[ "$(cat "$STATE/activity")" == AndroidSupportChatActivity && -f "$STATE/support-caller" ]] || exit 1
    mv "$STATE/support-caller" "$STATE/activity"
    mv "$STATE/support-label" "$STATE/label" ;;
  "shell input tap 140 450")
    [[ -f "$STATE/drawer" ]] || exit 1
    rm -f "$STATE/drawer"
    if [[ "$SCENARIO" == chat-opens-browser ]]; then echo BrowserActivity > "$STATE/activity"; else echo AndroidSupportChatActivity > "$STATE/activity"; fi
    echo 'How can we help?' > "$STATE/label" ;;
  "shell input tap 540 1100")
    [[ "$(cat "$STATE/activity")" == AndroidSupportChatActivity ]] || exit 1
    echo AndroidAccountActivity > "$STATE/activity"
    echo 'Sign in to contact support' > "$STATE/label" ;;
  "shell pm list packages com.google.android.gms") ;;
  "shell input tap 540 1250")
    [[ "$(cat "$STATE/activity")" == AndroidAccountActivity ]] || exit 1
    touch "$STATE/google-attempted" ;;
  "shell input tap 530 1320")
    [[ -f "$STATE/google-attempted" && "$SCENARIO" == diagnostics-copy ]] || exit 1
    touch "$STATE/google-copied" ;;
  "shell input tap 245 560")
    [[ "$(cat "$STATE/activity")" == StoreDirectoryActivity ]] || exit 1
    echo NativeStoreActivity > "$STATE/activity"
    echo 'catalog-product:category-fixture' > "$STATE/label"
    touch "$STATE/header-category-active" ;;
  "shell input tap 95 560")
    [[ -f "$STATE/header-category-active" ]] || exit 1
    rm -f "$STATE/header-category-active"
    echo 'catalog-product:sample-product' > "$STATE/label"
    touch "$STATE/header-category-all" ;;
  "shell input tap 950 1000")
    [[ "$(cat "$STATE/activity")" == AndroidAccountActivity ]] || exit 1
    if [[ "$SCENARIO" == diagnostics-copy && -f "$STATE/from-home" ]]; then [[ -f "$STATE/google-copied" ]] || exit 1; fi
    rm -f "$STATE/google-attempted"
    if [[ -f "$STATE/from-home" ]]; then
      rm -f "$STATE/from-home"
      echo ComposeStoreHomeActivity > "$STATE/activity"
      echo 'Shop by Category' > "$STATE/label"
    else
      if [[ "$SCENARIO" == broken-sign-in-close ]]; then echo BrowserActivity > "$STATE/activity"; else echo AndroidSupportChatActivity > "$STATE/activity"; fi
      echo 'How can we help?' > "$STATE/label"
    fi ;;
  "shell input tap 317 1245")
    if [[ "$SCENARIO" != suggestion-toggle-ignored ]]; then touch "$STATE/honor-dense"; fi ;;
  "shell input tap 432 1245") rm -f "$STATE/honor-dense" ;;
  "shell input tap 275 1500")
    [[ "$(cat "$STATE/activity")" == AndroidProductActivity && -f "$STATE/honor-scroll" ]] || exit 1
    if [[ "$SCENARIO" == suggestion-opens-browser ]]; then
      echo BrowserActivity > "$STATE/activity"
    else
      touch "$STATE/honor-suggestion-opened"
    fi ;;
  "shell input tap 540 1400")
    [[ "$(cat "$STATE/activity")" == AndroidWishlistActivity ]] || exit 1
    if [[ "$SCENARIO" == wishlist-opens-browser ]]; then echo BrowserActivity > "$STATE/activity"
    else echo NativeStoreActivity > "$STATE/activity"; fi
    echo 'catalog-product:sample-product' > "$STATE/label" ;;
  "shell input tap 540 1250") echo 'Unexpected external Google sign-in' >&2; exit 1 ;;

  "shell input swipe "*)
    if [[ "$(cat "$STATE/activity")" == AndroidProductActivity ]]; then
      touch "$STATE/product-scrolled"
      if [[ -f "$STATE/honor-scroll" ]]; then
        echo "$(( $(cat "$STATE/honor-scroll") + 1 ))" > "$STATE/honor-scroll"
      fi
      echo "Add to cart" > "$STATE/label"
    elif [[ "$SCENARIO" != no-brand ]]; then
      echo "home-brand-product:apple:sample-product" > "$STATE/label"
    fi
    ;;
  "shell dumpsys activity activities")
    if [[ -f "$STATE/brands-launched" ]]; then
      if [[ "$SCENARIO" == adb-brands-offline ]] ||
          [[ "$SCENARIO" == adb-brands-reconnect && ! -f "$STATE/adb-disconnect-seen" ]]; then
        touch "$STATE/adb-disconnect-seen"
        echo 'adb: device offline' >&2
        exit 255
      fi
    fi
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
    if [[ "$SCENARIO" == below-fold && "$label" == "Add to cart" && ! -f "$STATE/product-scrolled" ]]; then label="Product title"; fi
    if [[ "$SCENARIO" == no-products && "$label" == catalog-product:* ]]; then label='Loading products'; fi
    if [[ "$SCENARIO" == wrong-checkout && "$label" == "There is nothing to check out" ]]; then label='Your bag is empty'; fi
    shared=""
    if [[ "$label" == "Shop by Category" && "$SCENARIO" != no-campaign-action && "$SCENARIO" != foreign ]]; then
      shared+='<node package="store.spacecallapp.app.debug" content-desc="Shop products" clickable="true" bounds="[30,330][1030,870]"/>'
    fi
    if [[ "$label" == catalog-product:* && "$SCENARIO" != legacy-shop ]]; then
      shared='<node text="Choose delivery location"/>'
      if [[ "$SCENARIO" != missing-quick-categories ]]; then shared+='<node text="All" class="android.widget.Button"/>'; fi
    fi
    if [[ "$label" == "Add to cart" && ( "$SCENARIO" == gallery-counter || "$SCENARIO" == missing-counter ) ]]; then
      shared='<node content-desc="Product image 2"/>'
      if [[ "$SCENARIO" == gallery-counter ]]; then shared+='<node text="1 / 2"/>'; fi
    fi
    if [[ "$label" == "Add to cart" && "$SCENARIO" == default-title ]]; then
      shared='<node text="Default Title"/>'
    fi
    if [[ "$(cat "$STATE/activity")" == AndroidProductActivity && -f "$STATE/honor-scroll" ]]; then
      step=$(cat "$STATE/honor-scroll")
      if [[ -f "$STATE/honor-suggestion-opened" ]]; then
        shared+='<node package="store.spacecallapp.app.debug" content-desc="product-detail:honor-play20c"/>'
      elif [[ "$SCENARIO" != missing-suggestions && "$step" -ge 1 ]]; then
        if [[ "$step" == 1 ]]; then
          three=false; two=true
          if [[ -f "$STATE/honor-dense" ]]; then three=true; two=false; fi
          shared+='<node package="store.spacecallapp.app.debug" text="View all" clickable="true" bounds="[35,1190][250,1300]"/>'
          shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"3-column view\" checkable=\"true\" checked=\"$three\" clickable=\"$two\" bounds=\"[260,1190][375,1300]\"/>"
          shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"2-column view\" checkable=\"true\" checked=\"$two\" clickable=\"$three\" bounds=\"[375,1190][490,1300]\"/>"
          if [[ "$SCENARIO" == suggestion-obscured ]]; then
            shared=$(printf "%s" "$shared" | sed "s/\\[260,1190\\]\\[375,1300\\]/[945,1750][1035,1810]/")
          fi
          suggestion=cmf-watch-3-pro
          if [[ "$SCENARIO" == self-suggestion ]]; then suggestion=honor-watch-4; fi
          shared+="<node package=\"store.spacecallapp.app.debug\" text=\"You may also like\"/><node package=\"store.spacecallapp.app.debug\" content-desc=\"suggested-product:$suggestion\" clickable=\"true\" bounds=\"[35,1300][515,1700]\"/>"
        else
          shared+='<node package="store.spacecallapp.app.debug" text="More from HONOR"/><node package="store.spacecallapp.app.debug" content-desc="suggested-product:honor-play20c" clickable="true" bounds="[35,1300][515,1700]"/>'
        fi
      fi
    fi
    if [[ "$SCENARIO" != foreign ]]; then
    case "$(cat "$STATE/activity")" in
      ComposeStoreHomeActivity)
        if [[ -f "$STATE/drawer" ]]; then
          if [[ "$SCENARIO" != missing-preferences ]]; then
            shared+='<node text="Preferences"/>'
          fi
          shared+='<node text="Profile"/><node package="store.spacecallapp.app.debug" text="Customer support chat" clickable="true" bounds="[20,420][260,480]"/>'
        else
          shared+='<node package="store.spacecallapp.app.debug" content-desc="Open menu" clickable="true" bounds="[20,20][70,70]"/><node package="store.spacecallapp.app.debug" content-desc="Account" clickable="true" bounds="[990,20][1040,70]"/>'
        fi ;;
      AndroidSupportChatActivity)
        shared+='<node package="store.spacecallapp.app.debug" text="Sign in" clickable="true" bounds="[450,1075][630,1125]"/>' ;;
      AndroidAccountActivity)
        shared+='<node package="store.spacecallapp.app.debug" content-desc="Close sign-in" clickable="true" bounds="[910,970][990,1030]"/>'
        enabled=true
        if [[ "$SCENARIO" == google-disabled ]]; then enabled=false; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" enabled=\"$enabled\" clickable=\"true\" bounds=\"[450,1225][630,1275]\"><node package=\"store.spacecallapp.app.debug\" text=\"Continue with Google\" enabled=\"true\" clickable=\"false\" bounds=\"[450,1225][630,1275]\"/></node>"
        shared+='<node package="store.spacecallapp.app.debug" text="Sign in with Google in browser" enabled="true" clickable="true" bounds="[350,1280][730,1320]"/>'
        if [[ -f "$STATE/google-attempted" && "$SCENARIO" == diagnostics-copy ]]; then
          shared+='<node package="store.spacecallapp.app.debug" text="Google is unavailable. (SC-G02)"/><node package="store.spacecallapp.app.debug" text="Copy sign-in diagnostics" clickable="true" bounds="[450,1290][610,1350]"/>'
        fi
        if [[ "$SCENARIO" == google-client-missing ]]; then
          shared+='<node package="store.spacecallapp.app.debug" text="Google sign-in is not enabled in this build. (SC-G01)"/>'
        fi ;;
    esac
    fi
    if [[ "$app" == store.spacecallapp.app.debug && "$(cat "$STATE/activity")" == NativeStoreActivity ]]; then
      filter=Filters
      if [[ -f "$STATE/shop-brand-live" ]]; then
        filter='Filters (1)'
        brand=Apple
        if [[ "$SCENARIO" == brand-filter-leak ]]; then brand=Samsung; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"$brand, In stock, catalog-product:brand-fixture\"/>"
      fi
      if [[ -f "$STATE/shop-collections-live" ]]; then
        filter='Filters (2)'
        second=acefast-only
        if [[ "$SCENARIO" == collections-leak ]]; then second=not-a-member; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"catalog-product:samsung-only\"/><node package=\"store.spacecallapp.app.debug\" content-desc=\"catalog-product:$second\"/>"
      fi
      if [[ -f "$STATE/shop-collections-live" ]]; then
        shared+='<node package="store.spacecallapp.app.debug" content-desc="Remove filter: ACEFAST" clickable="true" bounds="[300,820][450,870]"/>'
      fi
      if [[ -f "$STATE/shop-first-collection-live" ]]; then
        filter='Filters (1)'
        remaining=samsung-only
        if [[ "$SCENARIO" == collections-chip-leak ]]; then remaining=acefast-only; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"catalog-product:$remaining\"/>"
        shared+='<node package="store.spacecallapp.app.debug" content-desc="Remove filter: Samsung" clickable="true" bounds="[50,820][240,870]"/>'
      fi
      if [[ -f "$STATE/shop-stock-live" ]]; then
        filter='Filters (1)'
        status='In stock'
        if [[ "$SCENARIO" == stock-filter-leak ]]; then status='Out of stock'; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"Test, $status, catalog-product:stock-test\"/>"
      fi
      if [[ -f "$STATE/shop-sale-live" ]]; then
        filter='Filters (1)'
        one=20; two=40
        if [[ "$SCENARIO" == misordered-discounts ]]; then one=40; two=20; fi
        second="Was \$50.00,"
        if [[ "$SCENARIO" == sale-filter-leak ]]; then second=''; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"Example, \$$one.00, In stock, Was \$50.00, catalog-product:sale-one\"/><node package=\"store.spacecallapp.app.debug\" content-desc=\"Example, \$$two.00, In stock, $second catalog-product:sale-two\"/>"
      fi
      if [[ -f "$STATE/shop-filter-dialog" ]]; then
        shared+='<node package="store.spacecallapp.app.debug" content-desc="Close filters" clickable="true" bounds="[880,95][930,155]"/><node package="store.spacecallapp.app.debug" text="All categories"/>'
        shared+='<node package="store.spacecallapp.app.debug" text="Brands" clickable="true" bounds="[300,985][450,1035]"/>'
        if [[ -f "$STATE/shop-brand-expanded" ]]; then
          apple=false
          if [[ -f "$STATE/shop-brand-tick" ]]; then apple=true; fi
          shared+="<node package=\"store.spacecallapp.app.debug\" text=\"Apple (13)\" checkable=\"true\" checked=\"$apple\" clickable=\"true\" bounds=\"[300,1180][450,1260]\"/>"
        fi
        shared+='<node package="store.spacecallapp.app.debug" text="Collections" clickable="true" bounds="[300,1280][450,1320]"/>'
        if [[ -f "$STATE/shop-collections-expanded" ]]; then
          one=false; two=false
          if [[ -f "$STATE/shop-collections-one" ]]; then one=true; fi
          if [[ -f "$STATE/shop-collections-two" ]]; then two=true; fi
          shared+="<node package=\"store.spacecallapp.app.debug\" text=\"Samsung\" checkable=\"true\" checked=\"$one\" clickable=\"true\" bounds=\"[300,1320][450,1360]\"/><node package=\"store.spacecallapp.app.debug\" text=\"ACEFAST\" checkable=\"true\" checked=\"$two\" clickable=\"true\" bounds=\"[300,1370][450,1410]\"/>"
        fi
        sale=false
        if [[ -f "$STATE/shop-sale-tick" || -f "$STATE/shop-sale-live" ]]; then sale=true; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" text=\"On sale\" checked=\"$sale\" clickable=\"true\" bounds=\"[300,1100][450,1180]\"/>"
        checked=false
        if [[ -f "$STATE/shop-stock-tick" || -f "$STATE/shop-stock-live" ]]; then checked=true; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" text=\"In stock only\" checked=\"$checked\" clickable=\"true\" bounds=\"[300,1010][450,1090]\"/>"
        shared+='<node package="store.spacecallapp.app.debug" text="Apply filters" clickable="true" bounds="[800,1410][900,1490]"/><node package="store.spacecallapp.app.debug" text="Clear all" clickable="true" bounds="[220,1410][330,1490]"/>'
      else
        shared+="<node package=\"store.spacecallapp.app.debug\" text=\"$filter\" clickable=\"true\" bounds=\"[190,755][270,805]\"/>"
      fi
      if [[ ! -f "$STATE/shop-filter-dialog" && ! -f "$STATE/shop-sort-popup" ]]; then
        two=true; three=false; cols=2
        if [[ -f "$STATE/shop-three-columns" ]]; then two=false; three=true; cols=3; fi
        shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"3-column view\" selected=\"$three\" clickable=\"true\" bounds=\"[680,755][760,805]\"/><node package=\"store.spacecallapp.app.debug\" content-desc=\"2-column view\" selected=\"$two\" clickable=\"true\" bounds=\"[960,755][1040,805]\"/>"
        if [[ "$SCENARIO" != no-products && ! -f "$STATE/shop-price" && ! -f "$STATE/shop-stock-live" && ! -f "$STATE/shop-sale-live" && ! -f "$STATE/shop-discount" && ! -f "$STATE/shop-brand-live" && ! -f "$STATE/shop-collections-live" && ! -f "$STATE/shop-first-collection-live" ]]; then
          if [[ "$SCENARIO" == wrong-grid-geometry && "$cols" == 3 ]]; then cols=2; fi
          for ((i=0;i<cols;i++)); do
            x=$((30+i*1000/cols)); end=$((x+1000/cols-12))
            shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"Test, In stock, catalog-product:fixture-$i\" bounds=\"[$x,905][$end,1290]\"/>"
          done
        fi
      fi
      if [[ -f "$STATE/shop-sort-popup" ]]; then
        shared+='<node package="store.spacecallapp.app.debug" text="Featured" clickable="true" bounds="[860,825][940,875]"/><node package="store.spacecallapp.app.debug" text="Newest" clickable="true" bounds="[860,890][940,930]"/><node package="store.spacecallapp.app.debug" text="Price: low to high" clickable="true" bounds="[860,940][940,980]"/><node package="store.spacecallapp.app.debug" text="Price: high to low" clickable="true" bounds="[860,990][940,1030]"/><node package="store.spacecallapp.app.debug" text="Biggest discount" clickable="true" bounds="[860,1040][940,1080]"/>'
      else
        selected=Featured
        if [[ -f "$STATE/shop-discount" ]]; then selected="Biggest discount"; fi
        if [[ -f "$STATE/shop-newest" ]]; then selected=Newest; fi
        if [[ -f "$STATE/shop-price" ]]; then
          if [[ "$(cat "$STATE/shop-price")" == low ]]; then selected="Price: low to high"; one=4; two=20
          else selected="Price: high to low"; one=20; two=4; fi
          if [[ "$SCENARIO" == misordered-prices ]]; then swap=$one; one=$two; two=$swap; fi
          shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"Example, \$$one.00, In stock, catalog-product:one\"/><node package=\"store.spacecallapp.app.debug\" content-desc=\"Example, \$$two.00, In stock, catalog-product:two\"/>"
        fi
        shared+="<node package=\"store.spacecallapp.app.debug\" content-desc=\"Sort: $selected\" clickable=\"true\" bounds=\"[860,755][940,805]\"/>"
      fi
    fi
    case "$(cat "$STATE/activity")" in
      ComposeStoreHomeActivity|NativeStoreActivity|AndroidProductActivity)
        if [[ "$SCENARIO" != foreign && "$SCENARIO" != missing-floating && ! -f "$STATE/drawer" ]]; then
          shared+='<node package="store.spacecallapp.app.debug" content-desc="Customer support chat" clickable="true" bounds="[950,1750][1050,1850]"/>'
        fi ;;
      AndroidWishlistActivity)
        shared+='<node package="store.spacecallapp.app.debug" text="Browse products" clickable="true" bounds="[450,1370][630,1430]"/><node package="store.spacecallapp.app.debug" content-desc="Customer support chat" clickable="true" bounds="[950,1750][1050,1850]"/>' ;;
      AndroidCartActivity)
        if [[ "$SCENARIO" == floating-checkout ]]; then
          shared+='<node package="store.spacecallapp.app.debug" content-desc="Customer support chat"/>'
        fi ;;
    esac
    if [[ "$SCENARIO" == category-header-* ]]; then
      if [[ "$(cat "$STATE/activity")" == StoreDirectoryActivity ]]; then
        shared+='<node package="store.spacecallapp.app.debug" content-desc="Open category: Smartphone" clickable="true" bounds="[180,535][310,585]"/>'
      elif [[ -f "$STATE/header-category-active" ]]; then
        selected=true
        if [[ "$SCENARIO" == category-header-unselected ]]; then selected=false; fi
        owner=store.spacecallapp.app.debug
        spoof=false
        if [[ "$SCENARIO" == category-header-unselected ]]; then spoof=true; fi
        if [[ "$SCENARIO" == category-header-foreign-parent ]]; then owner=com.example.other; fi
        # Compose exposes the label as a virtual child and checked on its actionable parent.
        shared+="<node package=\"$owner\" clickable=\"true\" enabled=\"true\" checkable=\"true\" checked=\"$selected\" selected=\"false\"><node package=\"store.spacecallapp.app.debug\" content-desc=\"Open category: Smartphone\" selected=\"$spoof\" clickable=\"false\" bounds=\"[180,535][310,585]\"/></node><node package=\"store.spacecallapp.app.debug\" content-desc=\"Browse all products\" clickable=\"true\" bounds=\"[40,535][150,585]\"/>"
      elif [[ -f "$STATE/header-category-all" ]]; then
        shared+='<node package="store.spacecallapp.app.debug" text="Shop all products"/>'
      fi
    fi
    printf '<?xml version="1.0"?><hierarchy><node package="%s" text="%s" scrollable="true" bounds="[0,224][1080,1730]"/>%s</hierarchy>\n' "$app" "$label" "$shared" > "$3"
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
  const collections = scenario.startsWith("collections-");
  if (collections) {
    const python = spawnSync("which", ["python3"], {encoding:"utf8"}).stdout.trim();
    writeFileSync(join(dir, "python3"), `#!/bin/sh
if [ "$1" = android/parity/collection-evidence.py ] && [ "$2" = snapshot ]; then
  printf '%s\n' '[{"title":"Samsung","handles":["samsung-only"]},{"title":"ACEFAST","handles":["acefast-only"]}]' > "$3"
  exit 0
fi
exec '${python}' "$@"
`);
    chmodSync(join(dir, "python3"), 0o755);
  }
  const out = join(dir,"out");
  return {out, ...spawnSync("bash",["android/parity/smoke.sh","dummy.apk",out],{
    env:{...process.env,PATH:dir+":"+process.env.PATH,STATE:dir,SCENARIO:scenario,SPACE_CALL_QA_COLLECTIONS:collections?"1":"0",SPACE_CALL_QA_GOOGLE_DIAGNOSTICS:scenario.startsWith("diagnostics-")?"1":"0",SPACE_CALL_QA_HEADER_CATEGORY_NAV:scenario.startsWith("category-header-")?"1":"0"},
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

test("the emulator waits for its own DNS before launching Storefront; ICMP is not required", (t) => {
  const result = run(t,"slow-dns");
  assert.equal(result.status,0,result.stderr);
  const probe = readFileSync(join(result.out,"catalog-dns.log"),"utf8");
  assert.match(probe, /unknown host[\s\S]*Attempt 3[\s\S]*PING/);
  assert.ok(existsSync(join(result.out,"product.png")));
});

test("a persistent device DNS outage is a failed check, not a UI or catalog pass", (t) => {
  const result = run(t,"no-dns");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Emulator could not resolve the catalog host/);
  assert.match(readFileSync(join(result.out,"catalog-dns.log"),"utf8"),/unknown host/);
  assert.equal(existsSync(join(result.out,"home-activity.txt")),false);
});

test("product smoke scrolls to the purchase action and preserves the top screenshot", (t) => {
  const result = run(t,"below-fold");
  assert.equal(result.status,0,result.stderr);
  assert.ok(existsSync(join(result.out,"product-top.png")));
  assert.match(readFileSync(join(result.out,"product-ui.xml"),"utf8"),/Add to cart/);
});

test("Honor suggestions require real card evidence and native navigation", (t) => {
  const ok = run(t, "suggestion-native");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(readFileSync(join(ok.out, "honor-watch-opened-suggestion-ui.xml"), "utf8"), /product-detail:honor-play20c/);
  for (const [scenario, error] of [
    ["missing-suggestions", /Native UI not ready: \/product\/honor-watch-4/],
    ["self-suggestion", /included the open product/],
    ["suggestion-obscured", /overlaps a recommendation control/],
    ["suggestion-toggle-ignored", /Recommendation control is not available/],
    ["suggestion-opens-browser", /did not open native AndroidProductActivity/],
  ]) {
    const result = run(t, scenario);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
  }
});

test("a second real gallery thumbnail requires an on-screen image counter", (t) => {
  const passing = run(t, "gallery-counter");
  assert.equal(passing.status, 0, passing.stderr);
  assert.match(readFileSync(join(passing.out,"product-top-ui.xml"),"utf8"), /1 \/ 2/);
  const failure = run(t, "missing-counter");
  assert.notEqual(failure.status, 0);
  assert.match(failure.stderr, /Gallery counter is missing/);
});

test("a populated native Shop still fails without its actual quick-category strip", (t) => {
  const result = run(t, "missing-quick-categories");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Native UI not ready: \/shop-quick-categories/);
  assert.ok(existsSync(join(result.out,"shop.png")));
});

test("guest chat opens a native sign-in sheet and closing returns to guest chat", (t) => {
  const result = run(t,"recover");
  assert.equal(result.status,0,result.stderr);
  assert.match(readFileSync(join(result.out,"chat-guest-activity.txt"),"utf8"),/AndroidSupportChatActivity/);
  assert.match(readFileSync(join(result.out,"chat-account-guest-activity.txt"),"utf8"),/AndroidAccountActivity/);
  assert.match(readFileSync(join(result.out,"chat-account-guest-ui.xml"),"utf8"),/Sign in to contact support/);
  assert.match(readFileSync(join(result.out,"chat-after-cancel-activity.txt"),"utf8"),/AndroidSupportChatActivity/);
});

test("guest chat navigation rejects a browser fallback", (t) => {
  const result = run(t,"chat-opens-browser");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Guest navigation did not open native AndroidSupportChatActivity/);
  assert.equal(existsSync(join(result.out,"chat-account-guest-activity.txt")),false);
});


test("drawer guest chat refuses to pass when preferences start below the fold", (t) => {
  const result = run(t, "missing-preferences");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Drawer preferences are not visible before scrolling/);
});


test("closing the native sign-in sheet cannot substitute a browser for guest chat", (t) => {
  const result = run(t, "broken-sign-in-close");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Guest navigation did not open native AndroidSupportChatActivity/);
  assert.ok(existsSync(join(result.out, "chat-account-guest-ui.xml")));
  assert.equal(existsSync(join(result.out, "chat-after-cancel-ui.xml")), false);
});

test("the support shortcut must enter native support and return to its originating screen", (t) => {
  const result = run(t, "recover");
  assert.equal(result.status, 0, result.stderr);
  for (const [surface, activity] of Object.entries({home:"ComposeStoreHomeActivity",shop:"NativeStoreActivity",product:"AndroidProductActivity"})) {
    assert.match(readFileSync(join(result.out, surface+"-support-guest-activity.txt"),"utf8"),/AndroidSupportChatActivity/);
    assert.match(readFileSync(join(result.out, surface+"-after-support-activity.txt"),"utf8"),new RegExp(activity));
  }
});

test("the smoke fails for a missing support shortcut, browser fallback, or checkout overlap", (t) => {
  for (const [scenario, message] of [
    ["missing-floating", /Could not locate native label/],
    ["floating-opens-browser", /Guest navigation did not open native AndroidSupportChatActivity/],
    ["floating-checkout", /Floating support must not cover the cart or checkout/],
  ]) {
    const result = run(t, scenario);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
  }
});

test("the live banner must offer a native route to populated Shop", (t) => {
  for (const [scenario, message] of [
    ["no-campaign-action", /Native UI not ready: \/?/],
    ["campaign-opens-browser", /Guest navigation did not open native NativeStoreActivity/],
  ]) {
    const result = run(t, scenario);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
  }
});

test("campaign is tapped from the initial Home and Back returns there before other journeys", (t) => {
  const result = run(t, "recover");
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(join(result.out, "home-campaign-ui.xml"), "utf8"), /Shop products/);
  assert.match(readFileSync(join(result.out, "shop-from-campaign-activity.txt"), "utf8"), /NativeStoreActivity/);
  assert.match(readFileSync(join(result.out, "home-after-campaign-activity.txt"), "utf8"), /ComposeStoreHomeActivity/);
});

test("shop's native sort can select Newest and restore Featured", (t) => {
  const result = run(t, "recover");
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(join(result.out, "shop-newest-ui.xml"),"utf8"), /Sort: Newest/);
  assert.match(readFileSync(join(result.out, "shop-featured-ui.xml"),"utf8"), /Sort: Featured/);
  const ignored = run(t, "ignored-newest");
  assert.notEqual(ignored.status, 0);
  assert.match(ignored.stderr, /Native shop did not select Newest/);
});

test("the visible real-price evidence must be ordered in both directions", (t) => {
  const result = run(t, "recover");
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(join(result.out, "shop-price-low-ui.xml"),"utf8"), /Sort: Price: low to high/);
  assert.match(readFileSync(join(result.out, "shop-price-high-ui.xml"),"utf8"), /Sort: Price: high to low/);
  const bad = run(t, "misordered-prices");
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /Expected at least two visible USD product prices in asc order/);
});

test("in-stock filtering shows available products only and can be cleared", (t) => {
  const result = run(t, "recover");
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(join(result.out, "shop-in-stock-ui.xml"),"utf8"), /Filters \(1\)/);
  assert.match(readFileSync(join(result.out, "shop-filters-cleared-ui.xml"),"utf8"), /text="Filters"/);
  const leak = run(t, "stock-filter-leak");
  assert.notEqual(leak.status, 0);
  assert.match(leak.stderr, /Stock filter did not show available products only/);
});

test("sale filter requires genuine previous prices and discounts in descending order", (t) => {
  const result = run(t, "recover");
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(join(result.out, "shop-sale-ui.xml"), "utf8"), /Sort: Biggest discount/);
  assert.match(readFileSync(join(result.out, "shop-sale-cleared-ui.xml"), "utf8"), /text="Filters"/);
  const leak = run(t, "sale-filter-leak");
  assert.notEqual(leak.status, 0);
  assert.match(leak.stderr, /sale card does not expose both prices/);
  const reversed = run(t, "misordered-discounts");
  assert.notEqual(reversed.status, 0);
  assert.match(reversed.stderr, /ordered by biggest discount/);
});

test("the Shop layout selector must change actual card columns, not just the selected button", (t) => {
  const pass = run(t, "recover");
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(readFileSync(join(pass.out, "shop-three-columns-ui.xml"), "utf8"), /fixture-2/);
  const wrong = run(t, "wrong-grid-geometry");
  assert.notEqual(wrong.status, 0);
  assert.match(wrong.stderr, /Expected visible 3-column Shop row/);
});

test("Google smoke rejects a disabled CTA or missing Web client without requesting credentials", (t) => {
  const disabled = run(t, "google-disabled");
  assert.notEqual(disabled.status, 0);
  assert.match(disabled.stderr, /Google sign-in is not actionable/);
  const missing = run(t, "google-client-missing");
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /reported SC-G01/);
});

test("route evidence retries a transient ADB read and still fails when the device stays offline", (t) => {
  const recovered = run(t, "adb-brands-reconnect");
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.ok(existsSync(join(recovered.out, "collections.png")));
  const missing = run(t, "adb-brands-offline");
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Could not read Android emulator state after 3 attempts/);
  assert.equal(existsSync(join(missing.out, "collections.png")), false);
});


test("the wishlist browse action loads products natively instead of launching a browser", (t) => {
  const result = run(t,"wishlist-opens-browser");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Guest navigation did not open native NativeStoreActivity/);
});

test("brand filtering checks the visible catalog, not only the drawer selection", (t) => {
  const result = run(t,"brand-filter-leak");
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Brand filter returned a non-Apple product/);
  assert.ok(existsSync(join(result.out,"shop-brand-apple.png")));
});

test("the brand smoke saves evidence of apply and clear", (t) => {
  const result = run(t,"recover");
  assert.equal(result.status,0,result.stderr);
  assert.ok(existsSync(join(result.out,"shop-brand-apple.png")));
  assert.ok(existsSync(join(result.out,"shop-brand-cleared.png")));
});


test("collection smoke checks two applied members and reset, and rejects a leaked result", (t) => {
  const passed = run(t, "collections-pass");
  assert.equal(passed.status, 0, passed.stderr);
  assert.ok(existsSync(join(passed.out, "shop-collections-filtered.png")));
  assert.ok(existsSync(join(passed.out, "shop-collections-first-only.png")));
  assert.ok(existsSync(join(passed.out, "shop-collections-cleared.png")));
  const failed = run(t, "collections-leak");
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /Products outside the selected collections/);
  assert.equal(existsSync(join(failed.out, "shop-collections-cleared.png")), false);
});

test("removing one collection chip must not leave products from the dismissed collection", (t) => {
  const result = run(t, "collections-chip-leak");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Removing the second chip left products outside the remaining collection/);
  assert.ok(existsSync(join(result.out, "shop-collections-first-only.png")));
});

test("the no-provider emulator can open and copy sign-in diagnostics without an account", (t) => {
  const good = run(t, "diagnostics-copy");
  assert.equal(good.status, 0, good.stderr);
  assert.ok(existsSync(join(good.out, "google-diagnostics-copied.png")));
  const absent = run(t, "diagnostics-missing");
  assert.notEqual(absent.status, 0);
  assert.match(absent.stderr, /Native UI not ready: \/google-diagnostics/);
});

test("category header taps open a selected native category and All restores the native catalog", (t) => {
  const confirmed = run(t,"category-header-pass");
  assert.equal(confirmed.status,0,confirmed.stderr);
  assert.ok(existsSync(join(confirmed.out,"category-from-header.png")));
  assert.ok(existsSync(join(confirmed.out,"all-from-category-header.png")));
  const notSelected = run(t,"category-header-unselected");
  assert.notEqual(notSelected.status,0);
  assert.match(notSelected.stderr,/opened category was not selected/);
  const foreign = run(t,"category-header-foreign-parent");
  assert.notEqual(foreign.status,0);
  assert.match(foreign.stderr,/opened category was not selected/);
});
