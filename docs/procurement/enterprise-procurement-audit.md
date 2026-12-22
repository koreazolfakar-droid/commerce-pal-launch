# Enterprise procurement and receiving: audit, architecture and roadmap

Audited at commit `6922339` (22 December 2026) from the migrations, RPCs, RLS
policies, dashboard pages and tests, using the Graphify index built at that same
commit, plus read-only counts from the production database.

- Status of phases 1 to 3: both migrations were applied to production on 22
  December 2026 with the owner's approval, before the merge. The screen goes live
  when the pull request is merged.
- Phases 4 to 7: designed below, not built.

## 1. What exists and what is missing

| Area | Today | Missing | Phase |
|---|---|---|---|
| Purchase orders | Draft, approval, issue, partial receipt, close; versioned RPCs | Buy terms (FOC, payment terms) | 4, 5 |
| Receiving | Draft and approval, damaged units, over-receipt with admin and reason, serial/IMEI, private attachments, event log | Rejected and FOC quantities, printable GRN | 4 |
| Scanning | None. The camera was blocked site-wide by `Permissions-Policy` | Scan against the PO, scan log, refused-item queue | **3, built** |
| Barcodes | One text barcode on product and variant, no uniqueness | Supplier barcodes, packages with units, approval | **2, built** |
| Supplier mapping | Supplier SKU, cost, currency, MOQ, lead time, preferred flag | Price history, supplier product name and image | 5 |
| Supplier invoice | An invoice *number* on the receipt, unique per supplier | The invoice itself: lines, tax, discount, freight, credit notes, matching | 5 |
| Payables | None | Terms, due dates, payments, balances, statement | 6 |
| Costing | Weighted average with the PO exchange rate | Freight, discount and tax in cost; FIFO layers; cost history | 6 |
| Corrections | Drafts can be voided | Reversal of an approved receipt, supplier returns | 6 |
| Analytics | Procurement overview | Fill rate, price variance, lead time, ageing | 7 |

Customer sales invoices (`billing`) are a separate ledger and were **not**
treated as supplier payables.

## 2. Accounting findings

| # | Finding | Effect |
|---|---|---|
| A1 | PO freight, discount and tax never reach `average_cost`; only `unit_cost × exchange_rate` does | Cost and profit are wrong whenever they are used |
| A2 | Stock whose average cost is 0 is averaged in as if it were free | Example: 10 units at unknown cost plus 10 at $20 gives $10, not $20 |
| A3 | An approved receipt cannot be reversed | Mistakes need manual stock edits |
| A4 | Any staff member can change a receipt cost and approve it, with no limit | Error and fraud risk |

A2 matters now: in production **322 of 325** stocked variants have an average
cost of 0. The formula must not change before the owner decides how to value
that opening stock.

Other production counts: 176 products, 445 variants, **0 variant barcodes**, 313
variant SKUs, 2 suppliers, 1 supplier mapping, 2 purchase orders, 1 receipt.
So on the first day only SKU labels will scan. The "Link this code" flow lets
staff add barcodes while they receive.

## 3. Database architecture

### 3.1 Added (additive only)

| Migration | Adds |
|---|---|
| `20261222100000_product_barcodes.sql` | `store_product_barcodes`, `save_product_barcode`, `review_product_barcode` |
| `20261222100100_receiving_scan.sql` | `store_receiving_scans`, `receiving_scan`, `_state`, `_undo`, `_reset`, `_create_draft`, `_exceptions`, `_dismiss_exception` |

No existing table, column, function, policy or trigger is changed. Both files can
be run twice, and each has a tested rollback in `supabase/rollbacks/`.

### 3.2 How a scan is decided

`receiving_scan` runs in one transaction that locks the purchase order:

1. The caller is dashboard staff, the order is `ordered` or
   `partially_received`, and it has no open receiving draft.
2. The first source that knows the code wins: this supplier's own barcode, a
   shared barcode, variant barcode, product barcode, variant SKU, supplier SKU,
   product SKU. UPC-A, EAN-13 and GTIN-14 forms of one number are equal.
3. The product is not archived, the variant is active and stock-tracked, and the
   link to this supplier is not switched off.
