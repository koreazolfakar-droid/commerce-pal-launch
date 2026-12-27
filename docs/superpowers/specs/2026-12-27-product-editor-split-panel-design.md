# Product editor: two cards instead of one long column

Approved by the owner on 2026-12-27. Page: `/dashboard/products/new` and `/dashboard/products/:id`.

## Why
Adding a product means scrolling about 4,300 px on the screen the owner uses (a browser about 980 px wide).
Everything a product needs should be reachable side by side, with no field lost.

## What it does
- Two separate cards that end on the same line, as in the owner's reference picture. Start card: photos (one large,
  one large drop area, two small), options/dimensions/weight, description (EN | AR). End card: name, brand | category,
  price | compare-at, cost | supplier, type | stock status, SKU | barcode, stock, store payment, two equal buttons.
- Everything else (type fields, specifications, variants, condition, warranty, collections, SEO, publishing, settings)
  is folded under the two cards. Nothing was removed.
- Product type is one list instead of a strip of buttons. The free text field in "Product organization" is now called
  "Type label", so two fields do not share one name.
- The split starts at **900 px**, not 1024 px: at 1024 px the owner's own screen would still show one column.
- Below 900 px the panels stack (start, then end). The save buttons end the details card; when that spot is off screen the
  same bar floats at the bottom of the view.
- One quiet line beside the heading replaces the two large cards (publish review, setup guide). "View checklist" opens both in a side drawer.
- Status links show the store's real counts. "Refresh data" reloads lists and counts and never touches typed values.

## Decisions
- Dimensions and weight are saved as specifications (category field when there is one, else a custom row). No migration.
- Simple/Variable and stock status are calculated, so they are shown, not typed.
- Store payment is one read-only line with what checkout really accepts: cash on delivery and Whish Money.
- **Left out**: Schedule, Date, Units and card badges. Nothing in the database or checkout stands behind them.
- Dashboard colour tokens are used instead of fixed hex values, so dark mode keeps working.

## Approaches considered
1. Rearrange the existing page and extract the new parts (chosen): save, autosave and validation stay as they are.
2. A new page written from the brief: would duplicate about 1,900 lines of save logic.
3. CSS only: cannot move the review into a drawer or the folded sections under the cards.
