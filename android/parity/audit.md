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
