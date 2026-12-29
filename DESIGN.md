# Space Call Dashboard — DESIGN.md

Status: implementation specification (not a claim that UI changes are deployed)
Scope: existing authenticated dashboard only. Preserve all routes, data, permissions, integrations, and workflows.

## Direction
An original Space Call administration interface informed by Shopify's transactional clarity and Linear's restrained density. Do not reproduce either company's branding. Prioritize speed, legibility, accessibility, and task completion over decorative effects.

## Design tokens
- 4px spacing unit; spacing scale: 4, 8, 12, 16, 20, 24, 32, 40.
- Radius: 6px chips, 8px inputs/buttons, 12px cards, 16px dialogs.
- Light canvas #F7F8FA, surface #FFFFFF, text #171A21, secondary #626A78, border #E4E7EC.
- Dark canvas #101216, surface #191C22, text #F4F5F7, secondary #A7ADB8, border #30343C.
- Space Call accent: retain current brand accent from app theme; never hardcode a competing accent into individual pages.
- Semantic colors reserved for confirmed success, warning, destructive actions, and status; never convey status through color alone.
- Typography: existing project font, 14px body minimum, 12px secondary labels only, 20–24px page headings, 16–18px section headings.
- Focus: visible 2px keyboard focus ring; 44x44px minimum touch target on mobile.

## Dashboard shell
- One consistent responsive sidebar/navigation, page title, breadcrumbs, contextual primary action, and content container.
- Desktop: persistent sidebar with collapsible groups; tablet: compact sidebar; mobile: accessible drawer and sticky page actions where needed.
- Avoid horizontal page overflow at 320, 360, 390, 768, 1024, 1440px. Tables may scroll inside their own containers with visible affordances.
- Standardize loading skeletons, no-results states, error messages, retry, permission-denied and save feedback.
- Animations 120–180ms for subtle transitions; respect prefers-reduced-motion; no content-blocking entrance animations.

## Existing section coverage
1. Overview: consistent metric cards, clear time windows, responsive chart/list layout, readable status indicators.
2. Products: compact searchable/filterable table, legible image/title/variant/stock/price, accessible row actions, bulk actions only if already supported.
3. Add/Edit product: desktop two-column form, mobile single-column; sticky save/publish actions; clear draft/published states; explicit required-field errors; variants/colors represented by accessible swatches plus text labels; prevent duplicate submits; preserve image upload/compression and autosync behavior where implemented.
4. Orders: clear order identifier, status, payment/delivery information where already available, customer details and address with graceful missing-data states; safe status changes.
5. Inventory/receiving: quantity, movement and supplier data readable without truncating identifiers; destructive changes require confirmation; never alter accounting calculations.
6. Categories/brands/collections: consistent item editor, image/logo previews, ordering controls only where existing.
7. Media: predictable thumbnails, aspect ratios, upload progress, retry, and selection feedback.
8. Homepage/content: shared section editor patterns for hero, menus, banners, featured blocks and SEO settings.
9. Customers: responsive identity/contact/address display, privacy-aware actions.
10. Settings, staff and security: grouped forms, explicit save status, no secret leakage, no weakening of RLS or authentication.

## Shared components
PageHeader, SectionCard, FormField, StatusLabel, DataTable, EmptyState, ErrorState, Skeleton, ConfirmDialog, StickyFormActions. Reuse existing shadcn/ui primitives rather than creating redundant controls.

## Implementation sequence
A. Inventory actual dashboard routes/components and screenshot each viewport before changes.
B. Introduce theme tokens and shared shell without altering data logic.
C. Migrate existing section layouts incrementally; product form first, then orders, inventory, content, settings.
D. Check accessibility, RTL/LTR, keyboard navigation, screen readers, contrast, long Arabic/English strings.
E. Run existing scripts: typecheck, lint, unit, build, test:ssr, test:dashboard:browser, test:dashboard:professional and relevant commerce acceptance tests in a configured test environment.
F. Compare before/after screenshots and interaction flows. Publish only after successful verification.

## Non-negotiable acceptance criteria
- All existing dashboard routes and buttons still work.
- No regressions to storefront, SSR, SEO, cart, authentication, Supabase RLS, order logic, or stock movements.
- No unapproved feature removal, database migration, DNS change, or production deploy.
- No fake success state: saving, publishing, and loading must reflect real backend responses.
- Each UI implementation PR lists changed routes, before/after evidence, tests run, and any limitations.


