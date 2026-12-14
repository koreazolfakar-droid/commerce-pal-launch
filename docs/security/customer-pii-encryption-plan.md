# Customer PII encryption: architecture and migration plan

Status: **taken off `main` on 2026-12-14, not live.** The encryption work
(commits ed010f0 to bfe3639) reached `main` before its keys, migration,
`customer-pii` function and backfill existed in production, so the live site
called a function that returned 404. `main` now matches production again.
The complete work is kept on branch `security/customer-pii-encryption`. To
roll it out, follow the runbook below and re-land it with `git revert` of the
revert commit, merging the frontend last (step 6).

The sections below the "As built" notes are the original plan; where they
differ, the notes win.

## As built: differences from the plan

* **Envelope:** `pii1.<kid>.<iv>.<ciphertext||tag>`, AES-256-GCM with a fresh
  96-bit random IV per call and AAD `spacecall|pii1|<kid>|<field>`, which binds
  each envelope to its field so a phone envelope cannot be replayed as an address.
  Code: `supabase/functions/_shared/piiCrypto.ts`.
* **Keys:** `PII_ENC_KEY_K1..K9` (32 bytes, base64), `PII_ENC_ACTIVE_KEY_ID`
  (default `k1`) and `PII_INDEX_KEY`, which must differ from every encryption
  key. All are Edge Function secrets only. The database holds no key material
  and stores only key ids.
* **Blind index:** `pb1.` + HMAC-SHA-256 over the phone's digits (6–32 digits),
  keyed by an HKDF-derived subkey. Lookups are exact only. Staff search sends a
  phone to `search.token`, which returns tokens for the number as typed and for
  its local and international (+961) spellings. The browser then filters
  `*_phone_bidx` by those tokens. Substring phone search no longer exists.
* **Writes are encrypted-only from the application.** Checkout (create-order),
  the customer gateway, and the CRM RPCs write ciphertext plus the blind index
  and never plaintext. Legacy plaintext stays in place until the separately
  approved cleanup. When a row gets ciphertext, the guard triggers null the
  superseded plaintext in that row. The original value is kept in the
  `pii_backup.*_20261212` snapshots.
* **`private.pii_settings.require_encrypted_writes`** makes the database reject
  plaintext writes once every row is backfilled and verified.
* **Gateway (`customer-pii`):**
  * Customers: `profile.get|ensure|update`, `addresses.list|get|draft`,
    `address.save_draft|finalize`.
  * Staff: `orders|customers|sales.decrypt`, `support.profiles`,
    `search.token`, `crm.create|update`.
  * Maintenance: the backfill and verify operations, with a single-use token the
    database issues.
  * Reads use the caller's JWT, so RLS decides visibility. Staff operations
    also require `dashboard_staff_access_ready()`, which means role plus AAL2.
  * Clients send row ids, never ciphertext.
  * Every operation is rate limited and audited in `private.pii_access_log`,
    which stores counts only.
* **Support profiles** no longer return the phone from SQL. The gateway adds it
  after the staff-authorised RPC decides which customers are visible.
  `phone_verified` is computed from the `phone_matches_auth` flag, which the
  gateway sets when it encrypts the phone.
* **Browser guard:** `e2e/pii-frontend-guard.test.mjs` fails the build if any
  frontend module selects or filters encrypted columns directly, substring-searches
  phones, or references key names.

## Production runbook

1. Confirm a recent backup exists (dashboard → Database → Backups). The
   migration also snapshots every PII table into `pii_backup`.
2. Set secrets: `PII_ENC_KEY_K1` and `PII_INDEX_KEY` (two independent 32-byte
   random values, base64). Optionally set `PII_ENC_ACTIVE_KEY_ID=k1`. Generate
   them with `openssl rand -base64 32`, outside the repository, and never paste
   them into chat, commits or logs. Store an offline escrow copy: losing a key
   makes its ciphertext unrecoverable.
3. Apply `20261212120000_customer_pii_encryption.sql`. It is additive: legacy
   reads keep working and `require_encrypted_writes` stays `false`.
4. Deploy `customer-pii` (`verify_jwt = false`; it validates JWTs itself) and
   then `customer-orders`.
