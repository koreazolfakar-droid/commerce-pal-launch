-- Space Call Care, Phase 1 (2/3): devices, repair requests, lifecycle engine,
-- append-only status history, technician assignments, internal notes and
-- hashed tracking credentials, plus the staff RPCs that operate on them.
--
-- Design: docs/space-call-care-technical-blueprint.md (sections 3.2, 5, 6).
-- Inventory and billing are intentionally untouched in Phase 1.
-- Rollback: supabase/rollbacks/20261219200000_care_phase1.down.sql

create function private.care_statuses()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'requested', 'received', 'inspection', 'awaiting_approval', 'waiting_parts',
    'in_repair', 'quality_control', 'ready_for_pickup', 'delivered',
    'on_hold', 'rejected', 'unrepairable', 'cancelled'
  ]::text[];
$$;

-- ---------------------------------------------------------------------------
-- Devices: one device, many repairs over time.
-- ---------------------------------------------------------------------------

create table public.repair_devices (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references auth.users(id) on delete set null,
  store_customer_id uuid references public.store_customers(id) on delete set null,
  category_id uuid not null references public.repair_device_categories(id) on delete restrict,
  device_type_id uuid references public.repair_device_types(id) on delete restrict,
  brand_id uuid references public.repair_device_brands(id) on delete restrict,
  model_id uuid references public.repair_device_models(id) on delete restrict,
  custom_name text check (custom_name is null or char_length(btrim(custom_name)) between 1 and 160),
  serial_number text check (serial_number is null or char_length(serial_number) between 1 and 120),
  imei text check (imei is null or imei ~ '^[0-9]{14,16}$'),
  purchase_date date check (purchase_date is null or purchase_date >= date '1970-01-01'),
  purchased_from_space_call boolean,
  linked_order_item_id uuid references public.store_order_items(id) on delete set null,
  description text check (description is null or char_length(description) <= 2000),
  attributes jsonb not null default '{}'::jsonb
    check (jsonb_typeof(attributes) = 'object' and octet_length(attributes::text) <= 16384),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (device_type_id is not null or model_id is not null or custom_name is not null)
);
create index repair_devices_owner_idx on public.repair_devices (owner_user_id);
create index repair_devices_store_customer_idx on public.repair_devices (store_customer_id);
create index repair_devices_category_idx on public.repair_devices (category_id);
create index repair_devices_type_idx on public.repair_devices (device_type_id);
create index repair_devices_brand_idx on public.repair_devices (brand_id);
create index repair_devices_model_idx on public.repair_devices (model_id);
create index repair_devices_order_item_idx on public.repair_devices (linked_order_item_id);
create index repair_devices_created_by_idx on public.repair_devices (created_by);
create index repair_devices_serial_idx on public.repair_devices (lower(serial_number)) where serial_number is not null;
create index repair_devices_imei_idx on public.repair_devices (imei) where imei is not null;

-- ---------------------------------------------------------------------------
-- Repair requests. Internal notes are NOT a column here.
-- ---------------------------------------------------------------------------

create table public.repair_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (reference ~ '^[A-Z]{2,4}-[0-9A-Z]{4}-[0-9A-Z]{4}$'),
  device_id uuid not null references public.repair_devices(id) on delete restrict,
  customer_user_id uuid references auth.users(id) on delete set null,
  store_customer_id uuid references public.store_customers(id) on delete set null,
  contact_name text not null check (char_length(btrim(contact_name)) between 1 and 120),
  contact_phone text check (contact_phone is null or char_length(contact_phone) between 3 and 32),
  contact_phone_normalized text,
  contact_email text check (
    contact_email is null
    or (char_length(contact_email) <= 200 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
  ),
  preferred_channel text not null default 'phone'
    check (preferred_channel in ('phone', 'whatsapp', 'email', 'sms')),
  status text not null check (status = any (private.care_statuses())),
  hold_from_status text check (hold_from_status is null or hold_from_status = any (private.care_statuses())),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  source text not null check (source in ('customer_portal', 'in_store', 'staff', 'service_center')),
  service_mode text not null default 'drop_off' check (service_mode in ('drop_off', 'pickup', 'external_center')),
  problem_category text check (problem_category is null or char_length(problem_category) <= 80),
  problem_description text not null check (char_length(btrim(problem_description)) between 1 and 4000),
  symptoms text check (symptoms is null or char_length(symptoms) <= 2000),
  issue_started_on date,
  intake_condition jsonb not null default '{}'::jsonb
    check (jsonb_typeof(intake_condition) = 'object' and octet_length(intake_condition::text) <= 8192),
  accessories jsonb not null default '[]'::jsonb
    check (jsonb_typeof(accessories) = 'array' and jsonb_array_length(accessories) <= 50),
  customer_note text check (customer_note is null or char_length(customer_note) <= 2000),
  expected_completion_at timestamptz,
  assigned_technician_id uuid references auth.users(id) on delete set null,
  terms_version_accepted text check (terms_version_accepted is null or char_length(terms_version_accepted) <= 40),
  terms_accepted_at timestamptz,
  idempotency_hash bytea unique,
  version integer not null default 1 check (version > 0),
  received_at timestamptz,
  completed_at timestamptz,
  delivered_at timestamptz,
  closed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'on_hold') = (hold_from_status is not null)),
  check (hold_from_status is null or hold_from_status not in ('on_hold', 'delivered', 'cancelled')),
  check (contact_phone is not null or contact_email is not null or store_customer_id is not null)
);
create index repair_requests_status_created_idx on public.repair_requests (status, created_at desc);
create index repair_requests_created_idx on public.repair_requests (created_at desc);
create index repair_requests_device_idx on public.repair_requests (device_id);
create index repair_requests_customer_user_idx on public.repair_requests (customer_user_id, created_at desc);
create index repair_requests_store_customer_idx on public.repair_requests (store_customer_id);
create index repair_requests_technician_idx on public.repair_requests (assigned_technician_id);
create index repair_requests_created_by_idx on public.repair_requests (created_by);
create index repair_requests_phone_idx on public.repair_requests (contact_phone_normalized);

-- Configurable transitions. care_transition_status() enforces them together
-- with fixed business gates that configuration cannot switch off.
create table public.repair_status_transitions (
  from_status text not null check (from_status = any (private.care_statuses())),
  to_status text not null check (to_status = any (private.care_statuses())),
  required_capability text not null
    check (required_capability in ('care.reception', 'care.technician', 'care.manage', 'care.admin')),
  requires_reason boolean not null default false,
  customer_visible boolean not null default true,
  is_active boolean not null default true,
  primary key (from_status, to_status),
  check (from_status <> to_status)
);

