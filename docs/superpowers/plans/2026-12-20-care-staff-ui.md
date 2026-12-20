# Care Staff Interface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Care staff interface (queue, repair detail, intake, catalog setup, team and settings) to the existing dashboard on top of the Phase 1 RPCs.

**Architecture:** Pure, framework-free Care logic in `src/dashboard/care/` (unit-tested with `node --test`), one data module `src/dashboard/data/care.ts`, one access context, and five lazy pages registered in the existing route registry under a new "Repairs" navigation group. Care stays hidden unless `care_my_access()` returns capabilities; the server stays the authority for every action.

**Tech Stack:** React 19, wouter, Tailwind 4, lucide-react, sonner, `@supabase/supabase-js` 2.119.2, node:test, Playwright on the local Supabase stack.

**Spec:** `docs/superpowers/specs/2026-12-20-care-staff-ui-design.md`

## Global Constraints

- No new migration; no change to `user_roles`, `getDashboardRole()`, the dashboard gate or MFA.
- `src/integrations/supabase/types.ts` is not regenerated; Care calls go through `src/dashboard/data/care.ts` only.
- Existing navigation groups, their order and items, existing route paths and pages stay unchanged.
- Care strings in English with Arabic in `careArabic`; layouts use logical properties (`ps-`, `pe-`, `start-`, `end-`, `rtl:rotate-180`).
- The tracking secret is shown once and never stored (no `localStorage`, `sessionStorage`, URL or log).
- Customer-facing switches (`public_tracking_enabled`, `guest_submissions_enabled`, `customer_portal_enabled`, `pickup_enabled`, `terms_version`) are read-only in the interface.
- Pure modules in `src/dashboard/care/*.ts` use relative imports only, `import type` for types, no enums.
- Commits end with the session's attribution lines; no force-push.

## Review Focus

1. Production without Care migrations: `care_my_access` fails, Care must stay hidden with no retries or console noise → Task 1 `parseCareAccess` tests, Task 3 provider fails closed.
2. Two staff edit the same repair: stale version must show the conflict message and reload, never overwrite → Task 5 browser step.
3. Double-clicked or retried intake must create one repair → Task 6 browser step (same idempotency key).
4. Session expiry while on a Care page: an auth error must hand over to the existing sign-in flow → Task 2 `isCareAuthError` tests, Task 3 data layer dispatches the existing auth event.
5. Arabic on a phone: no horizontal page overflow on Care pages → Task 9 browser step checks `scrollWidth <= innerWidth` at 390 px in Arabic.

---

### Task 1: Care domain rules

**Files:**

- Create: `src/dashboard/care/domain.ts`
- Test: `e2e/care-staff-ui.test.mjs`

**Interfaces:**

- Produces:
  - `CARE_STATUSES` (13 statuses, server order), `type CareStatus`
  - `CARE_CAPABILITIES`, `type CareCapability`
  - `type CareTab = "new" | "active" | "awaiting_customer" | "ready" | "closed" | "all"`, `CARE_TABS: CareTab[]`, `statusesForTab(tab: CareTab): CareStatus[] | null` (`null` for `all`)
  - `type CareArea = "queue" | "detail" | "intake" | "setup" | "settings"`, `CARE_HREFS = { queue: "/dashboard/care", intake: "/dashboard/care/new", setup: "/dashboard/care/setup", settings: "/dashboard/care/settings" }`, `careRepairHref(id: string): string`
  - `hasCareCapability(caps: readonly string[], cap: CareCapability): boolean` (`care.admin` implies all)
  - `canUseCareArea(caps: readonly string[], area: CareArea): boolean`
  - `canSeeCareHref(href: string, caps: readonly string[]): boolean` (true for any non-Care href)
  - `type CareTransitionRule = { from_status: string; to_status: string; required_capability: string; requires_reason: boolean; customer_visible: boolean; is_active: boolean }`
  - `availableTransitions(rules: CareTransitionRule[], repair: { status: string; hold_from_status: string | null; received_at: string | null }, caps: readonly string[], assignedToMe: boolean): { to: CareStatus; requiresReason: boolean }[]`
  - `CARE_STAFF_PRESETS: { id: "admin" | "manager" | "reception" | "technician" | "accountant"; capabilities: CareCapability[] }[]`, `presetForCapabilities(caps: readonly string[]): string` (preset id or `"custom"`)
  - `canAssignTechnician(caps)`, `canManageTracking(caps)`: booleans
  - `type CareAccess = { status: "loading" | "ready" | "unavailable"; capabilities: CareCapability[] }`, `parseCareAccess(raw: unknown): CareAccess`