5. Backfill and verify. As `postgres`, issue tokens with
   `private.issue_pii_maintenance_token('backfill')` and then `'verify'`, and
   call the gateway with header `x-pii-maintenance-token` and body
   `{"op":"backfill"}` / `{"op":"verify_all"}`. Expect zero `failed` and zero
   `mismatched` rows. `public.pii_encryption_status()` must then show
   `needs_encryption = 0` and `unverified = 0` for every table.
6. Deploy `create-order`, then merge the frontend.
7. Set `require_encrypted_writes = true`.
8. Rollback: run `{"op":"restore_plaintext"}` first, then
   `supabase/rollback/20261212120000_customer_pii_encryption_down.sql`.

---
---

## 1. Audit results (read-only, 2026-12-12)

### 1.1 Where customer PII lives

| Table | Rows | Plaintext PII columns in scope | Notes |
|---|---:|---|---|
| `public.store_orders` | 23 | `customer_phone`, `delivery_address`, `delivery_location` (jsonb: lat/lng/accuracy) | 15 orders carry a precise location |
| `public.store_customers` | 4 | `phone`, `phone_normalized` (unique, the CRM key), `default_address` | Rebuilt by trigger from orders |
| `public.store_customer_addresses` | 6 | `formatted_address`, `area_street`, `building_name`, `building_number`, `floor`, `phone`, `latitude`, `longitude` | Written directly by the customer's browser |
| `public.store_customer_profiles` | 19 | `phone` | Written directly by the customer's browser |
| `public.store_sales` | 0 | `customer_phone` | Copied from the order when it reaches `done` |

Out of scope as requested (they remain plaintext): `customer_name`, `customer_email`, `city`,
supplier contacts. **Supabase Auth's own `auth.users.phone` / `email` are managed by Supabase
and cannot be encrypted by us.**

The data volume is small, so the backfill itself is low-risk. Most of the work is changing the
code paths that read and write these fields.

### 1.2 Every code path that touches these fields

**Database functions** (live definitions):

| Function | Kind | PII use | Change needed |
|---|---|---|---|
| `private.sync_customer_from_order` (trigger) | definer | normalizes `customer_phone` | key on `customer_phone_bidx` |
| `private.rebuild_customer_from_phone` | definer | matches by phone, copies phone/address into CRM | match on bidx, copy ciphertext |
| `private.update_store_order_status_impl` | definer | copies `customer_phone` into `store_sales` | copy ciphertext + bidx |
| `public.create_store_order_internal` / `_for_customer_internal` | definer, service role | writes phone/address/location | accept ciphertext + bidx from the Edge Function |
| `public.create_store_customer` | invoker, staff | writes phone, computes `phone_normalized` | move behind the PII gateway (needs bidx) |
| `public.update_store_customer_profile` | invoker | writes `default_address` | move behind the gateway |
| `public.get_store_customer_orders(_page)` | invoker, staff | joins orders to customer **by normalized phone** | join on bidx |
| `public.start_customer_address_edit`, `finalize_customer_address`, `set_customer_default_address` | invoker, customer | copy address columns between draft/live rows | copy the encrypted columns |
| `private.support_customer_profiles_impl`, `support_inbox_v2_impl` | definer, staff | return profile phone; compare it to `auth.users.phone` for a "verified" badge | return ciphertext; gateway decrypts and computes the badge |

**Edge Functions:** `create-order` (writes), `customer-orders` (returns `delivery_address`,
`delivery_location` to the owner). No other function reads PII.

**Browser code:**

| Module | Access | Change needed |
|---|---|---|
| `src/dashboard/data/orders.ts` | list (selects `customer_phone`, `ilike` search on phone), detail (`select *`) | decrypt via gateway; phone search becomes exact-match bidx |
| `src/dashboard/data/customers.ts` | list/detail/search on `phone`, create, update | same |
| `src/dashboard/data/sales.ts` | list + `ilike` phone search | same |
| `src/dashboard/data/workspaceSearch.ts` | global search on order/customer phone | exact-match bidx |
| `src/dashboard/lib/orderDeliveryLocation.ts` | renders the map pin | decrypted location from the gateway |
| `src/lib/customerAccount.ts`, `CustomerAddressHub.tsx`, `GoogleDeliveryMap.tsx` | customer's own profile/addresses (direct table reads and writes) | read and write through the gateway |
| `CheckoutDetailsForm.tsx`, `WhatsAppCheckoutForm.tsx`, `src/lib/orderCheckout.ts` | send plaintext to `create-order` over TLS | no change (encryption happens server-side) |
| `src/components/support/*`, `src/lib/supportChat.ts` | support profile phone | decrypt via gateway |

