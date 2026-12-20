# Space Call Care — Staff Interface (Phase 3, first slice) — Design

Date: 2026-12-20. Status: approved direction (Option A, staff interface first). Branch `claude/wonderful-gates-3pd557`, PR #751.

## 1. Intent

Give Care staff a working interface inside the existing dashboard to receive devices, move repairs through their lifecycle, assign technicians, keep internal notes, manage tracking secrets, and configure the device catalog, staff and the Care switch. It sits on the Phase 1 RPCs that are already tested. Customers see nothing new.

Why staff first: a repair submitted by a customer stays `requested` until reception receives it, so a customer portal without a staff side would leave requests nobody can handle. The staff side also needs no new backend.

## 2. Goals, non-goals, anti-goals

Goals

- A Care section in the dashboard: queue, intake, repair detail, catalog setup, team and settings.
- Arabic RTL and English LTR, desktop and mobile, built with the dashboard's existing components and conventions.
- Every action authorized by the server (the Phase 1 RPCs and RLS); the interface only hides what a user cannot do.
- Tests first, plus regression tests that existing routes, navigation and pages are unchanged.

Non-goals (later phases)

- Customer portal, public tracking page, guest form (Phase 2).
- Attachments and photos (need storage), checklists, diagnostics forms.
- Quotations, approvals with prices, parts, billing, warranty (Phases 4–5).
- Letting Care-only staff (no dashboard role) into the dashboard (blueprint R1).

Anti-goals (a failure even if it works)

- Any change in what existing dashboard users see or can do when they have no Care access.
- Care visible in production while production has no Care migrations.
- Customer-facing switches that can be turned on from this interface before those features exist.
- Mock or seeded data outside local tests.

## 3. Constraints

- No change to the dashboard gate, `user_roles`, `getDashboardRole()` or MFA flow.
- Care permissions stay in `repair_staff` capabilities. Dashboard admins are implicit `care.admin` (approved Phase 1 decision); editors get nothing unless an admin grants Care capabilities.
- No new migration in this slice. Everything uses the Phase 1 RPCs and the tables Care staff can already read through RLS.
- `src/integrations/supabase/types.ts` stays as generated from production (it has no Care objects). The Care data module calls Care RPCs and tables through one narrowly typed, untyped-name boundary instead of regenerating types from the local stack.
- Lovable sync: no history rewrite; every pushed commit keeps the app working.

## 4. Approaches considered

1. **Care module inside the existing dashboard SPA (chosen).** New lazy pages in the route registry, one navigation group, one access context. Reuses the shell, auth, MFA, i18n, theme and components. Smallest change to existing code, and existing pages are untouched.
2. Separate Care app under its own route (`/care`). Isolated, but duplicates the shell, the MFA gate and the session handling, and the user asked not to rebuild.
3. Extend existing pages (for example a Repairs tab in Customers). Mixes Care into store workflows and makes hiding it harder.

## 5. Access and visibility

- `CareAccessProvider` (new) calls `care_my_access()` once per dashboard session and exposes `{ status: "loading" | "ready" | "unavailable", capabilities }`. Any error (production without Care migrations, network failure, unexpected shape) is `unavailable` with no capabilities: fail closed. It wraps the layout next to `DashboardIdentityProvider`.
- Visibility per area, from capabilities (`care.admin` implies all):

  | Area              | Route                         | Who sees it                                                         |
  | ----------------- | ----------------------------- | ------------------------------------------------------------------- |
  | Repairs queue     | `/dashboard/care`             | any Care capability                                                 |
  | New intake        | `/dashboard/care/new`         | `care.reception`, `care.manage`                                     |
  | Repair detail     | `/dashboard/care/repairs/:id` | any Care capability (server limits technicians to assigned repairs) |
  | Catalog setup     | `/dashboard/care/setup`       | `care.manage`                                                       |
  | Team and settings | `/dashboard/care/settings`    | `care.admin`                                                        |

- Navigation: a new group "Repairs" at the end of the existing groups. The sidebar (desktop and mobile drawer), the command center and the section links drop Care items the user cannot see, and drop the whole group when none remain. Existing groups, their order and items do not change. The mobile bottom bar does not change.
- Each Care page renders a "not available" panel, without calling data functions, when the user lacks the area's capability. Direct links therefore show the same panel as a hidden menu.
- Server enforcement is unchanged and authoritative: every write is a Phase 1 RPC that checks capabilities, technician assignment, versions and state.

## 6. Pages

All pages use `PageHeader`, `DashboardResponsiveTable`, the modal pattern with `useDashboardModal`, `useDashboardQueryState` for filters in the URL, `useDashboardUnsavedChanges` for forms, `sonner` toasts, the `dashboard-button` classes and logical (start/end) spacing.

### 6.1 Repairs queue

- Tabs with counts: New (`requested`), In progress (`received`, `inspection`, `waiting_parts`, `in_repair`, `quality_control`, `on_hold`, `rejected`, `unrepairable`), Awaiting customer (`awaiting_approval`), Ready (`ready_for_pickup`), Closed (`delivered`, `cancelled`), All. Counts come from `care_list_repairs` with page size 1 per tab.
- Search (reference, contact name, phone, serial, IMEI), priority, category and date range filters, sort (newest, oldest, recently updated, priority), pagination of 25.
- Row: reference, device label, contact name, status badge, priority, technician (name when the user can read `repair_staff`, otherwise "Assigned"), created date. Row opens the detail page.
- Empty state explains what fills the queue. When `care_enabled` is off, a banner says intake is switched off and, for admins, links to settings.

