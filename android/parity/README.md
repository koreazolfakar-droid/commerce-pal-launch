# Android visual comparison

Install the branch's signed debug APK on a test emulator. Use an empty bag and a signed-out session for the current matrix. The website reference is the live Space Call storefront in a clean Chromium browser context. Guest scenarios only read production data.

Run from the repository root with Playwright, Chromium, ADB, Python 3, and Pillow installed.

```sh
node android/parity/capture.mjs \
  --serial emulator-5554 --width 411 --height 843 --native-insets 63,63 \
  --language en --theme light --output test-results/android-parity/a56-en-light
```

Before running, measure the emulator's status and navigation bars in raw pixels. Derive the web height by cropping those bars and scaling proportionally to the logical viewport width. The command's 63 px values and height are examples. Use a 1080 × 2340 profile at 420 dpi for an approximation of the Galaxy A56 viewport. Repeat at a narrow and a wide viewport and use all four combinations of English and Arabic with light and dark modes. A real A56 run also checks One UI insets, font rendering, and device-specific behavior.

- `--case` selects a scenario and can be repeated. Current cases are `home`, `cart-empty`, `checkout-empty`, `orders-guest`, `wishlist-empty`, `categories`, `brands`, `collections`, `drawer`, `preferences`, `chat-guest`, `home-account-guest`, and `chat-account-guest`.
- `--web-only` captures a browser reference when an emulator is unavailable. It produces no similarity result.
- `--native-artifacts PATH` uses an unpacked English/light Android CI QA directory instead of an emulator for `drawer`, `chat-guest`, `home-account-guest`, and `chat-account-guest`. Use artifacts from one run and its measured insets. The account report includes any configuration-driven differences (for example, a CI APK without its optional Google client ID).
- `--browser` and `--adb` accept explicit executable paths.

The runner uses real app navigation, asserts expected states, and saves the browser screenshot, raw Android capture, Android content crop, heatmap, and side-by-side comparison. It removes only the declared physical Android system bars. A pixel matches when every RGB channel differs by at most 16 on a 0–255 scale. Each case reports the percentage of matching pixels, exact matches, and mean absolute channel difference. A mismatched viewport, missing state, or score below 98% exits nonzero. Independent public-data changes can affect a comparison and should be reported in the evidence.

The native guest chat uses Android screenshot protection, including when a sign-in sheet sits above it. Both chat cases verify the app-owned guest UI and resumed native activity without computing an image score. Use `home-account-guest` for a visual sign-in comparison over an unprotected home screen. No test here signs in.

Authenticated and transactional scenarios require an isolated backend, an account, and approved payment configuration. Use the same product, variant, quantities, address state, and status at both endpoints. Never use a production account or create a production order for screenshot testing.

## Account-free Google browser check

Run `node android/parity/google-browser-preflight.mjs` to check the live return endpoint,
the initial Google redirect, and the cancellation page's link back to the debug app.
It does not follow Google or the app link, sign in, exchange an authorization code, or
print OAuth URLs or state. The regular Node test suite tests the checker offline; the
live command is separate. A successful Android account-and-session round trip still
requires an approved device and test account.