**Not affected:** CSV exports (`DashboardHomePage`, `AnalyticsPage`, products) contain only
aggregates or catalog data. Analytics/reporting RPCs do not read PII. Inventory is unrelated.
Realtime subscriptions only trigger a refetch. The Android app is a Trusted Web Activity
shell with no data path of its own.

---

## 2. Architecture

### 2.1 Threat model

Protects against:
- database dumps, backups, read replicas or SQL-editor access leaking PII;
- an RLS or `GRANT` mistake exposing a table;
- SQL injection that reads PII columns;
- Realtime/PostgREST payloads carrying plaintext.

Does **not** protect against (stated plainly):
- anyone who can read the project's Edge Function secrets or deploy Edge Functions
  (Supabase project admins, the Lovable integration);
- a fully authenticated AAL2 staff session. This is mitigated by rate limits and an audit
  trail, not prevented;
- `auth.users.phone` / `email`, which Supabase Auth stores itself.

### 2.2 Keys: outside the database

- **Encryption keyring:** Edge Function secret `PII_ENC_KEYS`, a JSON keyring
  `{"active":"k1","keys":{"k1":"<base64 32 bytes>"}}`.
- **Blind-index key:** separate secret `PII_BIDX_KEY` (32 bytes). It is never used for
  encryption.
- Keys never enter Postgres, Vault, migrations, the repository, logs or browser bundles.
  SQL cannot read them.
- **Generation and custody:** the owner generates both keys (`openssl rand -base64 32`) and
  sets them in Supabase → Edge Functions → Secrets. Claude must **not** generate or set them
  through a tool call, because the value would then appear in the session transcript.
- **Escrow:** two offline copies held by the owner (for example a password manager and a
  sealed offline copy). **If every copy of a key is lost, the data encrypted with it cannot
  be recovered.** For that reason the backfill is blocked until escrow is confirmed.
- **Optional later upgrade:** wrap the data keys with a cloud KMS (AWS KMS or GCP Cloud KMS)
  instead of storing raw keys as secrets. This is not required for phase 1.

### 2.3 Cipher and format

- **AES-256-GCM** through WebCrypto, with a fresh random 96-bit IV per value and a 128-bit
  authentication tag.
- Stored as text:
  `pii1.<keyId>.<iv base64url>.<ciphertext||tag base64url>`. It has a `CHECK` constraint on
  shape and length.
- **AAD** = `spacecall|pii1|<fieldClass>`, where `fieldClass` is one of `phone`, `address`,
  `location` or `address_details`. A phone ciphertext therefore cannot be replayed as an
  address.
  - Trade-off: AAD is deliberately **not** bound to the row id. Because the database holds no
    key, the existing triggers can only copy ciphertext between tables (order → CRM customer
    → sale, address draft → live). Row-bound AAD would break those copies. Cross-row swaps
    would require write access to the database, which RLS already restricts, and every swap
    is visible in the audit tables.
- Plaintext normalization before encryption: trim whitespace and cap the length. Locations
  are stored as canonical JSON `{lat,lng,accuracy}`.

### 2.4 Blind index for phone lookup

- `phone_bidx = base64url(HMAC-SHA256(PII_BIDX_KEY, "phone|v1|" + digitsOnly(phone)))`.
- `digitsOnly` is exactly today's `normalize_customer_phone`, so matching keeps its current
  behaviour: `+961 81 813 805` matches the same customers it matches today.
- Columns: `store_orders.customer_phone_bidx`, `store_customers.phone_bidx` (becomes the
  unique CRM key in place of `phone_normalized`), `store_sales.customer_phone_bidx`,
  `store_customer_profiles.phone_bidx`, `store_customer_addresses.phone_bidx`.
- **Search changes from "contains" to "exact full number".** The partial phone search that
  `ilike` allows today can no longer work. See decision D1 for an optional suffix index.

### 2.5 The PII gateway (new Edge Function `customer-pii`)

