# Website → Android homepage parity

Reference: the mobile storefront in this repository, not the desktop layout. The draft keeps production untouched; this matrix is not a claim of visual completion.

| Reference component | Native implementation | Still to verify/implement |
| --- | --- | --- |
| `src/styles.css` and `src/routes/__root.tsx` | Generated CSS palette; bundled Cairo and Plus Jakarta Sans for Compose Home | Compare weight rendering on API 24 and modern devices; apply to all screens |
| `MobileTopBar.tsx`, `BottomNav.tsx` | Centered site wordmark, header quick actions, native search entry, mobile-size action indicator | Delivery-address row, account UI, dynamic cart badge, production menus |
| `HomeHero.tsx`, `HeroScene.tsx` | Public CMS artwork/pager and localized copy, crop/focus/overlay and native supported targets | Compare rendered crops and layout on the same devices; free-position, configured button variants, unsupported routes |
| `HomeCategorySection.tsx` | Public active/featured categories, same DB sort/labels/images; native catalogue by category ID | Compare exact tile and category details screenshots; test catalogue and empty state on device |
| `src/routes/index.tsx` | CMS core-section order and dates | Featured-product settings, promotions, all sections, exact brand and product cards, trust services |
| Checkout and account | Previous draft flows only | Implement native session, product variants/cart, checkout, order tracking, support, and validate real flows before replacement |

Screenshot matrix: 390 and 412 CSS px/dp logical viewport; Arabic RTL and English LTR; paired light/dark screenshots; same CMS/fixture date, products, prices and account/cart state. Capture the top viewport and each scroll section. Check horizontal overflow, system insets, fonts, artwork crop, card and action sizes, section ordering, and route that actually opens for every action. Record build SHA and site reference SHA with evidence.
