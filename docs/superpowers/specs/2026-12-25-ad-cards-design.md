# Home page ad card

## Intent

One campaign card on the home page, like the "Shop the Collection!" card in a
delivery app: logo, phrase and arrow, a wide picture, then three products with a
quick add button. The hero stays as it is. The owner approved the look (mockup of
2026-12-25) and that it is built on a branch; publishing needs a new approval.

## What a customer sees

- Between "Today's deals" and "New items". The first two live cards are shown.
- The header and the picture open the chosen brand or collection page. A product
  opens its own page. "+" adds one piece to the cart.
- Phone: header, 2:1 picture, three products under it. From 1024px: the picture
  is beside the three products.
- The badge shows the real saving from `compare_at_price`. No saving, no badge.
- A chosen product that is sold out or unpublished is replaced by an in-stock
  product of the same brand or collection. With nothing to sell, or a picture
  that does not load, the card is not shown. No gap is left.

## What staff control

Dashboard > Section "Ad cards": brand or collection, phrase in Arabic and
English, picture, optional logo (a brand uses its own logo without one), up to
three products, start and end dates, order, on/off. Empty product places are
filled by the same replacement rule. The list shows the status customers meet.

## Data

Table `cms_ad_cards`, built like `cms_section_banners`: visitors read live rows
through RLS with column grants, staff write through three RPCs that check the
role and write to `cms_audit_log`. No delete: a card is switched off or reused.
The media library and the image cleanup know the table, so they never delete a
picture that a card uses.

## Approaches

1. **Own table and page (chosen).** Clear rules, dates and rights per card.
2. A new type in `cms_section_banners`. Rejected: that table allows one row per
   section and has no phrase, logo or product list.
3. A block in the CMS page builder (`cms_sections`). Rejected: its JSON has no
   integrity rules, and the picture would not be protected from the cleanup.

## Not included

Countdown, more than three products, videos, a personalised choice of products.
