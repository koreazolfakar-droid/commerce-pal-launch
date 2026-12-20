# Care Customer Portal (Phase 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give customers repair tracking by WhatsApp link or by hand, online repair requests (signed in or guest), "My repairs" in their account and account linking, on top of the Phase 1 database, without changing the store for shoppers while Care is off.

**Architecture:** Framework-free rules in `src/lib/care/` (unit-tested with `node --test`), a thin API layer over two Edge Functions (`care-public`, extended; `care-customer`, new), React Query hooks that apply one shared feature rule, five TanStack store routes inside `StoreLayout`, and small additions to the staff tracking-code dialog. The database stays the authority for every check; no migration unless the owner approves Task M.

**Tech Stack:** TanStack Start/Router, React 19, Tailwind 4, lucide-react, React Query, `@supabase/supabase-js` 2.119.2 (store) and 2.116.0 (Edge), Deno Edge Functions, node:test, Playwright on the local Supabase stack.

**Spec:** `docs/superpowers/specs/2026-12-20-care-customer-portal-design.md`

## Global Constraints

- No migration in Tasks 0–13; the Phase 1 SQL files are not edited; RLS and grants are unchanged.
- Build switch `VITE_CARE_PORTAL_ENABLED`, on only when exactly `"true"`. Care Turnstile key `VITE_CARE_TURNSTILE_SITE_KEY`, falling back to `VITE_TURNSTILE_SITE_KEY`. `VITE_CUSTOMER_TURNSTILE_ENABLED` keeps its meaning.
- The tracking code is never in a URL: not the address bar after the head script, history, router state, the sign-in return path, or `wa.me`. It is never in local storage and never logged. It lives only in session storage key `space-call:care-track`, in POST bodies, and in component state.
- Every Care route sets `robots: noindex, nofollow` and is absent from `src/routes/sitemap[.]xml.ts`.
- Rules for `src/lib/care/*.ts` (except `env.ts` and `api.ts`): framework-free, relative imports with the `.ts` extension, `import type` for types, no enums, no `@/` alias, no `import.meta.env`.
- Store text: `CARE_COPY.en` and `CARE_COPY.ar` with identical keys. Staff text: `useCareText()`, with Arabic in `careArabic`.
- Layout and formatting: logical CSS properties; `rtl:rotate-180` on direction icons; references and codes in `dir="ltr"`; dates with `ar-LB-u-nu-latn`.
- Rate limits:
  - `care-public` features: `care-public:features:<ipHash>`, 300 per 600 s.
  - `care-customer` per user: `care-customer:user:<id>` 120 per 600 s, `care-customer:submit:<id>` 5 per 3600 s, `care-customer:claim:<id>` 20 per 3600 s.
  - `care-customer` per IP: `care-customer:submit-ip:<ipHash>` 10 per 3600 s, `care-customer:claim-ip:<ipHash>` 30 per 3600 s.
  - Body limits: 24 KB for submit, 8 KB for everything else.
- Field limits match the database:

  | Field               | Limit                                  |
  | ------------------- | -------------------------------------- |
  | contact name        | 120                                    |
  | phone               | 32, `^\+?[0-9\s().-]{3,32}$`, required |
  | email               | 200                                    |
  | problem description | 4000, required                         |
  | symptoms            | 2000                                   |
  | customer note       | 2000                                   |
  | device custom name  | 160                                    |
  | serial              | 120                                    |
  | IMEI                | 40                                     |

  Lengths count code points (`[...s].length`), as Postgres `char_length` does.

- Existing store files change only where a task lists them. Checkout, sign-in, the orders pages and the bottom navigation are not touched.
- New TanStack routes regenerate `src/routeTree.gen.ts`. Commit it only when its diff adds Care routes; otherwise run `git checkout src/routeTree.gen.ts`.
- No deploy and no production database, setting or data change. Merge `main` (never rebase). No force-push. Commits end with the session's attribution lines.

## Review Focus

1. **Typing on an Arabic keyboard or mixing up look-alike letters.** References and codes typed with Arabic-Indic digits, lowercase, spaces, or O/I/L must still be found. Test: Task 1, `normalizeCareCode` and `normalizeCareReference` tests.
2. **The session expires halfway through the wizard.** The draft must survive, sign-in is offered, and the draft comes back for the same account. Test: Task 10, browser step "an expired session keeps the draft".
3. **A device category or model is turned off while a customer is filling the form.** The server's `care_device_*` code must send the customer back to step 1 with their other answers intact. Test: Task 4 `stepForCareError` and Task 10 browser step.
4. **Long, emoji or mixed-direction free text.** The client must count characters as the database does and pages must not overflow. Test: Task 4 (code-point limits) and Task 13 (overflow sweep with a long Arabic-and-emoji device name).
5. **Back or refresh after a successful request.** It must not send again or show the tracking code again. Test: Task 10, browser step "refresh after success neither resends nor shows the code".

## Owner decisions this plan depends on

These are from spec section 9. The plan assumes the defaults until the owner answers.

1. **Unlink and code rotation** (default: not built). If approved, Task M.
2. **"Ask the customer" for custom fields** (default: customers see every active field). If approved, Task M.
3. **`@axe-core/playwright`** (default: hand-written checks). If approved, Task 13.
4. **Status wording** (default: spec 6.7). Changes go into Task 2.

## Dependencies

- Runtime: none new.
- Dev (owner decision 3): `@axe-core/playwright`, test only. Without it, Task 13 uses the hand-written label and keyboard checks.
- Environment variables (documented in `.env.example`): `VITE_CARE_PORTAL_ENABLED=false`, `VITE_CARE_TURNSTILE_SITE_KEY=`.
- Edge secrets: no new ones. `CARE_TURNSTILE_SECRET_KEY` and `CARE_PUBLIC_ALLOWED_ORIGINS` already exist.
- Local tooling:
  - The stack: `node e2e/helpers/prepare-commerce-stack.mjs`, which needs Docker.
  - Browser runs: `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium`.
  - `deno check`: `npm install deno@2` in the scratchpad when Deno is missing.

## Risks

