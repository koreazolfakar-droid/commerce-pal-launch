# Space Call Care — release runbook (PR #751: Phases 1 and 2)

Nothing in this document has been carried out. Each step marked **approval**
needs the owner's explicit go-ahead for that step.

## What a merge to `main` does (verified 2026-12-20)

| Effect                                                     | Happens on merge? | Evidence                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend (storefront and dashboard) deployed to production | **Yes**           | Cloudflare Workers Builds builds every `main` commit into the production environment of the `space-call-staging` worker, whose routes in `wrangler.jsonc` are `spacecallapp.store`, `www.` and `app.` (check run on `main` `10669be`: production build with a Version ID).                                                                                                                                  |
| Database migrations applied                                | No                | `20261130160200_support_quick_replies` (on `main` since 2026-12-10) and `20261213190000_support_customer_unread` (since 2026-12-13) are absent from production: their objects do not exist. Every applied migration carries its execution time as its version (for example `product_kind_attributes`: file `20261216090000`, applied as `20261216071218`), so migrations are applied by hand, not from Git. |
| Edge Functions deployed                                    | No                | `create-order` changed on `main` on 2026-12-12 and 2026-12-14; production still runs its 2026-11-16 deployment.                                                                                                                                                                                                                                                                                             |
| Lovable acting on the merge                                | No sign of it     | No commit on `main` comes from a Lovable bot, and the two checks above show nothing applies Git changes to Supabase. Whether the Lovable GitHub App or a Lovable connection to the Supabase organisation is still installed cannot be read from here; the owner can see and remove both in GitHub (Settings → Applications) and in Supabase (organisation → OAuth Apps).                                    |

Merging is therefore a production frontend release (**approval**). The Care
code ships dark: the store build switch `VITE_CARE_PORTAL_ENABLED` defaults to
off, so shoppers see no Care entry and the store makes no Care request (browser
test `e2e/care/care-portal-off.stack.mjs`), and the dashboard shows no Care
entry until the migrations exist.

## Release order (each step: **approval**)

1. Merge PR #751 (frontend goes live, Care hidden).
2. Apply, one at a time, with the Supabase SQL editor or `apply_migration`
   (never `supabase db push`: production history has migrations missing
   locally), checking each before the next:
   1. `20261219200000_care_phase1_foundation.sql`
   2. `20261219200100_care_phase1_repairs.sql`
   3. `20261219200200_care_phase1_access_paths.sql`
3. Run the Supabase security advisors; expect no new findings.
4. Set the secrets `CARE_TURNSTILE_SECRET_KEY` (required for guest requests)
   and, only if needed, `CARE_PUBLIC_ALLOWED_ORIGINS`.
5. Deploy Edge Functions `care-public` and `care-customer` (`verify_jwt`
   false and true, as in `supabase/config.toml`).
6. Add Care staff, then switch flags in `repair_settings` one at a time:
   `care_enabled`, then `public_tracking_enabled`, `customer_portal_enabled`,
   `guest_submissions_enabled`. All default to off.
7. Build the store with `VITE_CARE_PORTAL_ENABLED=true` (and
   `VITE_CARE_TURNSTILE_SITE_KEY`) only when customers should see Care.

Phases 3A and 3B (PRs #754, #755) follow the same pattern with their own
migrations; 3B also needs the staging Storage check and malware scanning
before any attachment is shown to customers.

## Rollback

- Flags: switch the `*_enabled` flags off (instant, no data change), or
  rebuild the store with `VITE_CARE_PORTAL_ENABLED=false`.
- Edge Functions: delete `care-public` and `care-customer` or redeploy the
  previous version.
- Database: `supabase/rollbacks/20261219200000_care_phase1.down.sql` removes
  every Care object and the `care-*` rate-limit buckets. It deletes Care data,
  so take a backup first and run it only with **approval**.
- Frontend: revert the merge commit on `main` (a new commit, no force-push);
  Cloudflare redeploys it.