insert into public.repair_status_transitions (from_status, to_status, required_capability, requires_reason) values
  ('requested',         'received',          'care.reception',  false),
  ('requested',         'cancelled',         'care.reception',  true),
  ('received',          'inspection',        'care.technician', false),
  ('received',          'on_hold',           'care.technician', true),
  ('received',          'cancelled',         'care.reception',  true),
  ('inspection',        'awaiting_approval', 'care.technician', false),
  ('inspection',        'unrepairable',      'care.technician', true),
  ('inspection',        'on_hold',           'care.technician', true),
  ('inspection',        'cancelled',         'care.reception',  true),
  -- Phase 1: the approval is recorded as the transition reason by reception.
  -- Phase 5 adds the versioned-quotation gate in care_transition_gate().
  ('awaiting_approval', 'waiting_parts',     'care.reception',  true),
  ('awaiting_approval', 'in_repair',         'care.reception',  true),
  ('awaiting_approval', 'rejected',          'care.reception',  true),
  ('awaiting_approval', 'cancelled',         'care.reception',  true),
  ('waiting_parts',     'in_repair',         'care.technician', false),
  ('waiting_parts',     'on_hold',           'care.technician', true),
  ('waiting_parts',     'cancelled',         'care.reception',  true),
  ('in_repair',         'quality_control',   'care.technician', false),
  ('in_repair',         'inspection',        'care.technician', true),
  ('in_repair',         'on_hold',           'care.technician', true),
  ('quality_control',   'in_repair',         'care.manage',     true),
  ('quality_control',   'ready_for_pickup',  'care.manage',     false),
  ('ready_for_pickup',  'delivered',         'care.reception',  false),
  ('rejected',          'ready_for_pickup',  'care.reception',  false),
  ('unrepairable',      'ready_for_pickup',  'care.reception',  false),
  ('cancelled',         'ready_for_pickup',  'care.reception',  false),
  ('on_hold',           'inspection',        'care.technician', false),
  ('on_hold',           'waiting_parts',     'care.technician', false),
  ('on_hold',           'in_repair',         'care.technician', false),
  ('on_hold',           'cancelled',         'care.reception',  true);

-- Append-only lifecycle history.
create table public.repair_status_history (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete restrict,
  from_status text check (from_status is null or from_status = any (private.care_statuses())),
  to_status text not null check (to_status = any (private.care_statuses())),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('staff', 'customer', 'system')),
  reason text check (reason is null or char_length(reason) <= 1000),
  customer_message text check (customer_message is null or char_length(customer_message) <= 1000),
  customer_visible boolean not null default true,
  created_at timestamptz not null default now()
);
create index repair_status_history_repair_idx on public.repair_status_history (repair_request_id, created_at);
create index repair_status_history_actor_idx on public.repair_status_history (actor_user_id);

-- Technician assignment history; one active assignment per repair.
create table public.repair_assignments (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete restrict,
  assignee_user_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'ended')),
  assigned_by uuid references auth.users(id) on delete set null,
  reason text check (reason is null or char_length(reason) <= 1000),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users(id) on delete set null,
  end_reason text check (end_reason is null or char_length(end_reason) <= 1000),
  check ((status = 'active') = (ended_at is null))
);
create unique index repair_assignments_one_active
  on public.repair_assignments (repair_request_id) where status = 'active';
create index repair_assignments_repair_idx on public.repair_assignments (repair_request_id, assigned_at);
create index repair_assignments_assignee_idx on public.repair_assignments (assignee_user_id, status);
create index repair_assignments_assigned_by_idx on public.repair_assignments (assigned_by);
create index repair_assignments_ended_by_idx on public.repair_assignments (ended_by);

