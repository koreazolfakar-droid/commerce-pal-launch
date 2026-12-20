# Space Call Care, Phase 2: customer portal (design)

Status: proposed for owner review, revised after an independent design
audit (Appendix A). Nothing here is built yet. Code starts only after the
owner approves this document and the implementation plan.

## 1. Intent

Customers today have to call or message the store to learn where their
repair stands, and can only start a repair at the counter. Phase 2 lets them
do both themselves, for any kind of device (phones, laptops, consoles,
coffee machines; whatever the store adds to the device catalog):

- follow a repair from a link the store sends them on WhatsApp, or by typing
  the reference and tracking code from their slip;
- request a repair online, signed in or as a guest;
- see all their repairs in their store account, and add a repair that was
  booked at the counter to that account.

Success: fewer "where is my phone?" calls, online requests arriving as
`requested` repairs in the staff queue, and no change at all for shoppers
while the owner keeps Care switched off.

## 2. Decisions already made by the owner

- Phase 1 decisions: separate device taxonomy; dashboard admins are implicit
  Care admins; guest requests allowed through a protected Edge Function with
  Turnstile, rate limits and validation; `requested` is the pre-reception
  state.
- Phase 2 scope: tracking page, "My repairs" in the account, the online
  request wizard (signed in and guest), linking a counter repair to the
  account, and a new `care-customer` Edge Function. Customer photos are
  deferred.
- Tracking hand-over is **option B**: staff send a tracking link on WhatsApp.
  Typing the reference and code by hand stays available.
- Owner requirements for this phase:
  1. The tracking token sits after `#` in the link, never in a query
     parameter or a server request URL.
  2. Staff get "Copy link" and "WhatsApp" actions.
  3. Manual tracking remains as a fallback.
  4. Public tracking shows no names, phone numbers, addresses or other
     personal data.
  5. Signed-in customers can securely link eligible repairs to their
     account.
  6. Keep the Phase 1 database architecture and security boundaries; no
     unnecessary migrations; never weaken RLS.
  7. Feature flags control every customer-facing Care entry point
     consistently.
  8. Store account, sign-in, checkout, orders and navigation stay intact.
  9. Mobile-first, accessible, with loading, error and abuse handling.
  10. Security, regression, integration and browser tests.
- No production deploy, migration, setting or data change in this phase.

Requirement 1 is applied strictly everywhere, including WhatsApp: the link
is never put in a `wa.me` query parameter (6.4).

## 3. Goals, non-goals, anti-goals

Goals: the four customer journeys above, in Arabic (RTL) and English (LTR),
on phones first and desktops, for any device category the catalog defines.