- [ ] **Step 1: Write the failing tests** in `e2e/care-staff-ui.test.mjs` (import from `../src/dashboard/care/domain.ts`):
  - `"every status belongs to exactly one queue tab"`: the union of `statusesForTab` over the five non-`all` tabs equals `CARE_STATUSES` with no duplicates; `statusesForTab("new")` is `["requested"]`; `statusesForTab("closed")` is `["delivered", "cancelled"]`; `statusesForTab("all")` is `null`.
  - `"statuses match the database list"`: `CARE_STATUSES` equals the array literal in `private.care_statuses()` read from `supabase/migrations/20261219200100_care_phase1_repairs.sql`.
  - `"area visibility follows capabilities"`: `[]` sees nothing; `["care.technician"]` sees queue and detail only; `["care.reception"]` adds intake; `["care.manage"]` sees queue, detail, intake, setup; `["care.admin"]` sees all five; `canSeeCareHref("/dashboard/orders", [])` is true; `canSeeCareHref("/dashboard/care", [])` is false; `canSeeCareHref("/dashboard/care/settings", ["care.manage"])` is false.
  - `"transitions follow the seeded rules"`: parse the `insert into public.repair_status_transitions` rows from the repairs migration into rules; then
    - reception on `requested` gets `received` and `cancelled` (reason required);
    - technician on `received` gets nothing when `assignedToMe` is false, and `inspection` and `on_hold` when true;
    - manager on `quality_control` gets `in_repair` and `ready_for_pickup`;
    - `on_hold` with `hold_from_status: "in_repair"` offers only `in_repair` and `cancelled` to a manager;
    - `cancelled` with `received_at: null` offers nothing;
    - inactive rules are never offered.
  - `"presets map to the blueprint bundles"`: manager is `["care.manage", "care.reception", "care.reports"]`, accountant is `["care.finance", "care.reports"]`; `presetForCapabilities(["care.reports", "care.manage", "care.reception"])` is `"manager"`; `["care.technician", "care.finance"]` is `"custom"`.
  - `"access parsing fails closed"`: `parseCareAccess(null)`, `parseCareAccess("x")`, `parseCareAccess({})` and `parseCareAccess({ capabilities: "care.admin" })` are `{ status: "unavailable", capabilities: [] }`; `parseCareAccess({ capabilities: ["care.admin", "root"] })` is `{ status: "ready", capabilities: ["care.admin"] }`.

- [ ] **Step 2: Run and see them fail**
      Run: `node --test e2e/care-staff-ui.test.mjs`
      Expected: FAIL, cannot find module `domain.ts`.

- [ ] **Step 3: Implement `src/dashboard/care/domain.ts`**
      Tabs: new = requested; active = received, inspection, waiting_parts, in_repair, quality_control, on_hold, rejected, unrepairable; awaiting_customer = awaiting_approval; ready = ready_for_pickup; closed = delivered, cancelled. Areas: queue and detail need any capability; intake needs reception or manage; setup needs manage; settings needs admin. `availableTransitions` mirrors `private.care_transition_status_impl`: managers (admin or manage) get every active rule from the status; others need `required_capability` in caps, and technician rules need `assignedToMe`; then apply the on-hold and never-received-cancelled gates.

- [ ] **Step 4: Run and see them pass**
      Run: `node --test e2e/care-staff-ui.test.mjs`
      Expected: all tests pass.

- [ ] **Step 5: Commit** `src/dashboard/care/domain.ts`, `e2e/care-staff-ui.test.mjs` ("Add Care staff domain rules").

### Task 2: Intake rules, error messages and Arabic strings

