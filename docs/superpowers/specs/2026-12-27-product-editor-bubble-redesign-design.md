# Product editor: grouped cards, one-column phones, floating save bar

Requested by the owner on 2026-12-27 with six reference pictures. Page: `/dashboard/products/new` and
`/dashboard/products/:id`. Replaces the layout in `2026-12-27-product-editor-split-panel-design.md`; the data decisions
there still hold (picture list for the product type, read-only store payment, no Schedule, Date or Units).

## Why
The two equal cards forced a tall empty description box, four fixed photo tiles that showed 4 of 12 photos, and fields
side by side on phones. Photo actions were hidden behind a link.

## What it does
- **Groups**: Product images, Basic information (with the description), Pricing, Inventory, Payment methods, Publishing
  (saved products), Advanced product information, Organization & visibility. Same header and icon style everywhere.
- **From 900 px**: two independent columns. Photos, basic information and advanced sections lead; price, stock, payment,
  publishing and organization follow in the second. 900 px and not 1024 px because the sidebar is hidden below 1024 px,
  so a 900 px window has more room for the form than a 1024 px one.
- **Below 900 px**: the columns dissolve (`display: contents`) into one ordered list: photos, basic information, price,
  stock, payment, then the folded sections.
- **Up to 600 px**: one field on each row, at least 44 px high.
- **Photos**: one stage, one strip with every photo, one "add" tile. Actions belong to the selected photo. The main photo
  always leads the strip, as in the store. New and saved products share `ProductGalleryBoard`.
- **Save bar**: `position: sticky` in the normal flow, above the bottom navigation and the safe area. It takes its own
  room at the end of the page, so it cannot cover the last section. No observers or measured heights.
- **Field examples** float under the field while it is edited. In the flow they moved the page when a field lost focus,
  and the click that followed missed its target.
- Every message of the editor, its gallery and its variants has an Arabic version.

## Not changed
Saving, autosave, validation, publish checks, API calls and the database. The storefront does not load these files.

## Known, outside this change
On a local stack built from this repository's migrations, deleting a variant is refused by the database: the catalog audit
trigger runs after the delete and still writes the deleted variant's id, which its foreign key rejects. The editor shows
the error and keeps the variant. Turning off "Active variant" works. A fix needs a migration.
