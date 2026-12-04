# Mobile category rail alignment (2026-12-04)

Guest, English/light, 411 × 795 Chromium viewport. Live `/categories` selected “All”: x=4, y=173, width=62, height=36 CSS px; 8 px inter-chip gap and 44 px entire row. The rail had 14 px padding, with the browser snapping 10 px forward to its 4 px scroll inset. The same first-pill origin and dimensions were seen on `/category/smartphone`. The retail `/shop` root had no such rail.

A separate Arabic/dark Chromium capture at the same viewport confirmed a mirrored 4 px right inset, y=173 and a 36 px by 71 px first pill (height by width).

Before the Android change: CI run 47274520519, `categories-header.png`, 420 dpi. The selected fill measured 43..204 × 531..624 raw px (inclusive); excluding the 63 px status bar this corresponds to approximately x=16, y=178, width=62, height=36 logical pixels. Accessibility XML showed the existing approximately 44 dp-tall “Browse all products” control.

Match the observed leading inset logically for RTL/LTR and top-align the unchanged 36 dp artwork inside its at-least-44 dp Android action. Keep the loading row and affordance at the same heights, existing brand colors, and native actions. This is a narrow geometry change, not whole-screen equality. Compare the post-change emulator captures and repeat on Android in Arabic/dark before claiming matched rendering.

After the Android change: verified artifact from CI 47298974377, A56-size AOSP emulator, English/light. The selected fill measured x≈4.6, y≈174.1 logical pixels, and the native rail height was 116 raw pixels at 420 dpi (≈44.2 dp). The All and Smartphone actions opened the expected native catalogs and the unscoped Shop did not duplicate the rail. Android Arabic/dark rendering is not verified by this capture.

CI also switches to Arabic and dark through the storefront controls on the guest emulator, captures the Category screen, checks the selected All control is on the right with a full-size app-owned touch target, and follows it to the real native all-products feed. This checks RTL behavior and provides a screenshot; it is not a pixel-comparison score.