4. It is on this order. Two matching lines return `ambiguous` and the receiver
   picks; the database checks the pick against the code.
5. Counted units plus this scan stay within the remaining quantity.

Every answer, accepted or refused, is stored. A repeated `request_id` returns the
first answer and is not counted again. Undo marks a scan; nothing is deleted.

Finishing calls the existing `create_store_receiving_internal`. Stock,
ledger, serials and average cost change only in the existing approval step.

### 3.3 Rulings made while building

- **Draft (unpublished) products are accepted.** Shops order before publishing.
- **Having no supplier mapping does not block**, because production has one
  mapping in total. A mapping that is switched off does block.
- **Over-receipt is never accepted by scan.** It stays on the receiving draft,
  with the existing admin approval and reason.
- **A barcode added by staff is inactive until an admin approves it.** Until
  then the item can be counted by hand; the log marks it as manual.
- **A barcode cannot be linked if another product already uses it** as a
  barcode or SKU.

## 4. Security and authorization

| Actor | Scan and count | Link a code | Approve a code | Read the log | Write tables directly |
|---|---|---|---|---|---|
| Anonymous | No | No | No | No | No |
| Customer | No | No | No | No | No |
| Dashboard staff | Yes | Pending only | No | Yes | No |
| Dashboard admin | Yes | Yes | Yes | Yes | No |

- Public RPCs are `security invoker` wrappers. The private functions are
  `security definer` with an empty `search_path` and check the role themselves.
- Tables have RLS, a staff-only select policy, and no write grants.
- `camera=(self)` is sent only for `/dashboard` documents. The storefront keeps
  `camera=()`. Camera frames are decoded on the device and never uploaded.
- Costs on the scan screen are the ones staff can already read on the purchase
  order. Phase 5 must decide who may see supplier balances before adding them.
- Risk already present and still open: A4 above.

Production has extra hardening that is missing from this repository by name
(`enforce_inventory_rpc_mfa`, `procurement_lifecycle_row_locks`,
`guard_variant_editor_stock`). The new code calls the existing functions and
replaces none, so it inherits that hardening. The repository should be reconciled
before phase 4, which does change existing functions.

## 5. Release and rollback

Merging to `main` deploys the dashboard; it does **not** apply migrations. Order:

1. Apply `20261222100000`, then `20261222100100`, to production.
2. Check that both tables exist, RLS is on, and `anon` cannot execute the RPCs.
3. Merge. The current screens work with or without the migrations. The new page
   says scanning is not enabled if they are missing.
4. Scan one real delivery and review its draft before approving it.

Rollback: revert the merge first. Then, only if needed, run the two rollback
files in reverse order. They delete the scan log, so export it first. Receipts
made from scans are ordinary receipts and stay.

## 6. Roadmap

| Phase | Scope | Decisions needed first |
|---|---|---|
| 4. FOC and receiving | FOC agreed and received, rejected quantity with reason, gift items outside the PO (any staff, reason, logged, cost 0), 2% price-variance limit (closes A4), GRN print, minimum and maximum stock | Decided by the owner: spread the paid amount over all units, free ones included. Gifts from outside the PO stay at cost 0 |
| 5. Supplier invoices | Invoice header and lines, files, three-way matching with tolerances, credit notes, price history, sub-cent unit costs; OCR as a suggestion only | Who may see supplier money; OCR provider and budget |
| 6. Costing and payables | Landed cost (A1), opening cost (A2), reversals (A3), cost layers, terms, payments, balances | Opening cost for the 322 variants; weighted average or FIFO |
| 7. Analytics and controls | Fill rate, variance, lead time, ageing, approval limits | None |

Unit costs are `numeric(12,2)` today, so sub-cent prices need the phase 5
migration.

## 7. Known limits of phases 2 and 3

- The camera reads linear barcodes (EAN, UPC, Code 128, Code 39, ITF), not QR.
- If the dashboard is opened from the storefront without a page load, the browser
  keeps the storefront camera rule. The page then offers a reload.
- The Android app needs its own camera permission. A USB or Bluetooth scanner
  works without it.
- A box barcode is accepted only if the whole box fits in the remaining quantity.