Non-goals (later phases): customer photos and attachments, quotations and
approving or rejecting them (Phase 5), notifications by SMS, WhatsApp or
email (Phase 6), pickup and delivery (Phase 6), payments and invoices
(Phase 5), choosing a previously registered device (no database path lists a
customer's devices), QR codes on printed slips.

Anti-goals, which would count as failure even if everything "works":

- any personal detail on the public tracking page or in its API response;
- the tracking code in any URL (address bar after load, history, router
  state, sign-in return path, `wa.me` link), log or analytics;
- one customer seeing or linking another customer's repair;
- a Care link, request or error visible to shoppers while Care is off;
- any change in how sign-in (including SMS CAPTCHA), checkout, orders or
  the account behave;
- a wizard that only makes sense for phones.

## 4. What exists today (from Phase 1 and the store)

- Database (Phase 1, not yet in production): service-role-only functions
  `care_public_track_internal`, `care_public_submit_internal`,
  `care_public_catalog_internal`, `care_customer_submit_internal`,
  `care_customer_repairs_internal`, `care_customer_repair_internal` and
  `care_claim_repair_internal`. Each re-checks `care_enabled` and its own
  flag and returns an explicit allowlist. The customer ones trust the
  `p_user_id` they receive, so only a JWT-verifying Edge Function may call
  them (`e2e/care-customer-gate.test.mjs` enforces this).
- Public view (`private.care_public_repair_json`): reference, status,
  service mode, device label, dates and the customer-visible timeline
  (status, staff-written customer message, time). Owner view
  (`private.care_owner_repair_json`) adds the problem, symptoms, note,
  accessories, the full contact (name, phone, email, channel) and the full
  serial, IMEI and purchase date.
- Linking (`care_claim_repair_internal`): reference and code only, row
  locked `for update`, an already-owned repair cannot be taken, 10 failed
  attempts per user per hour lock linking. Nothing else writes
  `customer_user_id`, so a link cannot be undone today.
- Status rules: `rejected`, `unrepairable` and `cancelled` can move on to
  `ready_for_pickup` and `delivered` (the device is returned unrepaired).
  Each transition rule decides whether its history entry is customer-visible
  (default yes).
- Custom fields (`repair_field_definitions`): attached to a category or a
  device type; effective fields are the type's own plus each ancestor
  category's, the nearest definition winning per key
  (`private.care_effective_field_definitions`). Required fields are enforced
  for every submitter, customers included, and there is no flag for "ask the
  customer". Field errors carry the field key in the error `detail`.
- `care-public` Edge Function (not deployed): `catalog`, `track`, `submit`;
  exact-origin CORS (production origins, localhost, plus the optional
  `CARE_PUBLIC_ALLOWED_ORIGINS` secret); per-IP limits (60 per 10 min
  general, 20 per 10 min track, 5 per hour submit; a missing client IP
  shares one bucket); 24 KB bodies; Turnstile with action `care_submit`;
  uniform `not_found` for every tracking failure; RPC-only database access
  (a unit test forbids `from("repair_` in its source).
- Tracking codes: 24 characters in four groups, stored only as SHA-256
  hashes, with expiry, revocation and a per-reference failure lock. Staff
  see a code once in `CareSecretDialog` (copy, print), after intake and
  after re-issuing.
- Store: TanStack routes, `StoreLayout`, `CustomerAuthProvider` (Supabase
  session; anyone can create an account by SMS or Google; the Supabase
  client does not read sessions from the URL), `AccountHome` with shortcut
  tiles, `/my-orders` reading the `customer-orders` Edge Function, per-file
  `COPY = { en, ar }` text, `useLanguage()` for language and direction, an
  inline pre-hydration script pattern (`LANGUAGE_INIT_SCRIPT` via
  `ScriptOnce` in `__root.tsx`), `CustomerTurnstile` (site key tied to
  `VITE_CUSTOMER_TURNSTILE_ENABLED`, which also turns on the SMS sign-in
  CAPTCHA), Google sign-in saving the current path including its hash as the
  return path, a server `Referrer-Policy: strict-origin-when-cross-origin`,
  and a CSP that already allows `challenges.cloudflare.com`. The store's
  code loads no analytics script. `whatsappUrl()` falls back to the store's
  own number when given none.

## 5. Approaches considered

How the customer pages are built (builder's call, stated for review):

1. **Store pages beside "My orders" (chosen).** New TanStack routes inside
   `StoreLayout`, reusing sign-in, language, theme and the look of
   `/my-orders`. A tracking link needs a real public URL, and guests need a
   page outside the account, so this is the only option that serves all four
   journeys.
2. Inside the account sheet only: cannot host the public tracking link or
   the guest form, and a four-step wizard in a sheet is cramped on phones.
3. A separate app like the dashboard: duplicates layout, sign-in, language
   and navigation, and feels like another website.

How the store learns which Care features are on:

1. **A `features` action in `care-public` (chosen)** that reads exactly the
   four flag columns of the single `repair_settings` row with the
   service-role client. No migration; the table stays unreadable to `anon`
   and `authenticated`. The unit guard that forbids table reads in
   `care-public` is narrowed on purpose to allow only that one select.
2. A new SQL function for the flags: same result, but a migration the owner
   asked to avoid.
3. A copy of the flags in the CMS: two sources of truth that can disagree.

## 6. Design

### 6.1 Feature flags and entry points

Two switches must both be on for anything to appear:

- **Build switch** `VITE_CARE_PORTAL_ENABLED` (default `false`). While it is
  false the store makes no Care request at all, renders no Care entry, and
  the staff dialog offers no link; production shoppers see exactly today's
  site even after a deploy.
- **Server flags** from `care-public` `features`:
  `tracking = care_enabled && public_tracking_enabled`,
  `guest_requests = care_enabled && guest_submissions_enabled`,
  `portal = care_enabled && customer_portal_enabled`.

The store asks for the flags at most once per tab every 5 minutes (React
Query plus a per-tab session-storage copy), never blocking the page, in its
own per-IP bucket (300 per 10 minutes) so it can never use up the tracking
budget. Any error, timeout or unexpected shape means all three are false.

One shared rule decides each entry, so no two places can disagree:

| Rule                                                                    | Entry points                                                                                                                                               |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anyCare = build && (tracking \|\| guest_requests \|\| portal)`         | header utility link "Repairs" (desktop), mobile menu row, footer link, `/repairs`                                                                          |
| `trackingOn = build && tracking`                                        | `/repairs` track card, `/repairs/track`, guest success "Copy link" and "Open tracking page", staff Copy link and WhatsApp, the address on the printed slip |
| `requestsOn = build && (guest_requests \|\| portal)`                    | `/repairs` request card, `/repairs/new`                                                                                                                    |
| `guestOn = build && guest_requests && a Care Turnstile site key exists` | guest path in the wizard                                                                                                                                   |
| `portalOn = build && portal` (and signed in)                            | signed-in path in the wizard, "Add to my account", account "My repairs" tile, `/my-repairs`, `/my-repairs/$reference`, "Link a repair" form                |

The staff dashboard runs in the same bundle, so it applies the same build
switch and reads `public_tracking_enabled` and `care_enabled` from its
existing settings access.

Opening a Care URL while its feature is off shows a short "Repair service
isn't available online yet" page with the store's WhatsApp and contact
links, never a form. The bottom navigation does not change. If the flags or
the repairs list fail to load, the header, menu, footer and account render
exactly as today. The server stays the authority: every action re-checks its
flag in the database.

### 6.2 Pages

All Care pages are `noindex`, are left out of the sitemap, and load their
data in the browser only (server rendering shows a skeleton, so no Care data
and no fragment reach the server). No page adds a referrer meta tag; the
server's policy stays as it is.

**`/repairs` (hub).** Title "Repair service", one sentence on what the store
repairs, then the cards the flags allow: Track a repair (inline reference
and code form), Request a repair (button), My repairs (signed in, portal
on).

```
Repair service
We repair phones, laptops and more.
┌ Track a repair ───────────────┐  ┌ Request a repair ─────────────┐
│ Reference  [RC-7A3K-9QX2   ]  │  │ Tell us about your device and │
│ Code       [K7Q2XM-P4HT9A-…]  │  │ bring it to the store.        │
│ [ Track ]                     │  │ [ Start request ]             │
└───────────────────────────────┘  └───────────────────────────────┘
```

**`/repairs/track`.** Reads the pair saved by the pre-hydration script
(6.3), or shows the manual form. The result shows the device label,
reference, a status banner, a five-stage progress bar, expected completion,
and the customer-visible timeline (newest first). Exception and unrepaired
outcomes replace the bar with a plain explanation (6.7). Signed-in customers
with the portal on see "Add to my account". A help line opens the store
WhatsApp with the reference only, never the code.

```
iPhone 13 · RC-7A3K-9QX2
● In repair — expected Thu 24 Dec
[Received]─[Checking]─[Repairing]─[Ready]─[Collected]
Timeline
  22 Dec 14:10  In repair      "Screen replacement started"
  21 Dec 11:02  Device received
[ Add to my account ]   Questions? Chat with us on WhatsApp
```

**`/repairs/new` (request wizard).** Four steps, one per screen on phones:

1. Device: category (with sub-categories when the catalog has them), device
   type, brand (searchable, plus "Other / not listed"), model (filtered by
   brand and type, plus "My model isn't listed", which asks for a name with
   the hint "Don't include personal details"), serial or IMEI only as the
   type's policy says (hidden, optional, required), then the effective
   custom fields for that category or type (text, number, integer, yes/no,
   date, single and multiple choice, with their limits). Which custom fields
   customers are asked depends on owner decision 2 (section 9).
2. Problem: what's wrong (required), symptoms, when it started (not in the
   future), a note for the store.
3. Contact: name, phone (required), email, preferred channel (WhatsApp,
   phone, SMS, email). Pre-filled from the account profile when signed in.
4. Review: summary of every answer with "Edit" per step, terms checkbox
   (link to the terms page), Turnstile for guests, "Send request". A fixed
   line explains that the customer brings the device to the store and the
   store will confirm (service mode is always `drop_off` in this phase).

Signed-out visitors choose "Sign in" or, if `guestOn`, "Continue as guest".
After sending:

- signed in: reference, "We'll contact you", "View in My repairs";
- guest: reference and tracking code shown once, "Copy code", and, when
  `trackingOn`, "Copy link" and "Open tracking page"; a warning that the
  code cannot be shown again.

Draft and retry rules:

- The draft (including contact details) lives in this tab's session storage
  under the current identity (the user id, or `guest`), so a refresh or a
  sign-in redirect does not lose it. It is removed on success, on "Start
  over", on sign-out, and when the identity changes, the same way support
  drafts follow `setSupportDraftAccount`.
- Each draft gets one idempotency key (32 base64url characters from
  `crypto.getRandomValues`), reused on retries so a double tap or a flaky
  network never creates two repairs, and replaced when the identity changes.
- A `409 idempotency_conflict` shows "This request was already sent from
  another session" with "Start a new request" (new key, same answers).
- A `422` names the step and, for custom fields, the field (6.5), and the
  wizard returns there with the error shown.

**`/my-repairs`.** Filter chips with counts from the database (All, Active,
Awaiting your reply, Ready for pickup, Completed), cards with device,
reference, status, last update and expected date, "Load more" in pages of
20, and a "Link a repair from the store" form (reference and code). Empty
state offers "Request a repair" and the link form.

**`/my-repairs/$reference`.** The tracking view plus the owner details that
`care-customer` returns after masking on the server (6.5): problem,
symptoms, note, accessories, the contact the store will use with the phone
and email partly hidden, and the serial or IMEI showing only the last four
characters. "Awaiting your reply" explains that the store will contact them
about the price (approving quotes online is Phase 5).

**Account.** A "My repairs" shortcut tile beside Orders and Wishlist, with a
hint like "1 in progress" from the list summary; hidden if the list fails.

### 6.3 Tracking link

- Format: `https://spacecallapp.store/repairs/track#ref=RC-7A3K-9QX2&code=K7Q2XM-P4HT9A-…`
  built from the store's canonical `SITE_URL`, both values in the fragment.
  Browsers never send the fragment to a server.
- A small inline script in the document head (same mechanism as
  `LANGUAGE_INIT_SCRIPT`, with the page's CSP nonce) runs before any other
  script on `/repairs/track`: it validates the fragment strictly (letters,
  digits and dashes, bounded lengths; anything else is dropped), saves the
  pair in this tab's session storage, and calls `history.replaceState` to
  `/repairs/track` with no hash. The router therefore starts without the
  hash, and nothing later (router state, the Google sign-in return path,
  history) can capture it.
- The pair is removed by "Track another repair", after a `not_found`
  answer, and after a successful "Add to my account".
- The code travels only in the body of an HTTPS POST to `care-public`
  (`track`) or `care-customer` (`claim`), which verify it against the stored
  hash. It is never placed in a URL or a log.
- Typed or pasted values are forgiving: spaces, lowercase and Arabic-Indic
  digits are accepted, and in the code (and the two random groups of the
  reference) the look-alike letters O, I and L are read as 0, 1 and 1,
  because the code alphabet has no O, I, L or U.
- Wrong reference, wrong code, expired, revoked, locked or disabled all show
  the same message: "We couldn't find a repair with that reference and
  code."

### 6.4 Staff: Copy link and WhatsApp

`CareSecretDialog` (shown after intake and after a code is re-issued) gains
two actions beside Copy code and Print, only when `trackingOn`:

- **Copy link** copies the tracking link (6.3).
- **WhatsApp** copies the same link, then opens the customer's chat with
  `https://wa.me/<number>` and no text (in a new window with `noopener` and
  `noreferrer`), and tells the staff member to paste. The link is never in
  a `wa.me` query parameter or the staff browser history. The number is the
  repair's contact phone converted to international digits: kept when it
  starts with `+` or `00`, or with `961` followed by 7 or 8 digits; a
  Lebanese local number (7 or 8 digits after removing a leading 0) gets
  `961`. For anything else the button only copies the link and says "Open
  the customer's chat in WhatsApp and paste it" (WhatsApp has no reliable
  way to open a chat without a number). The button shows the number it will
  use. The store's own number is never a fallback; the builder is a new helper in `src/lib/care/`, not
  `whatsappUrl()`.
- A suggested message (store name, reference, "keep this link private")
  is shown with its own copy button for staff who want to send text with the
  link.

When tracking is off the dialog shows "Online tracking is off" instead of
the two buttons, and the printed slip leaves out the tracking address.
When on, the slip adds `spacecallapp.store/repairs/track` next to the
reference and code.

Online requests need no hand-over: a guest already has the code from the
success screen and a signed-in customer follows the repair in the account.
If a guest loses the code, staff re-issue it from the repair page, which
opens the same dialog. The staff field for customer messages gets a hint
that the text is shown to the customer and to anyone with the tracking link.

### 6.5 `care-customer` Edge Function

The only caller of the customer database paths. `verify_jwt = true` in
`supabase/config.toml`; it reads the bearer token, gets the user with
`auth.getUser(token)` and passes `user.id`, never an id from the request.
Anonymous Supabase users (`is_anonymous`) are refused with
`403 account_required`. POST with JSON only; exact-origin CORS from the
helper shared with `care-public` (`supabase/functions/_shared/`); 24 KB
bodies for `submit` (the same as guest requests) and 8 KB otherwise;
responses `Cache-Control: private, no-store`.

| Action   | Input                        | Success                               | Notes                                  |
| -------- | ---------------------------- | ------------------------------------- | -------------------------------------- |
| `list`   | `filter`, `page`             | `{summary, rows}`                     | 20 per page                            |
| `get`    | `reference`                  | `{repair}` masked owner view          | `404 not_found` if not theirs          |
| `submit` | `payload`, `idempotency_key` | `{reference, status, replayed}`       | never returns the tracking code        |
| `claim`  | `reference`, `code`          | `{reference, claimed, already_owned}` | uniform `404 not_found` on any failure |

Masking in `get`, done in the Edge Function before anything reaches the
browser: contact phone shows only its last three digits, email shows its
first character and domain, serial and IMEI show only their last four
characters, and `purchase_date` is removed. The name, problem, symptoms,
note and accessories are the customer's own words and stay.

Limits: per user 120 per 10 minutes for everything, plus 5 per hour for
`submit` and 20 per hour for `claim`; per IP 10 per hour for `submit` and 30
per hour for `claim`, so many throwaway accounts from one network still hit
a wall. The database adds its own lock after 10 failed links per user.

Errors: `400 invalid_request`, `401 authentication_required` or
`invalid_session`, `403 origin_not_allowed` or `account_required`,
`404 not_available` (Care or the portal is off), `405`,
`409 idempotency_conflict`, `413`, `415`, `422` with an allowlisted
`care_*` code and, for `care_attribute_*` codes, the field key in `field`,
`429 rate_limited` with `Retry-After`, `503 temporarily_unavailable` for
everything else. Logs carry error codes only, never tokens, codes or
payloads.

"Eligible to link" means: a valid, unexpired, unrevoked code for that
reference, and the repair is not owned by another account. Linking one's
own repair again is harmless (`already_owned`). Linking never matches by
phone or email. Whether a link can be undone and whether linking retires the
shared code is owner decision 1 (section 9).

### 6.6 `care-public` changes

- New `features` action, returning `{tracking, guest_requests, portal}`,
  counted in its own per-IP bucket (6.1) and returning all false on any
  database error.
- `submit` adds the field key in `field` for `care_attribute_*` errors.
- `track` drops `device.custom_name` from the response when the device has a
  model, because the label does not use it then and it is free text.
- The origin check moves into the shared helper. The test harness learns to
  load that module, and the source guard allows exactly the one
  `repair_settings` select.

### 6.7 Customer-facing status wording

| Status            | Customer label                         | Stage              |
| ----------------- | -------------------------------------- | ------------------ |
| requested         | Request received, bring your device in | 0 (before the bar) |
| received          | Device received                        | 1 Received         |
| inspection        | Checking your device                   | 2 Checking         |
| awaiting_approval | Awaiting your reply                    | 2 Checking         |
| waiting_parts     | Waiting for parts                      | 3 Repairing        |
| in_repair         | In repair                              | 3 Repairing        |
| quality_control   | Final checks                           | 3 Repairing        |
| ready_for_pickup  | Ready for pickup                       | 4 Ready            |
| delivered         | Collected                              | 5 Collected        |
| on_hold           | On hold                                | exception          |
| rejected          | Request declined                       | exception          |
| unrepairable      | Can't be repaired                      | exception          |
| cancelled         | Cancelled                              | exception          |

Unrepaired outcomes: when the status is `ready_for_pickup` or `delivered`
and the customer-visible timeline contains `rejected`, `unrepairable` or
`cancelled`, the page shows "Ready to collect, not repaired" or "Collected,
not repaired" with the reason's label, and no progress bar. If staff hid
that step from the customer, the page cannot know and shows the normal
label. Arabic for every label is part of the work; the owner may adjust
wording (decision 4).

### 6.8 What each surface shows

| Surface                            | Shows                                                                                                                        | Never shows                                                                                  |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Tracking page and `track` response | reference, status, device label (custom name only without a model), dates, timeline (status, staff's customer message, time) | name, phone, email, address, IMEI, serial, problem text, notes, costs, staff names           |
| My repairs list                    | reference, status, device label, dates                                                                                       | contact, identifiers                                                                         |
| My repairs detail (owner only)     | the above plus problem, symptoms, note, accessories, contact name, phone and email partly hidden, identifiers' last four     | full phone, email or identifiers, purchase date, internal notes, reasons, staff names, costs |
| Guest success screen               | reference and code, once                                                                                                     | anything else                                                                                |

### 6.9 Abuse protection

| Layer           | Protection                                                                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Browser         | Turnstile (action `care_submit`) on guest requests; double-submit guard; one idempotency key per draft and identity                                                                        |
| `care-public`   | exact origins; per-IP limits (60 per 10 min general, 20 per 10 min track, 5 per hour submit, separate features bucket); 24 KB bodies; uniform `not_found`                                  |
| `care-customer` | verified JWT; anonymous users refused; per-user and per-IP limits (6.5); 24 KB / 8 KB bodies                                                                                               |
| Database        | flag checks on every path; per-reference tracking failure lock; 10 failed links per user per hour; ownership by user id only, row locked while linking; field validation with stable codes |

The repair form's Turnstile uses `VITE_CARE_TURNSTILE_SITE_KEY`, falling
back to `VITE_TURNSTILE_SITE_KEY`, and does not depend on
`VITE_CUSTOMER_TURNSTILE_ENABLED`, so turning on the repair form never
changes SMS sign-in. `CustomerTurnstile` gains optional `siteKey` and
`action` props; with neither it behaves exactly as today. Without a site key
the guest path is hidden (signed-in requests still work).

### 6.10 Experience quality

- Phones first: single column, sticky step footer with Back and Next, 44 px
  touch targets, no horizontal scrolling at 360 px; two columns only from
  `lg`.
- Arabic and English: every string in both languages, `dir` from
  `useLanguage()`, references and codes in `dir="ltr"` spans, dates with
  Latin digits as the account page does.
- Accessibility: real labels, errors linked with `aria-describedby` and an
  error summary that receives focus, step indicator with `aria-current`,
  focus moved to each step's heading, status changes in `role="status"`,
  full keyboard use, colour never the only signal, reduced motion respected.
- Loading: skeletons for lists, detail and catalog; buttons show progress
  and disable while sending.
- Errors: network failure shows Retry and keeps the draft; `429` says when
  to try again; `422` returns to the step and field at fault; expired
  sessions offer sign-in without losing the draft; unknown errors show a
  generic message and the store WhatsApp.

### 6.11 Code organisation

- Store routes: `repairs.index.tsx`, `repairs.track.tsx`, `repairs.new.tsx`,
  `my-repairs.tsx`, `my-repairs_.$reference.tsx`.
- Store components: `src/components/care/` (feature gate, tracking form and
  view, status bar and timeline, wizard steps, dynamic field input, link
  form, unavailable page).
- Shared, framework-free modules in `src/lib/care/`: feature rules,
  tracking link build and parse plus the pre-hydration script, WhatsApp
  recipient, customer status wording and outcome rule, custom-field rules
  (effective fields with the database's inheritance, value checks), request
  draft and payload builder, API calls and error mapping, copy text. The
  staff intake keeps its behaviour but imports the shared custom-field rules
  instead of its own copy.
- Staff: `CareSecretDialog`, its two callers, and the hint on the customer
  message field.
- Edge: new `supabase/functions/care-customer/`, `care-public` changes
  (6.6), the shared origin helper, `config.toml` entry, deno check in CI.
- Touched store files are limited to adding entry points and the head
  script: `__root.tsx`, `SiteHeader`, `MobileMenu`, `SiteFooter`,
  `AccountHome`, `CustomerTurnstile`.
- No migration, unless the owner chooses one in section 9.

## 7. Testing

- **Unit (in `test:unit`)**: link build and strict parse (code only in the
  fragment, junk rejected) and the head script on sample URLs; WhatsApp
  recipient rules, no `text` parameter, never the store number; feature
  rules for every flag combination; every status has English and Arabic
  wording and a stage, and the unrepaired-outcome rule; English and Arabic
  copy have the same keys; effective-field inheritance and value checks for
  all seven types and identifier policies; owner-view masking;
  `care-customer` attack tests (origin, method, content type, size, missing
  or invalid JWT, anonymous user, per-user and per-IP limits, a `user_id` in
  the body is ignored, error allowlist and `field`, no tracking code in any
  response, logs without secrets); `care-public` `features` (own bucket, all
  false on error), `field` on attribute errors and `custom_name` dropping;
  the launch gate test now active; `CustomerTurnstile` and
  `customerTurnstileSiteKey` unchanged when only the Care key is set; static
  guards that store code never puts the code in a query string and that Care
  routes are `noindex`.
- **Integration on the local stack (in `test:care`)**: the real
  `care-customer` handler with real local JWTs: customers list and read only
  their own repairs; another customer gets `not_found` for the same
  reference and cannot link an owned repair; two customers linking the same
  repair at once, exactly one wins; a wrong code fails and ten failures lock
  linking; linking makes the repair appear in the list; `already_owned` on
  repeat; banned and anonymous users are refused; each flag off gives
  `not_available`; submit creates an owned `requested` repair without
  returning a code and replays idempotently; a guest key reused by a
  signed-in submit gives `409`. Effective custom fields from the shared
  module match `private.care_effective_field_definitions` on a nested
  category tree with type overrides. `features` follows each flag and the
  master switch; `anon` and `authenticated` still cannot read
  `repair_settings`.
- **Browser (local stack, dev server, real handlers behind `page.route`)**:
  build switch off makes no Care request and shows no entry; server flags
  off hide every entry and direct URLs show the unavailable page; header,
  menu, footer and account render as today when `features` or `list` fail;
  tracking by link: the address, `history`, the router's location and the
  saved sign-in return path never contain the code, and no request URL
  contains it; the page has no name or phone; manual tracking with a wrong
  code shows the uniform message; "Add to my account" then My repairs; a
  second customer cannot see it; a full request for a non-phone category
  with nested custom fields; a guest request with a Turnstile stub, then
  tracking with the code shown; a server field error returns to the right
  step and field; staff Copy link and WhatsApp produce the expected link and
  `wa.me` address and are hidden when tracking is off or the build switch is
  off; English and Arabic on a phone and a desktop without horizontal
  overflow or hydration warnings; keyboard and label checks.
- **Regression**: typecheck, lint, build, unit, commerce acceptance, all
  existing Care tests, the account and orders browser check
  (`e2e/customer-account-home-browser.mjs`, which no script or CI job runs
  today, run before and after), Gitleaks; before and after screenshots of
  the header, mobile menu, footer and account with Care off (must be
  identical) and on.

## 8. Rollout

Nothing is deployed in this phase. Later steps, each needing the owner's
approval: apply the Phase 1 migrations; deploy `care-public` and
`care-customer`; set `CARE_TURNSTILE_SECRET_KEY` and the Turnstile widget's
allowed hostnames; check that Cloudflare's automatic Web Analytics is off
for the store domain or does not record fragments; build with
`VITE_CARE_PORTAL_ENABLED=true`; then turn on tracking, the portal and guest
requests one at a time.

## 9. Assumptions and open decisions

Assumptions (correct me if any is wrong):

1. Sending the code in an HTTPS POST body to `care-public` or
   `care-customer` for verification is acceptable; requirement 1 is read as
   "never in any URL".
2. Local phone numbers are Lebanese (`961`) unless written internationally.
3. The request wizard links to the existing `/terms` page and records the
   current `terms_version`; repair-specific terms text is the owner's to
   provide later.
4. Signed-in customers do not receive a tracking code when they request
   online; they follow the repair in their account.
5. Care stays on exact origins (the Phase 1 decision). Lovable previews and
   staging work only when their exact origin is added to
   `CARE_PUBLIC_ALLOWED_ORIGINS`.
6. The work continues on the current branch and PR #751, as with the staff
   interface, after merging the latest `main` into it (no rebase).
7. Cloudflare's automatic Web Analytics is off for the store domain, or does
   not record URL fragments (a check before production; 6.3 removes the
   fragment before any other script runs either way).

Decisions for the owner, most important first:

1. **What linking a repair unlocks, and whether it can be undone.** Anyone
   holding a forwarded or mis-sent link can create an account and link the
   repair. Today nothing can undo a link.
   - Without a migration (the plan's default): the server masks the contact
     and identifiers (6.5), so linking reveals at most the customer's
     problem text and masked contact. A wrong link is permanent until a
     later phase.
   - With one small additive migration (recommended): staff with
     `care.manage` can unlink a repair (with a reason, in the history), and
     linking issues a new code so a forwarded copy of the old link stops
     working (the customer then follows the repair in the account).
2. **Which custom fields customers are asked.** The database has no "ask
   the customer" flag and requires every required field from customers too,
   so a staff-only required field (for example battery health) would block
   online requests.
   - Without a migration (the plan's default): customers see every active
     field for their device; the store keeps fields that customers cannot
     answer optional.
   - With one small additive migration (recommended): an "Ask the customer"
     switch per field in Repair setup; the catalog sends customers only
     those fields, and required checks for online requests apply only to
     them. Staff intake is unchanged.
3. **Automated accessibility checks** need a test-only dev dependency
   (`@axe-core/playwright`). Approve it, or keep hand-written label and
   keyboard checks only.
4. **Customer-facing status wording** in 6.7 (English and Arabic).

If both migrations are approved they go in one new additive file with its
rollback and tests; Phase 1 files are not edited.

## 10. Left to the builder

Visual details within the store's existing components and spacing, how
components are split, query keys, exact helper names, and wording in the
tone of the existing store copy.

## Appendix A. Independent design audit (2026-12-20)

An independent reviewer audited the first draft against the Phase 1 SQL,
both Edge Functions, the gate test, the staff dialog and the store code.
Every finding was checked against the code before it was accepted.

| Finding                                                                                                                                | Resolution                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Linking shows the owner view (full contact, serial, IMEI, purchase date) to whoever holds a link; no unlink exists                     | Masking in `care-customer` (6.5); unlink and code rotation are owner decision 1 |
| `wa.me/<n>?text=<link>` puts the code in a query parameter                                                                             | WhatsApp copies the link and opens the chat without text (6.4)                  |
| Every required custom field would block customers; no customer flag                                                                    | Owner decision 2                                                                |
| Fragment removed after hydration, so router state and the sign-in return path could capture it                                         | Pre-hydration head script (6.3) and tests on router state and return path       |
| Referrer meta tag adds risk without benefit                                                                                            | Dropped (6.2)                                                                   |
| Staff link, printed slip and guest success screen did not follow the same flags                                                        | Shared feature rules (6.1)                                                      |
| `features` on every page view shares the tracking bucket                                                                               | Own bucket and per-tab cache (6.1)                                              |
| Design conflicts with the `from("repair_` guard and the test harness                                                                   | Guard narrowed on purpose, harness taught the shared module (6.6)               |
| `CustomerTurnstile` needs a site key prop, not only an action                                                                          | `siteKey` and `action` props (6.9)                                              |
| Signed-in path lacks abuse limits                                                                                                      | Anonymous users refused, per-IP limits (6.5)                                    |
| Field errors cannot point to the field; inheritance must match SQL                                                                     | `field` in `422`, shared inheritance rules and a parity test (6.5, 6.6, 7)      |
| Idempotency key and draft across identities                                                                                            | Identity-bound draft and key, `409` screen (6.2)                                |
| Personal data via free-text device names and staff messages                                                                            | `custom_name` dropped with a model, hints for customers and staff (6.4, 6.6)    |
| Unrepaired repairs show "Ready" and "Collected" as if fixed                                                                            | Unrepaired-outcome rule (6.7)                                                   |
| Body limits differ between guest and signed-in requests                                                                                | Both 24 KB (6.5)                                                                |
| Test gaps (account browser check not run anywhere, return path, parity, concurrent links, anonymous users, failing flags, hydration)   | Added to section 7                                                              |
| Questions settled without the owner: Lovable previews (assumption 5), staff hand-over for online requests (6.4), anonymous users (6.5) | As noted                                                                        |
