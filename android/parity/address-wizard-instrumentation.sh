#!/usr/bin/env bash
set -euo pipefail
app=android/app/build/outputs/apk/debug/app-debug.apk
test_apk=android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb install -r "$app"
adb install -r "$test_apk"
timeout 100s adb shell am instrument -w   store.spacecallapp.app.debug.test/store.spacecallapp.app.AddressWizardInstrumentation   | tee android-address-wizard.txt
grep -F 'address_wizard=PASS:' android-address-wizard.txt
grep -F 'INSTRUMENTATION_CODE: -1' android-address-wizard.txt
