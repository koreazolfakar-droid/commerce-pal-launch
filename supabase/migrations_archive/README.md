# Archived migrations — never apply

These files are superseded on production and must **never be applied** to any
real database (one of them re-creates the old Lovable `claim_admin` function).
Production's migration history (`supabase_migrations.schema_migrations`) records
none of them, and the Supabase CLI does not read this folder.

They are kept only as local test fixtures: `e2e/helpers/prepare-commerce-stack.mjs`
copies each one, under its original file name, into the throw-away local Supabase
stack used by the Dashboard Commerce Acceptance CI, so the local replay keeps the
same order and content as before (SEC-13 / F8, security review 2026-12-26).

| File | What it was |
|---|---|
| 20260914025402_638b1b0b-… | Lovable CMS/roles baseline incl. `claim_admin` (local stack baseline only) |
| 20260914025419_a48f3676-… | Lovable follow-up |
| 20260914025459_bf008291-… | Lovable follow-up |
| 20260914034000_security_scan_hardening | early hardening, superseded |
| 20260914040500_disable_admin_self_promotion | early hardening, superseded |
| 20260923221858_69bb4a02-… | drops a policy on `cms_settings` (table absent on production) |
| 20260924014746_a25421de-… | Lovable follow-up, superseded |

Do not move files back into `supabase/migrations/`, and do not copy their SQL into
new migrations. `e2e/migrations-archive.test.mjs` checks this.