Design rules:
1. **RLS remains the authorization layer.** The gateway reads rows with the caller's own JWT
   (anon key + `Authorization`), never with the service role. A customer can only decrypt
   rows that RLS already lets them see, and staff can only decrypt what staff RLS allows.
2. **No decryption oracle.** Clients never submit ciphertext. They send `(table, ids,
   fields)`. The gateway re-reads those rows under RLS and decrypts only what it read itself.
3. **Decryption is limited to authorized operations:**
   - staff: requires `dashboard_staff_access_ready()` (admin/editor role, AAL2, live
     session);
   - customers: only their own profile, addresses and orders. This is required to keep
     "My orders" and saved addresses working; see decision D3.
4. **Limits:** at most 100 rows per call. Per-user decrypt budget: staff 2,000 fields per
   10 minutes, customers 200, using the existing `consume_edge_rate_limit`.
5. **Audit:** every staff decrypt writes `private.pii_access_log` (actor, operation, table,
   row count, purpose, request id). It never stores values or ids of unrelated rows.
6. **Writes:** `profile.save`, `address.save` and `customer.create` (staff) encrypt and
   compute the blind index, then call the existing RPCs with the caller's JWT so the existing
   validation still applies.
7. **Search:** `search.phone` returns order/customer ids matching the bidx under the
   caller's RLS. The blind index itself is never returned to the browser.
8. **Logging hygiene:** fixed error codes only. No request bodies, field values, row data or
   database error text is logged. A shared `redact()` helper is added, and the browser's
   `runtime-error-reporting` gets a scrubber that strips digit runs of 7 or more and
   `lat`/`lng`-shaped numbers.

`create-order` encrypts and computes the blind index itself before calling the RPC, using
the same shared module `supabase/functions/_shared/piiCrypto.ts`. The order RPC then receives
only ciphertext.

---

## 3. Migration plan (expand → backfill → switch → lock → contract)

Each phase is a separate PR and deployment. It is verified before the next phase starts.
Plaintext is not removed until phase 5, which needs **separate explicit approval**.

### Phase 0: fix existing defects first
- Merge and deploy the already-pushed hardening commit (`c1f6cee`): the `create-order` IP
  bucket, session revocation after a password change, HSTS, policy links. Verify in
  production that a forged `X-Forwarded-For` does not change the rate-limit bucket and that
  a second session is signed out after a password change.
- **SSR rate limiter trusts spoofable headers:** `src/security/mutation-rate-limit.server.ts`
  falls back to `true-client-ip`, `x-real-ip` and `x-forwarded-for`. On Cloudflare,
  `cf-connecting-ip` is always set by the edge and overwritten if the client sends it, so the
  fallbacks are only reachable off Cloudflare, where they can be forged. Fix: trust only
  `cf-connecting-ip`; a missing header shares one conservative bucket.
- **Catalog SSR has no upstream timeout** (see section 6). Fix: bounded fetch timeout plus a
  graceful empty/retry state instead of a 500 after about 22 seconds.
- **Settings for the owner to change:** enable *Leaked password protection*. Confirm refresh
  token rotation is on. Confirm the project's backup/PITR tier.

### Phase 1: expand (additive, no behaviour change)
- Migration: add nullable `*_enc` text and `*_bidx` text columns, `pii_key_version`,
  `pii_encrypted_at`, `pii_verified_at`, `pii_dirty boolean`, plus `CHECK` constraints and
  bidx indexes. Add a unique partial index on `store_customers.phone_bidx`.
- A trigger on every in-scope table sets `pii_dirty = true` and clears `*_enc`/`*_bidx`
  whenever a plaintext PII column changes, so stale ciphertext is never served.
- Create `private.pii_access_log` and a locked `pii_backup` schema with no API grants.
- Deploy `_shared/piiCrypto.ts` and the `customer-pii` gateway in **shadow mode**: it can
  encrypt and verify, but nothing reads through it yet.
- **Rollback:** drop the new columns, triggers and function. Plaintext is untouched.

### Phase 2: back up, then backfill gradually
1. **Backup:**
   - (a) confirm the platform backup/PITR point;
   - (b) create an in-database snapshot `pii_backup.<table>_20261212` with `CREATE TABLE ...
     AS SELECT`. Plaintext never leaves the database through tooling;
   - (c) record per-row fingerprints `sha256(normalized plaintext)` and row counts.
   Validation queries return counts and mismatch totals only, never values.