-- Private: internal notes and tracking credentials (schema is not exposed).
create table private.repair_internal_notes (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete restrict,
  author_user_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index repair_internal_notes_repair_idx on private.repair_internal_notes (repair_request_id, created_at);
create index repair_internal_notes_author_idx on private.repair_internal_notes (author_user_id);

create table private.repair_tracking_credentials (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete restrict,
  -- SHA-256 of a 120-bit random secret. The raw secret is never stored.
  secret_hash bytea not null unique check (octet_length(secret_hash) = 32),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoke_reason text check (revoke_reason is null or char_length(revoke_reason) <= 200),
  last_used_at timestamptz,
  issued_by uuid references auth.users(id) on delete set null,
  check (expires_at > issued_at)
);
create unique index repair_tracking_credentials_one_active
  on private.repair_tracking_credentials (repair_request_id) where revoked_at is null;
create index repair_tracking_credentials_issued_by_idx on private.repair_tracking_credentials (issued_by);

create trigger repair_devices_touch_updated_at before update on public.repair_devices
  for each row execute function private.store_touch_updated_at();
create trigger repair_requests_touch_updated_at before update on public.repair_requests
  for each row execute function private.store_touch_updated_at();

create function private.care_forbid_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception using errcode = '42501', message = 'care_append_only';
end;
$$;
create trigger repair_status_history_append_only
  before update or delete on public.repair_status_history
  for each row execute function private.care_forbid_mutation();
create trigger repair_status_history_no_truncate
  before truncate on public.repair_status_history
  for each statement execute function private.care_forbid_mutation();
create trigger repair_internal_notes_append_only
  before update or delete on private.repair_internal_notes
  for each row execute function private.care_forbid_mutation();
create trigger repair_internal_notes_no_truncate
  before truncate on private.repair_internal_notes
  for each statement execute function private.care_forbid_mutation();

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------

-- Capabilities that see every repair. Technicians see assigned repairs only.
create function private.care_sees_all_repairs()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.care_capabilities()
    && array['care.admin', 'care.manage', 'care.reception', 'care.finance', 'care.reports']::text[];
$$;

create function private.can_access_repair(p_repair_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.care_sees_all_repairs())
    or (
      (select private.has_care_capability('care.technician'))
      and exists (
        select 1 from public.repair_assignments a
        where a.repair_request_id = p_repair_id
          and a.status = 'active'
          and a.assignee_user_id = (select auth.uid())
      )
    );
$$;

-- Internal notes are for the people who work the repair: reception, managers,
-- admins and the assigned technician. care.finance and care.reports read
-- repairs but never read or write internal notes.
create function private.care_can_use_internal_notes(p_repair_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.care_capabilities() && array['care.admin', 'care.manage', 'care.reception']::text[]
    or (
      (select private.has_care_capability('care.technician'))
      and exists (
        select 1 from public.repair_assignments a
        where a.repair_request_id = p_repair_id
          and a.status = 'active'
          and a.assignee_user_id = (select auth.uid())
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- RLS: staff read with technician scoping; customers and anon read nothing
-- directly (customer access goes through allowlisted functions only).
-- ---------------------------------------------------------------------------

alter table public.repair_devices enable row level security;
alter table public.repair_requests enable row level security;
alter table public.repair_status_transitions enable row level security;
alter table public.repair_status_history enable row level security;
alter table public.repair_assignments enable row level security;
alter table private.repair_internal_notes enable row level security;
alter table private.repair_tracking_credentials enable row level security;

revoke all on table
  public.repair_devices, public.repair_requests, public.repair_status_transitions,
  public.repair_status_history, public.repair_assignments
from public, anon, authenticated;
revoke all on table private.repair_internal_notes, private.repair_tracking_credentials
from public, anon, authenticated, service_role;

grant select on table
  public.repair_devices, public.repair_requests, public.repair_status_transitions,
  public.repair_status_history, public.repair_assignments
to authenticated;

create policy repair_requests_care_read on public.repair_requests
  for select to authenticated using ((select private.can_access_repair(id)));
create policy repair_devices_care_read on public.repair_devices
  for select to authenticated using (
    (select private.care_sees_all_repairs())
    or exists (
      select 1 from public.repair_requests r
      where r.device_id = repair_devices.id and (select private.can_access_repair(r.id))
    )
  );
create policy repair_status_transitions_care_read on public.repair_status_transitions
  for select to authenticated using ((select private.care_is_staff()));
create policy repair_status_history_care_read on public.repair_status_history
  for select to authenticated using ((select private.can_access_repair(repair_request_id)));
create policy repair_assignments_care_read on public.repair_assignments
  for select to authenticated using ((select private.can_access_repair(repair_request_id)));

-- ---------------------------------------------------------------------------
-- References and tracking secrets
-- ---------------------------------------------------------------------------

-- Crockford base32 (no I, L, O, U) from cryptographically random bytes.
create function private.care_random_base32(p_length integer)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea := extensions.gen_random_bytes(p_length);
  v_out text := '';
  v_index integer;
begin
  for v_index in 0 .. p_length - 1 loop
    v_out := v_out || substr(v_alphabet, (get_byte(v_bytes, v_index) % 32) + 1, 1);
  end loop;
  return v_out;
end;
$$;

create function private.care_new_reference()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_prefix text;
  v_reference text;
begin
  select reference_prefix into v_prefix from public.repair_settings where id;
  loop
    v_reference := coalesce(v_prefix, 'RC') || '-' || private.care_random_base32(4) || '-' || private.care_random_base32(4);
    exit when not exists (select 1 from public.repair_requests r where r.reference = v_reference);
  end loop;
  return v_reference;
end;
$$;

-- Accepts user-typed tokens: case-insensitive, spaces and dashes ignored.
create function private.care_normalize_token(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(p_value, ''), '[\s-]', '', 'g'));
$$;

create function private.care_hash_secret(p_secret text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select extensions.digest(convert_to(private.care_normalize_token(p_secret), 'UTF8'), 'sha256');
$$;

-- Issues a new credential, revoking any active one. Returns the raw secret,
-- which the caller must hand to the customer once and never persist.
create function private.care_issue_tracking_credential(p_repair_id uuid, p_reason text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_secret text := private.care_random_base32(24);
  v_ttl integer;
begin
  select tracking_secret_ttl_days into v_ttl from public.repair_settings where id;
  update private.repair_tracking_credentials
     set revoked_at = now(), revoke_reason = left(coalesce(p_reason, 'rotated'), 200)
   where repair_request_id = p_repair_id and revoked_at is null;
  insert into private.repair_tracking_credentials (repair_request_id, secret_hash, expires_at, issued_by)
  values (p_repair_id, private.care_hash_secret(v_secret), now() + make_interval(days => coalesce(v_ttl, 730)), auth.uid());
  return substr(v_secret, 1, 6) || '-' || substr(v_secret, 7, 6) || '-' || substr(v_secret, 13, 6) || '-' || substr(v_secret, 19, 6);
end;
$$;

-- Returns the repair id when reference + secret match an active credential.
create function private.care_verify_tracking(p_reference text, p_secret text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reference text := private.care_normalize_token(p_reference);
  v_secret text := private.care_normalize_token(p_secret);
  v_repair_id uuid;
  v_credential_id uuid;
begin
  if v_reference !~ '^[A-Z]{2,4}[0-9A-Z]{8}$' or v_secret !~ '^[0-9A-Z]{24}$' then
    return null;
  end if;
  select r.id, c.id into v_repair_id, v_credential_id
  from public.repair_requests r
  join private.repair_tracking_credentials c on c.repair_request_id = r.id
  where replace(r.reference, '-', '') = v_reference
    and c.secret_hash = private.care_hash_secret(v_secret)
    and c.revoked_at is null
    and c.expires_at > now();
  if v_repair_id is null then
    return null;
  end if;
  update private.repair_tracking_credentials set last_used_at = now() where id = v_credential_id;
  return v_repair_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Device registration (shared by staff, customer and guest paths)
-- ---------------------------------------------------------------------------

create function private.care_register_device(
  p_device jsonb,
  p_owner_user_id uuid,
  p_store_customer_id uuid,
  p_allow_existing boolean
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_device_id uuid;
  v_existing public.repair_devices%rowtype;
  v_category_id uuid;
  v_type_id uuid;
  v_type public.repair_device_types%rowtype;
  v_brand_id uuid;
  v_model_id uuid;
  v_model public.repair_device_models%rowtype;
  v_imei text;
  v_serial text;
  v_custom_name text;
  v_description text;
  v_purchased_here boolean;
  v_imei_policy text := 'optional';
  v_serial_policy text := 'optional';
  v_purchase_date date;
  v_attributes jsonb;
begin
  if p_device is null or jsonb_typeof(p_device) <> 'object' then
    raise exception using errcode = '22023', message = 'care_device_required';
  end if;

  -- An existing device: staff and signed-in customers only, and customers
  -- only their own. A malformed id reads as "not found" (no oracle).
  if coalesce(p_device -> 'device_id', 'null'::jsonb) not in ('null'::jsonb, '""'::jsonb) then
    if not p_allow_existing then
      raise exception using errcode = '42501', message = 'care_device_not_allowed';
    end if;
    v_device_id := private.care_json_uuid(p_device -> 'device_id', 'care_device_not_found');
    select * into v_existing from public.repair_devices d where d.id = v_device_id;
    if not found or (p_owner_user_id is not null and v_existing.owner_user_id is distinct from p_owner_user_id) then
      raise exception using errcode = 'P0002', message = 'care_device_not_found';
    end if;
    return v_existing.id;
  end if;

  -- Read and type-check every field before any lookup or write.
  v_category_id := private.care_json_uuid(p_device -> 'category_id', 'care_device_category_invalid');
  v_type_id := private.care_json_uuid(p_device -> 'device_type_id', 'care_device_type_invalid');
  v_brand_id := private.care_json_uuid(p_device -> 'brand_id', 'care_device_brand_invalid');
  v_model_id := private.care_json_uuid(p_device -> 'model_id', 'care_device_model_invalid');
  v_custom_name := private.care_json_text(p_device -> 'custom_name', 160, 'care_device_name_invalid');
  v_serial := private.care_json_text(p_device -> 'serial_number', 120, 'care_device_serial_invalid');
  v_imei := nullif(regexp_replace(
    private.care_json_text(p_device -> 'imei', 40, 'care_device_imei_invalid'), '[\s-]', '', 'g'
  ), '');
  v_description := private.care_json_text(p_device -> 'description', 2000, 'care_device_description_invalid');
  v_purchased_here := private.care_json_bool(p_device -> 'purchased_from_space_call', 'care_device_purchase_flag_invalid');
  v_purchase_date := private.care_json_date(p_device -> 'purchase_date', 'care_device_purchase_date_invalid');
  if v_purchase_date > current_date or v_purchase_date < date '1970-01-01' then
    raise exception using errcode = '22023', message = 'care_device_purchase_date_invalid';
  end if;

  if v_type_id is not null then
    select * into v_type from public.repair_device_types t
    where t.id = v_type_id and t.is_active;
    if not found then
      raise exception using errcode = '22023', message = 'care_device_type_invalid';
    end if;
    if v_category_id is not null and v_category_id <> v_type.category_id then
      raise exception using errcode = '22023', message = 'care_device_type_category_mismatch';
    end if;
    v_category_id := v_type.category_id;
    v_imei_policy := v_type.imei_policy;
    v_serial_policy := v_type.serial_policy;
  end if;

  if v_category_id is null or not exists (
    select 1 from public.repair_device_categories c where c.id = v_category_id and c.is_active
  ) then
    raise exception using errcode = '22023', message = 'care_device_category_invalid';
  end if;

  if v_model_id is not null then
    select * into v_model from public.repair_device_models m
    where m.id = v_model_id and m.is_active;
    if not found then
      raise exception using errcode = '22023', message = 'care_device_model_invalid';
    end if;
    if v_brand_id is not null and v_brand_id <> v_model.brand_id then
      raise exception using errcode = '22023', message = 'care_device_model_brand_mismatch';
    end if;
    if v_type.id is not null and v_model.device_type_id is not null and v_model.device_type_id <> v_type.id then
      raise exception using errcode = '22023', message = 'care_device_model_type_mismatch';
    end if;
    v_brand_id := v_model.brand_id;
  end if;

  if v_brand_id is not null and not exists (
    select 1 from public.repair_device_brands b where b.id = v_brand_id and b.is_active
  ) then
    raise exception using errcode = '22023', message = 'care_device_brand_invalid';
  end if;

  if v_type.id is null and v_model.id is null and v_custom_name is null then
    raise exception using errcode = '22023', message = 'care_device_name_required';
  end if;

  -- Identifier rules come from the device type only. No global IMEI rule.
  if v_imei is not null and v_imei_policy = 'hidden' then
    raise exception using errcode = '22023', message = 'care_device_imei_not_applicable';
  end if;
  if v_imei is null and v_imei_policy = 'required' then
    raise exception using errcode = '22023', message = 'care_device_imei_required';
  end if;
  if v_imei is not null and v_imei !~ '^[0-9]{14,16}$' then
    raise exception using errcode = '22023', message = 'care_device_imei_invalid';
  end if;
  if v_serial is not null and v_serial_policy = 'hidden' then
    raise exception using errcode = '22023', message = 'care_device_serial_not_applicable';
  end if;
  if v_serial is null and v_serial_policy = 'required' then
    raise exception using errcode = '22023', message = 'care_device_serial_required';
  end if;

  v_attributes := private.care_validate_attributes(
    v_category_id, v_type.id, coalesce(p_device -> 'attributes', '{}'::jsonb), '{}'::jsonb
  );

  insert into public.repair_devices (
    owner_user_id, store_customer_id, category_id, device_type_id, brand_id, model_id,
    custom_name, serial_number, imei, purchase_date, purchased_from_space_call,
    description, attributes, created_by
  ) values (
    p_owner_user_id, p_store_customer_id, v_category_id, v_type.id, v_brand_id, v_model.id,
    v_custom_name, v_serial, v_imei, v_purchase_date, v_purchased_here,
    v_description, v_attributes, auth.uid()
  )
  returning id into v_device_id;
  return v_device_id;
end;
$$;

-- Human-readable labels for a device (no identifiers).
create function private.care_device_label(p_device_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'category_en', c.name_en, 'category_ar', c.name_ar,
    'type_en', t.name_en, 'type_ar', t.name_ar,
    'brand', b.name, 'model', m.name, 'custom_name', d.custom_name
  )
  from public.repair_devices d
  join public.repair_device_categories c on c.id = d.category_id
  left join public.repair_device_types t on t.id = d.device_type_id
  left join public.repair_device_brands b on b.id = d.brand_id
  left join public.repair_device_models m on m.id = d.model_id
  where d.id = p_device_id;
$$;

-- ---------------------------------------------------------------------------
-- Repair creation (shared implementation for all entry points)
-- ---------------------------------------------------------------------------

create function private.care_create_repair(
  p_source text,
  p_actor_kind text,
  p_customer_user_id uuid,
  p_payload jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_settings public.repair_settings%rowtype;
  v_hash bytea;
  v_existing public.repair_requests%rowtype;
  v_contact jsonb := coalesce(nullif(p_payload -> 'contact', 'null'::jsonb), '{}'::jsonb);
  v_problem jsonb := coalesce(nullif(p_payload -> 'problem', 'null'::jsonb), '{}'::jsonb);
  v_intake jsonb := coalesce(nullif(p_payload -> 'intake', 'null'::jsonb), '{}'::jsonb);
  v_is_staff boolean := p_actor_kind = 'staff';
  v_store_customer_id uuid;
  v_service_mode text;
  v_priority text := 'normal';
  v_status text;
  v_device_id uuid;
  v_repair public.repair_requests%rowtype;
  v_secret text;
  v_name text;
  v_phone text;
  v_email text;
  v_channel text;
  v_problem_category text;
  v_description text;
  v_symptoms text;
  v_issue_started date;
  v_condition jsonb;
  v_accessories jsonb;
  v_customer_note text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = '22023', message = 'care_payload_must_be_object';
  end if;
  if octet_length(p_payload::text) > 65536 then
    raise exception using errcode = '22023', message = 'care_payload_too_large';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 16 and 128 then
    raise exception using errcode = '22023', message = 'care_idempotency_key_required';
  end if;

  select * into v_settings from public.repair_settings where id;
  if not v_settings.care_enabled then
    raise exception using errcode = '55000', message = 'care_disabled';
  end if;

  -- Idempotent replay: only the same actor can replay; it rotates the
  -- tracking credential and returns the new secret once.
  v_hash := extensions.digest(convert_to(p_source || ':' || p_idempotency_key, 'UTF8'), 'sha256');
  select * into v_existing from public.repair_requests r where r.idempotency_hash = v_hash for update;
  if found then
    if (v_is_staff and v_existing.created_by is distinct from auth.uid())
      or (p_actor_kind = 'customer' and v_existing.customer_user_id is distinct from p_customer_user_id)
      or (p_actor_kind = 'guest' and (v_existing.customer_user_id is not null or v_existing.status <> 'requested')) then
      raise exception using errcode = '23505', message = 'care_idempotency_conflict';
    end if;
    v_secret := private.care_issue_tracking_credential(v_existing.id, 'idempotent_replay');
    return jsonb_build_object(
      'id', v_existing.id, 'reference', v_existing.reference, 'status', v_existing.status,
      'tracking_secret', v_secret, 'replayed', true
    );
  end if;

  -- Every field is read and checked here, before anything is written, so a
  -- client mistake is a stable care_* code and never a constraint violation.
  v_service_mode := coalesce(
    private.care_json_text(p_payload -> 'service_mode', 40, 'care_service_mode_unavailable'), 'drop_off'
  );
  if v_service_mode not in ('drop_off', 'pickup')
    or (v_service_mode = 'pickup' and not v_settings.pickup_enabled) then
    raise exception using errcode = '22023', message = 'care_service_mode_unavailable';
  end if;

  if v_is_staff then
    v_priority := coalesce(private.care_json_text(p_payload -> 'priority', 20, 'care_priority_invalid'), 'normal');
    if v_priority not in ('low', 'normal', 'high', 'urgent') then
      raise exception using errcode = '22023', message = 'care_priority_invalid';
    end if;
    v_store_customer_id := private.care_json_uuid(p_payload -> 'store_customer_id', 'care_store_customer_not_found');
    if v_store_customer_id is not null and not exists (
      select 1 from public.store_customers sc where sc.id = v_store_customer_id
    ) then
      raise exception using errcode = '22023', message = 'care_store_customer_not_found';
    end if;
    v_status := 'received';
  else
    -- Only a JSON true counts as accepting the terms.
    if p_payload -> 'terms_accepted' is distinct from 'true'::jsonb then
      raise exception using errcode = '22023', message = 'care_terms_required';
    end if;
    if p_payload ?| array['priority', 'store_customer_id', 'status', 'assigned_technician_id'] then
      raise exception using errcode = '42501', message = 'care_field_not_allowed';
    end if;
    v_status := 'requested';
  end if;

  if jsonb_typeof(v_contact) <> 'object' then
    raise exception using errcode = '22023', message = 'care_contact_invalid';
  end if;
  v_name := private.care_json_text(v_contact -> 'name', 120, 'care_contact_name_invalid');
  if v_name is null then
    raise exception using errcode = '22023', message = 'care_contact_name_required';
  end if;
  v_phone := private.care_json_text(v_contact -> 'phone', 32, 'care_contact_phone_invalid');
  v_email := lower(private.care_json_text(v_contact -> 'email', 200, 'care_contact_email_invalid'));
  v_channel := coalesce(
    private.care_json_text(v_contact -> 'preferred_channel', 20, 'care_contact_channel_invalid'), 'phone'
  );
  if v_channel not in ('phone', 'whatsapp', 'email', 'sms') then
    raise exception using errcode = '22023', message = 'care_contact_channel_invalid';
  end if;
  if p_actor_kind <> 'staff' and v_phone is null then
    raise exception using errcode = '22023', message = 'care_contact_phone_required';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9\s().-]{3,32}$' then
    raise exception using errcode = '22023', message = 'care_contact_phone_invalid';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception using errcode = '22023', message = 'care_contact_email_invalid';
  end if;
  if v_phone is null and v_email is null and v_store_customer_id is null then
    raise exception using errcode = '22023', message = 'care_contact_required';
  end if;

  if jsonb_typeof(v_problem) <> 'object' then
    raise exception using errcode = '22023', message = 'care_problem_invalid';
  end if;
  v_problem_category := private.care_json_text(v_problem -> 'category', 80, 'care_problem_category_invalid');
  v_description := private.care_json_text(v_problem -> 'description', 4000, 'care_problem_description_invalid');
  if v_description is null then
    raise exception using errcode = '22023', message = 'care_problem_description_required';
  end if;
  v_symptoms := private.care_json_text(v_problem -> 'symptoms', 2000, 'care_problem_symptoms_invalid');
  v_issue_started := private.care_json_date(v_problem -> 'started_on', 'care_problem_started_on_invalid');
  if v_issue_started > current_date then
    raise exception using errcode = '22023', message = 'care_problem_started_on_invalid';
  end if;

  if jsonb_typeof(v_intake) <> 'object' then
    raise exception using errcode = '22023', message = 'care_intake_invalid';
  end if;
  v_condition := coalesce(nullif(v_intake -> 'condition', 'null'::jsonb), '{}'::jsonb);
  if jsonb_typeof(v_condition) <> 'object' or octet_length(v_condition::text) > 8192 then
    raise exception using errcode = '22023', message = 'care_intake_condition_invalid';
  end if;
  v_accessories := coalesce(nullif(v_intake -> 'accessories', 'null'::jsonb), '[]'::jsonb);
  if jsonb_typeof(v_accessories) <> 'array' then
    raise exception using errcode = '22023', message = 'care_intake_accessories_invalid';
  end if;
  if jsonb_array_length(v_accessories) > 50 or exists (
    select 1 from jsonb_array_elements(v_accessories) a
    where jsonb_typeof(a) <> 'string' or char_length(btrim(a #>> '{}')) not between 1 and 120
  ) then
    raise exception using errcode = '22023', message = 'care_intake_accessories_invalid';
  end if;
  v_customer_note := private.care_json_text(p_payload -> 'customer_note', 2000, 'care_customer_note_invalid');

  v_device_id := private.care_register_device(
    p_payload -> 'device', p_customer_user_id, v_store_customer_id,
    v_is_staff or p_actor_kind = 'customer'
  );

  insert into public.repair_requests (
    reference, device_id, customer_user_id, store_customer_id,
    contact_name, contact_phone, contact_phone_normalized, contact_email, preferred_channel,
    status, priority, source, service_mode,
    problem_category, problem_description, symptoms, issue_started_on,
    intake_condition, accessories, customer_note,
    terms_version_accepted, terms_accepted_at, idempotency_hash,
    received_at, created_by
  ) values (
    private.care_new_reference(), v_device_id, p_customer_user_id, v_store_customer_id,
    v_name, v_phone,
    case when v_phone is null then null else private.normalize_customer_phone(v_phone) end,
    v_email, v_channel,
    v_status, v_priority, p_source, v_service_mode,
    v_problem_category, v_description, v_symptoms, v_issue_started,
    v_condition, v_accessories, v_customer_note,
    case when v_is_staff then null else v_settings.terms_version end,
    case when v_is_staff then null else now() end,
    v_hash,
    case when v_is_staff then now() else null end,
    auth.uid()
  )
  returning * into v_repair;

  insert into public.repair_status_history (repair_request_id, from_status, to_status, actor_user_id, actor_kind, customer_visible)
  values (
    v_repair.id, null, v_repair.status, coalesce(auth.uid(), p_customer_user_id),
    case when v_is_staff then 'staff' else 'customer' end, true
  );

  v_secret := private.care_issue_tracking_credential(v_repair.id, 'issued');

  return jsonb_build_object(
    'id', v_repair.id, 'reference', v_repair.reference, 'status', v_repair.status,
    'tracking_secret', v_secret, 'replayed', false
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff RPCs (public SECURITY INVOKER wrapper -> private SECURITY DEFINER)
-- ---------------------------------------------------------------------------

create function private.care_create_repair_request_impl(p_payload jsonb, p_idempotency_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.care_require(array['care.reception', 'care.manage', 'care.admin']);
  return private.care_create_repair('in_store', 'staff', null, p_payload, p_idempotency_key);
end;
$$;

create function public.care_create_repair_request(p_payload jsonb, p_idempotency_key text)
returns jsonb
language sql
volatile
set search_path = ''
as $$ select private.care_create_repair_request_impl(p_payload, p_idempotency_key); $$;

-- Staff view of one repair (technicians: assigned repairs only).
create function private.care_staff_repair_json(p_repair_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'repair', to_jsonb(r) - 'idempotency_hash',
    'device', to_jsonb(d) || jsonb_build_object('label', private.care_device_label(d.id)),
    'history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.created_at, h.id)
      from public.repair_status_history h where h.repair_request_id = r.id
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.assigned_at, a.id)
      from public.repair_assignments a where a.repair_request_id = r.id
    ), '[]'::jsonb),
    'internal_notes', case when private.care_can_use_internal_notes(r.id) then coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at, n.id)
      from private.repair_internal_notes n where n.repair_request_id = r.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'tracking', (
      select jsonb_build_object('active', true, 'issued_at', c.issued_at, 'expires_at', c.expires_at, 'last_used_at', c.last_used_at)
      from private.repair_tracking_credentials c
      where c.repair_request_id = r.id and c.revoked_at is null
    )
  )
  from public.repair_requests r
  join public.repair_devices d on d.id = r.device_id
  where r.id = p_repair_id;
$$;

create function private.care_get_repair_impl(p_repair_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.care_is_staff()) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  -- Same answer for "does not exist" and "not yours" (no IDOR oracle).
  if not private.can_access_repair(p_repair_id)
    or not exists (select 1 from public.repair_requests r where r.id = p_repair_id) then
    raise exception using errcode = 'P0002', message = 'care_repair_not_found';
  end if;
  return private.care_staff_repair_json(p_repair_id);
end;
$$;

create function public.care_get_repair(p_repair_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$ select private.care_get_repair_impl(p_repair_id); $$;

create function private.care_list_repairs_impl(p_filters jsonb, p_page integer, p_page_size integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_filters jsonb := coalesce(p_filters, '{}'::jsonb);
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 25), 1), 100);
  v_all boolean;
  v_uid uuid := auth.uid();
  v_search text;
  v_pattern text;
  v_phone_digits text;
  v_statuses text[];
  v_sort text;
  v_priority text;
  v_technician_id uuid;
  v_store_customer_id uuid;
  v_category_id uuid;
  v_from timestamptz;
  v_to timestamptz;
  v_total bigint;
  v_rows jsonb;
begin
  if not (select private.care_is_staff()) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  if jsonb_typeof(v_filters) <> 'object' then
    raise exception using errcode = '22023', message = 'care_filters_must_be_object';
  end if;
  -- Every filter is type-checked; a malformed one is care_filter_invalid
  -- (detail names it) rather than a raw cast error.
  if jsonb_typeof(v_filters -> 'search') not in ('string', 'null') then
    raise exception using errcode = '22023', message = 'care_filter_invalid', detail = 'search';
  end if;
  v_search := nullif(btrim(coalesce(v_filters ->> 'search', '')), '');
  v_sort := coalesce(private.care_json_text(v_filters -> 'sort', 20, 'care_sort_invalid'), 'created_desc');
  v_priority := private.care_json_text(v_filters -> 'priority', 20, 'care_filter_invalid', 'priority');
  if v_priority is not null and v_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception using errcode = '22023', message = 'care_filter_invalid', detail = 'priority';
  end if;
  v_technician_id := private.care_json_uuid(v_filters -> 'technician_id', 'care_filter_invalid', 'technician_id');
  v_store_customer_id := private.care_json_uuid(v_filters -> 'store_customer_id', 'care_filter_invalid', 'store_customer_id');
  v_category_id := private.care_json_uuid(v_filters -> 'category_id', 'care_filter_invalid', 'category_id');
  v_from := private.care_json_timestamptz(v_filters -> 'from', 'care_filter_invalid', 'from');
  v_to := private.care_json_timestamptz(v_filters -> 'to', 'care_filter_invalid', 'to');
  if v_filters ? 'statuses' and v_filters -> 'statuses' <> 'null'::jsonb then
    if jsonb_typeof(v_filters -> 'statuses') <> 'array' then
      raise exception using errcode = '22023', message = 'care_filter_invalid', detail = 'statuses';
    end if;
    if jsonb_array_length(v_filters -> 'statuses') > 20
      or exists (select 1 from jsonb_array_elements(v_filters -> 'statuses') e where jsonb_typeof(e) <> 'string') then
      raise exception using errcode = '22023', message = 'care_filter_invalid', detail = 'statuses';
    end if;
    select array_agg(value) into v_statuses from jsonb_array_elements_text(v_filters -> 'statuses');
  end if;
  if v_sort not in ('created_desc', 'created_asc', 'updated_desc', 'priority') then
    raise exception using errcode = '22023', message = 'care_sort_invalid';
  end if;
  if v_search is not null and char_length(v_search) > 120 then
    raise exception using errcode = '22023', message = 'care_search_too_long';
  end if;
  v_all := private.care_sees_all_repairs();
  if v_search is not null then
    v_pattern := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    -- Only a search shaped like a phone number (the intake rule's characters)
    -- searches phones. Otherwise the digits of a reference such as RC-7A3K-9QX2
    -- would match every phone containing 739.
    if v_search ~ '^\+?[0-9\s().-]+$' then
      v_phone_digits := nullif(regexp_replace(v_search, '\D', '', 'g'), '');
    end if;
  end if;

  with scoped as (
    select r.*
    from public.repair_requests r
    where (v_all or exists (
        select 1 from public.repair_assignments a
        where a.repair_request_id = r.id and a.status = 'active' and a.assignee_user_id = v_uid
      ))
      and (v_statuses is null or r.status = any (v_statuses))
      and (v_priority is null or r.priority = v_priority)
      and (v_technician_id is null or r.assigned_technician_id = v_technician_id)
      and (v_store_customer_id is null or r.store_customer_id = v_store_customer_id)
      and (v_category_id is null or exists (
        select 1 from public.repair_devices d where d.id = r.device_id and d.category_id = v_category_id
      ))
      and (v_from is null or r.created_at >= v_from)
      and (v_to is null or r.created_at < v_to)
      and (v_pattern is null
        or r.reference ilike v_pattern
        or r.contact_name ilike v_pattern
        or (v_phone_digits is not null and r.contact_phone_normalized like '%' || v_phone_digits || '%')
        or exists (
          select 1 from public.repair_devices d
          where d.id = r.device_id and (d.serial_number ilike v_pattern or d.imei = v_search)
        ))
  )
  select
    (select count(*) from scoped),
    coalesce((
      select jsonb_agg(row_json order by ord)
      from (
        select jsonb_build_object(
          'id', s.id, 'reference', s.reference, 'status', s.status, 'priority', s.priority,
          'source', s.source, 'service_mode', s.service_mode, 'contact_name', s.contact_name,
          'device', private.care_device_label(s.device_id),
          'assigned_technician_id', s.assigned_technician_id,
          'expected_completion_at', s.expected_completion_at,
          'created_at', s.created_at, 'updated_at', s.updated_at, 'version', s.version
        ) as row_json,
        row_number() over (
          order by
            case when v_sort = 'priority' then array_position(array['urgent', 'high', 'normal', 'low'], s.priority) end,
            case when v_sort = 'created_asc' then s.created_at end asc,
            case when v_sort = 'updated_desc' then s.updated_at end desc,
            s.created_at desc, s.id
        ) as ord
        from scoped s
        order by ord
        offset (v_page - 1) * v_size
        limit v_size
      ) page
    ), '[]'::jsonb)
  into v_total, v_rows;

  return jsonb_build_object('total', v_total, 'page', v_page, 'page_size', v_size, 'rows', v_rows);
end;
$$;

create function public.care_list_repairs(p_filters jsonb default '{}'::jsonb, p_page integer default 1, p_page_size integer default 25)
returns jsonb
language sql
stable
set search_path = ''
as $$ select private.care_list_repairs_impl(p_filters, p_page, p_page_size); $$;

-- Lifecycle engine.
create function private.care_transition_status_impl(
  p_repair_id uuid,
  p_to_status text,
  p_expected_version integer,
  p_reason text,
  p_customer_message text,
  p_internal_note text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_repair public.repair_requests%rowtype;
  v_rule public.repair_status_transitions%rowtype;
  v_caps text[] := private.care_capabilities();
  v_is_manager boolean;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_message text := nullif(btrim(coalesce(p_customer_message, '')), '');
  v_note text := nullif(btrim(coalesce(p_internal_note, '')), '');
begin
  if cardinality(v_caps) = 0 then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  select * into v_repair from public.repair_requests r where r.id = p_repair_id for update;
  if not found or not private.can_access_repair(p_repair_id) then
    raise exception using errcode = 'P0002', message = 'care_repair_not_found';
  end if;
  if v_repair.version is distinct from p_expected_version then
    raise exception using errcode = '40001', message = 'care_version_conflict';
  end if;

  select * into v_rule from public.repair_status_transitions t
  where t.from_status = v_repair.status and t.to_status = p_to_status and t.is_active;
  if not found then
    raise exception using errcode = '22023', message = 'care_transition_invalid';
  end if;

  -- Capability: managers/admins may perform any configured transition.
  -- Technician transitions additionally require the active assignment.
  v_is_manager := v_caps && array['care.admin', 'care.manage']::text[];
  if not v_is_manager then
    if not (v_rule.required_capability = any (v_caps)) then
      raise exception using errcode = '42501', message = 'care_transition_not_permitted';
    end if;
    if v_rule.required_capability = 'care.technician' and not exists (
      select 1 from public.repair_assignments a
      where a.repair_request_id = p_repair_id and a.status = 'active' and a.assignee_user_id = auth.uid()
    ) then
      raise exception using errcode = '42501', message = 'care_transition_not_permitted';
    end if;
  end if;

  -- Fixed business gates (not configurable).
  if v_rule.requires_reason and v_reason is null then
    raise exception using errcode = '22023', message = 'care_transition_reason_required';
  end if;
  if v_repair.status = 'on_hold' and p_to_status <> 'cancelled' and p_to_status <> v_repair.hold_from_status then
    raise exception using errcode = '22023', message = 'care_transition_invalid';
  end if;
  if v_repair.status = 'cancelled' and v_repair.received_at is null then
    raise exception using errcode = '22023', message = 'care_transition_invalid';
  end if;
  if char_length(coalesce(v_reason, '')) > 1000 or char_length(coalesce(v_message, '')) > 1000
    or char_length(coalesce(v_note, '')) > 4000 then
    raise exception using errcode = '22023', message = 'care_text_too_long';
  end if;

  update public.repair_requests set
    status = p_to_status,
    hold_from_status = case when p_to_status = 'on_hold' then v_repair.status else null end,
    received_at = case when p_to_status = 'received' then coalesce(received_at, now()) else received_at end,
    completed_at = case when p_to_status = 'ready_for_pickup' then coalesce(completed_at, now()) else completed_at end,
    delivered_at = case when p_to_status = 'delivered' then now() else delivered_at end,
    closed_at = case
      when p_to_status = 'delivered' then now()
      when p_to_status = 'cancelled' and received_at is null then now()
      else closed_at end,
    version = version + 1
  where id = p_repair_id
  returning * into v_repair;

  insert into public.repair_status_history
    (repair_request_id, from_status, to_status, actor_user_id, actor_kind, reason, customer_message, customer_visible)
  select p_repair_id, h.from_status, p_to_status, auth.uid(), 'staff', v_reason, v_message, v_rule.customer_visible
  from (select (
    select h2.to_status from public.repair_status_history h2
    where h2.repair_request_id = p_repair_id order by h2.created_at desc, h2.id desc limit 1
  ) as from_status) h;

  if v_note is not null then
    insert into private.repair_internal_notes (repair_request_id, author_user_id, body)
    values (p_repair_id, auth.uid(), v_note);
  end if;

  return private.care_staff_repair_json(p_repair_id);
end;
$$;

create function public.care_transition_status(
  p_repair_id uuid,
  p_to_status text,
  p_expected_version integer,
  p_reason text default null,
  p_customer_message text default null,
  p_internal_note text default null
)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select private.care_transition_status_impl(
    p_repair_id, p_to_status, p_expected_version, p_reason, p_customer_message, p_internal_note
  );
$$;

create function private.care_assign_technician_impl(
  p_repair_id uuid,
  p_technician_user_id uuid,
  p_expected_version integer,
  p_reason text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_repair public.repair_requests%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_active public.repair_assignments%rowtype;
begin
  perform private.care_require(array['care.manage', 'care.admin']);
  select * into v_repair from public.repair_requests r where r.id = p_repair_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'care_repair_not_found';
  end if;
  if v_repair.version is distinct from p_expected_version then
    raise exception using errcode = '40001', message = 'care_version_conflict';
  end if;
  if v_repair.status in ('delivered', 'cancelled') then
    raise exception using errcode = '22023', message = 'care_repair_closed';
  end if;
  if not exists (
    select 1 from public.repair_staff s
    where s.user_id = p_technician_user_id and s.is_active
      and s.capabilities && array['care.technician', 'care.admin']::text[]
  ) then
    raise exception using errcode = '22023', message = 'care_technician_invalid';
  end if;

  select * into v_active from public.repair_assignments a
  where a.repair_request_id = p_repair_id and a.status = 'active' for update;
  if found then
    if v_active.assignee_user_id = p_technician_user_id then
      raise exception using errcode = '22023', message = 'care_technician_already_assigned';
    end if;
    if v_reason is null then
      raise exception using errcode = '22023', message = 'care_reassignment_reason_required';
    end if;
    update public.repair_assignments
       set status = 'ended', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
     where id = v_active.id;
  end if;

  insert into public.repair_assignments (repair_request_id, assignee_user_id, assigned_by, reason)
  values (p_repair_id, p_technician_user_id, auth.uid(), v_reason);

  update public.repair_requests
     set assigned_technician_id = p_technician_user_id, version = version + 1
   where id = p_repair_id;

  return private.care_staff_repair_json(p_repair_id);
end;
$$;

create function public.care_assign_technician(
  p_repair_id uuid,
  p_technician_user_id uuid,
  p_expected_version integer,
  p_reason text default null
)
returns jsonb
language sql
volatile
set search_path = ''
as $$ select private.care_assign_technician_impl(p_repair_id, p_technician_user_id, p_expected_version, p_reason); $$;

create function private.care_add_internal_note_impl(p_repair_id uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note private.repair_internal_notes%rowtype;
begin
  if not (select private.care_is_staff()) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  if not private.can_access_repair(p_repair_id)
    or not exists (select 1 from public.repair_requests r where r.id = p_repair_id) then
    raise exception using errcode = 'P0002', message = 'care_repair_not_found';
  end if;
  if not private.care_can_use_internal_notes(p_repair_id) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  if nullif(btrim(coalesce(p_body, '')), '') is null then
    raise exception using errcode = '22023', message = 'care_note_required';
  end if;
  if char_length(btrim(p_body)) > 4000 then
    raise exception using errcode = '22023', message = 'care_text_too_long';
  end if;
  insert into private.repair_internal_notes (repair_request_id, author_user_id, body)
  values (p_repair_id, auth.uid(), btrim(p_body))
  returning * into v_note;
  return to_jsonb(v_note);
end;
$$;

create function public.care_add_internal_note(p_repair_id uuid, p_body text)
returns jsonb
language sql
volatile
set search_path = ''
as $$ select private.care_add_internal_note_impl(p_repair_id, p_body); $$;

create function private.care_rotate_tracking_credential_impl(p_repair_id uuid, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reference text;
begin
  perform private.care_require(array['care.reception', 'care.manage', 'care.admin']);
  select r.reference into v_reference from public.repair_requests r where r.id = p_repair_id for update;
  if v_reference is null then
    raise exception using errcode = 'P0002', message = 'care_repair_not_found';
  end if;
  return jsonb_build_object(
    'reference', v_reference,
    'tracking_secret', private.care_issue_tracking_credential(p_repair_id, coalesce(nullif(btrim(p_reason), ''), 'rotated'))
  );
end;
$$;

create function public.care_rotate_tracking_credential(p_repair_id uuid, p_reason text default null)
returns jsonb
language sql
volatile
set search_path = ''
as $$ select private.care_rotate_tracking_credential_impl(p_repair_id, p_reason); $$;

create function private.care_revoke_tracking_credential_impl(p_repair_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.care_require(array['care.reception', 'care.manage', 'care.admin']);
  update private.repair_tracking_credentials
     set revoked_at = now(), revoke_reason = left(coalesce(nullif(btrim(p_reason), ''), 'revoked'), 200)
   where repair_request_id = p_repair_id and revoked_at is null;
end;
$$;

create function public.care_revoke_tracking_credential(p_repair_id uuid, p_reason text default null)
returns void
language sql
volatile
set search_path = ''
as $$ select private.care_revoke_tracking_credential_impl(p_repair_id, p_reason); $$;

create function private.care_device_fields_impl(p_category_id uuid, p_device_type_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.care_is_staff()) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(d) order by d.sort_order, d.key)
    from private.care_effective_field_definitions(p_category_id, p_device_type_id) d
  ), '[]'::jsonb);
end;
$$;

create function public.care_device_fields(p_category_id uuid, p_device_type_id uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$ select private.care_device_fields_impl(p_category_id, p_device_type_id); $$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke all on function
  private.care_statuses(),
  private.care_forbid_mutation(),
  private.care_sees_all_repairs(),
  private.can_access_repair(uuid),
  private.care_random_base32(integer),
  private.care_new_reference(),
  private.care_normalize_token(text),
  private.care_hash_secret(text),
  private.care_issue_tracking_credential(uuid, text),
  private.care_verify_tracking(text, text),
  private.care_register_device(jsonb, uuid, uuid, boolean),
  private.care_device_label(uuid),
  private.care_create_repair(text, text, uuid, jsonb, text),
  private.care_staff_repair_json(uuid),
  private.care_can_use_internal_notes(uuid),
  private.care_create_repair_request_impl(jsonb, text),
  private.care_get_repair_impl(uuid),
  private.care_list_repairs_impl(jsonb, integer, integer),
  private.care_transition_status_impl(uuid, text, integer, text, text, text),
  private.care_assign_technician_impl(uuid, uuid, integer, text),
  private.care_add_internal_note_impl(uuid, text),
  private.care_rotate_tracking_credential_impl(uuid, text),
  private.care_revoke_tracking_credential_impl(uuid, text),
  private.care_device_fields_impl(uuid, uuid)
from public, anon, authenticated, service_role;

-- Table CHECK constraints call care_statuses(); RLS policies call the access helpers.
grant execute on function
  private.care_statuses(),
  private.care_sees_all_repairs(),
  private.can_access_repair(uuid),
  private.care_create_repair_request_impl(jsonb, text),
  private.care_get_repair_impl(uuid),
  private.care_list_repairs_impl(jsonb, integer, integer),
  private.care_transition_status_impl(uuid, text, integer, text, text, text),
  private.care_assign_technician_impl(uuid, uuid, integer, text),
  private.care_add_internal_note_impl(uuid, text),
  private.care_rotate_tracking_credential_impl(uuid, text),
  private.care_revoke_tracking_credential_impl(uuid, text),
  private.care_device_fields_impl(uuid, uuid)
to authenticated;

revoke all on function
  public.care_create_repair_request(jsonb, text),
  public.care_get_repair(uuid),
  public.care_list_repairs(jsonb, integer, integer),
  public.care_transition_status(uuid, text, integer, text, text, text),
  public.care_assign_technician(uuid, uuid, integer, text),
  public.care_add_internal_note(uuid, text),
  public.care_rotate_tracking_credential(uuid, text),
  public.care_revoke_tracking_credential(uuid, text),
  public.care_device_fields(uuid, uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.care_create_repair_request(jsonb, text),
  public.care_get_repair(uuid),
  public.care_list_repairs(jsonb, integer, integer),
  public.care_transition_status(uuid, text, integer, text, text, text),
  public.care_assign_technician(uuid, uuid, integer, text),
  public.care_add_internal_note(uuid, text),
  public.care_rotate_tracking_credential(uuid, text),
  public.care_revoke_tracking_credential(uuid, text),
  public.care_device_fields(uuid, uuid)
to authenticated;
