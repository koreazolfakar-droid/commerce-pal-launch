# Space Call Care — Technical Blueprint (Phase 0)

Status: **Phase 0 deliverable — audit and design only. No database or production change was made.**
Audit date: 2026-12-19. Repository commit audited: `26f0f9a` (`main` merge of PR #750).
Supabase project: `rtwyankpxtffqqrasyzw` (`space-call`, Postgres 17.6, `ap-southeast-2`, ACTIVE_HEALTHY).

Legend used throughout:

- **[V]** Verified directly in the live database (read-only SQL) or in the repository at the audited commit.
- **[A]** Assumption or inference that still has to be confirmed before the phase that depends on it.
- **[P]** Proposal (design decision for Space Call Care). Nothing marked [P] exists yet.
- **[D]** Decision that needs product-owner input before implementation.

---

## 1. Verified existing architecture

### 1.1 Application

| Area                   | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Framework              | [V] TanStack Start `1.169.7`, TanStack Router `1.170.46`, React 19, TanStack Query 5, Tailwind 4, shadcn/Radix. Package manager: bun (`bun.lock`).                                                                                                                                                                                                                                                                                         |
| Deployment             | [V] Cloudflare Workers (`wrangler.jsonc`, `vite.cloudflare.config.ts`, workflow `cloudflare-workers-staging.yml`). Project is also synced with Lovable (see `AGENTS.md`: never rewrite pushed history).                                                                                                                                                                                                                                    |
| Storefront routes      | [V] File routes in `src/routes/` (`account.tsx`, `my-orders.tsx`, `my-orders_.$orderId.tsx`, `warranty.tsx` = static policy page, etc.).                                                                                                                                                                                                                                                                                                   |
| Dashboard              | [V] Single catch-all route `src/routes/dashboard.$.tsx` mounting an internal SPA (`src/dashboard/App.tsx`). Pages are registered in `src/dashboard/config/routes.tsx` through `staticRoute({ id, path, page: lazyPage(...), meta, navigation })` and regex `match` routes for detail pages. Sidebar groups are declared in `NAVIGATION_GROUPS` in the same file.                                                                           |
| Dashboard data layer   | [V] One module per domain in `src/dashboard/data/*.ts` calling Supabase RPCs/tables directly with the browser client; each module has a local `requireDashboardStaff()` that calls `getDashboardRole()` (`src/dashboard/data/catalog.ts:432`). RLS is the real boundary; the role cache only avoids duplicate round-trips.                                                                                                                 |
| Dashboard identity     | [V] `getDashboardRole()` reads **one** row from `user_roles` with `.maybeSingle()` and accepts only `admin` / `editor`. No row → `notifyDashboardAuthRequired()` (user is sent back to login). Type `DashboardRole = "admin" \| "editor"`.                                                                                                                                                                                                 |
| Customer auth          | [V] Supabase Auth via `src/components/customer-auth/CustomerAuthProvider.tsx`; account hub in `src/components/customer-account/*` (`CustomerHubView = "account" \| "book" \| "profile"`). Auth0 is used only inside the dashboard security layer (`src/dashboard/security/Auth0DashboardSecurity.tsx`, `AppMount.tsx`, `DashboardHeader.tsx`).                                                                                             |
| Customer order history | [V] Edge-function-only path (`supabase/functions/customer-orders`, migration `customer_order_history_edge_only`). The function validates the bearer token, applies per-user rate limits (120 / 10 min) through `public.consume_edge_rate_limit`, bounds the body size, and uses a strict CORS allowlist. **This is the template for customer-facing repair endpoints.**                                                                    |
| i18n                   | [V] Storefront: `src/lib/i18n.tsx` (`ar`/`en`, sets `dir=rtl/ltr`). Dashboard: `src/dashboard/i18n.ts` + `src/dashboard/uiTranslations.ts`, plus inline `L(en, ar)` helpers in pages (e.g. `InvoicesPage.tsx`).                                                                                                                                                                                                                            |
| Backend (Rust)         | [V] `backend/` Axum skeleton: health, readiness, `/api/me`, one read-only catalog endpoint. No business logic. **Not used for Space Call Care.**                                                                                                                                                                                                                                                                                           |
| Server functions       | [V] `createServerFn` used in only one place (`src/lib/policies.ts`). Business operations live in Postgres RPCs and Edge Functions.                                                                                                                                                                                                                                                                                                         |
| Cron                   | [V] `src/integrations/supabase/cron-auth.ts` authenticates cron requests to the Worker. [V] `pg_cron` is **not** installed.                                                                                                                                                                                                                                                                                                                |
| Tests                  | [V] `node --test e2e/*.test.mjs` (unit/SQL-shape tests), browser scripts under `e2e/*.mjs`, Playwright config, and a local Supabase stack (`e2e/helpers/prepare-commerce-stack.mjs`, Supabase CLI `2.121.0`, Docker) seeded from `e2e/fixtures/billing-live-schema.sql`. CI workflows: `dashboard-commerce-acceptance`, `dashboard-workflows`, `security-gate`, `security-pentest`, `storefront-ci`, `support-matrix-integration`, others. |
| Notifications          | [V] **No email or WhatsApp provider integration exists** (no Resend/SendGrid/SMTP/WhatsApp Cloud API code). WhatsApp appears only as `wa.me`-style contact links. The only "in-app" messaging system is the encrypted support chat (`store_support_messages` + `private.support_*`).                                                                                                                                                       |

### 1.2 Database (live, read-only inspection)

- [V] 152 migrations applied remotely; 133 migration files in `supabase/migrations/`. Remote version numbers do not always match local filenames (several were applied through the MCP/dashboard with a new timestamp). **Migration history drift is a pre-existing condition** — see §8.3.
- [V] Exposed API schema is `public`. Schemas `private`, `admin_private`, `internal_migrations` have **no USAGE for `anon`** and no table grants to `anon`/`authenticated`.
- [V] `authenticator` preloads `safeupdate` (UPDATE/DELETE without `WHERE` fails) with `statement_timeout=8s`, `lock_timeout=8s`.
- [V] Extensions: `pgcrypto`, `uuid-ossp`, `pg_net`, `pg_stat_statements`, `supabase_vault`. No `pg_cron`.
- [V] Edge Functions (19 deployed) include `customer-orders`, `create-order`, `public-cms` (`verify_jwt=false`), `dashboard-auth-throttle` (`verify_jwt=false`), `dashboard-passkey-stepup`, `dashboard-ai-assist`.

### 1.3 Established database conventions (to be followed)

1. [V] **Invoker wrapper + definer implementation.** Public RPCs are usually `SECURITY INVOKER` wrappers (`public.update_store_order_status`) that call a `SECURITY DEFINER` function in the unexposed `private` schema (`private.update_store_order_status_impl`), with `search_path=''`. EXECUTE on the private impl is granted to `authenticated` only; the private schema itself is not exposed, so the impl is unreachable through REST.
2. [V] **Staff gate:** `private.is_dashboard_staff()` = (`aal2` with a live dashboard session **or** passkey step-up) **and** a `user_roles` row with role `admin`/`editor`. `private.is_dashboard_admin()` for admin-only actions. Billing uses `private.billing_require_staff()`.
3. [V] **Optimistic concurrency:** `version integer` columns + `p_expected_version` (orders, invoices, billing settings) and `p_expected_updated_at` (`*_v2` procurement RPCs).
4. [V] **Idempotency:** `store_invoices.idempotency_key` (unique, 16–128 chars).
5. [V] **Money:** `numeric`, base currency USD, secondary currency from `store_billing_settings` (`LBP`, `exchange_rate`, `secondary_rounding`), conversion only through `private.billing_to_usd` / `private.billing_from_usd`.
6. [V] **Text constraints** on every free-text column (`char_length(...) <= N`).
7. [V] **Immutable audit tables** (`store_catalog_audit_log`, `store_order_audit_log`, `store_procurement_events`).
8. [V] Table naming: `store_*` (commerce), `cms_*` (content), `private.*` (sensitive/internal state).

---

## 2. Existing reusable database entities

### 2.1 Customers and identity

| Entity                     | Verified shape                                                                                                                                                                                                                    | Use in Space Call Care                                                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.users`               | Supabase users (27).                                                                                                                                                                                                              | [P] Owner identity for authenticated customers (`customer_user_id`).                                                                                             |
| `store_customer_profiles`  | PK `user_id → auth.users`, `full_name`, `phone`, `email`. RLS: owner-only select/insert/update.                                                                                                                                   | [P] Prefill contact details for logged-in customers. Never written by Care.                                                                                      |
| `store_customer_addresses` | Owner-only RLS; `is_draft`, `is_default`, geo, `photo_paths`.                                                                                                                                                                     | [P] Pickup/delivery address selection. Care stores an **address snapshot** on the logistics request (addresses are editable/deletable by the owner).             |
| `store_customers`          | CRM row keyed by **unique `phone_normalized`**; staff-only RLS; populated by trigger `store_orders_sync_customer` → `private.sync_customer_from_order()`; created by `public.create_store_customer`. **No link to `auth.users`.** | [P] Staff-side customer record for walk-in / external customers. Care links by `store_customer_id` and **never auto-merges** a CRM row into an account by phone. |

### 2.2 Catalog and inventory

| Entity                                     | Verified shape                                                                                                                                                                                                | Use                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `store_products`, `store_product_variants` | `stock_quantity`, `track_inventory`, `allow_backorder`, `average_cost`; triggers for audit, summary sync, **serial-tracked stock guards** (`guard_serial_stock_changes`).                                     | [P] Spare-parts catalog. No second catalog.               |
| `store_inventory_movements`                | `movement_type ∈ {purchase, sale, return, adjustment, reservation, release}`, `quantity_delta <> 0`, `reference_type text`, `reference_id text`, `created_by`. RLS: staff select/insert/update, admin delete. | [P] Single stock ledger for repair parts.                 |
| `public.adjust_store_inventory`            | `SECURITY INVOKER`; locks the variant row `FOR UPDATE`, rejects negative stock, recomputes the product total, inserts an `adjustment` movement with `reference_type='manual_dashboard'`.                      | [P] Reference implementation for the repair stock helper. |

[V] **Live movement data:** `adjustment/manual_dashboard` 22, `adjustment/product_editor` 7, `purchase/receiving` 3, `release/order_cancel` 2, `sale/order` 12. **`reservation` is allowed by the CHECK but has never been used.** Orders deduct stock immediately with `sale` and give it back with `release` on cancellation; `stock_quantity` therefore means _available-to-sell_, and there is no separate reserved quantity column.

### 2.3 Billing

| Entity                                                                      | Verified shape                                                                                                                                                                                                                                                                                                                                                                          | Use                                                                                                  |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `store_invoices`                                                            | `kind ∈ {invoice, credit_note}`, `channel ∈ {pos, web}`, `status ∈ {unpaid, partial, paid, refunded, void}`, `order_id` **nullable**, `customer_name` text (no customer FK), `currency`, `secondary_currency`, `exchange_rate`, `tax_*`, `total`, `paid_total`, `credited_total`, `idempotency_key` unique, `version`. Writes only through SECURITY DEFINER RPCs; RLS: staff read only. | [P] Repair invoices are ordinary invoices with a new `channel = 'repair'`.                           |
| `store_invoice_lines`                                                       | `order_item_id`, `product_id`, `variant_id` **all nullable**; `unit_cost`, `allocated_total`, `tax_total`, `returned_quantity`, `serials jsonb`.                                                                                                                                                                                                                                        | [P] Labour/inspection lines have no product; part lines carry `product_id`/`variant_id`/`unit_cost`. |
| `store_invoice_payments`                                                    | `kind ∈ {payment, change, refund}`, `method ∈ {cash, card, whish, transfer}`, `amount_usd`, `exchange_rate`, `shift_id`.                                                                                                                                                                                                                                                                | [P] Reused as-is through `public.record_invoice_payment`.                                            |
| `public.record_invoice_payment(p_invoice_id, p_payments jsonb, p_shift_id)` | Locks the invoice, validates tenders with `private.billing_validate_tenders`, rejects `payment_exceeds_balance` beyond tolerance, sets `partial`/`paid`, updates the order only when `order_id` is not null.                                                                                                                                                                            | [P] **Partial payments, overpayment protection and currency handling come for free.**                |
| `store_billing_settings`                                                    | Singleton: LBP rate, rounding, tax, prefixes, cashier limits, `require_open_shift`.                                                                                                                                                                                                                                                                                                     | [P] Source of exchange rate and tax for quotations.                                                  |
| `private.billing_next_number(kind)`                                         | Sequential numbering with configured prefix.                                                                                                                                                                                                                                                                                                                                            | [P] Reused for repair invoice numbers.                                                               |

### 2.4 Product warranty and serials

- [V] `store_order_items.warranty_snapshot jsonb`, `warranty_sale_date`, `warranty_activation_date`, `warranty_activated_by`, `warranty_activated_at`, `warranty_expires_on`; expiry computed by `private.store_warranty_expiry(policy, starts_on)` (`unit` days/months/years + `duration`).
- [V] Serialized stock: `store_receiving_serials` (`serial_number`, `imei1`, `imei2`, `condition`, `inventory_status`) linked to sold lines through `private.store_order_serial_assignments(order_item_id, serial_id, sold_at, ...)`.
- [P] When staff register a device by serial/IMEI, Care can **look up** whether Space Call sold that unit and read the product-warranty dates. This is read-only; Care never edits product-warranty columns.

### 2.5 Other reusable infrastructure

- [V] `public.consume_edge_rate_limit(key, window_seconds, limit)` (SECURITY DEFINER, EXECUTE for `service_role` only) + table `edge_rate_limits` (deny-all RLS). → rate limiting for public tracking.
- [V] Storage buckets: `cms-media` (**public**, images only), `customer-address-media` (private, owner folder = `auth.uid()`), `procurement-private` (private, staff only, PDF + images, 20 MB).
- [V] Dashboard components to reuse: `DashboardResponsiveTable`, `DashboardModal`, `DashboardConfirmDialog`, `DashboardLoadError`, `DashboardListViews`, `PageTitle`, billing `InvoiceDocument`/`TenderEditor`, hooks `useDashboardQueryState`, `useDashboardFormGuard`, `useDashboardRealtimeRefresh`, `lib/exportCsv.ts`, `lib/loadAllRows.ts`.
- [V] `TurnstileChallenge` component + `VITE_TURNSTILE_SITE_KEY` (optional bot challenge).

---

## 3. Proposed new database entities

All tables [P]. Naming: `repair_*` in `public` (Data API, RLS on), sensitive state in `private.repair_*`. Every table: `id uuid pk default gen_random_uuid()`, `created_at timestamptz not null default now()`, `updated_at` where rows are mutable, text-length CHECKs, RLS enabled, explicit `revoke all ... from anon, authenticated` followed by minimal grants.

### 3.1 Configuration (Phase 1)

| Table                        | Key columns                                                                                                                                                                                                                                                 | Notes                                                                                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repair_device_categories`   | `parent_id` (self FK, nullable), `slug` unique, `name_en`, `name_ar`, `is_active`, `sort_order`, `store_category_id` (nullable FK → `store_categories`)                                                                                                     | Hierarchy optional. Deactivate, never delete when referenced.                                                                                                                               |
| `repair_device_types`        | `category_id` FK, `slug`, `name_en`, `name_ar`, `identifier_rules jsonb` (e.g. `{"imei":"optional"}`), `is_active`                                                                                                                                          | IMEI is never required unless a type explicitly says so.                                                                                                                                    |
| `repair_device_brands`       | `name`, `slug` unique, `cms_brand_id` (nullable FK → `cms_brands`), `is_active`                                                                                                                                                                             | [D] See §3.6.                                                                                                                                                                               |
| `repair_device_models`       | `brand_id` FK, `device_type_id` FK nullable, `name`, `is_active`; unique (`brand_id`, lower(`name`))                                                                                                                                                        |                                                                                                                                                                                             |
| `repair_field_definitions`   | `scope_category_id` / `scope_type_id` (exactly one), `key` (`^[a-z][a-z0-9_]{1,40}$`), `label_en/ar`, `data_type ∈ {text, number, integer, boolean, date, select, multiselect}`, `options jsonb`, `is_required`, `validation jsonb`, `is_active`, `version` | Mirrors the existing `store_categories.spec_template` + `validate_store_product_specifications` pattern. Definitions are deactivated, never deleted, so old device metadata stays readable. |
| `repair_checklist_templates` | scope (category/type), `kind ∈ {intake, inspection, diagnostic, repair, quality_control}`, `items jsonb` (validated array), `version`, `is_active`                                                                                                          | Different templates per device family.                                                                                                                                                      |
| `repair_settings`            | singleton (`id boolean pk default true`), reference prefix, default inspection fee (USD), inspection-authorization policy, quotation validity days, pickup/delivery enabled flags and fees, terms version, `version`                                        | Same singleton pattern as `store_billing_settings`.                                                                                                                                         |

### 3.2 Core repair records (Phase 1)

| Table                                 | Key columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Notes                                                                                                                                                                                        |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repair_devices`                      | `owner_user_id` (FK `auth.users`, nullable), `store_customer_id` (FK `store_customers`, nullable), `category_id`, `device_type_id`, `brand_id`, `model_id` (all nullable FKs), `custom_name`, `serial_number`, `imei` (nullable, validated only by type rules), `purchase_date`, `purchased_from_space_call boolean`, `linked_order_item_id` (nullable FK `store_order_items`), `attributes jsonb` (validated), `description`                                                                                                                                                                                                                                                                                                                                         | One device → many repairs over time.                                                                                                                                                         |
| `repair_requests`                     | `reference` (unique, non-sequential, e.g. `RC-7K4M-Q2ZD`), `device_id` FK, `customer_user_id`, `store_customer_id`, contact snapshot (`contact_name`, `contact_phone`, `contact_email`, `preferred_channel ∈ {phone, whatsapp, email, sms}`), `status`, `hold_from_status`, `priority ∈ {low, normal, high, urgent}`, `source ∈ {customer_portal, in_store, staff, service_center}`, `service_mode ∈ {drop_off, pickup, external_center}`, `problem_category`, `problem_description`, `symptoms`, `issue_started_on`, `intake_condition jsonb`, `accessories jsonb`, `expected_completion_at`, `current_quotation_id`, `assigned_technician_id`, `assigned_service_center_id`, `customer_note`, `version`, `received_at`, `completed_at`, `delivered_at`, `closed_at` | `CHECK (customer_user_id is not null or store_customer_id is not null or contact_phone is not null)`. Internal notes live in a separate table (never a column on the customer-readable row). |
| `repair_status_history`               | `repair_request_id`, `from_status`, `to_status`, `actor_user_id` (nullable = system), `actor_kind ∈ {staff, customer, system}`, `reason`, `customer_message`, `customer_visible boolean`, `created_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | **Append-only**: no UPDATE/DELETE grants, plus a trigger that raises on update/delete.                                                                                                       |
| `private.repair_internal_notes`       | `repair_request_id`, `author_user_id`, `body`, `created_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Private schema; staff read via RPC only.                                                                                                                                                     |
| `repair_status_transitions`           | `from_status`, `to_status`, `required_capability`, `requires_reason`, `customer_visible_default`, `is_active`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Configurable transition table **seeded from code**; the RPC still enforces the hard business gates in §6.2 regardless of configuration.                                                      |
| `private.repair_tracking_credentials` | `repair_request_id`, `secret_hash bytea` (SHA-256 of a 120-bit random secret; see Appendix A), `issued_at`, `expires_at`, `revoked_at`, `last_used_at`, `issued_by`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Private schema. Raw secret never stored or logged.                                                                                                                                           |
| `repair_staff`                        | `user_id` PK FK `auth.users`, `display_name`, `capabilities text[]` (checked against an allowlist), `is_active`, `created_by`, `updated_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **Separate from `user_roles`** — see §5.2.                                                                                                                                                   |

### 3.3 Operations (Phase 3)

| Table                    | Notes                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `repair_assignments`     | `repair_request_id`, `assignee_user_id` or `service_center_id` (exactly one), `status ∈ {active, completed, reassigned, cancelled}`, `assigned_by`, `reason`, `assigned_at`, `ended_at`. History preserved; one active assignment per repair (partial unique index).                                                                                                           |
| `repair_service_centers` | name, contact, address, `is_active`, terms.                                                                                                                                                                                                                                                                                                                                    |
| `repair_diagnostics`     | `kind ∈ {initial, additional, final_verification}`, `template_id`, `template_version`, `checklist jsonb`, `findings`, `root_cause`, `recommended_action`, `labor_estimate_minutes`, `customer_summary`, `customer_visible`, `technician_user_id`, `submitted_at`. Immutable after `submitted_at`. Internal details stay in staff-only columns that customer RPCs never select. |
| `repair_labor_entries`   | technician, minutes, `internal_rate_usd` snapshot (cost; staff-finance only).                                                                                                                                                                                                                                                                                                  |
| `repair_attachments`     | `storage_path`, `kind ∈ {intake, damage, diagnostic, progress, final, document, approval}`, `visibility ∈ {internal, customer}`, `mime_type`, `size_bytes`, `uploaded_by`, `sha256`.                                                                                                                                                                                           |
| `repair_quality_checks`  | checklist result, `passed boolean`, `checked_by`, notes.                                                                                                                                                                                                                                                                                                                       |

### 3.4 Commercial (Phases 4–5)

| Table                    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `repair_quotations`      | `repair_request_id`, `version` (unique per repair), `status ∈ {draft, issued, approved, rejected, expired, superseded, cancelled}`, `currency='USD'`, `exchange_rate` + `secondary_currency` **snapshotted from `store_billing_settings` at issue time**, `tax_rate`, `tax_inclusive`, `subtotal`, `discount_total`, `tax_total`, `total` (all server-computed), `valid_until`, `estimated_completion_at`, `terms_version`, `customer_note`, `issued_by`, `issued_at`. Rows are immutable once issued except the status column; a material change creates version `n+1` and marks `n` as `superseded`. |
| `repair_quotation_items` | `kind ∈ {inspection, part, labor, service, discount}`, `product_id`/`variant_id` (parts only), `description`, `quantity`, `unit_price`, `unit_cost` (internal), `line_total`.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `repair_approvals`       | `quotation_id`, `decision ∈ {approved, rejected}`, `actor_kind ∈ {customer, staff_on_behalf}`, `actor_user_id`, `method ∈ {portal, public_tracking, in_store, phone}`, `terms_version`, `decided_at`. Append-only. Unique (`quotation_id`) for the decisive row.                                                                                                                                                                                                                                                                                                                                       |
| `repair_parts_usage`     | `repair_request_id`, `quotation_item_id` nullable, `product_id`, `variant_id`, `quantity`, `state ∈ {planned, reserved, consumed, released, reversed}`, `idempotency_key` unique, `reserve_movement_id`, `consume_movement_id`, `reverse_movement_id`, `unit_cost_snapshot`, `actor` columns, `version`.                                                                                                                                                                                                                                                                                               |
| `repair_invoices`        | link table `repair_request_id`, `invoice_id` **unique** FK `store_invoices`, `purpose ∈ {inspection, deposit, final, warranty_claim}`. No column is added to `store_invoices`.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `repair_warranties`      | `reference`, `repair_request_id`, `device_id`, `covered_work`, `starts_on`, `expires_on`, `duration jsonb` (same shape as product policy), `conditions`, `exclusions`, `status ∈ {active, expired, voided}`, `voided_reason`.                                                                                                                                                                                                                                                                                                                                                                          |
| `repair_warranty_claims` | `warranty_id`, `new_repair_request_id`, `status ∈ {submitted, approved, rejected}`, `decided_by`, `reason`. (Claim status lives on the claim; the warranty status set in the brief — "Claim Submitted/Approved/Rejected" — is derived for display.)                                                                                                                                                                                                                                                                                                                                                    |

### 3.5 Logistics and notifications (Phase 6)

| Table                            | Notes                                                                                                                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repair_logistics_requests`      | `kind ∈ {pickup, delivery}`, `status ∈ {requested, scheduled, in_transit, completed, cancelled}`, `address_snapshot jsonb`, `window_start/end`, `fee_usd`, `assigned_user_id`, `provider_label`. No courier API until a provider is configured.                                 |
| `repair_custody_events`          | append-only: `event ∈ {received, transferred_to_technician, sent_to_service_center, returned_from_service_center, handed_to_courier, delivered_to_customer}`, `from_party`, `to_party`, `condition_note`, `accessories jsonb`, `attachment_id`, `actor_user_id`, `occurred_at`. |
| `repair_notification_events`     | outbox: `repair_request_id`, `event_type`, `idempotency_key` unique, `payload jsonb` (allowlisted), `created_at`.                                                                                                                                                               |
| `repair_notification_deliveries` | `event_id`, `channel ∈ {in_app, email, whatsapp}`, `status ∈ {pending, not_configured, sent, delivered, failed, skipped_by_preference}`, `attempts`, `next_attempt_at`, `provider_message_id`, `last_error`. `delivered` is set only from a provider callback.                  |
| `repair_notification_templates`  | `event_type`, `channel`, `locale ∈ {ar, en}`, `subject`, `body`, `version`.                                                                                                                                                                                                     |
| `repair_customer_preferences`    | per user: channels, locale, warranty reminders opt-in.                                                                                                                                                                                                                          |

### 3.6 Decisions needed

- [D] **Device taxonomy.** Storefront categories (`store_categories`, 19 rows) and brands (`cms_brands`, 27 rows, with SEO and visibility) describe what the shop sells. Repairs cover things the shop does not sell (washing machines, printers, …). Recommendation: separate `repair_device_categories` / `repair_device_brands` with **optional** links to `store_categories` / `cms_brands`, so repair staff can add a brand without touching storefront CMS and the storefront brand directory is not polluted.
- [D] **Existing admins and editors.** Recommendation: existing `admin` = implicit Care administrator (they can already grant roles); `editor` gets **no** Care capability by default.
- [D] **Guest submissions.** Recommendation: allow guest repair requests through a rate-limited, Turnstile-protected Edge Function (checkout already requires login, so this is a deliberate exception that has to be approved).
- [D] **Pre-reception status.** The brief's lifecycle starts at _Received_. A portal request exists **before** the device arrives, so a `requested` status is proposed ahead of `received`.

---

## 4. Relationship diagrams

### 4.1 Core (Phases 1–3)

```mermaid
erDiagram
  AUTH_USERS ||--o{ REPAIR_REQUESTS : "customer_user_id (optional)"
  STORE_CUSTOMERS ||--o{ REPAIR_REQUESTS : "store_customer_id (optional)"
  AUTH_USERS ||--o{ REPAIR_DEVICES : "owner_user_id (optional)"
  REPAIR_DEVICE_CATEGORIES ||--o{ REPAIR_DEVICE_CATEGORIES : parent
  REPAIR_DEVICE_CATEGORIES ||--o{ REPAIR_DEVICE_TYPES : has
  REPAIR_DEVICE_BRANDS ||--o{ REPAIR_DEVICE_MODELS : has
  REPAIR_DEVICE_TYPES ||--o{ REPAIR_DEVICES : classifies
  REPAIR_DEVICE_MODELS ||--o{ REPAIR_DEVICES : "model (optional)"
  REPAIR_FIELD_DEFINITIONS }o--|| REPAIR_DEVICE_TYPES : "scope"
  STORE_ORDER_ITEMS ||--o{ REPAIR_DEVICES : "linked sale (optional)"
  REPAIR_DEVICES ||--o{ REPAIR_REQUESTS : "repaired many times"
  REPAIR_REQUESTS ||--o{ REPAIR_STATUS_HISTORY : "append-only"
  REPAIR_REQUESTS ||--o{ REPAIR_INTERNAL_NOTES : private
  REPAIR_REQUESTS ||--o{ REPAIR_TRACKING_CREDENTIALS : private
  REPAIR_REQUESTS ||--o{ REPAIR_ASSIGNMENTS : history
  REPAIR_SERVICE_CENTERS ||--o{ REPAIR_ASSIGNMENTS : "external"
  REPAIR_REQUESTS ||--o{ REPAIR_DIAGNOSTICS : has
  REPAIR_REQUESTS ||--o{ REPAIR_ATTACHMENTS : has
  REPAIR_REQUESTS ||--o{ REPAIR_CUSTODY_EVENTS : "append-only"
```

### 4.2 Commercial (Phases 4–5)

```mermaid
erDiagram
  REPAIR_REQUESTS ||--o{ REPAIR_QUOTATIONS : "versions"
  REPAIR_QUOTATIONS ||--o{ REPAIR_QUOTATION_ITEMS : lines
  REPAIR_QUOTATIONS ||--o{ REPAIR_APPROVALS : decisions
  REPAIR_QUOTATION_ITEMS }o--o| STORE_PRODUCT_VARIANTS : "part"
  REPAIR_REQUESTS ||--o{ REPAIR_PARTS_USAGE : parts
  REPAIR_PARTS_USAGE }o--|| STORE_PRODUCT_VARIANTS : variant
  REPAIR_PARTS_USAGE ||--o{ STORE_INVENTORY_MOVEMENTS : "reference_type=repair_part"
  REPAIR_REQUESTS ||--o{ REPAIR_INVOICES : billed
  REPAIR_INVOICES }o--|| STORE_INVOICES : "channel=repair"
  STORE_INVOICES ||--o{ STORE_INVOICE_LINES : lines
  STORE_INVOICES ||--o{ STORE_INVOICE_PAYMENTS : payments
  REPAIR_REQUESTS ||--o| REPAIR_WARRANTIES : grants
  REPAIR_WARRANTIES ||--o{ REPAIR_WARRANTY_CLAIMS : claims
  REPAIR_WARRANTY_CLAIMS }o--|| REPAIR_REQUESTS : "follow-up repair"
```

---

## 5. Authorization architecture

### 5.1 Verified constraints

- [V] `user_roles(user_id, role)` with PK (`user_id`, `role`), `CHECK role in ('admin','editor')`, `CHECK mfa_required = true`, triggers `guard_last_dashboard_admin`, `guard_dashboard_role_self_mfa_update`. Only admins can insert/delete roles.
- [V] Frontend `getDashboardRole()` uses `.maybeSingle()` on `user_roles` for the current user. **A user with two `user_roles` rows would get an error, be treated as having no role, and be locked out of the dashboard.** A user with no row is redirected to login.

### 5.2 Design [P]

1. **Do not add repair roles to `user_roles`.** Widening its CHECK would make `is_dashboard_staff()`-gated RLS and the frontend role cache behave unpredictably, and multi-role users would be locked out (see 5.1). Instead: `repair_staff(user_id, capabilities text[])`.
2. **Capabilities** (allowlisted): `care.admin`, `care.manage`, `care.reception`, `care.technician`, `care.finance`, `care.reports`. Role bundles in the UI map to capabilities:

   | Role (brief)         | Capabilities                                    |
   | -------------------- | ----------------------------------------------- |
   | Repair Administrator | `care.admin` (implies all)                      |
   | Repair Manager       | `care.manage`, `care.reception`, `care.reports` |
   | Receptionist         | `care.reception`                                |
   | Technician           | `care.technician`                               |
   | Accountant           | `care.finance`, `care.reports`                  |

3. **Helper:** `private.has_care_capability(p_cap text) returns boolean` — `SECURITY DEFINER`, `search_path=''`, **requires the same assurance as dashboard staff** (`private.has_dashboard_aal2()` or passkey step-up) and either `private.is_dashboard_admin()` (if [D] accepted) or an active `repair_staff` row containing the capability or `care.admin`.
4. **Technician scope:** `private.can_access_repair(p_repair_id)` = `care.reception`/`care.manage`/`care.admin` → all repairs; `care.technician` → only repairs with an **active assignment** to `auth.uid()`; `care.finance` → all repairs, financial columns only through finance RPCs.
5. **Customers:** row access through `customer_user_id = (select auth.uid())` **only inside RPCs/Edge Functions** that return allowlisted columns. Customers get **no direct table SELECT** on `repair_requests` (the table contains assignment and staff fields).
6. **Public tracking:** no database role at all — the Edge Function verifies the credential with the service role and returns a fixed allowlist.
7. **Writes:** no INSERT/UPDATE/DELETE grants to `authenticated` on any `repair_*` table. Every write is a `public.*` invoker wrapper → `private.*_impl` definer function that checks the capability, locks rows, validates input and writes history in one transaction.
8. **Dashboard shell access for Care-only staff:** extend the gate so a user with an active `repair_staff` row (and aal2) can open the dashboard, see only the Care section, and is redirected away from other sections. Implemented through a new RPC `dashboard_access_scope()` returning `{ staff_role, care_capabilities }`; `getDashboardRole()` stays unchanged for existing pages. This is an integration risk (§9, R1).

---

## 6. API and RPC design

### 6.1 Placement rules

| Kind of operation                    | Where                                                                                                                                                                                                      |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staff operations (dashboard)         | `public.care_*` SECURITY INVOKER wrapper → `private.care_*_impl` SECURITY DEFINER (existing pattern).                                                                                                      |
| Authenticated customer reads/actions | Edge Function `care-customer` (pattern of `customer-orders`): validates JWT, rate-limits per user, calls `private.care_customer_*` functions granted to `service_role` only, passing the verified user id. |
| Guest submission + public tracking   | Edge Function `care-public` (`verify_jwt=false`, like `public-cms`): Turnstile (when configured), per-IP-hash and per-reference rate limits through `consume_edge_rate_limit`, generic errors.             |
| Notification dispatch                | Edge Function `care-notify` invoked by the Worker cron (`cron-auth.ts`), because `pg_cron` is not installed.                                                                                               |

### 6.2 Operations [P]

| Operation                                                                                           | Phase | Notes                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `care_create_repair_request(payload, idempotency_key)`                                              | 1     | Reception/staff. Creates/links device, validates attributes, generates reference, issues tracking secret (returned **once**), writes first history row. |
| `care_list_repairs(filters, sort, page, page_size)`                                                 | 1     | Server-side pagination, bounded `page_size ≤ 100`, technician scope applied.                                                                            |
| `care_get_repair(id)`                                                                               | 1     | Staff detail; internal notes only with capability.                                                                                                      |
| `care_transition_status(id, to_status, expected_version, reason, customer_message, internal_note)`  | 1     | Locks row, checks transition table + hard gates, appends history, enqueues notification.                                                                |
| `care_rotate_tracking_credential(id)` / revoke                                                      | 1     | Returns new secret once; revokes previous.                                                                                                              |
| `care_save_device_catalog_*` / `care_save_field_definition`                                         | 1     | Admin/manager config; deactivate instead of delete.                                                                                                     |
| `care_customer_list / get / submit / approve_quotation / reject_quotation / claim_repair`           | 2     | Through `care-customer` Edge Function.                                                                                                                  |
| `care_public_submit`, `care_public_track(reference, secret)`                                        | 1–2   | Through `care-public`.                                                                                                                                  |
| `care_assign`, `care_add_diagnostic`, `care_add_note`, `care_register_attachment`, `care_record_qc` | 3     |                                                                                                                                                         |
| `care_reserve_part`, `care_consume_part`, `care_release_part`, `care_reverse_part`                  | 4     | See §6.4.                                                                                                                                               |
| `care_create_quotation`, `care_issue_quotation`, `care_record_approval_on_behalf`                   | 5     |                                                                                                                                                         |
| `care_issue_invoice(repair_id, purpose, idempotency_key)`                                           | 5     | Builds invoice + lines from the approved quotation and actual consumption; payments via existing `record_invoice_payment`.                              |
| `care_create_warranty`, `care_submit_warranty_claim`, `care_decide_claim`                           | 5     |                                                                                                                                                         |
| `care_report_*`                                                                                     | 7     | Finance reports require `care.finance`/`care.admin`.                                                                                                    |

**Hard business gates** enforced in `care_transition_status` regardless of configuration:

- `→ in_repair` requires an `approved` current quotation **or** a zero-charge path (warranty claim / goodwill) recorded with a reason.
- `→ ready_for_pickup` requires a passed `repair_quality_checks` row after the last `in_repair`.
- `→ delivered` requires a `delivered_to_customer` custody event and either a settled repair invoice or an explicit `care.manage` override with reason.
- `→ on_hold` stores `hold_from_status`; leaving hold returns only to that status.
- `cancelled`, `rejected`, `unrepairable` require a reason; terminal except for an admin `reopen` with reason.

### 6.3 Status machine [P]

```mermaid
stateDiagram-v2
  [*] --> requested : portal / guest
  [*] --> received : in-store intake
  requested --> received
  received --> inspection
  inspection --> awaiting_approval
  inspection --> unrepairable
  awaiting_approval --> waiting_parts : approved
  awaiting_approval --> in_repair : approved
  awaiting_approval --> rejected : customer rejected
  waiting_parts --> in_repair
  in_repair --> quality_control
  in_repair --> inspection : additional inspection
  quality_control --> in_repair : QC failed
  quality_control --> ready_for_pickup : QC passed
  ready_for_pickup --> delivered
  rejected --> ready_for_pickup : return device unrepaired
  unrepairable --> ready_for_pickup : return device
  requested --> cancelled
  received --> cancelled
  inspection --> on_hold
  waiting_parts --> on_hold
  in_repair --> on_hold
  on_hold --> inspection
  on_hold --> waiting_parts
  on_hold --> in_repair
  delivered --> [*]
  cancelled --> [*]
```

A rejected or unrepairable device still has to be handed back, so those states lead to `ready_for_pickup` → `delivered` (with the inspection fee invoiced when the policy says so).

### 6.4 Spare parts and stock [P]

Verified basis: `stock_quantity` = available stock; orders use `sale`/`release`; `reservation` is allowed but unused.

| Step                    | Ledger effect                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Part added to quotation | **None.**                                                                                                                |
| Reserve (optional)      | `reservation`, `-q`, `reference_type='repair_part'`, `reference_id=<usage id>` → stock is no longer sellable by POS/web. |
| Consume (was reserved)  | In one transaction: `release +q` and `repair_usage -q` (net zero, both auditable).                                       |
| Consume (not reserved)  | `repair_usage -q` with the same lock + non-negative check as `adjust_store_inventory`.                                   |
| Release reservation     | `release +q`.                                                                                                            |
| Reverse consumption     | `return +q`, `reference_type='repair_part_reversal'`.                                                                    |

- Migration: widen `store_inventory_movements_movement_type_check` to add `'repair_usage'` (additive; all existing rows stay valid).
- Duplicate protection: `repair_parts_usage.state` machine + `FOR UPDATE` lock + unique `idempotency_key`; a consumed row cannot be consumed again.
- Concurrency: lock the variant row first (same order as existing functions) to avoid deadlocks with POS.
- v1 scope: serial-tracked products are **rejected as repair parts** until the serial guard (`guard_serial_stock_changes`) interaction is designed (R4).

### 6.5 Billing integration [P]

- Widen `store_invoices_channel_check` to `('pos','web','repair')` (additive).
- New `private.care_issue_invoice_impl` mirrors `issue_order_invoice` (numbering, settings snapshot, tax) but builds lines from the approved quotation and actual consumption; it writes `repair_invoices` in the same transaction and honours `idempotency_key`.
- Payments, partial payments, LBP/USD, overpayment rejection: existing `public.record_invoice_payment` unchanged.
- Credit notes/refunds: existing `pos_create_return` must be checked for non-POS invoices and non-product lines before reuse (R6). If it cannot handle them, a repair-specific credit-note RPC that reuses `billing_next_number('credit_note')` is added in Phase 5.
- Customers never read `store_invoices` (staff-only RLS); the customer API returns `total`, `paid_total`, `balance` for the linked invoices only.
- Profitability: revenue from `store_invoices` (`channel='repair'`, net of credit notes) − parts cost (`repair_parts_usage.unit_cost_snapshot × consumed qty`) − labour cost (`repair_labor_entries`). Never from quotations alone.

---

## 7. Storage design [P]

- New private bucket **`repair-private`**: `public=false`, `file_size_limit` 50 MB (video), `allowed_mime_types` = `image/jpeg, image/png, image/webp, image/heic, image/heif, video/mp4, video/webm, video/quicktime, application/pdf`.
- Paths: `repairs/<repair_id>/<attachment_id>.<ext>` (server-generated names; the original file name is stored only as metadata). Customer pre-submission uploads: `intake/<auth.uid()>/<uuid>.<ext>`, moved/registered when the request is created.
- Storage RLS: staff INSERT/SELECT when `private.can_access_repair(<repair id from path>)` holds; customer INSERT/SELECT only on their own `intake/<uid>/` folder. Upsert needs INSERT+SELECT+UPDATE, so customers get no UPDATE and cannot overwrite.
- Customers download only `visibility='customer'` attachments through **short-lived signed URLs issued by the `care-customer` / `care-public` Edge Functions after the ownership check**. `cms-media` (public) is never used for repair files.

---

## 8. Migration plan

### 8.1 Files

One migration file per phase step, created in `supabase/migrations/` with the existing `YYYYMMDDHHMMSS_<name>.sql` convention, applied with the **same version** remotely so history stays aligned. Planned:

1. `…_care_foundation_config.sql` — settings, taxonomy, field definitions, templates, `repair_staff`, capability helpers.
2. `…_care_core_requests.sql` — devices, requests, history, internal notes, transitions, tracking credentials, RPCs, RLS, grants.
3. `…_care_storage.sql` — bucket + storage policies.
4. Later phases: operations, inventory (`repair_usage`), billing (`repair` channel), warranty, logistics, notifications, reports.

### 8.2 Safety rules

- Additive only: new tables, new functions, **widened** CHECK constraints (drop + recreate the same constraint with a superset in one transaction; existing rows always satisfy it).
- Every table: RLS on, `revoke all from anon, authenticated, public`, explicit grants, FK indexes created in the same migration.
- Every function: `search_path=''`, `revoke execute ... from public`, grants only to the intended role.
- `safeupdate` is active: every UPDATE/DELETE has a WHERE clause.
- Tested on the local stack built from `e2e/fixtures/billing-live-schema.sql` **before** any remote apply; advisors (`security`, `performance`) compared with the baseline in §9.2 after each apply.
- Rollback: each migration has a matching `-- rollback` section (drop new objects in reverse order; re-narrow CHECK constraints only when no new-value rows exist). New tables hold no data until the feature is enabled, so rollback before go-live loses nothing.
- Remote apply happens **only after the owner approves each phase**.

### 8.3 Pre-existing migration drift

Remote history has 152 entries vs 133 local files with partly different version numbers. Running `supabase db push` against production is therefore unsafe today. Care migrations are applied one by one with `apply_migration` using the local file's version, and the drift is reported, not "fixed", inside this project.

---

## 9. Integration risks

### 9.1 Risks

| #   | Risk                                                                                                                    | Mitigation                                                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| R1  | Care-only staff (technicians) have no `user_roles` row and would be bounced from the dashboard by `getDashboardRole()`. | `dashboard_access_scope()` + Care-only shell mode; existing pages keep their current gate. Regression-test admin/editor login. |
| R2  | Adding roles to `user_roles` would lock out multi-role users (`.maybeSingle()`).                                        | Separate `repair_staff` table (§5.2).                                                                                          |
| R3  | MFA: `is_dashboard_staff()` requires aal2 or passkey step-up. Technicians must enrol TOTP/passkey.                      | Care capability helper requires the same assurance; onboarding documented.                                                     |
| R4  | Serial-tracked products have stock guards; consuming them as parts may fail or corrupt serial status.                   | v1 rejects serial-tracked parts; designed in Phase 4.                                                                          |
| R5  | `InvoicesPage` renders any non-`pos` channel as "Website"; channel filter options are hard-coded.                       | Add the `repair` label/filter (EN/AR) when the channel is widened.                                                             |
| R6  | `pos_create_return` may assume POS/web invoices and product lines.                                                      | Verify in Phase 5 before reuse; otherwise a dedicated credit-note RPC.                                                         |
| R7  | Dashboard analytics read `store_sales` (orders). Repair revenue will **not** appear in existing sales analytics.        | Intended: separate Care reports; documented so totals are not expected to match.                                               |
| R8  | No notification provider exists.                                                                                        | Outbox + in-app first; email/WhatsApp marked `not_configured` until credentials exist.                                         |
| R9  | No `pg_cron`.                                                                                                           | Retries/reminders via the Worker cron + `cron-auth.ts`.                                                                        |
| R10 | Migration history drift (§8.3).                                                                                         | Apply one migration at a time with matching versions.                                                                          |
| R11 | Using `reservation` movements for the first time may affect any report that sums movement types.                        | Check inventory/analytics RPCs for movement-type assumptions in Phase 4.                                                       |
| R12 | Guest submissions open an unauthenticated write path.                                                                   | Turnstile + rate limits + payload bounds + `requested` status that staff must accept.                                          |

### 9.2 Security baseline (pre-existing, not caused by Care)

- [V] Supabase advisor "RLS disabled" on `admin_private.sessions` and `internal_migrations.media_url_backup_20260919` (flagged critical). **Verified not reachable through the Data API**: neither schema has USAGE for `anon`, and there are no table grants to `anon`/`authenticated`. Enabling RLS on them is still recommended; it was **not** applied (out of scope, needs owner approval). Suggested SQL: `alter table admin_private.sessions enable row level security; alter table internal_migrations.media_url_backup_20260919 enable row level security;`
- [V] 15 × "SECURITY DEFINER callable by authenticated": all billing/POS RPCs (`pos_*`, `record_invoice_payment`, `get_invoice`, `list_invoices`, `issue_order_invoice`, `void_invoice`, `get_billing_settings`, `update_billing_settings`). Each starts with `private.billing_require_staff()` (verified for `record_invoice_payment`). Intentional by design; Care will not add to this list (Care definer functions live in `private`).
- [V] 10 × "RLS enabled, no policy" — all in `private` (support chat state, serial assignments): deny-all by design.
- [V] 19 unindexed foreign keys (all audit/actor columns such as `store_invoices.issued_by`, `store_invoice_payments.received_by`, `store_invoice_lines.order_item_id`). Not changed by Care; every Care FK gets an index.
- [V] Leaked-password protection is disabled in Supabase Auth (dashboard setting).

---

## 10. Test strategy

Runner choice follows the repo: SQL/RPC behaviour on the local Supabase stack (Docker + CLI `2.121.0`, fixture `billing-live-schema.sql`) driven by `node --test` files in `e2e/`, and browser flows with Playwright scripts.

| Suite                      | Phase       | Content (from the brief's matrix)                                                                                                                                                |
| -------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `care-devices.test.mjs`    | 1           | Smartphone, laptop, home appliance, office equipment, unknown custom device; new/deactivated category; custom-field validation; IMEI not required for non-phone types.           |
| `care-lifecycle.test.mjs`  | 1           | Valid/invalid/unauthorized transitions, hard gates, on-hold return, cancellation/unrepairable/rejection reasons, history append-only (UPDATE/DELETE fail).                       |
| `care-tracking.test.mjs`   | 1           | Valid, invalid, revoked, expired credentials; rate limit; identical error for unknown reference vs wrong secret; response allowlist (no PII, notes, costs).                      |
| `care-rls.test.mjs`        | 1–3         | Anon/customer/technician/receptionist/finance isolation per table and RPC; IDOR attempts with foreign ids; no direct table writes; storage isolation.                            |
| `care-customer.test.mjs`   | 2           | Registered and guest submission; own-requests only; claim with valid secret; claim refused without secret or for an already-claimed repair.                                      |
| `care-technician.test.mjs` | 3           | Assigned-only visibility; no finance access; reassignment keeps history.                                                                                                         |
| `care-inventory.test.mjs`  | 4           | Quote without deduction, reserve, consume once, duplicate blocked, insufficient stock, concurrent consumption (two sessions), reversal, movement references.                     |
| `care-billing.test.mjs`    | 5           | Quotation math and versioning, approval required, invoice issue idempotency, partial payments, LBP/USD, overpayment, refunds; **regression run of existing POS/invoice suites**. |
| Browser                    | 2–7         | Portal wizard (AR/EN, RTL/LTR, mobile), dashboard queue/detail, technician mobile view, before/after screenshots for every UI change.                                            |
| Regression                 | every phase | `bun run check` (typecheck, lint, unit, build, SSR smoke) + existing commerce acceptance and dashboard workflow suites.                                                          |

---

## 11. Deployment requirements

1. Per phase: tests green locally → owner approval → apply migration(s) to project `rtwyankpxtffqqrasyzw` → advisors compared with §9.2 → generated types (`src/integrations/supabase/types.ts`) refreshed → Edge Functions deployed (`care-public`, `care-customer`, later `care-notify`) → Worker deploy through the existing workflow.
2. Secrets (Edge Function env, never in the repo or the browser): `CARE_TURNSTILE_SECRET_KEY` (required before guest submissions are switched on; without it `care-public` refuses guest submissions), optionally `CARE_PUBLIC_ALLOWED_ORIGINS` (comma-separated exact https origins for a preview or staging host), later email/WhatsApp provider keys. No tracking pepper is needed (Appendix A).
3. Feature exposure: navigation entries and the "My Services" tab are hidden behind a setting until Phase 2 passes, so the merged code can ship without being visible.
4. Git: work is committed on the session branch `claude/wonderful-gates-3pd557` and merged to `main` through a pull request per phase; no force-push (Lovable sync). Status of local commit, PR, merge, migration apply, deploy and production verification is reported separately for each phase.
5. No DNS, Cloudflare, or unrelated Supabase settings are changed.

---

## Appendix A — Phase 1 as implemented (local only, not applied to production)

Approved on 2026-12-19 with all four decisions in §3.6. Implemented and tested on the local Supabase stack only.

**Migrations** (additive, no `DROP`/`CASCADE`, no change to `user_roles`, inventory or billing):

| File                                                     | Content                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261219200000_care_phase1_foundation.sql`              | `repair_staff` (capabilities), capability helpers with the dashboard AAL2/passkey gate, `repair_settings` (every customer-facing flag **off**), device taxonomy, dynamic field definitions with server-side attribute validation, catalog/staff/settings RPCs.                                                 |
| `20261219200100_care_phase1_repairs.sql`                 | `repair_devices`, `repair_requests`, `repair_status_transitions` (29 rows), append-only `repair_status_history`, `repair_assignments`, `private.repair_internal_notes` (append-only), `private.repair_tracking_credentials`, staff RPCs (create, get, list, transition, assign, note, rotate/revoke tracking). |
| `20261219200200_care_phase1_access_paths.sql`            | `service_role`-only entry points for Edge Functions: public tracking, guest submission, public catalog, customer submit/list/detail, account linking (claim).                                                                                                                                                  |
| `supabase/rollbacks/20261219200000_care_phase1.down.sql` | Removes every Phase 1 object; idempotent; tested on a populated database followed by a clean re-apply.                                                                                                                                                                                                         |

**Edge Function:** `supabase/functions/care-public` (`verify_jwt = false`): actions `catalog`, `track`, `submit`. Not deployed. `care-customer` is deferred to the portal phase; its database functions exist and are tested.

**Deviations from the proposal above, and why:**

1. **Tracking hash.** Plain SHA-256 instead of HMAC with a pepper. The secret is 24 random Crockford base32 characters (120 bits) from `gen_random_bytes`; at that entropy a pepper adds no resistance to offline guessing, and dropping it removes a secret that would otherwise have to be shared between SQL and the Edge Function. The raw secret is returned once and never stored or logged.
2. **Approval gate.** Until quotations exist (Phase 5), `awaiting_approval → in_repair / waiting_parts / rejected` is a reception transition that requires a recorded reason (for example "approved by phone"). Phase 5 replaces it with the quotation approval.
3. **Customer and guest access** goes only through `service_role` functions called by Edge Functions; customers have no direct table or RPC access.
4. **Per-reference tracking lock:** after 10 failed attempts in 15 minutes a reference is locked even for the right secret. This blocks guessing on a partly exposed secret; the cost is that someone who knows a reference can delay its public tracking by 15 minutes (staff views are unaffected).
5. **Guest idempotency keys** (32–128 URL-safe characters, enforced by `care-public`) also allow re-issuing a lost secret on retry, so they are treated as secrets: client-generated with `crypto.randomUUID()` or stronger, stored only as a hash.
6. **Exact CORS origins in `care-public`.** No hosting suffix is trusted (a suffix such as `.lovable.app` matches every app hosted there). Production origins and localhost are built in; a preview or staging host is added as an exact https origin in `CARE_PUBLIC_ALLOWED_ORIGINS`. The other Edge Functions keep the project-wide preview suffixes; changing them is a separate decision.
7. **Validation before writing.** Every value read from a JSON payload goes through strict readers (`private.care_json_uuid / _bool / _int / _numeric / _text / _date / _timestamptz`) that raise a stable `care_*` code, and repair intake checks each field against its table constraint before any insert. A client mistake is a 422 with a specific code at `care-public`, never a constraint violation or a 503. A static guard forbids raw JSON casts in the Care migrations.
8. **Optimistic concurrency** compares with `IS DISTINCT FROM`, so a missing `expected_version` is a `care_version_conflict` rather than a skipped check.

**Launch gate for the customer portal (`care-customer`).** The `care_customer_*_internal` and `care_claim_repair_internal` functions trust the `p_user_id` they receive; `private.care_require_user` only refuses ids that are unknown, deleted or banned. Before the portal ships, `care-customer` must: set `verify_jwt = true`; take the user from `auth.getUser(token)` and pass `user.id` as `p_user_id`, never an id from the request; rate-limit per user like `customer-orders`; and come with end-to-end IDOR tests through the function (customer A cannot list, read, submit with or claim into customer B's data). `e2e/care-customer-gate.test.mjs` enforces the first two points and that no other Edge Function calls these paths.

**Tests:** `bun run test:care` (62 tests on the local stack: authorization, RLS/IDOR, universal devices, lifecycle, concurrency, tracking, customer/guest isolation, malformed-input matrix, the real `care-public` handler) and in `bun run test:unit`: `e2e/care-phase1-migrations.test.mjs` (static SQL guards), `e2e/care-public-edge.test.mjs` (gateway attack and CORS tests) and `e2e/care-customer-gate.test.mjs` (customer-portal launch gate).

**Not in Phase 1:** UI, inventory (`repair_usage`, Phase 4), billing (`repair` channel, Phase 5), storage, notifications.

## Appendix B — Staff interface (Phase 3, first slice; local only, not published)

Approved on 2026-12-20 (Option A: staff interface first). Design: `docs/superpowers/specs/2026-12-20-care-staff-ui-design.md`. Plan: `docs/superpowers/plans/2026-12-20-care-staff-ui.md`. Phase 1 audit: `docs/space-call-care-phase1-security-audit.md`.

**Pages** (lazy-loaded, in a new "Repairs" navigation group after the existing groups):

| Page            | Route                         | Who can open it                                        | What staff do there                                                                                                                                        |
| --------------- | ----------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repairs queue   | `/dashboard/care`             | any Care capability                                    | Tabs by stage with counts, search, priority/category/date filters, sort, pages of 25.                                                                      |
| New repair      | `/dashboard/care/new`         | `care.reception`, `care.manage`                        | Receive a device for a store customer or a walk-in contact, with the device type's identifier rules and intake questions; the tracking code is shown once. |
| Repair detail   | `/dashboard/care/repairs/:id` | any Care capability; technicians only assigned repairs | Allowed status changes (with reasons where the rule needs one), timeline, internal notes, technician assignment, tracking code issue and revoke.           |
| Repair setup    | `/dashboard/care/setup`       | `care.manage`                                          | Device categories, types, brands, models and intake questions; deactivate instead of delete.                                                               |
| Repair settings | `/dashboard/care/settings`    | `care.admin`                                           | Care staff with role presets or custom permissions; the staff intake switch, reference prefix and tracking code lifetime.                                  |

**Access.** `CareAccessProvider` reads `care_my_access()` once per session; any error, including a database without the Care migrations, hides Care for everyone (tested by answering `care_my_access` with PostgREST's missing-function error). Navigation, the command center and section links show only the pages a user may open, and each page shows a "not available" panel on a direct link. The server stays authoritative: every read and write is a Phase 1 RPC or RLS-protected table that checks capability, AAL2/passkey assurance, technician assignment and version. The interface offers only the status changes the server would accept for that user.

**Existing dashboard.** No existing route, page, navigation group, permission, table or RPC changed. The edits to existing files are the route registry (five routes, one group), the App shell (the provider), the sidebar, command center and section links (Care filtering and icons) and the Arabic dictionary (Care strings merged in); for tests, `test:care` in `package.json` and the CI step name.

**Customer features stay off.** Public tracking, guest requests, the customer portal, pickup and the terms version are shown read-only as "Available in a later phase"; this interface cannot switch them on.

**Correction to Phase 1 found by the interface tests.** `care_list_repairs` matched phones on the digits of any search, so a reference such as `RC-7A3K-9QX2` also returned every repair whose phone contained `739`. Phones are now searched only when the text looks like a phone number (the intake rule's characters). The migration had not been applied to any hosted database and is corrected in place.

**Language and layout.** Arabic (right-to-left) and English (left-to-right) on desktop and phone. A unit test fails if any Care string lacks Arabic; a browser test opens every Care page in Arabic on a phone and fails on sideways scrolling or a squeezed card cell.

**Tests.** `e2e/care-staff-ui.test.mjs` (in `test:unit`): tab groups, transitions per capability and assignment, presets, intake, catalog and team rules, error messages and translations. `e2e/care/care-staff-ui.stack.mjs` (in `test:care`): the pages in a real browser against the local stack, as an editor without Care, an administrator, a manager, a receptionist and an assigned technician.

**Not in this slice:** the customer portal and public tracking page, guest request form, attachments, quotations (approval stays a recorded reason until Phase 5), inventory (Phase 4), billing (Phase 5), notifications and pickup (Phase 6), and Care-only staff without a dashboard role (§5.2 item 8).

**Before production.** Nothing here has been applied or published. Publishing the dashboard alone shows no Care entry until the migrations exist. Using Care in production needs, each with the owner's approval: the three migrations applied one at a time, Care staff added, and `care_enabled` switched on. Confirm before merging whether the Lovable Git sync applies migration files that reach `main` (audit, open condition 2).

## Appendix C — Customer portal (Phase 2) as built (local only, not deployed)

Plan: `docs/superpowers/plans/2026-12-20-care-customer-portal.md`. Spec:
`docs/superpowers/specs/2026-12-20-care-customer-portal-design.md`. No
migration: the Phase 1 SQL, RLS and grants are unchanged.

**Switches.** `VITE_CARE_PORTAL_ENABLED` (build, default `false`) and the
server flags from `care-public` `features` (`tracking`, `guest_requests`,
`portal`, each gated by `care_enabled`). One rule (`careEntryRules`) decides
every entry point; anything unexpected reads as off.

**Edge Functions.**

- `care-public` (extended): `features` subpath (own per-IP bucket, fails
  closed), the custom-field key on `care_attribute_*` errors, no free-text
  device name once a model is known. Shared helpers in
  `supabase/functions/_shared/care.ts`.
- `care-customer` (new, `verify_jwt = true`): `list`, `get` (owner view
  masked on the server), `submit` (never returns the tracking code) and
  `claim` (uniform `404 not_found`). The user id comes only from
  `auth.getUser(token)`; anonymous users get `403 account_required`.
  Per-user 120/10 min, plus 5/h submit and 20/h claim per user and
  10/h submit and 30/h claim per hashed IP. Logs carry codes only.

**Store.** `/repairs` (hub), `/repairs/track`, `/repairs/new` (wizard),
`/my-repairs`, `/my-repairs/$reference`; all `noindex, nofollow`, none in
the sitemap, data loaded in the browser only. Entry points: header utility
link, mobile menu row, footer Support link, account "My repairs" tile.

**Tracking link.** `https://spacecallapp.store/repairs/track#ref=…&code=…`.
A head script (`CARE_TRACK_FRAGMENT_SCRIPT`, root shell) moves the pair to
session storage (`space-call:care-track`) and strips the fragment before
the router starts. The code travels only in POST bodies and is never in a
URL, local storage or a log.

**Drafts.** Request drafts live in session storage under the identity
(`space-call:care-request:<user id | guest>`) with one idempotency key; the
auth provider keeps only the current identity's draft, so signing out
removes it.

**Staff.** The tracking-code dialog adds Copy link, WhatsApp (copies the
link, opens `wa.me/<number>` with no text) and a suggested message when the
build switch, `care_enabled` and `public_tracking_enabled` are on, and the
printed slip adds the tracking address.

**Tests.** `e2e/care-customer-edge.test.mjs`, `e2e/care-portal.test.mjs`
(unit), `e2e/care/care-customer.stack.mjs`, `e2e/care/care-portal-off.stack.mjs`
and `e2e/care/care-portal-ui.stack.mjs` (local stack and browser).

**Production steps (owner's approval needed).** Deploy `care-customer` and
the updated `care-public`; confirm the `care-public/features` subpath
routes in production; set `VITE_CARE_TURNSTILE_SITE_KEY` and
`CARE_TURNSTILE_SECRET_KEY`; switch the server flags on from the dashboard;
then build with `VITE_CARE_PORTAL_ENABLED=true`.

## Appendix D — Diagnostics and quality checks (Phase 3A) as built (local only, not applied)

Spec: `docs/superpowers/specs/2026-12-20-care-phase3a-diagnostics-quality-design.md`.
Phase 3 is split into 3A (this), 3B (attachments and storage) and 3C
(service centers, custody, labor).

**Migration.** `20261220190000_care_phase3a_diagnostics_quality.sql`, additive.
Rollback: `supabase/rollbacks/20261220190000_care_phase3a.down.sql`, which
restores the Phase 1 staff and owner views word for word (static test) and
must run before the Phase 1 rollback. The stack suite runs both rollbacks in
a transaction it then aborts.

**Data.** `private.repair_diagnostics` (drafts with optimistic concurrency;
locked once submitted; no delete) and `private.repair_quality_checks`
(append-only). RLS on, no grant to any client role.

**Rules.** `care_save_diagnostic`: admin, manage, or the active technician,
while the repair is `received` through `on_hold` (not `requested` or
finished); drafts by their author or a manager. `care_record_quality_check`:
admin or manage, only in `quality_control`, never by the repair's active
technician; a pass cannot hold a failed item. Optional checklist templates
must be active, of the right kind, and global or for the device's category
or type.

**Quality gate.** A trigger on `repair_requests.status` refuses
`quality_control → ready_for_pickup` unless the latest check since the
repair last entered quality control passed (`care_quality_check_required`).
Unrepaired hand-backs (`rejected`, `unrepairable`, `cancelled`) are unchanged.

**Views.** Staff JSON adds `diagnostics`, `quality_checks` and applicable
`templates` for the people who use internal notes (finance and reports get
empty lists). The owner view adds `findings` (kind, summary, date) from
submitted, customer-visible diagnoses. Public tracking is unchanged.

**Interface.** Diagnosis and Quality checks cards on the staff repair page;
"Technician's findings" on My repairs. No Edge Function change: `care-customer`
passes the owner view through.

**Tests.** `e2e/care/care-phase3a.stack.mjs` (role matrix, validation,
status windows, self-review, gate, visibility, rollback),
`e2e/care-phase3a-migrations.test.mjs` and `e2e/care-phase3a-ui.test.mjs`
(unit), browser tests in `care-staff-ui.stack.mjs` and
`care-portal-ui.stack.mjs`.

**Production steps (owner's approval needed).** Apply the 3A migration on its
own after the Phase 1 migrations, then deploy the storefront. Repairs already
in `quality_control` at that moment need a recorded passed check before they
can be marked ready for pickup.

## Appendix E — Attachments (Phase 3B) as built (local only, not applied)

Design: `docs/superpowers/specs/2026-12-20-care-phase3b-attachments-design.md`.
Migration `20261220200000_care_phase3b_attachments.sql`, rollback
`supabase/rollbacks/20261220200000_care_phase3b.down.sql` (run it before the 3A
rollback).

**Storage.** Private bucket `repair-private` (50 MB limit, nine MIME types;
images and PDF up to 15 MB, video up to 50 MB). Storage policies exist only
for SELECT and INSERT by `authenticated`; there is no UPDATE or DELETE policy,
so files cannot be overwritten or removed through the API. Objects live at
`repairs/<repair id>/<attachment id>.<ext>`, a name the server chooses.

**Records.** `private.repair_attachments` holds kind, visibility, MIME type,
sizes, file name, caption, uploader, confirmation and archive fields, with a
version. A guard trigger blocks deletes and any change other than
confirmation, visibility and archive.

**Flow.** `care_prepare_attachment` reserves a row (staff with internal-notes
access, repair not `requested` or `cancelled`; 30 pending per user per hour,
200 per repair). The upload policy accepts only that exact name, by the
uploader, within an hour, while it is pending and not archived, while the
uploader still has access, and only if no object exists yet.
`care_confirm_attachment` checks the object is there and its real size and
type. Visibility changes and archiving need the version; archiving needs a
reason and never deletes the file. Reading follows internal-notes access,
so finance and reports see no files.

**Customers.** The owner view lists shared, confirmed, unarchived files with
only id, kind, MIME type, caption and date. `care-customer` action
`attachment` returns a 300-second signed link after
`care_customer_attachment_internal` confirms the verified user owns the repair
and the file is shared; anything else is a 404. Public tracking shows no
files.

**Interface.** Attachments card on the staff repair page (upload, view through
120-second links, share or hide, archive with a reason); "Files from the shop"
on My repairs. Images load with `referrerPolicy="no-referrer"` and links open
with `noopener noreferrer`.

**Tests.** `e2e/care/care-phase3b.stack.mjs` (policies run as the real
user's JWT claims, role matrix, limits, overwrite and expiry refusals, archive,
owner path, rollback), `e2e/care-phase3b-migrations.test.mjs`,
`e2e/care-phase3b-ui.test.mjs`, the care-customer gateway tests, and browser
tests in `care-staff-ui.stack.mjs` and `care-portal-ui.stack.mjs`. Storage API
is not part of the local stack, so browser tests use an emulator that applies
the same storage policies as the calling user; a staging check against real
Storage remains before production.

**Production steps (owner's approval needed).** After 3A: apply the 3B
migration, deploy the updated `care-customer` function, then the storefront.
Open item: no virus scanning of uploaded files yet.
