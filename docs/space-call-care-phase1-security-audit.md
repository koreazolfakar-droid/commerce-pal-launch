# Space Call Care — Phase 1 Security Audit

Date: 2026-12-20. Scope: branch `claude/wonderful-gates-3pd557` at `15d6f26` (PR #751), compared with `main` at `26f0f9a`. Local only: nothing in this audit was run against production project `rtwyankpxtffqqrasyzw`.

## 1. Method

- Line-by-line reading of the three Care migrations, the rollback and the `care-public` Edge Function, against the repository's existing conventions (private `SECURITY DEFINER` implementations behind `SECURITY INVOKER` wrappers, `search_path = ''`, explicit grants).
- Threat-driven: for each entry point, who can call it, what they control, and what they can learn or change.
- Reporting bar: only findings with a concrete exploit path and confidence of 8/10 or higher. Denial of service, rate-limit tuning and missing hardening are recorded as observations, not findings.
- Evidence: the Care stack suite (62 tests), the unit suite, red-green checks for every guard added after review, and a privilege query over every Care function and table on the local stack.

## 2. Result

**No high-confidence vulnerabilities found.** The external review findings on PR #751 (null version bypass, missing validation, broad CORS, user check) were fixed in `ae32575`, `ccf7014`, `b705d5a`, `7817420` and `15d6f26` before this audit, each with a failing test first.

## 3. Areas reviewed

| Area                 | What was checked                                                                                                                                                                                                                                                                                                | Outcome                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Staff authorization  | `private.care_capabilities()` (foundation migration, line 54): AAL2 or passkey step-up required; dashboard admins are implicit `care.admin`; editors get nothing; inactive `repair_staff` rows grant nothing; capabilities constrained to an allowlist.                                                         | Sound                             |
| Table access (RLS)   | All 15 Care tables have RLS. `anon` has no privileges; `authenticated` has `SELECT` only, through policies built on `care_is_staff()` and `can_access_repair()`. No direct `INSERT`, `UPDATE` or `DELETE` for any client role. Internal notes and tracking credentials live in `private` with no client grants. | Sound                             |
| Technician scope     | `private.can_access_repair()` (repairs migration, line 274): technicians see a repair only through an active assignment; related tables (devices, history, assignments) use the same predicate.                                                                                                                 | Sound                             |
| Status transitions   | `private.care_transition_status_impl()` (repairs migration, line 1057): access is checked before the version, so a forbidden repair and a missing repair both return `care_repair_not_found`; non-managers need the rule's capability, technicians also need the active assignment; null-safe version check.    | Sound                             |
| Customer paths       | `care_customer_*_internal` (access paths migration, lines 205–318): service-role only; ownership is `customer_user_id = p_user_id`, never phone or email; banned and deleted accounts refused.                                                                                                                  | Sound, with the launch gate in §5 |
| Account linking      | `care_claim_repair_internal` (access paths migration, line 319): needs the tracking secret; a repair owned by another account cannot be taken; 10 failures per user per hour; uniform null on failure.                                                                                                          | Sound                             |
| Tracking credentials | 120-bit random secrets, stored as SHA-256 only; rotation revokes the previous secret; per-reference lock after repeated failures; one uniform null for wrong, unknown, expired, revoked, locked and disabled.                                                                                                   | Sound                             |
| Public gateway       | `care-public`: exact-origin CORS; only `cf-connecting-ip` trusted (line 150); Turnstile verified server-side with an action check (line 166) and fail-closed without a secret; bounded bodies; allowlisted error codes (line 350); logs carry error codes only, no personal data or secrets.                    | Sound                             |
| Injection            | No dynamic SQL in any Care function (`execute` appears only in trigger declarations). Search input is escaped before `ILIKE`. All typed JSON reads go through strict readers; a static guard forbids raw casts.                                                                                                 | Sound                             |
| Function hygiene     | 65 Care functions, all with `search_path = ''`; none executable by `anon`; the only public `SECURITY DEFINER` functions are the 7 `*_internal` entry points, granted to `service_role` only.                                                                                                                    | Sound                             |
| Rollback             | Drops every Care object and clears every `care-*` rate-limit bucket family; tested down, down, up on a populated database.                                                                                                                                                                                      | Sound                             |

## 4. Observations (not vulnerabilities)

1. `care_transition_status_impl` locks the repair row before the access check. A staff member without access holds that lock only for the length of their own failing call. No data is exposed; noted for completeness.
2. If `cf-connecting-ip` is missing, all callers share one rate-limit bucket. On the Supabase gateway this header is always set; the effect would be throttling, not a bypass.
3. Other Edge Functions in the project still accept the shared preview-host suffixes for CORS. This predates Care and is outside its scope.
4. The 43 advisor warnings on the local stack are all on pre-existing `cms_*`, `store_*` and `user_roles` objects; Care adds none.

## 5. Conditions that remain open

1. **Customer portal launch gate.** The customer functions trust the `p_user_id` they receive. The future `care-customer` Edge Function must verify the JWT, read the user from `auth.getUser()` and pass only `user.id`. `e2e/care-customer-gate.test.mjs` enforces this as soon as the function exists; it is skipped today.
2. **Automatic migration application.** No GitHub workflow applies migrations on merge (checked). Whether Lovable applies migration files that reach `main` through the Git sync could not be verified from the repository; confirm it before merging, because applying Care to production needs the owner's explicit approval.
3. **Care-only staff.** The dashboard gate still requires a `user_roles` row. Care staff must be existing dashboard staff until the gate is extended (blueprint §5.2 item 8, risk R1).

## 6. Requirement traceability

| Requirement (Phase 1 approval)                               | Evidence (`e2e/care/care-phase1.stack.mjs` unless noted)                                                                                                      |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preserve existing features, routes, auth, billing, inventory | "existing dashboard gate is unchanged"; commerce acceptance 28/28 on a fresh stack                                                                            |
| `user_roles` model unchanged                                 | "only care.admin manages staff; user_roles is never touched"                                                                                                  |
| Arbitrary devices and dynamic attributes                     | "register a smartphone, laptop, appliance, office equipment and an unknown device"; "attributes are validated on the server"; "identifier rules are per type" |
| Customer ownership isolation                                 | "a registered customer submits and sees only their own repairs"; "customers and anon cannot read Care tables directly"                                        |
| Technician assignment scoping                                | "technicians see nothing until assigned"; "technician IDOR: related tables only expose the assigned repair"                                                   |
| Tracking credentials stored as hashes only                   | "only a SHA-256 hash is stored"                                                                                                                               |
| MFA (AAL2) or passkey assurance                              | "Care capabilities require AAL2 like the dashboard"                                                                                                           |
| Inventory and billing untouched                              | No inventory or billing object is altered by the migrations (static review)                                                                                   |
| No exposure to production users                              | "with Care switched off (the shipped default) every action is unavailable" (`e2e/care/care-public.stack.mjs`); every `repair_settings` flag defaults to off   |
| Validation and concurrency (review follow-up)                | "malformed input gets a stable care_* code" block; "a null expected version is a conflict, never a bypass"                                                    |

## 7. Merge readiness

PR #751 is ready for review: CI is green on `15d6f26`, the Care suite passes 62/62, and the unit suite, typecheck, lint, build and `deno check` pass. It remains a draft and is not merged. Production steps (applying the three migrations, deploying `care-public`, setting `CARE_TURNSTILE_SECRET_KEY`, regenerating types) each need explicit owner approval.