### 6.2 New intake

- Customer: search existing store customers (existing `listDashboardCustomers`) to link one, or enter a walk-in contact (name required, phone, email, preferred channel). At least one way to reach the customer is required.
- Device: category, then type (filtered by category), brand and model (optional, filtered by brand), or a custom name; serial and IMEI shown according to the type's policies; dynamic fields from `care_device_fields` rendered by data type (text, number, integer, boolean, date, select, multiselect) with required markers and limits.
- Problem: description (required), category, symptoms, started on. Intake: condition notes, accessories (chips), customer note, priority, service mode drop-off.
- Client checks mirror the server limits for quick feedback; the server's `care_*` codes are mapped to bilingual messages and shown next to the field when possible.
- Submit sends one idempotency key per draft, so a double click or retry cannot create two repairs.
- Success dialog shows the reference and the tracking secret once, with copy and print, and a warning that it cannot be shown again. The secret is never stored in the browser.

### 6.3 Repair detail

- Header: reference, status badge, priority, created and expected dates.
- Actions: only the transitions allowed from the current status for this user, computed from `repair_status_transitions` (readable by Care staff) and the user's capabilities and assignment. A reason dialog opens when the rule requires one; optional customer message and internal note.
- Sections: customer contact and linked store customer; device (label, identifiers, attributes); problem and intake; timeline (status history with actor kind and reasons); internal notes (add note, newest last); assignment (current technician, history, assign or reassign with reason for `care.manage`); tracking (active, issued, expires, last used; rotate shows the new secret once; revoke with confirmation) for reception and managers.
- Concurrency: every write sends the loaded version. `care_version_conflict` reloads the repair and tells the user someone else changed it.
- A repair the user cannot access shows the same "not found" as a missing one.

### 6.4 Catalog setup (`care.manage`)

- Tabs: Categories (with parent, Arabic and English names, slug, active), Device types (category, names, IMEI and serial policy), Brands, Models (brand, optional type), Custom fields (scope category or type, key, labels, data type, options, required, limits, active).
- Create and edit in modals; deactivate instead of delete. Server errors such as duplicate slugs are shown as readable messages.

### 6.5 Team and settings (`care.admin`)

- Team: Care staff list with capability presets (Repair manager, Receptionist, Technician, Accountant, Administrator) and a custom set; add from existing dashboard staff (the `user_roles` list admins can read) or by user ID; activate or deactivate. Dashboard admins are listed as implicit administrators. A note explains that Care staff must be dashboard staff in this version.
- Settings: `care_enabled` (staff operations switch), reference prefix and tracking secret lifetime are editable. Public tracking, guest submissions, customer portal, pickup and terms version are shown read-only as off and "available in a later phase", so this interface cannot expose unfinished customer features. Saves send the settings version.

## 7. Code structure

- `src/dashboard/care/` pure, framework-free modules (no `@/` imports, testable with `node --test`): statuses and tab groups, capability checks and presets, available-transition computation, intake draft validation and payload building, error-code messages, Care translations.
- `src/dashboard/data/care.ts`: RPC and table access, result normalization, `CareError` with the server code.
- `src/dashboard/care/CareAccessContext.tsx`: provider and hook.
- `src/dashboard/pages/care/*.tsx`: five lazy pages; shared pieces in `src/dashboard/components/care/`.
- Edits to existing files are limited to: route registry (routes and one navigation group), App shell (wrap the provider), sidebar, command center and section links (filter Care items), sidebar icon map, and the Arabic dictionary (merge the Care strings).

## 8. Testing

- Unit (`e2e/care-staff-ui.test.mjs`, in `test:unit`): tab groups cover every status exactly once; transition computation matches the seeded rules for each capability and assignment case; capability presets and area visibility; intake validation and payload shape against the server's field names and limits; every `care_*` code a staff RPC can raise has an English and Arabic message; translations complete for every Care string.
- Regression (static): existing route paths, page modules, navigation groups and their items are unchanged; Care routes are lazy; Care navigation is filtered in every consumer; no Care code reads `localStorage` or writes the tracking secret anywhere.
- Browser (`e2e/care/care-staff-ui.stack.mjs`, local stack, added to `test:care`): an editor without Care sees no Care navigation and gets the "not available" panel on a direct link while existing pages still load; an admin switches Care on, sets up a category and type, receives a device, sees the secret once, moves the repair through transitions, assigns a technician and adds a note; the technician (an editor granted `care.technician`) sees only the assigned repair and only technician actions; a stale version shows the conflict message. Arabic and mobile layouts are captured as screenshots.
- Existing suites must stay green: `test:unit`, `test:care`, typecheck, lint, build, commerce acceptance on a fresh stack.

## 9. Left to the builder

- Exact visual composition within the existing dashboard style (badges, spacing, icons from `lucide-react`).
- Which shared pieces to extract while building, as long as existing components are not changed in behavior.