## Space Call Command navigation — implemented 2026-10-31
Design inspiration: Linear's restrained focus and Shopify's transactional information density. This is an original Space Call dashboard execution, not a clone.

### Shell and information architecture
- Five intentional groups: Overview, Commerce, Catalog, Storefront & marketing, Administration. No routes or staff permissions removed; existing admin-only user management remains admin-only.
- Desktop sidebar: 272px full / 80px collapsed; 336px maximum mobile drawer; physical divider and lightweight scroll region with keyboard-accessible expandable groups.
- Sidebar has a compact original SC lettermark, contextual active route, and a footer with two existing workflows: create a product and view the store.
- Desktop commandbar: current section label, preserved global command search, activity, theme, language and staff profile/security controls.
- Mobile: five preserved actions (Dashboard, Orders, Products, Add, More), with a clear active marker, comfortable targets and a secured focus-managed drawer.
- Collapsed navigation and expanded group preferences remain persistent. Route preloading and unsaved-change navigation protections remain intact.

### Visual identity and semantics
- Day mode: clean mineral-gray canvas, crisp neutral text and blue focus/selection; Night mode: blue-black matte sidebar, light typography and a reserved cool-blue active highlight.
- One clear active-route indicator, low-noise 1px separators, 10px icon/control corners, 44px minimum sidebar actions, 68px mobile dock.
- Variable-safe spacing and RTL logical properties (`inset-inline-start`, `border-inline-end`); no hardcoded left-only active indicators.
- Short 150–180ms interaction states. Respect `prefers-reduced-motion`, logical navigation order, `aria-current`, accessible drawer focus, and keyboard shortcuts/search.
- Do not add fake metrics, invented notification counts, unauthorized quick actions, or new data operations.

### Validation
- CI on navigation PR: TypeScript, ESLint, security/unit suites, desktop/mobile/Arabic responsive browser suites, commerce acceptance, Cloudflare non-deploying build.
- Production publish depends on successful PR merge and separate Cloudflare build verification. Do not claim visual review or published status without evidence.


## Page width — implemented 2026-12-28
Applies to every dashboard page from 1024px up (rules in `src/dashboard/workspace.css`, guarded by `e2e/dashboard-pages-width-browser.mjs`).

- Pages fill the area beside the navigation with a 1.25rem side gutter. Do not centre a page in a fixed maximum width.
- Section pages (the ones in the navigation) show no breadcrumb, related links or description on desktop; detail pages keep the breadcrumb and "Back to list".
- From 1536px the page name and the `PageHeader` actions sit in the top bar (`#dashboard-page-actions-slot`), so the content starts directly under it. The `h1` stays in the page for assistive technology.
- A `PageHeader` action that submits a form names it with `form="…"`, because the button leaves the form in the top bar.
- Form cards span the card; do not cap the field column and leave the rest of the card empty.
- Below 1024px the earlier mobile and tablet spacing is unchanged.

## Shell and shared rules — implemented 2026-12-28
Applies to every dashboard page; guarded by `e2e/dashboard-record-pages.stack.mjs` (seven widths, both directions, light and dark, on real rows).

- A menu entry comes from the route registry only; every route with a `navigation` label has one place in `NAVIGATION_GROUPS`.
- A record page names its record in the breadcrumb with `useDashboardRecordLabel`, never with "Details".
- The phone bar holds Home, POS, Orders, Products, Messages and More. Fixed save bars and the new-message alert sit above it, not behind it.
- Show messages with `toast` from `src/dashboard/lib/toast.ts`: it puts known messages in the reader's language. Wrap `window.confirm` text in `localizeMessage`.
- Wrap names, record numbers, amounts and signed numbers in `<bdi>`, so an Arabic page shortens a Latin name at its end and keeps the sign beside its number.
- A list drawn once as cards and once as a table must show one of the two at every width.
- The invoice preview is paper: it keeps ink on white in dark mode.

## Collections layout — implemented 2026-12-28
Page styles live in `src/dashboard/styles/collections.css` (`sc-col-*`) on top of the shared `sc-catalog-*` and `sc-list-*`; parts in `src/dashboard/components/collections/`. Guarded by `bun run test:collections`.