2. **Backfill:** an admin-only gateway operation `backfill`, run in batches of 50. It reads
   plaintext (service role, this operation only), encrypts, computes the bidx, writes them,
   then **immediately reads back, decrypts and compares** with the plaintext. Only on a match
   does it set `pii_verified_at`. It is idempotent and resumable, and processes
   `pii_dirty = true` rows first.
3. **Verification gate:** for every table, `count(enc) = count(plaintext)`, zero
   fingerprint mismatches, zero rows with `pii_dirty` or a missing `pii_verified_at`, and
   bidx join parity: the order→customer join by bidx returns exactly the pairs the phone
   join returns.
- **Rollback:** null the `*_enc`/`*_bidx` columns. Plaintext is untouched.

### Phase 3: switch reads and writes (feature-flagged)
- `create-order`, the customer address and profile flows, and staff customer creation write
  through the gateway (dual-write: plaintext and ciphertext).
- Dashboard, support and customer views read through the gateway. Phone search uses the
  bidx. DB functions (`get_store_customer_orders*`, the sync trigger, the sales copy) switch
  to bidx and ciphertext.
- Flag `PII_READ_SOURCE = plaintext | shadow | encrypted`. In `shadow`, the gateway serves
  plaintext but also decrypts and compares, logging mismatch **counts** only. Stay in shadow
  until there are zero mismatches across real traffic, then switch to `encrypted`.
- **Rollback:** set the flag to `plaintext` and re-apply the saved previous function
  definitions (kept in a down-migration file). Plaintext is still present and still
  dual-written.

### Phase 4: lock plaintext (reversible)
- Revoke column-level `SELECT`/`UPDATE` on the plaintext columns from `authenticated` and
  `anon`. A trigger rejects non-null plaintext writes that do not come from the
  gateway/backfill role.
- Observe for 7 days: no gateway errors, no permission-denied errors in API logs, and all
  regression suites green against production.
- **Rollback:** re-grant the columns and drop the reject trigger.

### Phase 5: contract (**irreversible step; separate approval required**)
- Preconditions: phase 4 is stable; a fresh verification pass is clean; key escrow is
  re-confirmed; the owner gives explicit written approval.
- `UPDATE ... SET <plaintext> = NULL` per table, verified. Drop `phone_normalized`. After a
  further retention window, drop the plaintext columns and the `pii_backup` snapshot.
- **Recovery after phase 5:** the admin operation `restore-plaintext` decrypts back into
  plaintext columns, which works as long as the keys exist. Otherwise restore from the
  platform backup taken before phase 5.

### Key rotation and recovery
- **Data key:** add `k2` to the keyring, set `active: "k2"`, and run the `rewrap` operation
  (batched decrypt-with-old / encrypt-with-new, each value verified). Once
  `count(key_version = k1) = 0`, keep `k1` for one retention window, then remove it.
  Values are tagged with their key id, so old and new keys can coexist.
- **Blind-index key:** add `phone_bidx_v2` columns, compute them in parallel, switch lookups,
  then drop v1. The blind-index key is never rotated in place.
- **Suspected key compromise:** rotate the data key immediately and rewrap; rotate the
  blind-index key; review `pii_access_log`.
- **Lost secret (escrow still held):** re-set the secret from escrow; data is intact.

---

## 4. Validation plan

| Required check | How |
|---|---|
| TypeScript, ESLint, unit tests, production build | `bun run typecheck`, `bun run lint`, `bun run test:unit`, `bun run build` |
| SSR smoke | with the CI fixture (as CI runs it) and with a live probe once the timeout fix lands |
| Encryption round-trip | Node tests for `piiCrypto`: round-trip, IV uniqueness, tag tamper → reject, wrong field-class AAD → reject, unknown key id → reject, multi-key keyring decrypt, rewrap, blind-index determinism and key separation |
| Checkout / order creation | existing checkout tests plus new tests that `create-order` sends ciphertext + bidx to the RPC and returns no PII in errors |
| Admin customer search / order management | PGlite integration tests: the bidx join returns the same order↔customer pairs as the phone join; status → sale copy keeps ciphertext; exact phone search finds the customer |
| Unauthorized access / cross-customer isolation | gateway tests: customer A cannot decrypt B's address or order (RLS returns nothing → 404); anon is rejected; staff without AAL2 is rejected; submitted ciphertext is ignored; rate limit enforced; every staff decrypt is logged |
| Migration safety | PGlite run of every phase migration plus its rollback against a fixture copy; the phase 2 verification queries |
| Production verification | after each deploy: function health, Edge Function and API logs via Supabase, count/mismatch queries, a manual smoke test of checkout, My Orders, dashboard order/customer pages and support inbox |

