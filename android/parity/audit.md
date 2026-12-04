# Space Call Android parity audit

Baseline branch `feat/android-customer-checkout-preview` at `570a4ac9a9f03e83e0374309b0be0e7c16cf4e34`. This is the head of [PR #618](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/618). The browser reference is the [production mobile store](https://www.spacecallapp.store).

## Priorities

| Priority | Area reviewed | Baseline gap and current state |
| --- | --- | --- |
| P0 | Checkout, delivery and payments | The baseline had a disabled checkout preview. The native form now uses the authenticated `create-order` function, rechecks exact variants and prices, reads the configured delivery fee, and handles stock and pricing changes returned by the server. Cash on delivery and the website's configured manual Whish transfer have real submission paths. The authenticated purchase, invoice, WhatsApp handoff, and transfer confirmation need end-to-end QA. |
| P0 | Account and saved addresses | The website offers Google and SMS verification. Android currently has Google Credential Manager and a short-lived verified session. Reading and selecting live saved addresses is wired. SMS verification, persistent refresh, profile editing, saved-address editing and the map-based address wizard are open. |
| P0 | Orders and status | The baseline bottom tab opened the web. Native list, detail, filtering, status history and refresh now use `customer-orders`. Signed-in order tracking, invoices, reorder and notification-driven updates need more work and QA. |
| P0 | Support | The storefront has authenticated conversations, product context, drafts, attachments, voice, receipts and order additions. Native chat, media, end-to-end encryption and push notifications are open. Existing support links still use the website. |
| P1 | Home and shared chrome | Aligned the mobile wordmark, delivery/search rows, bottom navigation, colors, and benefits rail with the website. CMS home merchandising, exact category and brand artwork, promotional rails, support affordances, footer and transitions require additional work. |
| P1 | Categories, brands and collections | The three directories now load real storefront data and open filtered catalogues. Detail screens still use the existing Android View catalogue and need Compose migration, visual comparison and full filter parity. |
| P1 | Shop, search and filters | The legacy Android View catalogue remains the entry point for listing and search. The website's search overlay, ranking, filters, card density and URL-driven sort need parity work. |
| P1 | Product, variants and cart | Existing real variants, quantity controls and cart pricing checks are in use. Added native purchase navigation and wishlist controls. Gallery, specifications, reviews, recommendations and filled-cart visual details are open. |
| P1 | Wishlist and comparison | Wishlist is native and device-local, following the production store's persistence model. The production `/compare` route redirected to home during review. A customer-facing comparison workflow needs its active production behavior confirmed. |
| P2 | Settings, themes and localization | Shared screens use the site fonts and palette and support Arabic RTL and English. Production settings, security prompts, accessibility, other screen sizes and notification preferences require verification. |

## References reviewed

- Mobile chrome and tokens in `src/styles.css`, `src/dark-black.css`, `src/design-consistency.css`, `src/ui-overhaul.css`, `src/components/MobileTopBar.tsx` and `src/components/BottomNav.tsx`.
- Product and merchandising paths in the home, shop, category, brand, collection, used-phone, product and wishlist routes.
- Commerce and account contracts in `src/lib/orderCheckout.ts`, `src/lib/customerAccount.ts`, `supabase/functions/create-order` and `supabase/functions/customer-orders`.
- Customer authentication and support entry states in the live mobile browser. Production purchases and authenticated support mutations were excluded from browser QA.

The browser inventory includes 26 public routes and six interactive states captured in English/light and Arabic/dark. Browser-only captures establish the reference. Read [the visual runner instructions](README.md) for paired screenshots and the 98% threshold.

## Follow-up on PR #628

The Android comparison starts at `01562498` from `feat/android-product-suggestions`, the head of [PR #628](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/628). The 1.1.42 APK predates the recommendations in this branch.

| Customer surface | Native behavior in the follow-up | Remaining comparison |
| --- | --- | --- |
| Home and drawer | Existing mobile header, campaign, rails and bottom navigation. Added home footer links and a working Deals destination in the drawer. | Compare CMS campaign timing, all card actions, the drawer order and footer spacing against settled mobile captures. |
| Shop, category, brand and collection | Direct taxonomy URLs resolve published catalog IDs and open native filters and cards. Shop links recognize availability and sort. | Verify presentation, remaining query filters and each listing's header and description. |
| Search | A native modal opens from the header and bottom navigation. It offers popular queries and live product and collection previews before opening search results. | Compare ranking, broader search fields, keyboard insets, screen-reader focus and the full results layout. |
| Product | Added swipe and pinch zoom, a specification jump and search, and website-style product actions. The #628 recommendation sections remain wired to native product, category and brand screens. | Compare exact SKU layout, all origin/variant states, published customer feedback and fallback behavior. |
| Wishlist, bag, checkout and orders | Existing native flows remain in this baseline. | Compare empty and filled states, deep-linked order details, address editing and authenticated checkout in staging. |
| Account and chat | Existing native profile, Google entry, history and threaded replies remain in this baseline. | Verify authenticated profile and chat actions, attachments, voice and other web support controls. |
| Help, FAQ, contact, about, shipping, returns, warranty, privacy and terms | Added native screens and shared bilingual guide and FAQ content with the website. Store policy text and WhatsApp settings load from the public CMS. | Compare full layout, formatted policy links and text, and expanded or error states in both locales. |
| Used phones and comparison | The website exposes a used-phone route. Its standalone comparison route redirects home. | Used phones still has browser handoff. The website's product-level comparison availability needs its own acceptance check. |

Visual sign-off requires matching viewport, locale, theme, live data and interaction state on both platforms. This source comparison covers the listed entry points and identifies controls that still require paired runtime validation.

### Paired mobile review and acceptance checklist

Record the website source/revision, Android commit, viewport, locale and theme with each pair. Run English/LTR and Arabic/RTL, light and dark. A passing route test confirms the route, not visual parity or all of its actions.

| Surface | Compare and exercise | Evidence / remaining |
|---|---|---|
| Home and drawer | CMS hero, shelves, brands, category rail, location, bottom tabs and menu actions | Guest routes exist; compare visible labels, ordering, empty states and compact layouts. |
| Search overlay and results | Open/close, keyboard and focus, suggested terms, scrolling, retry, empty state, result cards, full results | This change aligns the scroll area, persistent footer and spacing with web source. Real Honor Watch 4 navigation added to emulator smoke; run both locales and compare screenshots separately. Ranking equivalence has not been established. |
| Shop and directories | Category/brand/collection entry, filter chips, sort, price/stock and grid toggle | Verify links resolve and compose with filters; compare actual product ordering and areas not covered by gestures. |
| Product | Gallery, stock/options, share/ask/wishlist/cart, specs, suggestions, reviews and policies | Honor Watch recommendation navigation verified on the prior draft baseline. Visual comparison and signed-in controls remain separate. |
| Wishlist, cart and checkout | Add/remove/quantity, shipping, eligibility, input/errors, ordering, payment and confirmations | Guest checks are not proof of payment or submission. Use an isolated approved checkout test and never place live test orders. |
| Account and support | Provider return, account fields, address edits, orders, chat write/reply/read/attachments | Require isolated signed-in tests, Arabic and English, including offline and error recovery. Do not count guest shells as signed-in parity. |
| Help and policies | Intro/body, FAQ disclosure, internal destinations and external-link action | Seven bilingual FAQ entries share the website source. Verify every disclosure/navigation visibly and compare exact design separately. |