| Risk                                                                         | Mitigation                                                                                                                        |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The head script runs after the router reads the location under streaming SSR | Task 9 browser test checks `location`, `history.state` and every request URL; fallback is a router replace-navigation in the page |
| Supabase routing of the `care-public/features` subpath differs in production | Documented Supabase behaviour; checked as a deploy step in the rollout; the client treats any failure as "all off"                |
| PR #751 grows large                                                          | One commit per task, each reviewable on its own; a separate PR is possible but needs a new branch (owner's call)                  |
| Lovable sync and new routes                                                  | Every commit keeps typecheck, build and tests green; `routeTree.gen.ts` committed with its routes                                 |
| Many throwaway accounts                                                      | Per-IP limits on submit and claim plus the database's per-user claim lock                                                         |
| A local number from another country is read as Lebanese                      | Only 7–8 digit local numbers get `961`; the staff button shows the number before opening                                          |
| Session storage holds the code in that tab                                   | Same exposure as the page itself; cleared on not found, on linking and on "Track another"                                         |

---

### Task 0: Baseline

**Files:** none changed except the merge.

- [ ] **Step 1:** `git fetch origin main && git merge --no-edit origin/main` (expected: clean merge of the dashboard product-form change). Push.
- [ ] **Step 2:** Rebuild the stack: `node e2e/helpers/prepare-commerce-stack.mjs --stop && node e2e/helpers/prepare-commerce-stack.mjs`.
- [ ] **Step 3:** Baseline checks. Expected: all pass (`test:ssr` fails in the sandbox on the base too; record it, do not fix).
  - `bun run typecheck && git checkout src/routeTree.gen.ts`
  - `bun run lint`
  - `bun run test:unit`
  - `bun run build`
  - commerce acceptance (with the scratchpad Playwright preload)
  - `bun run test:care`
  - `node e2e/customer-account-home-browser.mjs <dir>` against a dev server
- [ ] **Step 4:** "Before" screenshots, English and Arabic, at 390 px and 1440 px, into the scratchpad: header, mobile menu, footer, `/account` signed in, and the staff tracking-code dialog.

### Task 1: Feature rules, tracking link, head script, WhatsApp helpers

**Files:**

- Create: `src/lib/care/features.ts`, `src/lib/care/trackingLink.ts`, `src/lib/care/whatsapp.ts`, `src/lib/care/env.ts`
- Test: `e2e/care-portal.test.mjs` (new, runs in `test:unit`)

**Interfaces (produces):**

- **`features.ts`:**
  - `type CareFeatures = { tracking: boolean; guestRequests: boolean; portal: boolean }`
  - `CARE_FEATURES_OFF`
  - `parseCareFeatures(raw: unknown): CareFeatures` reads `{tracking, guest_requests, portal}`; only a literal `true` counts.
  - `type CareEntryRules = { anyCare: boolean; trackingOn: boolean; requestsOn: boolean; guestOn: boolean; portalOn: boolean }`
  - `careEntryRules(input: { build: boolean; features: CareFeatures; hasGuestSiteKey: boolean }): CareEntryRules`, using the formulas in spec 6.1. Sign-in is checked by the pages.
- **`env.ts`:** `CARE_PORTAL_BUILD_ENABLED: boolean` and `careTurnstileSiteKey: string`.
- **`trackingLink.ts`:**
  - `CARE_TRACK_PATH = "/repairs/track"`, `CARE_TRACK_STORAGE_KEY = "space-call:care-track"`
  - `normalizeCareReference(input: string): string | null` returns `PREFIX-XXXX-XXXX`. The prefix is `[A-Z]{2,4}`. The groups use the Crockford alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`, with O read as 0 and I and L read as 1 in the groups only.
  - `normalizeCareCode(input: string): string | null` returns `XXXXXX-XXXXXX-XXXXXX-XXXXXX` (24 Crockford characters, same look-alike mapping).
  - `buildCareTrackingLink(siteUrl: string, reference: string, code: string): string`
  - `parseCareTrackingFragment(hash: string): { reference: string; code: string } | null`
  - `CARE_TRACK_FRAGMENT_SCRIPT: string`, a self-contained IIFE. Only on `CARE_TRACK_PATH` with a non-empty hash, it saves a valid pair to session storage and always calls `history.replaceState(history.state, "", pathname + search)`. It swallows errors.
  - `readStoredCareTrack(storage): { reference; code } | null`, `storeCareTrack(storage, pair)`, `clearStoredCareTrack(storage)`
- **`whatsapp.ts`:**
  - `careWhatsAppRecipient(phone: string | null | undefined): string | null` returns digits. Numbers starting with `+` or `00` are kept (`00` removed). Numbers starting with `961` followed by 7–8 digits are kept. Local numbers of 7–8 digits (after removing one leading `0`) get `961`. Anything else gives `null`.
  - `careWhatsAppChatUrl(recipient: string): string` returns `https://wa.me/<recipient>` with no query.