**Files:**

- Create: `src/dashboard/care/intake.ts`, `src/dashboard/care/messages.ts`, `src/dashboard/care/i18n.ts`
- Test: `e2e/care-staff-ui.test.mjs`

**Interfaces:**

- Produces:
  - `type CareIntakeDraft` with `storeCustomerId: string | null`, `contact { name, phone, email, preferredChannel: "" | "phone" | "whatsapp" | "email" | "sms" }`, `device { categoryId, deviceTypeId, brandId, modelId, customName, serialNumber, imei, description, attributes: Record<string, unknown> }`, `problem { description, category, symptoms, startedOn }`, `conditionNotes: string`, `accessories: string[]`, `customerNote: string`, `priority: "low" | "normal" | "high" | "urgent"`
  - `emptyIntakeDraft(): CareIntakeDraft`
  - `validateIntakeDraft(draft: CareIntakeDraft, today: string): { field: string; code: string }[]` (codes are the server's `care_*` codes)
  - `buildIntakePayload(draft: CareIntakeDraft): Record<string, unknown>`
  - `careErrorMessage(code: string, lang: "en" | "ar"): string`, `isCareAuthError(error: { code?: string; message?: string }): boolean`
  - `careArabic: Record<string, string>`

- [ ] **Step 1: Write the failing tests:**
  - `"intake validation mirrors the server limits"`:
    - empty draft → `care_contact_name_required`, `care_contact_required`, `care_problem_description_required`, `care_device_category_invalid`;
    - name of 121 characters → `care_contact_name_invalid`; phone of 33 → `care_contact_phone_invalid`; email of 201 → `care_contact_email_invalid`;
    - description of 4001 → `care_problem_description_invalid`; symptoms of 2001 → `care_problem_symptoms_invalid`;
    - `startedOn` tomorrow → `care_problem_started_on_invalid`;
    - 51 accessories or one of 121 characters → `care_intake_accessories_invalid`;
    - `customerNote` of 2001 → `care_customer_note_invalid`; `customName` of 161 → `care_device_name_invalid`;
    - a store customer with no phone or email is valid.
  - `"intake payload uses the server's field names"`: `buildIntakePayload` of a filled draft has exactly the keys `contact, problem, intake, device, priority, service_mode, customer_note` plus `store_customer_id` when linked. It contains `contact.preferred_channel`, `problem.started_on`, `intake.condition` = `{ notes }` and `intake.accessories`, `device.category_id`, `device.device_type_id`, `device.attributes`, and `service_mode: "drop_off"`. Empty strings are omitted, never sent as `""`.
  - `"every Care error code has English and Arabic text"`: every `message = 'care_…'` code in the three migrations returns a non-generic message in both languages, and the two differ.
  - `"auth failures hand over to sign-in"`: `isCareAuthError({ code: "PGRST301" })`, `isCareAuthError({ message: "care_authentication_required" })` and `isCareAuthError({ message: "JWT expired" })` are true; `isCareAuthError({ message: "care_permission_denied" })` is false.
  - `"every Care interface string has Arabic"`: every `t("…")` literal in `src/dashboard/pages/care/*.tsx` and `src/dashboard/components/care/*.tsx`, and every label, eyebrow, title and description of the `care-*` routes in `src/dashboard/config/routes.tsx`, is a key of `careArabic`. The test passes vacuously until those files exist and guards them from then on.

- [ ] **Step 2: Run and see them fail**
      Run: `node --test e2e/care-staff-ui.test.mjs`
      Expected: FAIL on the missing modules.

- [ ] **Step 3: Implement the three modules.**
  - Limits come from `private.care_create_repair` and `private.care_register_device` in the repairs migration: name 1–120, phone ≤32, email ≤200, description 1–4000, category ≤80, symptoms ≤2000, condition notes ≤4000, accessories ≤50 of 1–120, customer note ≤2000, custom name ≤160, serial ≤120, device description ≤2000, category required.
  - `careErrorMessage` falls back to a generic "Something went wrong" / "حدث خطأ" for unknown codes.

- [ ] **Step 4: Run and see them pass** (same command).

- [ ] **Step 5: Commit** the three modules and the test ("Add Care intake rules, error messages and Arabic text").

### Task 3: Data layer and access context

**Files:**

- Create: `src/dashboard/data/care.ts`, `src/dashboard/care/CareAccessContext.tsx`
- Test: `e2e/care-staff-ui.test.mjs`

**Interfaces:**

- Consumes: `parseCareAccess`, `CareTransitionRule`, `isCareAuthError` (Tasks 1–2); `supabase` from `@/integrations/supabase/client`; `DASHBOARD_AUTH_REQUIRED_EVENT` from `@/dashboard/data/catalog`.
- Produces (all async, all throw `CareError` with `code` and `detail` on failure):
  - `class CareError extends Error { code: string; detail: string }`
  - `getCareAccess(): Promise<CareAccess>` (never throws; any failure gives `unavailable`)
  - `listCareRepairs(filters: CareListFilters, page: number, pageSize: number): Promise<CareRepairPage>` with `CareListFilters = { statuses?: CareStatus[]; search?: string; priority?: string; category_id?: string; from?: string; to?: string; sort?: string }` and `CareRepairPage = { total, page, pageSize, rows: CareRepairRow[] }`
  - `countCareTabs(filters: Omit<CareListFilters, "statuses">): Promise<Record<CareTab, number>>`
  - `getCareRepair(id: string): Promise<CareRepairDetail>` (`repair`, `device`, `history`, `assignments`, `internalNotes`, `tracking`)
  - `transitionCareRepair({ repairId, toStatus, expectedVersion, reason, customerMessage, internalNote })`, `assignCareTechnician({ repairId, technicianUserId, expectedVersion, reason })`: both `Promise<CareRepairDetail>`
  - `addCareNote(repairId, body): Promise<void>`
  - `rotateCareTracking(repairId, reason?): Promise<{ reference: string; trackingSecret: string }>`
  - `revokeCareTracking(repairId, reason?): Promise<void>`
  - `createCareRepair(payload, idempotencyKey): Promise<{ id, reference, status, trackingSecret, replayed }>`
  - `listCareTransitionRules(): Promise<CareTransitionRule[]>`
  - `loadCareCatalog(): Promise<CareCatalog>` (`categories`, `types`, `brands`, `models`, `fields`)
  - `getCareDeviceFields(categoryId, deviceTypeId | null): Promise<CareFieldDefinition[]>`
  - `saveCareCatalogEntry(kind: "category" | "type" | "brand" | "model" | "field", id: string | null, payload): Promise<Record<string, unknown>>`
  - `listCareStaff(): Promise<CareStaffMember[]>`
  - `saveCareStaff({ userId, displayName, capabilities, isActive }): Promise<CareStaffMember>`
  - `listDashboardStaffForCare(): Promise<{ userId: string; role: string }[]>`
  - `getCareSettings(): Promise<CareSettings>`, `updateCareSettings(changes, expectedVersion): Promise<CareSettings>`
  - `CareAccessProvider({ children })` and `useCareAccess(): CareAccess` (initial `{ status: "loading", capabilities: [] }`)

- [ ] **Step 1: Write the failing tests:**
  - `"the browser calls only Care functions granted to signed-in users"`: every `rpc("…")` name in `src/dashboard/data/care.ts` is `care_my_access` or appears in a `grant execute on function … to authenticated;` block of the Care migrations as `public.<name>(`. No name ends in `_internal`.
  - `"the browser reads only Care tables it may select"`: every `from("…")` in the file is a table in `grant select on table … to authenticated;` blocks of the Care migrations, or `user_roles`.
  - `"the tracking secret is never stored"`: `src/dashboard/data/care.ts`, `src/dashboard/care/*.ts*`, `src/dashboard/pages/care/*` and `src/dashboard/components/care/*` contain no `localStorage`, `sessionStorage`, `console.` or `writePreference`.

- [ ] **Step 2: Run and see them fail** (the file does not exist yet).

- [ ] **Step 3: Implement both files.**
  - Access the untyped Care names through `supabase as unknown as SupabaseClient` (type import from `@supabase/supabase-js`), wrapped in two private helpers `careRpc<T>(name: CareRpcName, args)` and `careTable(name: CareTableName)`, with string-literal unions of the allowed names.
  - On an auth error (`isCareAuthError`), dispatch `new Event(DASHBOARD_AUTH_REQUIRED_EVENT)` before throwing.
  - Map snake_case rows to camelCase types at this boundary only.

- [ ] **Step 4: Run** `node --test e2e/care-staff-ui.test.mjs` **and** `bun run typecheck`. Expected: pass.

- [ ] **Step 5: Commit** ("Add the Care data layer and access context").

### Task 4: Care section shell and repairs queue

**Files:**

- Create:
  - `src/dashboard/pages/care/CareQueuePage.tsx`
  - `src/dashboard/components/care/CareStatusBadge.tsx`
  - `src/dashboard/components/care/CareUnavailable.tsx`
  - `e2e/care/care-staff-ui.stack.mjs`
  - `e2e/care/ui-harness.mjs`
- Modify:
  - `src/dashboard/config/routes.tsx` (route `care-queue`, group `{ label: "Repairs", items: ["Repairs", "New repair", "Repair setup", "Repair settings"] }` appended last)
  - `src/dashboard/App.tsx` (wrap `DashboardLayout` in `CareAccessProvider` inside `DashboardIdentityProvider`)
  - `src/dashboard/components/layout/DashboardSidebar.tsx` (icons `Wrench`, `ClipboardPlus`, `Shapes`, `ShieldCheck`; filter items with `canSeeCareHref`; skip sections left empty)
  - `src/dashboard/components/layout/DashboardCommandCenter.tsx` and `src/dashboard/components/layout/DashboardSectionLinks.tsx` (same filter; Care workflow `["care", "care/new", "care/setup", "care/settings"]`)
  - `src/dashboard/i18n.ts` (spread `careArabic` before `dashboardUiArabic`)
  - `package.json` (`test:care` adds `e2e/care/care-staff-ui.stack.mjs`)
- Test: `e2e/care-staff-ui.test.mjs`, `e2e/care/care-staff-ui.stack.mjs`

**Interfaces:**

- Consumes: Tasks 1–3.
- Produces:
  - `ui-harness.mjs` exports `startCareUi(): Promise<{ browser, close() }>`, which starts `e2e/helpers/commerce-dev-server.mjs` on port 5173 and launches Chromium (executable from `PLAYWRIGHT_CHROMIUM_EXECUTABLE` when set).
  - It also exports `staffPage(browser, client, { lang, mobile }): Promise<Page>`, which injects the client's AAL2 session under `sb-localhost-auth-token` and sets `spacecall-language`.
  - And `snap(page, name)`, which saves to `CARE_SCREENSHOT_DIR` when set.
  - `CareStatusBadge({ status })`, `CareUnavailable()`.

- [ ] **Step 1: Write the failing regression tests** in `e2e/care-staff-ui.test.mjs`:
  - `"existing navigation groups are unchanged"`: the first six `NAVIGATION_GROUPS` entries in `routes.tsx` equal the six groups at `main` (labels and items copied verbatim into the test), and "Repairs" is the seventh.
  - `"Care routes are lazy and namespaced"`: each Care page is loaded with `lazyPage(() => import("@/dashboard/pages/care/…"))`, every Care path starts with `/dashboard/care`, and no existing `path:` value changed (the list from `e2e/dashboard-route-registry-lazy-loading.test.mjs` is still present).
  - `"every navigation consumer filters Care"`: the sidebar, command center and section links each call `canSeeCareHref` and `useCareAccess`.

- [ ] **Step 2: Write the failing browser test** `e2e/care/care-staff-ui.stack.mjs` (node:test, uses `e2e/care/stack.mjs`):
  - `"staff without Care see no Care entry and existing pages still load"`: an editor at AAL2 sees no "Repairs" group in the sidebar; `/dashboard/orders` renders its heading; `/dashboard/care` shows the unavailable panel.
  - `"the queue lists repairs by tab with counts"`: an admin at AAL2 sees the "Repairs" group. Seed with Care on (`setSettings`), one category, and two repairs through `care_create_repair_request`, one of them moved to `received`. Then the New tab shows count 1 and the received repair is under In progress. Searching the reference finds it, and the row opens `/dashboard/care/repairs/<id>`.

- [ ] **Step 3: Run and see them fail**
      Run: `node --test e2e/care-staff-ui.test.mjs`. Then, with the local stack up, run `node -r <preload> --test e2e/care/care-staff-ui.stack.mjs`.
      Expected: FAIL, missing route, group and filters.

- [ ] **Step 4: Implement** the queue page:
  - Follow the `CustomersPage` structure: `PageHeader`, request-version guard, `useDashboardQueryState` for `tab`, `search`, `priority`, `category`, `sort` and `page`, `DashboardResponsiveTable`, empty and error states.
  - Add the `care_enabled` off banner, and the unavailable panel when `canUseCareArea(caps, "queue")` is false.

- [ ] **Step 5: Run** both tests, then `bun run test:unit` and `bun run typecheck`. Expected: pass.

- [ ] **Step 6: Commit** ("Add the Care repairs queue to the dashboard").

### Task 5: Repair detail

**Files:**

- Create:
  - `src/dashboard/pages/care/CareRepairPage.tsx`
  - `src/dashboard/components/care/CareSecretDialog.tsx`
  - `src/dashboard/components/care/CareReasonDialog.tsx`
- Modify: `src/dashboard/config/routes.tsx` (route `care-repair`, `pattern(/^\/dashboard\/care\/repairs\/([^/]+)$/, ["id"])`, render passes `id`)
- Test: `e2e/care/care-staff-ui.stack.mjs`

**Interfaces:**

- Consumes: `getCareRepair`, `listCareTransitionRules`, `availableTransitions`, `transitionCareRepair`, `assignCareTechnician`, `listCareStaff`, `addCareNote`, `rotateCareTracking`, `revokeCareTracking`, `careErrorMessage`.
- Produces:
  - `CareSecretDialog({ reference, secret, onClose })`: shows the secret once, with copy and print.
  - `CareReasonDialog({ title, requireReason, onSubmit({ reason, customerMessage, internalNote }), onClose })`.

- [ ] **Step 1: Add failing browser tests:**
  - `"staff move a repair through its lifecycle"`: the admin opens the received repair. It offers "Start inspection" but not "Delivered". Choosing "Cancel" opens the reason dialog and refuses an empty reason. Moving to inspection updates the badge and adds a timeline entry.
  - `"notes, assignment and tracking"`: adding a note shows it. Assigning the technician (an editor granted `care.technician` through `care_save_staff`) shows them as current; reassigning needs a reason. Rotating the secret shows a new secret once, and closing the dialog removes it from the DOM.
  - `"a stale version shows the conflict message"`: change the repair's version through SQL while the page is open, then act. Expect the conflict text, and the page reloads to the new status.

- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement** the page and dialogs per spec §6.3.
- [ ] **Step 4: Run and see them pass**; `bun run typecheck`.
- [ ] **Step 5: Commit** ("Add the Care repair detail page").

### Task 6: Intake

**Files:**

- Create:
  - `src/dashboard/pages/care/CareIntakePage.tsx`
  - `src/dashboard/components/care/CareFieldInput.tsx` (one dynamic field by `data_type`)
- Modify: `src/dashboard/config/routes.tsx` (route `care-intake`, nav label "New repair")
- Test: `e2e/care/care-staff-ui.stack.mjs`

**Interfaces:**

- Consumes: `emptyIntakeDraft`, `validateIntakeDraft`, `buildIntakePayload`, `loadCareCatalog`, `getCareDeviceFields`, `createCareRepair`, `listDashboardCustomers`, `CareSecretDialog`.
- Produces: `CareFieldInput({ field, value, onChange, lang })`.

- [ ] **Step 1: Add failing browser tests:**
  - `"reception receives a device"`: a receptionist (editor plus `care.reception`) fills a walk-in contact and picks category and type. The type's required custom field blocks submit until filled; the IMEI input appears only for a type with `imei_policy` not `hidden`. Submit shows the reference and secret once; the repair is `requested` in the queue.
  - `"a double submit creates one repair"`: double-click submit; count `repair_requests` with that contact name through SQL; expect exactly 1.
  - `"a technician cannot open intake"`: the technician sees the unavailable panel on `/dashboard/care/new`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement** per spec §6.2 (idempotency key from `crypto.randomUUID()` twice, held per draft, and replaced after success).
- [ ] **Step 4: Run and see them pass**; `bun run typecheck`.
- [ ] **Step 5: Commit** ("Add Care device intake").

### Task 7: Catalog setup

**Files:**

- Create: `src/dashboard/pages/care/CareSetupPage.tsx`
- Modify: `src/dashboard/config/routes.tsx` (route `care-setup`, nav label "Repair setup")
- Test: `e2e/care/care-staff-ui.stack.mjs`

- [ ] **Step 1: Add a failing browser test** `"managers build the device catalog"`: a manager creates a category (Arabic and English names, slug), a type with IMEI policy `required`, a brand, a model, and a `select` field with two options, all through the page. Each appears in its tab. A duplicate slug shows a readable error. Deactivating the type hides it from intake. A receptionist sees the unavailable panel.
- [ ] **Step 2: Run and see it fail.**
- [ ] **Step 3: Implement** per spec §6.4, using `loadCareCatalog` and `saveCareCatalogEntry`. Map `23505` to "already used" and `23514` to "check the values".
- [ ] **Step 4: Run and see it pass**; `bun run typecheck`.
- [ ] **Step 5: Commit** ("Add Care catalog setup").

### Task 8: Team and settings

**Files:**

- Create: `src/dashboard/pages/care/CareSettingsPage.tsx`
- Modify: `src/dashboard/config/routes.tsx` (route `care-settings`, nav label "Repair settings")
- Test: `e2e/care/care-staff-ui.stack.mjs`

- [ ] **Step 1: Add failing browser tests:**
  - `"admins manage Care staff with presets"`: the admin adds an editor from the dashboard staff list as Technician, and it appears with the Technician preset. Deactivating them removes the Care section from that user's next page load.
  - `"only the staff switch and internal settings are editable"`: turning `care_enabled` off shows the intake banner on the queue. The customer-facing switches are disabled inputs reading "Off". A stale settings version shows the conflict message.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement** per spec §6.5.
- [ ] **Step 4: Run and see them pass**; `bun run typecheck`.
- [ ] **Step 5: Commit** ("Add Care team and settings").

### Task 9: Technician scope, Arabic and mobile, verification and documentation

**Files:**

- Modify: `e2e/care/care-staff-ui.stack.mjs`, `docs/space-call-care-technical-blueprint.md` (Appendix B: staff interface)

- [ ] **Step 1: Add failing-first browser tests:**
  - `"technicians see only their repairs and actions"`: the technician's queue lists only the assigned repair. A direct link to another repair shows "not found". Their actions are technician transitions only, with no assign or tracking controls.
  - `"Arabic phone layout"`: at 390×844 in Arabic, the queue, detail and intake pages have `dir="rtl"` and `document.documentElement.scrollWidth <= innerWidth`, and the sidebar group reads "الصيانة".
- [ ] **Step 2: Run, fix anything they expose, and run again until green.**
- [ ] **Step 3: Full verification:**
  - Run `bun run typecheck`, `bun run lint`, `bun run test:unit`, `bun run build`.
  - Run `bun run test:care` and the commerce acceptance on a fresh stack.
  - Run Gitleaks over the new commits.
  - Expected: all pass, with lint warnings no higher than before.
- [ ] **Step 4: Screenshots** with `CARE_SCREENSHOT_DIR` set: the same views as the "before" set, plus every Care page in English and Arabic, desktop and mobile.
- [ ] **Step 5: Documentation:** Appendix B in the blueprint (what the interface covers, access rules, what remains out).
- [ ] **Step 6: Commit and push**; update the PR #751 body.