- The list says what is unfinished (no products, no Arabic title, no own image) as filters beside the search; a filter without results is hidden. Status filters are the tabs; do not repeat them.
- A collection without its own image shows the first picture of its products, in the dashboard list and on the `/collections` page of the store. It stays under "No own image": staff may still choose a better one.
- The editor has two tabs. "Collection details" waits for Save; "Products" stores each change at once and offers Undo. Never mix the two in one form.
- Details follow one order: content, general information, image, search listing. Visibility and featured stand beside them from 1280px and after the content below that.
- Order changes with up, down, to top, to end and "Move to position…", which work with a keyboard and on lists longer than a page. There is no drag and drop. Every press counts: the row moves at once and the saves follow in order, so a slow connection never drops one.
- A product row is the same in the list and in the picker: picture, name, SKU, price, stock, status. Status is a dot with its word; only empty stock is coloured.
- A success message appears only after the database confirmed. An answer that never arrived is asked for once more, then reported as not confirmed.
- The search preview shows the text the store really sends (`collectionSeo`), also when the SEO fields are empty.

## Messages layout — implemented 2026-12-28
Page styles live in `src/dashboard/styles/messages-customer.css` (`scm-*`). Staff bubbles live in `src/components/support/support-conversation.css` under `[data-support-staff-thread="true"]`, because the quick-reply window on other pages shows them too. The storefront chat uses the same component and must not change with them.

- From 1024px the workspace fills the area beside the navigation and scrolls inside itself; the page does not scroll. No title row above it: the title, count and inbox tools head the conversation list.
- One chat header holds the customer, the reply state and the chat tools. The tools take a second row only when the name and tools do not fit. A healthy connection is a dot; words appear when it needs attention.
- A message and its time share a line when they fit. Message tools sit beside the bubble, never inside it: on hover with a mouse, 44px on touch.
- Messages and the reply box share one centred column of at most 60rem.
- The customer panel is open by itself from 1536px and remembers when staff close it. Contact facts take one line each, then orders, then organization and notes.
- Free space says something useful: the start of a chat shows who the customer is; with no chat open, the pane offers the customer who has waited longest.

## Inventory control layout — implemented 2026-12-27
Styles live in `src/dashboard/styles/inventory.css` (`sc-inv-*`), rows in `src/dashboard/components/inventory/InventoryGroupedList.tsx`.

- Every product is folded to one row: picture, name, brand/category, state, stock. A product with one variant is edited in that row, so its quantity and state appear once; more variants open under the product.
- The state names its reason: the item's own minimum when it has one; the page limit is written once above the list. Only low and out of stock are coloured: do not add badges, borders or hints that repeat on every row. Out of stock adds a side bar and a light tint to the written state.
- The stepper is − quantity +. ±5, stock levels, movements and product editing are in the row's menu; a Save button takes the menu's place while a typed quantity is not saved.
- Controls are 44px below 1024px and on every coarse pointer. The search toolbar sticks under the top bar.
- The stock tabs are the only stock filter; do not repeat them as preset views.

## Product editor layout — implemented 2026-12-27

- Styles live in `src/dashboard/styles/product-form.css` under `.pf-editor`; do not add editor rules to `workspace.css`.
- Two independent columns from 900px, one ordered list below, one field on each row up to 600px.
- Cards use `pf-card` with `SectionHead`; long or optional sections use `OptionalPanel` inside a `pf-group`.
- The save bar is sticky in the flow (`--pf-nav` holds the bottom navigation's height). Never give it a fixed position or
  pad the page to make room for it.
- Nothing may change a field's height on focus or blur: the next click would miss.
- Photos use `ProductGalleryBoard` for new and saved products.

## Overview dashboard layout — implemented 2026-12-11
Styles live in `src/dashboard/overview.css` (`sc-ov-*`), markup in `src/dashboard/pages/DashboardHomePage.tsx`.

- Order of reading: page title → toolbar (range, 7/30/90-day segmented period, refresh, export) → four KPI cards → two-column workspace → Work tools.
- KPI cards: Gross sales (featured) and Orders carry a sparkline drawn from the loaded trend; Customers and Products show current totals only.
- Main column (≥1280px): one trend panel with a Revenue/Orders switch and derived period total, daily average and best day; Recent orders with text + colour status pills and a "View all" link.
- Aside (≥1280px, 19–23rem): Stock alerts, Top selling products (relative revenue meters), Top brands, collapsible Stock and catalog totals.
- Below 1280px the columns dissolve (`display: contents`) into one ordered flow: stock alerts first, then trend, orders, products and brands side by side, totals. Below 768px everything is a single column; order rows wrap status pills onto a second line.
- Status pills never rely on colour alone; customer names are isolated with `<bdi>` for RTL. Main chart animation is disabled so charts render reliably after theme/language changes.
- No invented metrics: every number comes from `get_dashboard_home_snapshot`.
