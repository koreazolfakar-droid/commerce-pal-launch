# Space Call Care — Security Audit, Phases 2, 3A and 3B

Date: 2026-12-20. Extends `docs/space-call-care-phase1-security-audit.md`.
Scope: PR #751 (Phases 1 and 2, customer portal), #754 (3A diagnostics and quality checks), #755 (3B attachments) and #756 (attachment byte check and quarantine).
Local only: nothing here was run against production project `rtwyankpxtffqqrasyzw`. The repository is public, so this document lists fixed findings and design observations only.

## 1. Method

- Line-by-line reading of every new Edge Function (`care-customer`, `care-public/features`, `care-attachments`), RPC, migration, RLS policy, Storage policy, signed-URL path and customer-facing response.
- Threat-driven: for each entry point, who can call it, what they control, and what they can learn or change.
- A privilege query on the local stack over every Care function, table and Storage policy (results in §3).
- Evidence: the Care stack and browser suites (202 tests, now including the real Supabase Storage API), the unit suite (1428), mutation checks on every new guard, and CI (Semgrep, Gitleaks, Trivy, Deep Security Scan, attack regressions).

## 2. Findings (all fixed, each with a regression test)

| ID | Severity | Finding | Fix | Regression tests |
| --- | --- | --- | --- | --- |
| C2-1 | Medium | A staff upload was confirmed from the type the browser declared and the Storage metadata; the bytes were never read, so an HTML or script file could be stored as `image/jpeg` and later served to the customer from a signed link. | #756: `care-attachments` Edge Function reads the stored bytes, checks signature and structure for every allowed type, rejects truncated, empty, oversized and spoofed files and PDFs with active content, removes refused objects. The database confirms only after a verification for the exact stored size. | `e2e/care-attachment-signature.test.mjs`, `e2e/care-attachments-edge.test.mjs`, `care-attachment-verification.stack.mjs` (byte verification block), browser test "a file whose bytes are not its type is refused and removed" |
| C2-2 | Medium | A file could be shared with the customer, or reserved as shared, with no malware check. | #756: fail-closed quarantine. Every confirmed file starts `scan_status = pending`; sharing, the owner view and the customer download require `clean`. No scanner is connected, so no attachment reaches a customer. Infected results archive the file. | `care-attachment-verification.stack.mjs` (quarantine block, including a row forced to `customer` by direct SQL that stays hidden), static guards in `care-attachment-verification-migration.test.mjs` |
| C2-3 | Low | Every member of the internal-notes group could read an unconfirmed upload of someone else. | #756: before confirmation only the uploader reads the object. | `care-phase3b.stack.mjs` "the internal-notes group reads…", `care-attachment-verification.stack.mjs` real Storage download test |
| C2-4 | Low | Stacked Care pull requests (based on another branch) ran no CI, so 3A and 3B had no checks on their own PRs. | #751: the seven relevant workflows also run for pull requests into `claude/**`. | CI on #754, #755, #756 |
| C2-5 | Low | Nothing stopped a workflow from running `wrangler deploy`, which with `wrangler.jsonc` would release to the production domains. | #751: `e2e/cloudflare-release-guard.test.mjs` fails CI on any deploy command, Cloudflare deploy action or Cloudflare/Supabase management credential in a workflow or script, or a staging workflow on push or with write permissions. | The guard itself (red with an injected `wrangler deploy`) |

## 3. Areas reviewed

| Area | What was checked | Outcome |
| --- | --- | --- |
| Privileges (local stack) | No Care function executable by `anon`; every `SECURITY DEFINER` Care function pins `search_path`; no customer `*_internal` path executable by `authenticated`; no client grant on any `private.repair_*` table; RLS on every Care table. | Sound |
| `care-customer` | `verify_jwt = true`; user id only from `auth.getUser`; anonymous users refused; masked owner view; uniform 404 for another customer's repair, claim failures and attachments; per-user and hashed per-IP limits; body limits; nothing secret logged. | Sound |
| `care-public/features` | Returns only the three flags; any failure reads as "all off" in the store. | Sound |
| Customer tracking link | Code only in the URL fragment, moved to session storage before the router starts, sent only in POST bodies; guard test against codes in query strings. | Sound |
| 3A diagnostics and quality checks | Authors, managers and the active technician only while the repair is being worked on; submitted diagnostics are final; quality checks append-only and never by the repair's own technician; the quality gate trigger blocks pickup without a passed check; owners see only submitted, customer-visible summaries; public tracking unchanged. | Sound |
| 3B Storage policies | Private bucket, 50 MB, type allowlist; SELECT and INSERT policies only (no update, upsert, move or delete from clients); insert only into the caller's own reservation, once, within an hour. Verified against the real Storage API. | Sound |
| Signed links | Staff 120 s through the storage policy; owners 300 s through `care-customer` for clean, shared files only; previews `no-referrer`, links `noopener noreferrer`. | Sound |
| `care-attachments` | Who may verify is decided by the database with the caller's token; the service role only reads the object, records the verification or rejection and removes refused bytes; service-only functions callable by no other Edge Function (guard test). | Sound |

## 4. Observations (not vulnerabilities)

1. A signed URL contains the object path (the owner's repair id and the file id). Both are already known to the owner; the comment in `care-customer` now says so.
2. Signed links are bearer links until they expire (120 s staff, 300 s owner).
3. The PDF check reads uncompressed object names; content inside compressed object streams can hide them. It is a format check, not malware protection; the quarantine is the gate for customers.
4. A WebM written as a stream (unknown segment size) cannot be checked for truncation; its signature is still checked.
5. An infected object stays in storage, archived and unreadable to every client, for review. Only the service role can remove it.
6. `care-attachments` reads a whole object (up to 50 MB) into memory; staff only, 60 requests per user per 10 minutes.
7. Outside Care: the storefront preconnects to and loads the public hero image from the production Supabase host, so local browser tests attempt read-only requests to it.

## 5. Conditions that remain open

1. A malware scanner must be chosen and connected (the queue and result functions are ready) before customer-facing attachments are switched on.
2. The Storage behaviour has been tested against the real Supabase Storage API on the local stack, not yet on a hosted staging project (the free plan's project limit blocks one).
3. Every production step (migrations, Edge Functions, secrets, flags, build switch) still needs the owner's explicit approval, as listed in `docs/space-call-care-release-runbook.md`.