- [ ] **Step 1: Write the failing tests:**
  - `"Care feature flags fail closed"`:
    - `parseCareFeatures` of `null`, `"yes"` and `{ tracking: "true" }` equals `CARE_FEATURES_OFF`.
    - `{ tracking: true, guest_requests: true, portal: false }` maps to `{ tracking: true, guestRequests: true, portal: false }`.
  - `"entry rules follow the build switch and each flag"`:
    - `build: false` gives all false.
    - Tracking only gives `anyCare` and `trackingOn` true and `requestsOn` false.
    - Guest requests without a site key give `requestsOn` true and `guestOn` false.
    - Portal only gives `requestsOn` and `portalOn` true and `trackingOn` false.
  - `"references and codes are forgiving but strict"`:
    - `normalizeCareReference(" rc-7a3k-9qx2 ")`, `"RC7A3K9QX2"` and `"RC-٧A3K-9QX2"` all equal `"RC-7A3K-9QX2"`.
    - `"SLO-0O1I-L000"` equals `"SLO-0011-1000"`.
    - `"RC-7A3K-9QXU"` and `"RC-7A3K"` are `null`.
    - `normalizeCareCode("o0o0o0 iiiiii llllll 123456")` equals `"000000-111111-111111-123456"`.
    - A 23-character code is `null`.
  - `"tracking links carry the code only in the fragment"`:
    - `buildCareTrackingLink("https://spacecallapp.store", "RC-7A3K-9QX2", "K7Q2XM-P4HT9A-ZZZZZZ-000000")` equals `"https://spacecallapp.store/repairs/track#ref=RC-7A3K-9QX2&code=K7Q2XM-P4HT9A-ZZZZZZ-000000"`.
    - `new URL(link).search` is `""`.
    - Parsing the hash gives back the pair.
    - `"#ref=RC-7A3K-9QX2&code=<script>"` parses to `null`.
    - Unknown extra parameters are ignored.
  - `"the head script strips the fragment before the app starts"`: run the script string in `node:vm` with fake `location`, `history` and `sessionStorage`:
    - A valid link stores the pair and replaces the URL with `/repairs/track`.
    - A junk hash stores nothing and still strips it.
    - `/shop#x` touches nothing.
    - A throwing `sessionStorage` still strips.
  - `"WhatsApp recipients are international numbers or nothing"`:

    | Input                | Result           |
    | -------------------- | ---------------- |
    | `"+961 70 123 456"`  | `"96170123456"`  |
    | `"0096170123456"`    | `"96170123456"`  |
    | `"70 123 456"`       | `"96170123456"`  |
    | `"03 123 456"`       | `"9613123456"`   |
    | `"+44 20 7946 0958"` | `"442079460958"` |
    | `"12345"`            | `null`           |
    | `""`                 | `null`           |

    `careWhatsAppChatUrl("96170123456")` equals `"https://wa.me/96170123456"`.