A Supabase **branch** (a disposable copy of the project) would let the phase 1–3 migrations
run against real Postgres before production. It requires a paid Supabase plan (decision D5).

---

## 5. Additional security checks (requirement 4)

| Check | Result |
|---|---|
| RLS and function permissions | 0 SECURITY DEFINER functions in `public` callable by anon/authenticated. One callable private definer function (`rebuild_customer_from_phone`) was open to PUBLIC; **fixed and verified in production**. 10 private tables have RLS with no policies; this is intentional (deny-all, accessed only by definer functions). Re-audit after every phase. |
| Cloudflare trusted proxy | Edge Functions `dashboard-auth-throttle` and (after `c1f6cee`) `create-order` trust only `cf-connecting-ip`. The SSR mutation limiter still falls back to spoofable headers (fixed in phase 0). To verify in production: a forged `cf-connecting-ip` / `x-forwarded-for` must not change the bucket. |
| Edge Function authN/authZ | `verify_jwt = true` on all private functions. Each one revalidates the user server-side. Staff functions check role + AAL2 + live session. `ci-debug-log` and `space-call-cms-admin` are inert (410). `public-cms` is public by design and read-only. |
| Session revocation after password change | Implemented in `c1f6cee` (`signOut(token, "others")`); **not yet deployed**. Verify in phase 0. |
| Storage upload restrictions | `customer-address-media` tightened to explicit raster/audio types (**verified in production**). The bucket is private and scoped per user folder. `procurement-private` is staff-only. `cms-media` is public but staff-write and raster-only. |
| Secrets / PII exposure | The repository secret scan passes. Browser error reports include `error.message` + stack; a scrubber is added in phase 3. The pg_net extension is enabled but unused, and anon/authenticated can execute it. We cannot revoke that (the schema is owned by the platform); the recommendation is to disable the extension if Database Webhooks are not used. |
| Leaked password protection | Disabled in Supabase Auth. Owner action required. |

---

## 6. SSR smoke-test failure (investigated separately)

- With the deterministic Supabase fixture that CI uses
  (`SPACE_CALL_VISUAL_FIXTURES=1 NODE_OPTIONS=--import ./e2e/helpers/storefront-fixture-fetch.mjs`),
  `test:ssr` **passes on all 9 routes**.
- Run bare in this sandbox, `/`, `/help` and `/checkout` render 200, but `/shop` and
  `/categories` return **500 after about 22 seconds**. The sandbox network cannot reach
  `*.supabase.co`, and the catalog loader (`Supabase products failed: fetch failed`) has no
  timeout or fallback.
- Conclusion: this is **not a code regression**. It is the sandbox network. It does expose a
  real resilience gap: during a Supabase outage, catalog pages would hang for about 22
  seconds and then return a 500. This is fixed in phase 0.

---

## 7. Decisions needed from the owner

- **D1. Phone search.** Exact full-number match only (recommended), or also a last-4/last-7
  digit suffix blind index? The suffix index brings back partial search but leaks which rows
  share a suffix.
- **D2. Scope.** Keep `customer_name`, `customer_email` and `city` in plaintext (recommended:
  they drive search, reporting and filtering), or also encrypt name and email and accept
  exact-match search for them?
- **D3. Customer self-access.** Allow customers to decrypt their *own* addresses, profile
  and order delivery details through the gateway. This is required to keep My Orders and
  saved addresses working.
- **D4. Key custody.** Confirm you will generate the two keys, set them as Edge Function
  secrets, and keep two offline escrow copies before phase 2.
- **D5. Testing environment.** Can a Supabase branch be used (paid plan), or should phase 1–3
  testing rely on PGlite plus production shadow mode?
- **D6. Deployment path.** Should Edge Functions be deployed from this session through the
  Supabase connector, or by Lovable's sync?
