# Advanced product editor release

The product editor uses the current catalog, media, procurement and inventory tables. Expected costs are stored separately with staff-only policies. Existing receiving costs stay under procurement accounting. Public catalog details contain merchandising data. Order assignments and their device identifiers stay private.

## Release order

1. Run the repository checks and the isolated Supabase commerce workflow. Exercise a new phone, a used phone, a mixed-condition model, a charger, a laptop and a regular item with no serial workflow.
2. Test against an isolated staging database before production. Check staff authorization, anonymous draft isolation, the stock ledger, device verification before fulfillment, customer returns, warranty activation and workshop browser flows.
3. Capture the current Cloudflare version and migration state. Confirm that the preceding production schema has the live-session, product editor and receiving lifecycle migrations.
4. Apply the additive migrations from `supabase/migrations` in filename order before deploying the new Worker. Apply each migration in a transaction. Do not include production order or inventory writes in deployment smoke tests.
5. Verify the Worker build and deployment. Recheck a public product, Used Phones, sitemap, dashboard session enforcement and an authorized staff read of the add-product page.

## Rollback

1. Roll back the Worker to the preceding known-good deployment if the application build fails. Keep the additive database structures. Old catalog and variant RPC signatures remain available.
2. Suspend new serial enrollment during a rollback. Before serving fulfillment through an older dashboard, review open assignments and reconcile their receiving rows and inventory movements. Keep the new dashboard available to authorized staff for already reserved units until they can be fulfilled or cancelled.
3. If a database correction is required after a successful migration, take a backup and ship a corrective forward migration. Preserve expected costs, warranty snapshots, audit entries and unit assignment history. Removing a trigger before reconciling existing assignments would open inventory discrepancies.
4. Restore the previous Worker and repeat read-only smoke tests. Confirm that old products, receiving, orders and dashboard sign-in still load.

## Operating policies

- Staff may save drafts with a title and no price. A new publication needs an image and a positive price for each active variant.
- Each CSV transaction accepts up to 100 rows. Repeated explicit slugs group variants. Imports create private drafts and never assign inventory.
- A serialized product takes quantity through existing receiving. A staff member verifies allocated units before shipping. Verify physical return before cancelling a serialized order already out for delivery. A verified, usable customer return enters the existing inventory ledger. Warranty starts at delivery or a staff-recorded activation date, according to its sale snapshot.
- Expected gross margin uses actual receiving cost when available, before taxes and shipping. The low-margin alert uses a 10% threshold.
