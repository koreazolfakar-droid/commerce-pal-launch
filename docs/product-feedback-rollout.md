# Product feedback rollout — draft

This branch is not ready for production. The SQL is intentionally stored in `supabase/drafts/product_feedback.sql`, not in the automatic migrations folder. Generate the actual migration using the Supabase CLI, copy the SQL into it, and validate against a disposable database with the current main migrations before promoting.

## Implemented in the draft
- Bilingual storefront review and question tabs below product information.
- Actual delivered/done order ownership required for reviews; questions require an authenticated non-anonymous account.
- One review per product/account; edit returns it to moderation.
- Published-only ratings, histogram, filters and pagination.
- Votes and reports, one per actor/item; private tables and RLS.
- Dashboard moderation reuses the existing reviews route and MFA-aware private.is_dashboard_staff().
- No fake reviews; customer identifiers are not returned by public listing.

## Before release
- Add private image upload, MIME and byte validation, image moderation and deletion, no public access before publication.
- Add deduplicated review invitations after order delivery, and moderation notifications using the existing notification infrastructure.
- Add rating summary next to the product name and SSR Product JSON-LD aggregateRating only for real published ratings, without user-specific data.
- Add private support-chat product context; avoid leaking customer details or generating unwanted messages.
- Add optional customer-consented display name (not email or phone), report reasons UI, and moderation audit history. Do not suppress negative feedback.
- Confirm dashboard route and component permission behavior, disable feature until the DB migration is deployed, and clear personalized query caches on logout.
- Run prettier, typecheck, lint, unit, build, SSR and browser tests. Test in isolated Supabase with anon, customer A/B, non-purchaser, delivered buyer, cancelled buyer, staff with and without MFA and revoked sessions. Exercise unpublished products, invalid stars, duplicate/concurrent requests, edits, direct table access, cross-account access, votes, reports, XSS as plain text, pagination, and absence of PII.
- Confirm SQL privileges, schema access, security advisors and query plans. Only after tests pass, mark ready for review and merge.
