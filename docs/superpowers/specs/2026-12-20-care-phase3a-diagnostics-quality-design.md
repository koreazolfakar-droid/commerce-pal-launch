# Space Call Care — Phase 3A: diagnostics and quality checks

Status: design, local only. Nothing here is applied to a hosted database.
Source: blueprint §3.3 (Operations). Phase 3 is split into three slices so that
each can be reviewed and tested on its own:

- **3A (this document):** diagnostics and quality checks.
- **3B:** attachments and photos (storage bucket and policies).
- **3C:** external service centers, custody events and labor entries.

## Why

Today a technician can only describe what they found in an internal note or a
transition reason, and a repair can leave quality control without anyone
recording that it was checked. 3A gives each repair structured findings that
the shop can rely on and a customer can read, and makes "ready for pickup"
after quality control depend on a recorded, passed check.

## Goals

- Technicians record diagnostics against a repair: findings, root cause,
  recommended action, an optional labor estimate, an optional checklist, and
  an optional plain-language summary for the customer.
- A diagnostic is a draft until it is submitted; once submitted it cannot
  change. A correction is a new diagnostic (`additional`).
- Quality checks are recorded while the repair is in `quality_control`, with a
  checklist and a pass/fail result. They are append-only.
- `quality_control → ready_for_pickup` requires a passed check recorded since
  the repair last entered `quality_control`.
- The signed-in owner sees submitted diagnostics marked customer-visible
  (kind, summary, date) in the customer portal.

## Non-goals and anti-goals

- No attachments or photos (3B), no service centers or labor costing (3C), no
  quotations (Phase 5).
- Public tracking does not show diagnostics: the public view stays free of
  anything a staff member wrote in free text.
- Finance and reports staff do not read technical findings; they keep their
  read-only view of the repair.
- No existing transition rule, capability or table changes meaning, except the
  new quality gate on one transition.

## Data (one additive migration)

`private.repair_diagnostics`
: `repair_request_id`, `kind` (`initial`, `additional`, `final_verification`),
`template_id`/`template_version` (optional, from an active `diagnostic`
checklist template), `checklist` (array of at most 200 `{key, label, result,
note}` with `result` in `pass`, `fail`, `not_applicable`), `findings`
(1–4000), `root_cause` (≤2000), `recommended_action` (≤2000),
`labor_estimate_minutes` (0–10000), `customer_summary` (≤1000),
`customer_visible`, `technician_user_id`, `created_at`, `updated_at`,
`submitted_at`, `version`. A trigger refuses any change once `submitted_at` is
set, and any delete.

`private.repair_quality_checks`
: `repair_request_id`, `template_id`/`template_version` (optional, from an
active `quality_control` template), `checklist` (same shape), `passed`,
`notes` (≤2000), `checked_by`, `created_at`. Append-only (the existing
`care_forbid_mutation` trigger).

Both tables live in the unexposed `private` schema, like internal notes, with
RLS on and no grant to any client role. Staff read them only through the staff
repair JSON (`diagnostics`, `quality_checks`, and the applicable active
`templates`); writes go through two RPCs, `care_save_diagnostic` and
`care_record_quality_check`.

The quality gate is a `BEFORE UPDATE` trigger on `repair_requests`, so it holds
for every path that changes the status, and the Phase 1 transition function is
not rewritten. Only the two JSON views (`care_staff_repair_json`,
`care_owner_repair_json`) are replaced; the 3A rollback restores their Phase 1
bodies, and a static test checks that the restored text matches Phase 1.

## Who may do what

| Action                      | Allowed                                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------------- |
| Read diagnostics and checks | admin, manage, reception, and the repair's active technician (the people who already read internal notes) |
| Save or submit a diagnostic | admin, manage, or the repair's active technician; a draft can be edited only by its author or a manager   |
| Record a quality check      | admin or manage, unless they are the repair's active technician (a second pair of eyes)                   |
| Read customer summaries     | the signed-in owner, through `care-customer` `get`                                                        |

Finance and reports staff see neither the findings nor the checks; the staff
JSON gives them empty lists, as for internal notes.

Diagnostics can be written while the repair is `received`, `inspection`,
`awaiting_approval`, `waiting_parts`, `in_repair`, `quality_control` or
`on_hold`. Quality checks only in `quality_control`.

## Errors (new stable codes)

`care_diagnostic_invalid` (with the field in the detail),
`care_diagnostic_not_found`, `care_diagnostic_locked` (already submitted),
`care_diagnostic_status_invalid`, `care_quality_check_invalid`,
`care_quality_check_status_invalid`, `care_quality_check_self_review`,
`care_quality_check_required` (the transition gate). Existing codes
(`care_permission_denied`, `care_repair_not_found`, `care_version_conflict`)
keep their meaning.

## Interface

- Repair detail page: a **Diagnostics** card (submitted entries, the current
  draft, an editor with the type's diagnostic checklist when one exists, Save
  and Submit) and, while in quality control, a **Quality check** card
  (checklist, pass/fail, notes, Record). The ready-for-pickup action explains
  that a passed check is needed when none is recorded.
- Customer portal repair page: a **Technician's findings** section listing the
  customer-visible summaries, newest first. Nothing on public tracking.
- Arabic and English, phone and desktop, like the rest of Care.

## Tests (written first)

- Stack: every action above for each role (admin, manager, reception,
  assigned and unassigned technician, finance, reports, customer, anonymous);
  draft edit by another technician refused; submitted diagnostic immutable
  (RPC and direct update); payload validation codes; status windows;
  self-review refused; the gate refuses `ready_for_pickup` with no check, with
  a failed latest check, and with a check from an earlier pass through quality
  control, and allows it after a passed check; finance and reports get empty
  lists; owner portal shows only submitted customer-visible summaries; public
  tracking shows none; rollback drops everything.
- Unit: checklist and payload helpers; Arabic for every new string.
- Browser: the two cards on the repair page as a technician and a manager;
  the findings section in the portal.

## Decisions made without asking (all reversible, local only)

1. Self-review is refused: the repairing technician cannot pass their own work.
   Quality checks are recorded by managers and admins, who already own the
   `quality_control → ready_for_pickup` transition; technicians only see the
   repairs assigned to them, so "another technician" could not reach the
   repair without a new access rule.
2. Finance and reports do not see technical findings.
3. Public tracking shows no diagnostics.
4. The quality gate applies only when leaving `quality_control`; repairs that
   reach `ready_for_pickup` another way (rejected, unrepairable, cancelled)
   are unchanged.
5. A check marked passed cannot contain a failed checklist item.
6. Templates are optional: with no template the checklist is free-form. A
   template must be active, of the right kind, and global or for the repair's
   category or device type. There is no template editor in 3A.