- [ ] **Step 2:** `node --test e2e/care-portal.test.mjs`. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement the four modules with the interfaces above.
- [ ] **Step 4:** `node --test e2e/care-portal.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit: `git commit -m "Add Care portal feature rules, tracking link and WhatsApp helpers"`.

### Task 2: Customer status wording and store copy

**Files:**

- Create: `src/lib/care/customerStatus.ts`, `src/lib/care/copy.ts`
- Test: `e2e/care-portal.test.mjs`

**Interfaces (produces):**

- **`customerStatus.ts`:**
  - `CUSTOMER_STAGES = ["received", "checking", "repairing", "ready", "collected"] as const`
  - `type CustomerStatusKey` is the 13 statuses plus `"unrepaired_ready" | "unrepaired_collected" | "unknown"`.
  - `customerStatusView(status: string, timeline: readonly { status: string }[]): { key: CustomerStatusKey; stage: number | null; reason: "rejected" | "unrepairable" | "cancelled" | null }`
    - Stage 0 is `requested`; stages 1–5 follow spec 6.7.
    - `null` for exception and unrepaired outcomes.
- **`copy.ts`:**
  - `CARE_COPY = { en: {...}, ar: {...} }`, `type CareCopyKey`, `careCopy(lang: "en" | "ar")`.
  - Status labels are under `status.<CustomerStatusKey>`.
  - Messages that need values are functions in both languages.
  - Keys used by later tests: `track.notFound`, `request.conflict`, `link.notFound`, `unavailable.title`.

- [ ] **Step 1: Write the failing tests:**
  - `"every status has customer wording and the spec's stage"`:
    - Each of the staff `CARE_STATUSES` (import `../src/dashboard/care/domain.ts`) maps to the 6.7 stage. For example `in_repair` gives 3 and `ready_for_pickup` gives 4.
    - `on_hold` gives `stage: null`.
    - `"weird"` gives `key: "unknown"`.
  - `"an unrepaired device is never shown as fixed"`:
    - `customerStatusView("ready_for_pickup", [{ status: "received" }, { status: "unrepairable" }, { status: "ready_for_pickup" }])` equals `{ key: "unrepaired_ready", stage: null, reason: "unrepairable" }`.
    - `"delivered"` after `"cancelled"` gives `"unrepaired_collected"`.
    - A plain `ready_for_pickup` gives stage 4.
  - `"store copy is complete in both languages"`:
    - Same keys in `en` and `ar`, with no empty values.
    - Every `ar` string value contains `/[\u0600-\u06FF]/`.
    - Every `CustomerStatusKey` has a `status.` entry.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The English and Arabic wording follows spec 6.7.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `"Add customer-facing Care status wording and store copy"`.

### Task 3: Shared custom-field rules (store and staff)

**Files:**

- Create: `src/lib/care/fields.ts`
- Modify: `src/dashboard/care/intake.ts` (`missingRequiredFields` delegates to the shared rule; its signature and behaviour do not change)
- Test: `e2e/care-portal.test.mjs`, `e2e/care/care-portal.stack.mjs` (new, added to `test:care`)

**Interfaces (produces):**

- `type CareFieldDefinition` has the public catalog's field shape: `id`, `category_id`, `device_type_id`, `key`, `label_en`, `label_ar`, `data_type`, `options`, `is_required`, `min_value`, `max_value`, `max_length`, `sort_order`. `options` uses the staff catalog's `CareFieldOption` shape.
- `effectiveCareFields(input: { fields: CareFieldDefinition[]; categories: { id: string; parent_id: string | null }[]; types: { id: string; category_id: string }[]; categoryId: string | null; deviceTypeId: string | null }): CareFieldDefinition[]` mirrors `private.care_effective_field_definitions`:
  - The scope is the type's category, or the given category.
  - Type-level fields rank first, then ancestors by depth (at most 20).
  - The nearest definition wins per key.
  - The result is sorted by `sort_order`, then `key`.
- `checkCareFieldValue(field: CareFieldDefinition, value: unknown): "care_attribute_invalid" | "care_attribute_too_long" | "care_attribute_out_of_range" | null` mirrors `private.care_validate_attributes` per data type.
- `isFilledCareValue(value: unknown): boolean` and `missingRequiredCareFields(fields: CareFieldDefinition[], attributes: Record<string, unknown>): string[]`

- [ ] **Step 1: Write the failing unit tests:**
  - `"effective fields: a type override beats its category, a child category beats its parent"`: a tree root → child → grandchild with key `capacity` at root and grandchild and `grinder` at the type.
  - `"field values are checked like the database"`, one case each:
    - integer `2.5` gives `care_attribute_invalid`;
    - number below `min_value` gives `care_attribute_out_of_range`;
    - text over `max_length` gives `care_attribute_too_long`;
    - select outside `options` gives `care_attribute_invalid`;
    - multiselect given a string gives `care_attribute_invalid`;
    - boolean `"yes"` gives `care_attribute_invalid`;
    - date `"2026-13-01"` gives `care_attribute_invalid`;
    - valid values give `null`.
  - `"staff intake still reports missing required fields"`: the existing `missingRequiredFields` cases keep passing.
- [ ] **Step 2: Write the failing stack test** `"the shared field rules match the database"`:
  - Seed the tree above plus a type, using the service client and helpers from `e2e/care/stack.mjs`.
  - Compare `effectiveCareFields` (built from `care_public_catalog_internal`) with `select key, id from private.care_effective_field_definitions($1, $2)` for each category and type.
  - Run a value matrix (two per data type) through `private.care_validate_attributes` with `sql`, and expect the same error codes as `checkCareFieldValue`.
- [ ] **Step 3:** `node --test e2e/care-portal.test.mjs` and `node --test e2e/care/care-portal.stack.mjs`. Expected: FAIL.
- [ ] **Step 4:** Implement `fields.ts`. Point `intake.ts` at `isFilledCareValue`.
- [ ] **Step 5:** Both runs pass, and `node --test e2e/care-staff-ui.test.mjs` still passes.
- [ ] **Step 6:** Add `e2e/care/care-portal.stack.mjs` to `test:care` in `package.json`. Commit: `"Share Care custom-field rules between the store and staff intake"`.

### Task 4: Request draft and payload

**Files:**

- Create: `src/lib/care/request.ts`
- Test: `e2e/care-portal.test.mjs`

**Interfaces (produces):**

- **Draft type:**
  ```ts
  type CareRequestDraft = {
    device: {
      categoryId: string;
      deviceTypeId: string;
      brandId: string;
      modelId: string;
      customName: string;
      serialNumber: string;
      imei: string;
      attributes: Record<string, unknown>;
    };
    problem: { description: string; symptoms: string; startedOn: string };
    contact: {
      name: string;
      phone: string;
      email: string;
      preferredChannel: "whatsapp" | "phone" | "sms" | "email";
    };
    customerNote: string;
  };
  ```
- `type CareRequestStep = 1 | 2 | 3 | 4`
- `CARE_REQUEST_LIMITS` holds the Global Constraints values.
- `emptyCareRequestDraft(profile?: { fullName: string; phone: string; email: string }): CareRequestDraft`. The default channel is `"whatsapp"`.
- `validateCareRequestStep(step: CareRequestStep, draft: CareRequestDraft, ctx: { fields: CareFieldDefinition[]; identifiers: { imei_policy: string; serial_policy: string } | null; today: string }): { field: string; code: string }[]`
  - Codes are the database's own, from `private.care_create_repair`, `private.care_register_device` and `private.care_validate_attributes`.
  - Custom-field problems use `field = "attributes.<key>"`.
- `buildCareRequestPayload(draft: CareRequestDraft, fields: CareFieldDefinition[]): Record<string, unknown>`:
  - Always `service_mode: "drop_off"` and `terms_accepted: true`.
  - Drops empty values.
  - Keeps only attributes whose keys are in `fields`.
  - Omits `brand_id` when `model_id` is set.
  - Never includes `priority`, `store_customer_id`, `status`, `assigned_technician_id` or `device_id`.
- `stepForCareError(code: string): CareRequestStep`:
  - `care_device_*`, `care_attribute*` and `care_service_mode_unavailable` go to 1;
  - `care_problem_*` goes to 2;
  - `care_contact_*` goes to 3;
  - anything else goes to 4.
- `newCareIdempotencyKey(fill?: (bytes: Uint8Array) => void): string` returns 24 random bytes as 32 base64url characters.
- Stored draft:
  - `careDraftStorageKey(identity: string): string` returns `` `space-call:care-request:${identity}` ``.
  - `type StoredCareDraft = { identity: string; idempotencyKey: string; step: CareRequestStep; draft: CareRequestDraft }`
  - `parseStoredCareDraft(raw: string | null, identity: string): StoredCareDraft | null`

- [ ] **Step 1: Write the failing tests:**
  - `"the payload is exactly what the database expects and nothing more"`: a full draft gives a deep-equal expected object, and the forbidden keys are absent.
  - `"limits count characters like Postgres"`: a 120-emoji name passes; 121 gives `care_contact_name_invalid`.
  - `"each step reports the database's codes"`:
    - missing phone gives `care_contact_phone_required`;
    - `"abc"` gives `care_contact_phone_invalid`;
    - a future `startedOn` gives `care_problem_started_on_invalid`;
    - a required custom field gives `{ field: "attributes.grinder", code: "care_attribute_required" }`;
    - a required IMEI policy with an empty IMEI gives the database's IMEI code.
  - `"server codes send the customer back to the right step"`: the mapping table above.
  - `"idempotency keys are long and random; drafts are bound to one identity"`:
    - keys match `/^[A-Za-z0-9_-]{32}$/` and two keys differ;
    - a stored draft for `"user-a"` read as `"guest"` gives `null`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `"Add the Care request draft, validation and payload rules"`.

### Task 5: Shared Edge helper and `care-public` changes

**Files:**

- Create: `supabase/functions/_shared/care.ts`
- Modify: `supabase/functions/care-public/index.ts`, `e2e/care/edge-harness.mjs` (load `../_shared/care.ts` like `requestBody.ts`), `e2e/care-public-edge.test.mjs`, `e2e/care/care-public.stack.mjs`

**Interfaces (produces):**

- **`_shared/care.ts`:**
  - `CARE_PRODUCTION_ORIGINS`
  - `careExtraOrigins(raw: string | undefined): Set<string>`
  - `isCareOriginAllowed(origin: string, extra: Set<string>): boolean`
  - `careClientIp(req: Request): string`
  - `careIpFingerprint(ip: string): Promise<string>`
  - `CARE_SUBMIT_ERRORS: Set<string>`
  - `careAttributeField(error: { message?: string; details?: string | null }): string | null`, which returns `details` only for `care_attribute_*` messages when it matches `^[a-z][a-z0-9_]{0,63}$`.
  - All are moved unchanged from `care-public` where they exist.
- **`care-public`:**
  - `POST /functions/v1/care-public/features` is detected by the path's last segment before any body read. It returns `{ ok: true, features: { tracking, guest_requests, portal } }`.
    - It consumes only the features bucket.
    - It reads exactly `from("repair_settings").select("care_enabled, public_tracking_enabled, guest_submissions_enabled, customer_portal_enabled").maybeSingle()`.
    - Any database error returns 200 with all three false.
  - `submit` adds `field` to 422 responses.
  - `track` sets `repair.device.custom_name` to `null` when `repair.device.model` is set.

- [ ] **Step 1: Write the failing unit tests** (`e2e/care-public-edge.test.mjs`):
  - `"features: only the four flags, its own bucket, and all false on error"`. The stub db gains `.from()`. Assert:
    - the bucket key prefix is `care-public:features:` with `300`/`600`;
    - the general bucket is not consumed;
    - `care_enabled: false` turns everything off.
  - `"submit: attribute errors name the field, and only a clean key"`: details `"grinder"` gives `field: "grinder"`; details `"x; y"` gives no `field`.
  - `"track: a free-text device name is dropped when a model is known"`.
  - Replace the guard `doesNotMatch(/from\("repair_/)` with `"the only table read is the four settings flags"`: exactly one `.from(` in the source, and it is the select above.
- [ ] **Step 2: Write the failing stack tests** (`care-public.stack.mjs`):
  - `"features follows each flag and the master switch"`, using `setSettings` combinations.
  - `"anon and signed-in customers still cannot read repair_settings"`: both get zero rows or an error.
- [ ] **Step 3:** Run `node --test e2e/care-public-edge.test.mjs` and `node --test e2e/care/care-public.stack.mjs`. Expected: FAIL.
- [ ] **Step 4:** Implement. Existing `care-public` tests keep passing unchanged, apart from the replaced guard.
- [ ] **Step 5:** Run both, plus `npx deno check --node-modules-dir=none --no-config --no-lock supabase/functions/care-public/index.ts`. Expected: PASS.
- [ ] **Step 6:** Commit: `"Add Care feature flags to care-public and share its edge helpers"`.

### Task 6: `care-customer` Edge Function

**Files:**

- Create: `supabase/functions/care-customer/index.ts`, `e2e/care-customer-edge.test.mjs`, `e2e/care/care-customer.stack.mjs`
- Modify:
  - `supabase/config.toml`: `[functions.care-customer]` with `verify_jwt = true` and a comment in the `care-public` style.
  - `.github/workflows/security-pentest.yml`: add the entry to `deno check`.
  - `e2e/care/edge-harness.mjs`: export `careCustomerSource` and accept a `console` option in `loadHandler` for log capture.
  - `package.json`: add `care-customer.stack.mjs` to `test:care`.

**Interfaces (produces):** the actions, inputs, outputs, errors and limits in spec 6.5 and the Global Constraints.

- `list`:
  - Input `{ action: "list", filter: "all" | "active" | "awaiting_approval" | "ready_for_pickup" | "completed", page: integer >= 0 }`.
  - Calls `care_customer_repairs_internal` with `p_limit: 20, p_offset: page * 20`.
- `get`: input `{ action: "get", reference }`.
- `submit`: input `{ action: "submit", payload, idempotency_key }`, where the key matches `^[A-Za-z0-9_-]{32,128}$`.
- `claim`: input `{ action: "claim", reference, code }`. The reference is at most 32 characters and the code at most 64.
- Masking in `get`:
  - `contact.phone` becomes `"•••" + last 3 digits`;
  - `contact.email` becomes `first char + "•••@" + domain`;
  - `device_identifiers.serial_number` and `imei` become `"•••" + last 4` (or `"•••"` when 4 characters or fewer);
  - `device_identifiers.purchase_date` is removed.

- [ ] **Step 1: Write the failing unit tests** (`e2e/care-customer-edge.test.mjs`, stub db and stub `auth.getUser`):
  - `"untrusted origins are refused before any auth or database call"`
  - `"no bearer token: 401 authentication_required, and getUser is not called"`
  - `"an invalid session: 401 invalid_session"`
  - `"anonymous users: 403 account_required, no database call"`
  - `"the user id comes only from the verified token"`: the body carries `user_id` and `p_user_id` set to another UUID, and every RPC receives `p_user_id` equal to the token user.
  - `"the per-user bucket is consumed before the body is parsed"`
  - `"submit and claim also use their own per-user and per-IP buckets"`: exact keys and limits.
  - `"a failing rate limiter fails closed"`: 503.
  - `"list validates filter and page"`: `"x"` or `-1` gives 400; page 3 gives offset 60, limit 20.
  - `"get: someone else's repair looks like not found"`
  - `"get: the owner view is masked on the server"`: `"+961 70 123 456"` gives `"•••456"`; `"lina@example.com"` gives `"l•••@example.com"`; IMEI `"356938035643809"` gives `"•••3809"`; there is no `purchase_date`; the name stays.
  - `"submit never returns the tracking code"`: the response keys are exactly `ok, reference, status, replayed`.
  - `"submit: validation codes and field pass through, other errors are generic"`. Also `care_disabled` gives 404 `not_available`, and `care_idempotency_conflict` gives 409.
  - `"claim: every failure looks the same"`: a `null` result gives 404 `not_found`; oversized inputs give 400.
  - `"bodies over 8 KB (list) and 24 KB (submit) are refused"`
  - `"logs never contain the token, the code or the payload"`
- [ ] **Step 2: Write the failing stack tests** (`e2e/care/care-customer.stack.mjs`). They use the real handler with the local stack's `createClient`, and real JWTs from `signedInUser()`:
  - `"customers list and read only their own repairs"`
  - `"another customer gets not_found for the same reference and cannot link an owned repair"`
  - `"two customers linking the same repair at once: exactly one wins"` (`Promise.all`)
  - `"a wrong code fails, and ten failures lock linking"`: the eleventh attempt, with the right code, gives `not_found`.
  - `"linking makes the repair appear in the list; linking again is already_owned"`
  - `"banned users are refused"`, via `auth.admin.updateUserById` with `ban_duration`. Anonymous users are covered by the unit test, because the local stack has anonymous sign-in off.
  - `"each flag off reads as not_available"`
  - `"submit creates an owned requested repair without a code and replays idempotently"`
  - `"a guest key reused by a signed-in submit is a 409"`
- [ ] **Step 3:** Run both files. Expected: FAIL.
- [ ] **Step 4:** Implement `care-customer/index.ts` on the `customer-orders` pattern, with the shared helper from Task 5.
- [ ] **Step 5:** Run both files, `node --test e2e/care-customer-gate.test.mjs` (now active, not skipped) and `deno check` on the new entry. Expected: PASS.
- [ ] **Step 6:** Commit: `"Add the care-customer Edge Function for the customer portal"`.

### Task 7: Store API layer, feature hooks, Turnstile props

**Files:**

- Create: `src/lib/care/apiErrors.ts`, `src/lib/care/api.ts`, `src/components/care/useCareFeatures.ts`, `src/components/care/useCareEntries.ts`
- Modify: `src/components/customer-auth/CustomerTurnstile.tsx` (optional props `siteKey?: string`, `action?: string`)
- Test: `e2e/care-portal.test.mjs`

**Interfaces (produces):**

- **`apiErrors.ts`:**
  - `class CareApiError extends Error { status: number; code: string; field?: string; retryAfter?: number }`
  - `careApiError(status: number, body: unknown): CareApiError`. A network failure is status 0 with code `"network"`.
- **`api.ts`:** each function uses `supabase.functions.invoke`; `care-public/features` is called as a subpath.
  - `fetchCareFeatures(): Promise<CareFeatures>`
  - `fetchCareCatalog(): Promise<CareCatalog>`
  - `trackCareRepair(reference, code): Promise<CarePublicRepair>`
  - `submitGuestCareRequest(payload, idempotencyKey, turnstileToken): Promise<{ reference; status; trackingCode; replayed }>`
  - `listMyCareRepairs(filter, page): Promise<{ summary; rows: CareRepairSummary[] }>`
  - `getMyCareRepair(reference): Promise<CareOwnerRepair>`
  - `submitCareRequest(payload, idempotencyKey): Promise<{ reference; status; replayed }>`
  - `linkCareRepair(reference, code): Promise<{ reference; claimed; alreadyOwned }>`
  - Errors are thrown as `CareApiError`.
- **`useCareFeatures(): { features: CareFeatures; ready: boolean }`:**
  - React Query key `["care-features"]`, `enabled: CARE_PORTAL_BUILD_ENABLED`, `staleTime` 5 min, `retry: 0`.
  - A session-storage copy under `space-call:care-features` (`{ at, features }`, 5 min).
  - Any failure means `CARE_FEATURES_OFF`.
- **`useCareEntries(): CareEntryRules & { signedIn: boolean }`**

- [ ] **Step 1: Write the failing tests:**
  - `"API errors keep only what the UI needs"`: a 429 body with `retry_after: 120` gives `retryAfter` 120; a 422 with `field` keeps it; unknown bodies give `code: "temporarily_unavailable"`.
  - `"SMS sign-in Turnstile is unchanged"`: a source guard that `customerTurnstileSiteKey` still depends only on `VITE_CUSTOMER_TURNSTILE_ENABLED`, and that `CustomerAuthDialog.tsx` passes neither `siteKey` nor `action`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Without the new props, `CustomerTurnstile` renders exactly as before; with `action`, it passes `action` to `turnstile.render`.
- [ ] **Step 4:** `node --test e2e/care-portal.test.mjs && bun run typecheck && git checkout src/routeTree.gen.ts`. Expected: PASS.
- [ ] **Step 5:** Commit: `"Add the Care store API layer and feature hooks"`.

### Task 8: Entry points, hub and unavailable page

**Files:**

- Create: `src/routes/repairs.index.tsx`, `src/components/care/CareUnavailable.tsx`, `src/components/care/CareTrackForm.tsx`, `e2e/care/care-portal-ui.stack.mjs`, `e2e/care/care-portal-off.stack.mjs`
- Modify:
  - `src/components/SiteHeader.tsx` (utility link after "Track order"), `src/components/MobileMenu.tsx` (row after Wishlist), `src/components/SiteFooter.tsx` (link in the help column), `src/components/customer-account/AccountHome.tsx` (a "My repairs" tile after Wishlist, `portalOn` and signed in). Each entry renders only under its rule from `useCareEntries()`.
  - `e2e/care/ui-harness.mjs`:
    - `startCareUi({ env } = {})`
    - `customerPage(browser, client, opts)`, the same session injection as `staffPage` without AAL2
    - `routeCareFunctions(page, { public, customer })`, which fulfils `**/functions/v1/care-public**` and `**/functions/v1/care-customer**` with the in-Node handlers and records every request URL and body
  - `package.json`: add both new files to `test:care`.
  - `src/routeTree.gen.ts`: regenerated.

**Interfaces (produces):**

- `CareTrackForm({ initialReference?, onTracked })`, reused by Task 9.
- `CareUnavailable()`, reused by every Care route.

- [ ] **Step 1: Write the failing browser tests:**
  - `care-portal-off.stack.mjs` (default env), `"with the build switch off the store makes no Care request and shows no Care entry"`:
    - Visit `/`, `/shop` and `/account` signed in.
    - No request matches `care-`.
    - No link to `/repairs`.
    - `/repairs` shows the unavailable page.
  - `care-portal-ui.stack.mjs` (`VITE_CARE_PORTAL_ENABLED=true`):
    - `"server flags off hide every entry and direct URLs show the unavailable page"`
    - `"each flag shows only its entries"`, for tracking only, guest only, and portal only (signed in).
    - `"header, menu, footer and account render as today when features fail"`: route `features` to 503; no Care entry; no console errors.
    - `"features are fetched once per tab"`: three navigations give one request.
- [ ] **Step 2:** `node --test --test-concurrency=1 e2e/care/care-portal-off.stack.mjs e2e/care/care-portal-ui.stack.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement the route (noindex head), the components and the entry points.
- [ ] **Step 4:** Run. Expected: PASS. Also `node e2e/customer-account-home-browser.mjs` still passes.
- [ ] **Step 5:** Commit: `"Add Care entry points and the repairs hub behind feature flags"`.

### Task 9: Tracking page, head script and "Add to my account"

**Files:**

- Create: `src/routes/repairs.track.tsx`, `src/components/care/CareRepairStatus.tsx` (status banner, stage bar, timeline)
- Modify: `src/routes/__root.tsx` (`<ScriptOnce>{CARE_TRACK_FRAGMENT_SCRIPT}</ScriptOnce>` after `LANGUAGE_INIT_SCRIPT`, unconditional), `e2e/care/care-portal-ui.stack.mjs`

**Interfaces (produces):** `CareRepairStatus({ repair: CarePublicRepair | CareOwnerRepair, lang })`, reused by Task 11.

- [ ] **Step 1: Write the failing browser tests:**
  - `"tracking by link never leaves the code in a URL"`:
    - Staff create a repair (staff client, as in `care-staff-ui.stack.mjs`) and get its code.
    - `page.goto(buildCareTrackingLink(BASE_URL, ref, code))` shows the result.
    - `location.hash` is `""`.
    - `JSON.stringify(history.state)`, `location.href` and the expression `location.pathname + location.search + location.hash` (the sign-in return path) contain no code.
    - No recorded request URL or console message contains it; exactly one request body does.
  - `"the tracking page shows no personal data"`: the page text contains none of the contact name, the phone digits, the email or the IMEI.
  - `"manual tracking: forgiving input works, any miss shows one message"`: lowercase with Arabic digits finds the repair; a wrong code shows `CARE_COPY.en["track.notFound"]` and leaves no `space-call:care-track` in session storage.
  - Unit, in `e2e/care-portal.test.mjs`: `"no Care source puts the code in a query string, and Care routes are noindex"`:
    - No file in `src/lib/care/`, `src/components/care/`, `src/routes/repairs.*` or `src/routes/my-repairs*` matches ``/\?[^#"'`\s]*code=|searchParams\.(set|append)\(["']code/`` (a `code=` after `#`, as in `buildCareTrackingLink`, is allowed).
    - Every Care route file contains `noindex`.
    - `src/routes/sitemap[.]xml.ts` does not mention `repairs`.
  - `"an unrepaired device is not shown as fixed"`: staff move it through `unrepairable` to `ready_for_pickup`; the page shows the unrepaired label and no stage bar.
  - `"signed-in customers can add a tracked repair to their account"`: the button appears only with `portalOn`; after linking, session storage has no `space-call:care-track`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `"Add the Care tracking page with the fragment-only tracking link"`.

### Task 10: Request wizard

**Files:**

- Create: `src/routes/repairs.new.tsx`; in `src/components/care/request/`: `CareRequestWizard.tsx`, `DeviceStep.tsx`, `ProblemStep.tsx`, `ContactStep.tsx`, `ReviewStep.tsx`, `CareFieldControl.tsx`, `CareRequestDone.tsx`; `src/components/care/useCareRequestDraft.ts`
- Modify: `e2e/care/care-portal-ui.stack.mjs`

**Interfaces:**

- Consumes: Tasks 3, 4 and 7.
- `useCareRequestDraft(identity: string)` persists `StoredCareDraft` and resets it when the identity changes or on sign-out.

- [ ] **Step 1: Write the failing browser tests:**
  - `"a signed-in customer requests a repair for a non-phone device with nested custom fields"`:
    - Seed Home appliances, then Coffee machines, then type Espresso machine.
    - Fields: a required select at the parent, a number with a min and max, a boolean, and a multiselect.
    - After sending, the done screen shows the reference and no code.
    - The database has a `requested` repair owned by the user with those attributes.
  - `"a guest request with Turnstile shows the code once and its link tracks it"`:
    - `window.turnstile` is stubbed with `addInitScript`.
    - Copy link reads the clipboard; opening the link tracks the repair.
  - `"a server field error returns to its step and field"`: route `submit` to a 422 with `field: "grinder"`; step 1 is shown and the control has `aria-invalid="true"` and focus.
  - `"an expired session keeps the draft"`: route a 401 once; the sign-in prompt shows; after sign-in the same answers are back.
  - `"a 409 offers a new request"`
  - `"signing out clears the draft"`
  - `"a double tap sends one request"`
  - `"refresh after success neither resends nor shows the code"`
  - `"a deactivated category sends the customer back to step 1 with answers kept"`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the wizard. The guest path is shown only with `guestOn` and uses `<CustomerTurnstile siteKey={careTurnstileSiteKey} action="care_submit" />`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `"Add the Care repair request wizard for customers and guests"`.

### Task 11: My repairs, detail and linking

**Files:**

- Create: `src/routes/my-repairs.tsx`, `src/routes/my-repairs_.$reference.tsx`, `src/components/care/CareLinkForm.tsx`, `src/components/care/CareRepairCard.tsx`
- Modify: `src/components/customer-account/AccountHome.tsx` (tile hint from the list summary; hidden on failure), `e2e/care/care-portal-ui.stack.mjs`

- [ ] **Step 1: Write the failing browser tests:**
  - `"linking a counter repair adds it to My repairs; another customer cannot see or link it"`
  - `"the detail page shows the contact and identifiers only partly"`: `•••456` and `•••3809` are visible; the full phone and IMEI are absent.
  - `"filters count from the database and load more pages of 20"`: 25 repairs give 20, then 25 after "Load more".
  - `"the account renders as today when the repairs list fails"`: route `list` to 503; the tile is hidden and every other account section is present.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `"Add My repairs with account linking"`.

### Task 12: Staff tracking-code dialog

**Files:**

- Modify:
  - `src/dashboard/components/care/CareSecretDialog.tsx`: new props `contactPhone: string | null` and `trackingOn: boolean`.
  - `src/dashboard/pages/care/CareIntakePage.tsx` and `src/dashboard/pages/care/CareRepairPage.tsx`: pass the phone and `CARE_PORTAL_BUILD_ENABLED && settings.care_enabled && settings.public_tracking_enabled`, from `getCareSettings()`.
  - `src/dashboard/components/care/CareReasonDialog.tsx`: the hint under the customer message.
  - `src/dashboard/care/i18n.ts`: the Arabic for every new string.
  - `e2e/care/care-portal-ui.stack.mjs`, `e2e/care/care-staff-ui.stack.mjs`.

**Interfaces:** consumes `buildCareTrackingLink`, `careWhatsAppRecipient` and `careWhatsAppChatUrl` from Task 1, with `SITE_URL` from `src/lib/seo.ts`.

- [ ] **Step 1: Write the failing browser tests:**
  - In `care-portal-ui` (switch on), `"staff Copy link and WhatsApp give the link and the chat, never the code in a URL"`:
    - Grant clipboard permissions and record `window.open` with `addInitScript`.
    - Copy link puts exactly the tracking link on the clipboard.
    - WhatsApp copies the same link and opens `https://wa.me/96170123456` with no `?`.
    - A phone of `"12345"` opens nothing and shows the paste message.
  - The suggested message has its own copy button and contains the reference and the link.
    - The printed slip HTML contains `spacecallapp.store/repairs/track`.
  - In `care-portal-ui` with `public_tracking_enabled` off: `"the dialog says online tracking is off"`; no link buttons and no address on the slip.
  - In `care-staff-ui` (switch off): `"with the build switch off the dialog offers no link"`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Open the chat with `window.open(url, "_blank", "noopener,noreferrer")`.
- [ ] **Step 4:** Run, plus `node --test e2e/care-staff-ui.test.mjs` (Arabic coverage for the new strings). Expected: PASS.
- [ ] **Step 5:** Commit: `"Let staff copy or WhatsApp the Care tracking link"`.

### Task 13: Quality pass, regression, documentation, PR

**Files:**

- Modify: `e2e/care/care-portal-ui.stack.mjs`, `.env.example`, `docs/space-call-care-technical-blueprint.md` (Appendix C: the portal as built)

- [ ] **Step 1: Write the quality tests** `"Care pages work in both languages on phones and desktops"`. For the hub, the tracking result, each wizard step, My repairs and the detail page, in `en`/`ar` at 390 px and 1440 px:
  - `scrollWidth <= innerWidth`, including with a 160-character Arabic-and-emoji device name;
  - no console message containing `Hydration`;
  - every input has an accessible name;
  - Tab from the first field reaches Next.
  - With owner decision 3: `@axe-core/playwright` reports no `serious` or `critical` violations.
- [ ] **Step 2:** Run, fix any failures, and save "after" screenshots. Compare them with Task 0 using the scratchpad compare script. With Care off, the header, menu, footer and account must be pixel-identical.
- [ ] **Step 3: Full regression.** Expected: everything passes (`test:ssr` sandbox-limited as in Task 0).
  - `bun run typecheck` (commit `routeTree.gen.ts` only with route changes), `bun run lint` (0 errors), `bun run test:unit`, `bun run build`
  - commerce acceptance, `bun run test:care`, `node e2e/customer-account-home-browser.mjs`
  - `deno check` for both Care functions
  - Gitleaks over the new commits
- [ ] **Step 4:** Document both new variables in `.env.example` and write blueprint Appendix C.
- [ ] **Step 5:** Commit and push. Update the PR #751 body with a Phase 2 section, the test table, risks and production steps. Do not mark it ready or merge.

### Task M (only if the owner approves decision 1 and/or 2)

**Files:**

- Create: `supabase/migrations/20261221090000_care_phase2_portal.sql`, `supabase/rollbacks/20261221090000_care_phase2_portal.down.sql`, `e2e/care/care-phase2.stack.mjs`
- Modify: the Phase 1 static guard tests to include the new file; `care-customer` and staff setup where noted below.

**Interfaces:**

- **Decision 1:**
  - `public.care_unlink_repair(p_repair_id uuid, p_expected_version integer, p_reason text)`: `care.manage`, the AAL2 gate, a required reason, and `IS DISTINCT FROM` for the version check. It clears `customer_user_id` and adds an `account_unlinked` history entry that is not customer-visible.
  - `create or replace` of `care_claim_repair_internal`: a new successful link also re-issues the tracking credential (the old link stops working). Its response does not change.
  - Staff: an "Unlink from customer account" action on the repair page.
- **Decision 2:**
  - `repair_field_definitions.ask_customer boolean not null default false`.
  - `care_public_catalog_internal` returns only fields with `ask_customer`.
  - Required checks for `guest` and `customer` submissions cover only those fields; staff intake is unchanged.
  - Staff: an "Ask the customer" switch in Repair setup.

- [ ] **Step 1:** Write failing stack tests:
  - unlink by `care.manage` only, recorded, with the version checked;
  - after a link the old code gives `not_found`;
  - a customer can send a request while a staff-only required field is unset, and staff intake still requires it;
  - the rollback removes everything.
- [ ] **Step 2:** Implement the migration and rollback; never edit Phase 1 files.
- [ ] **Step 3:** Run `test:care` and the static guards. Expected: PASS.
- [ ] **Step 4:** Commit: `"Let staff unlink Care repairs and choose which fields customers are asked"`.

## Acceptance criteria

| Requirement                                     | Accepted when                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1. Token only after `#`                         | Task 1 link tests and Task 9 "never leaves the code in a URL"; WhatsApp URL has no query (Tasks 1, 12) |
| 2. Copy Link and WhatsApp                       | Task 12 browser tests                                                                                  |
| 3. Manual fallback                              | Task 9 manual tracking test; hub form (Task 8)                                                         |
| 4. No personal data in public tracking          | Task 5 `custom_name` test, Task 9 "no personal data"                                                   |
| 5. Secure linking                               | Task 6 unit and stack tests (ownership, concurrency, lock, banned, anonymous) and Task 11              |
| 6. Phase 1 boundaries, no unnecessary migration | No migration outside Task M; Task 5 `repair_settings` still unreadable; gate test active               |
| 7. Consistent flags                             | Task 1 rules; Task 8 per-flag and build-off tests; Task 12 dialog rules                                |
| 8. Store intact                                 | Task 0 vs Task 13 regression suite and identical Care-off screenshots                                  |
| 9. Mobile-first, accessible, resilient          | Task 13 sweep; Tasks 10–11 error, expiry and retry tests; rate-limit tests in Tasks 5–6                |
| 10. Tests                                       | Every task above; full regression in Task 13                                                           |
