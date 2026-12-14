# Space Call native Android storefront implementation

**Goal:** Match the storefront's identity, sections and customer features in a native Android app without replacing the existing checkout or changing production.

**Initial slice:** Keep the current package and TWA entry point for existing Android links. Cold launch opens native Home; native Shop, bilingual search and product details read the same public Supabase catalogue. Preserve the genuine browser cart, customer account and checkout as explicit hand-offs. Do not create simulated orders or a separate unsynchronised cart.

- [x] Cover publishing-safe product handles, bilingual search and minimum variant price in JVM tests.
- [x] Wire read-only catalog backed by existing public policies, with paging, bounded requests and error states.
- [x] Reuse the storefront palette and campaign image; build localized Home, catalog, product detail and navigation.
- [x] Fix existing Arabic resource lint errors and preserve canonical links and optional shortcuts.
- [ ] Run source checks, Gradle lint/build, debug signature and emulator smoke before delivery.
- [ ] Follow up with parity for CMS merchandising, product variants and promotions, cart/checkout sync, account, my orders, wishlist, compare and support. Keep these on the existing site until equivalent behavior is tested.
