-- Space Call Care, Phase 1 (1/3): staff capabilities, settings, device taxonomy
-- and dynamically defined device attributes.
--
-- Design: docs/space-call-care-technical-blueprint.md (sections 3.1, 5).
-- Additive only. Does not touch public.user_roles or any existing object.
-- Every new table: RLS on, no grants to anon, read-only grants to authenticated
-- guarded by Care capabilities. Every write goes through a SECURITY DEFINER
-- function in the unexposed private schema.
-- Rollback: supabase/rollbacks/20261219200000_care_phase1.down.sql

-- ---------------------------------------------------------------------------
-- Care staff and capabilities (separate from public.user_roles by design)
-- ---------------------------------------------------------------------------

create table public.repair_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null
    check (char_length(btrim(display_name)) between 1 and 120),
  capabilities text[] not null
    check (
      cardinality(capabilities) between 1 and 6
      and capabilities <@ array[
        'care.admin', 'care.manage', 'care.reception',
        'care.technician', 'care.finance', 'care.reports'
      ]::text[]
    ),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index repair_staff_created_by_idx on public.repair_staff (created_by);
create index repair_staff_updated_by_idx on public.repair_staff (updated_by);
comment on table public.repair_staff is
  'Space Call Care capabilities. Separate from user_roles; dashboard admins are implicit care.admin. Requires the same AAL2/passkey assurance as dashboard staff.';

create function private.care_all_capabilities()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'care.admin', 'care.manage', 'care.reception',
    'care.technician', 'care.finance', 'care.reports'
  ]::text[];
$$;

-- Capabilities of the current caller. Empty unless the session carries the
-- same assurance the dashboard requires (AAL2 with a live session, or a
-- passkey step-up). Existing dashboard admins are implicit care.admin;
-- editors receive nothing unless granted through repair_staff.
create function private.care_capabilities()
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_caps text[];
begin
  if (select auth.uid()) is null then
    return '{}'::text[];
  end if;
  if not ((select private.has_dashboard_aal2()) or (select private.has_dashboard_passkey_stepup())) then
    return '{}'::text[];
  end if;
  if (select private.is_dashboard_admin()) then
    return private.care_all_capabilities();
  end if;
  select staff.capabilities into v_caps
  from public.repair_staff as staff
  where staff.user_id = (select auth.uid())
    and staff.is_active;
  if v_caps is null then
    return '{}'::text[];
  end if;
  if 'care.admin' = any (v_caps) then
    return private.care_all_capabilities();
  end if;
  return v_caps;
end;
$$;

create function private.has_care_capability(p_capability text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_capability = any (private.care_capabilities());
$$;

create function private.care_is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select cardinality((select private.care_capabilities())) > 0;
$$;

create function private.care_require(p_capabilities text[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'care_authentication_required';
  end if;
  if not ((select private.care_capabilities()) && p_capabilities) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Settings (singleton). Everything customer-facing is disabled by default.
-- ---------------------------------------------------------------------------

create table public.repair_settings (
  id boolean primary key default true check (id),
  care_enabled boolean not null default false,
  public_tracking_enabled boolean not null default false,
  guest_submissions_enabled boolean not null default false,
  customer_portal_enabled boolean not null default false,
  pickup_enabled boolean not null default false,
  reference_prefix text not null default 'RC' check (reference_prefix ~ '^[A-Z]{2,4}$'),
  tracking_secret_ttl_days integer not null default 730
    check (tracking_secret_ttl_days between 1 and 3650),
  terms_version text not null default '2026-12'
    check (char_length(terms_version) between 1 and 40),
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index repair_settings_updated_by_idx on public.repair_settings (updated_by);
insert into public.repair_settings (id) values (true);

-- ---------------------------------------------------------------------------
-- Device taxonomy (separate from storefront categories/brands, optional links)
-- ---------------------------------------------------------------------------

create table public.repair_device_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.repair_device_categories(id) on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  name_en text not null check (char_length(btrim(name_en)) between 1 and 120),
  name_ar text not null check (char_length(btrim(name_ar)) between 1 and 120),
  description text check (description is null or char_length(description) <= 1000),
  store_category_id uuid references public.store_categories(id) on delete set null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create index repair_device_categories_parent_idx on public.repair_device_categories (parent_id);
create index repair_device_categories_store_category_idx on public.repair_device_categories (store_category_id);
create index repair_device_categories_created_by_idx on public.repair_device_categories (created_by);

create table public.repair_device_types (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.repair_device_categories(id) on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  name_en text not null check (char_length(btrim(name_en)) between 1 and 120),
  name_ar text not null check (char_length(btrim(name_ar)) between 1 and 120),
  -- Identifier rules are per type: nothing smartphone-specific is global.
  imei_policy text not null default 'hidden' check (imei_policy in ('hidden', 'optional', 'required')),
  serial_policy text not null default 'optional' check (serial_policy in ('hidden', 'optional', 'required')),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index repair_device_types_category_idx on public.repair_device_types (category_id);
create index repair_device_types_created_by_idx on public.repair_device_types (created_by);

create table public.repair_device_brands (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  cms_brand_id uuid references public.cms_brands(id) on delete set null,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index repair_device_brands_cms_brand_idx on public.repair_device_brands (cms_brand_id);
create index repair_device_brands_created_by_idx on public.repair_device_brands (created_by);

create table public.repair_device_models (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.repair_device_brands(id) on delete restrict,
  device_type_id uuid references public.repair_device_types(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index repair_device_models_brand_name_key
  on public.repair_device_models (brand_id, lower(btrim(name)));
create index repair_device_models_type_idx on public.repair_device_models (device_type_id);
create index repair_device_models_created_by_idx on public.repair_device_models (created_by);

-- Dynamically defined attributes, scoped to a category (inherited by its
-- sub-categories and types) or to a single device type. Definitions are
-- deactivated, never deleted, so stored device attributes stay readable.
create table public.repair_field_definitions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.repair_device_categories(id) on delete restrict,
  device_type_id uuid references public.repair_device_types(id) on delete restrict,
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label_en text not null check (char_length(btrim(label_en)) between 1 and 120),
  label_ar text not null check (char_length(btrim(label_ar)) between 1 and 120),
  data_type text not null
    check (data_type in ('text', 'number', 'integer', 'boolean', 'date', 'select', 'multiselect')),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  is_required boolean not null default false,
  min_value numeric,
  max_value numeric,
  max_length integer check (max_length is null or max_length between 1 and 2000),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  version integer not null default 1 check (version > 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(category_id, device_type_id) = 1),
  check (min_value is null or max_value is null or min_value <= max_value),
  check (data_type not in ('select', 'multiselect') or jsonb_array_length(options) between 1 and 200)
);
create unique index repair_field_definitions_category_key
  on public.repair_field_definitions (category_id, key) where category_id is not null;
create unique index repair_field_definitions_type_key
  on public.repair_field_definitions (device_type_id, key) where device_type_id is not null;
create index repair_field_definitions_type_idx on public.repair_field_definitions (device_type_id);
create index repair_field_definitions_created_by_idx on public.repair_field_definitions (created_by);

-- Inspection / diagnostic / repair / QC templates. Schema only in Phase 1.
create table public.repair_checklist_templates (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.repair_device_categories(id) on delete restrict,
  device_type_id uuid references public.repair_device_types(id) on delete restrict,
  kind text not null check (kind in ('intake', 'inspection', 'diagnostic', 'repair', 'quality_control')),
  name_en text not null check (char_length(btrim(name_en)) between 1 and 120),
  name_ar text not null check (char_length(btrim(name_ar)) between 1 and 120),
  items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 200),
  version integer not null default 1 check (version > 0),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(category_id, device_type_id) <= 1)
);
create index repair_checklist_templates_category_idx on public.repair_checklist_templates (category_id);
create index repair_checklist_templates_type_idx on public.repair_checklist_templates (device_type_id);
create index repair_checklist_templates_created_by_idx on public.repair_checklist_templates (created_by);

-- updated_at maintenance reuses the existing helper.
create trigger repair_staff_touch_updated_at before update on public.repair_staff
  for each row execute function private.store_touch_updated_at();
create trigger repair_device_categories_touch_updated_at before update on public.repair_device_categories
  for each row execute function private.store_touch_updated_at();
create trigger repair_device_types_touch_updated_at before update on public.repair_device_types
  for each row execute function private.store_touch_updated_at();
create trigger repair_device_brands_touch_updated_at before update on public.repair_device_brands
  for each row execute function private.store_touch_updated_at();
create trigger repair_device_models_touch_updated_at before update on public.repair_device_models
  for each row execute function private.store_touch_updated_at();
create trigger repair_field_definitions_touch_updated_at before update on public.repair_field_definitions
  for each row execute function private.store_touch_updated_at();
create trigger repair_checklist_templates_touch_updated_at before update on public.repair_checklist_templates
  for each row execute function private.store_touch_updated_at();

-- A category may not become its own ancestor.
create function private.care_guard_category_cycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is not null and exists (
    with recursive ancestors(id, depth) as (
      select c.parent_id, 1 from public.repair_device_categories c where c.id = new.parent_id
      union all
      select c.parent_id, a.depth + 1
      from public.repair_device_categories c
      join ancestors a on c.id = a.id
      where a.id is not null and a.depth < 20
    )
    select 1 from ancestors where id = new.id
  ) or new.parent_id = new.id then
    raise exception using errcode = '23514', message = 'care_category_cycle';
  end if;
  return new;
end;
$$;
create trigger repair_device_categories_guard_cycle
  before insert or update of parent_id on public.repair_device_categories
  for each row execute function private.care_guard_category_cycle();

-- ---------------------------------------------------------------------------
-- RLS: Care staff (any capability) read configuration; nobody writes directly.
-- ---------------------------------------------------------------------------

alter table public.repair_staff enable row level security;
alter table public.repair_settings enable row level security;
alter table public.repair_device_categories enable row level security;
alter table public.repair_device_types enable row level security;
alter table public.repair_device_brands enable row level security;
alter table public.repair_device_models enable row level security;
alter table public.repair_field_definitions enable row level security;
alter table public.repair_checklist_templates enable row level security;

revoke all on table
  public.repair_staff, public.repair_settings, public.repair_device_categories,
  public.repair_device_types, public.repair_device_brands, public.repair_device_models,
  public.repair_field_definitions, public.repair_checklist_templates
from public, anon, authenticated;

grant select on table
  public.repair_staff, public.repair_settings, public.repair_device_categories,
  public.repair_device_types, public.repair_device_brands, public.repair_device_models,
  public.repair_field_definitions, public.repair_checklist_templates
to authenticated;

create policy repair_staff_care_read on public.repair_staff
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.has_care_capability('care.admin'))
    or (select private.has_care_capability('care.manage'))
  );
create policy repair_settings_care_read on public.repair_settings
  for select to authenticated using ((select private.care_is_staff()));
create policy repair_device_categories_care_read on public.repair_device_categories
  for select to authenticated using ((select private.care_is_staff()));
create policy repair_device_types_care_read on public.repair_device_types
  for select to authenticated using ((select private.care_is_staff()));
create policy repair_device_brands_care_read on public.repair_device_brands
  for select to authenticated using ((select private.care_is_staff()));
create policy repair_device_models_care_read on public.repair_device_models
  for select to authenticated using ((select private.care_is_staff()));
create policy repair_field_definitions_care_read on public.repair_field_definitions
  for select to authenticated using ((select private.care_is_staff()));
create policy repair_checklist_templates_care_read on public.repair_checklist_templates
  for select to authenticated using ((select private.care_is_staff()));

-- ---------------------------------------------------------------------------
-- Strict JSON readers. Every value a Care RPC takes from a JSON payload goes
-- through one of these, so a wrong JSON type or a malformed value raises the
-- caller's stable care_* code (SQLSTATE 22023) instead of a raw cast error.
-- A missing key and JSON null read as SQL null; for uuid, text, date and
-- timestamp an empty string does too. Text is trimmed; blank reads as null.
-- ---------------------------------------------------------------------------

create function private.care_json_uuid(p_value jsonb, p_error text, p_detail text default '')
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or p_value in ('null'::jsonb, '""'::jsonb) then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'string'
    or (p_value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end if;
  return (p_value #>> '{}')::uuid;
end;
$$;

create function private.care_json_bool(p_value jsonb, p_error text, p_detail text default '')
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or p_value = 'null'::jsonb then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'boolean' then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end if;
  return p_value::boolean;
end;
$$;

create function private.care_json_numeric(p_value jsonb, p_error text, p_detail text default '')
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or p_value = 'null'::jsonb then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'number' then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end if;
  return p_value::numeric;
end;
$$;

create function private.care_json_int(p_value jsonb, p_error text, p_detail text default '')
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_number numeric := private.care_json_numeric(p_value, p_error, p_detail);
begin
  if v_number is not null
    and (v_number <> trunc(v_number) or v_number not between -2147483648 and 2147483647) then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end if;
  return v_number::integer;
end;
$$;

create function private.care_json_text(p_value jsonb, p_max_length integer, p_error text, p_detail text default '')
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text;
begin
  if p_value is null or p_value = 'null'::jsonb then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'string' then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end if;
  v_text := nullif(btrim(p_value #>> '{}'), '');
  if char_length(v_text) > p_max_length then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end if;
  return v_text;
end;
$$;

-- Calendar date, YYYY-MM-DD only.
create function private.care_json_date(p_value jsonb, p_error text, p_detail text default '')
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v_text text := private.care_json_text(p_value, 10, p_error, p_detail);
begin
  if v_text is null then
    return null;
  end if;
  if v_text !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end if;
  begin
    return v_text::date;
  exception when others then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end;
end;
$$;

-- ISO 8601 date or date-time, with an optional UTC offset.
create function private.care_json_timestamptz(p_value jsonb, p_error text, p_detail text default '')
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_text text := private.care_json_text(p_value, 40, p_error, p_detail);
begin
  if v_text is null then
    return null;
  end if;
  if v_text !~ '^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}(:?\d{2})?)?)?$' then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end if;
  begin
    return v_text::timestamptz;
  exception when others then
    raise exception using errcode = '22023', message = p_error, detail = p_detail;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Attribute validation against the active definitions of a category/type.
-- Unknown keys are rejected, except keys already stored on the device with an
-- unchanged value (definitions that were later deactivated stay readable).
-- ---------------------------------------------------------------------------

create function private.care_effective_field_definitions(p_category_id uuid, p_device_type_id uuid)
returns setof public.repair_field_definitions
language sql
stable
security definer
set search_path = ''
as $$
  with recursive scope_category as (
    select coalesce(
      (select t.category_id from public.repair_device_types t where t.id = p_device_type_id),
      p_category_id
    ) as id
  ),
  ancestors(id, depth) as (
    select c.id, 0 from public.repair_device_categories c where c.id = (select id from scope_category)
    union all
    select c.parent_id, a.depth + 1
    from public.repair_device_categories c
    join ancestors a on c.id = a.id
    where c.parent_id is not null and a.depth < 20
  ),
  candidates as (
    select d.*, -1 as rank
    from public.repair_field_definitions d
    where d.is_active and p_device_type_id is not null and d.device_type_id = p_device_type_id
    union all
    select d.*, a.depth as rank
    from public.repair_field_definitions d
    join ancestors a on d.category_id = a.id
    where d.is_active
  )
  select distinct on (key)
    id, category_id, device_type_id, key, label_en, label_ar, data_type, options,
    is_required, min_value, max_value, max_length, is_active, sort_order, version,
    created_by, created_at, updated_at
  from candidates
  order by key, rank;
$$;

create function private.care_validate_attributes(
  p_category_id uuid,
  p_device_type_id uuid,
  p_attributes jsonb,
  p_previous jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_attributes jsonb := coalesce(p_attributes, '{}'::jsonb);
  v_previous jsonb := coalesce(p_previous, '{}'::jsonb);
  v_result jsonb := '{}'::jsonb;
  v_def public.repair_field_definitions%rowtype;
  v_key text;
  v_value jsonb;
  v_text text;
  v_number numeric;
  v_allowed text[];
  v_item jsonb;
begin
  if jsonb_typeof(v_attributes) <> 'object' then
    raise exception using errcode = '22023', message = 'care_attributes_must_be_object';
  end if;
  if octet_length(v_attributes::text) > 16384 then
    raise exception using errcode = '22023', message = 'care_attributes_too_large';
  end if;

  for v_key, v_value in select key, value from jsonb_each(v_attributes) loop
    select * into v_def
    from private.care_effective_field_definitions(p_category_id, p_device_type_id) d
    where d.key = v_key;

    if not found then
      if v_previous ? v_key and v_previous -> v_key = v_value then
        v_result := v_result || jsonb_build_object(v_key, v_value);
        continue;
      end if;
      raise exception using errcode = '22023', message = 'care_attribute_unknown', detail = v_key;
    end if;

    if v_value = 'null'::jsonb then
      continue;
    end if;

    case v_def.data_type
      when 'text' then
        if jsonb_typeof(v_value) <> 'string' then
          raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
        end if;
        v_text := btrim(v_value #>> '{}');
        if char_length(v_text) > coalesce(v_def.max_length, 500) then
          raise exception using errcode = '22023', message = 'care_attribute_too_long', detail = v_key;
        end if;
        if v_text = '' then continue; end if;
        v_value := to_jsonb(v_text);
      when 'number', 'integer' then
        if jsonb_typeof(v_value) <> 'number' then
          raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
        end if;
        v_number := (v_value #>> '{}')::numeric;
        if v_def.data_type = 'integer' and v_number <> trunc(v_number) then
          raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
        end if;
        if (v_def.min_value is not null and v_number < v_def.min_value)
          or (v_def.max_value is not null and v_number > v_def.max_value) then
          raise exception using errcode = '22023', message = 'care_attribute_out_of_range', detail = v_key;
        end if;
      when 'boolean' then
        if jsonb_typeof(v_value) <> 'boolean' then
          raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
        end if;
      when 'date' then
        if jsonb_typeof(v_value) <> 'string' or (v_value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
          raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
        end if;
        begin
          perform (v_value #>> '{}')::date;
        exception when others then
          raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
        end;
      when 'select', 'multiselect' then
        select coalesce(array_agg(coalesce(o ->> 'value', o #>> '{}')), '{}'::text[])
          into v_allowed
        from jsonb_array_elements(v_def.options) o;
        if v_def.data_type = 'select' then
          if jsonb_typeof(v_value) <> 'string' or not ((v_value #>> '{}') = any (v_allowed)) then
            raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
          end if;
        else
          if jsonb_typeof(v_value) <> 'array'
            or jsonb_array_length(v_value) > 200
            or (select count(*) from jsonb_array_elements(v_value)) <> (select count(distinct x) from jsonb_array_elements(v_value) x) then
            raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
          end if;
          for v_item in select value from jsonb_array_elements(v_value) loop
            if jsonb_typeof(v_item) <> 'string' or not ((v_item #>> '{}') = any (v_allowed)) then
              raise exception using errcode = '22023', message = 'care_attribute_invalid', detail = v_key;
            end if;
          end loop;
        end if;
    end case;

    v_result := v_result || jsonb_build_object(v_key, v_value);
  end loop;

  for v_def in
    select * from private.care_effective_field_definitions(p_category_id, p_device_type_id) d
    where d.is_required
  loop
    if not (v_result ? v_def.key)
      or v_result -> v_def.key = 'null'::jsonb
      or v_result -> v_def.key = '[]'::jsonb then
      raise exception using errcode = '22023', message = 'care_attribute_required', detail = v_def.key;
    end if;
  end loop;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff and configuration RPCs: public SECURITY INVOKER wrapper -> private
-- SECURITY DEFINER implementation (existing project convention).
-- ---------------------------------------------------------------------------

create function private.care_my_access_impl()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'capabilities', to_jsonb((select private.care_capabilities())),
    'is_care_staff', (select private.care_is_staff())
  );
$$;

create function public.care_my_access()
returns jsonb
language sql
stable
set search_path = ''
as $$ select private.care_my_access_impl(); $$;

create function private.care_save_staff_impl(
  p_user_id uuid,
  p_display_name text,
  p_capabilities text[],
  p_is_active boolean
)
returns public.repair_staff
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.repair_staff%rowtype;
  v_caps text[];
begin
  perform private.care_require(array['care.admin']);
  if p_user_id is null or not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception using errcode = '22023', message = 'care_user_not_found';
  end if;
  select coalesce(array_agg(distinct c order by c), '{}'::text[]) into v_caps
  from unnest(coalesce(p_capabilities, '{}'::text[])) c;
  insert into public.repair_staff as staff (user_id, display_name, capabilities, is_active, created_by, updated_by)
  values (p_user_id, btrim(coalesce(p_display_name, '')), v_caps, coalesce(p_is_active, true), auth.uid(), auth.uid())
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        capabilities = excluded.capabilities,
        is_active = excluded.is_active,
        updated_by = auth.uid()
  returning * into v_row;
  return v_row;
end;
$$;

create function public.care_save_staff(
  p_user_id uuid,
  p_display_name text,
  p_capabilities text[],
  p_is_active boolean default true
)
returns public.repair_staff
language sql
set search_path = ''
as $$ select private.care_save_staff_impl(p_user_id, p_display_name, p_capabilities, p_is_active); $$;

create function private.care_update_settings_impl(p_settings jsonb, p_expected_version integer)
returns public.repair_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.repair_settings%rowtype;
  v_key text;
  v_value jsonb;
  v_ttl integer;
  v_valid boolean;
begin
  perform private.care_require(array['care.admin']);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception using errcode = '22023', message = 'care_settings_must_be_object';
  end if;
  -- Every key present must carry a valid value; omit a key to leave it as is.
  for v_key, v_value in select key, value from jsonb_each(p_settings) loop
    if v_key not in (
      'care_enabled', 'public_tracking_enabled', 'guest_submissions_enabled',
      'customer_portal_enabled', 'pickup_enabled', 'reference_prefix',
      'tracking_secret_ttl_days', 'terms_version'
    ) then
      raise exception using errcode = '22023', message = 'care_setting_unknown', detail = v_key;
    end if;
    if v_key like '%\_enabled' then
      v_valid := jsonb_typeof(v_value) = 'boolean';
    elsif v_key = 'reference_prefix' then
      v_valid := jsonb_typeof(v_value) = 'string' and (v_value #>> '{}') ~ '^[A-Z]{2,4}$';
    elsif v_key = 'terms_version' then
      v_valid := private.care_json_text(v_value, 40, 'care_setting_invalid', v_key) is not null;
    else -- tracking_secret_ttl_days
      v_ttl := private.care_json_int(v_value, 'care_setting_invalid', v_key);
      v_valid := v_ttl between 1 and 3650;
    end if;
    if v_valid is not true then
      raise exception using errcode = '22023', message = 'care_setting_invalid', detail = v_key;
    end if;
  end loop;
  select * into v_row from public.repair_settings where id for update;
  if v_row.version is distinct from p_expected_version then
    raise exception using errcode = '40001', message = 'care_version_conflict';
  end if;
  update public.repair_settings set
    care_enabled = coalesce(private.care_json_bool(p_settings -> 'care_enabled', 'care_setting_invalid'), care_enabled),
    public_tracking_enabled = coalesce(private.care_json_bool(p_settings -> 'public_tracking_enabled', 'care_setting_invalid'), public_tracking_enabled),
    guest_submissions_enabled = coalesce(private.care_json_bool(p_settings -> 'guest_submissions_enabled', 'care_setting_invalid'), guest_submissions_enabled),
    customer_portal_enabled = coalesce(private.care_json_bool(p_settings -> 'customer_portal_enabled', 'care_setting_invalid'), customer_portal_enabled),
    pickup_enabled = coalesce(private.care_json_bool(p_settings -> 'pickup_enabled', 'care_setting_invalid'), pickup_enabled),
    reference_prefix = coalesce(private.care_json_text(p_settings -> 'reference_prefix', 4, 'care_setting_invalid'), reference_prefix),
    tracking_secret_ttl_days = coalesce(v_ttl, tracking_secret_ttl_days),
    terms_version = coalesce(private.care_json_text(p_settings -> 'terms_version', 40, 'care_setting_invalid'), terms_version),
    version = version + 1,
    updated_by = auth.uid(),
    updated_at = now()
  where id
  returning * into v_row;
  return v_row;
end;
$$;

create function public.care_update_settings(p_settings jsonb, p_expected_version integer)
returns public.repair_settings
language sql
set search_path = ''
as $$ select private.care_update_settings_impl(p_settings, p_expected_version); $$;

-- Catalog upserts. p_id null = create. Deactivate with is_active=false; there
-- is intentionally no delete path.
create function private.care_save_catalog_entry_impl(p_kind text, p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_result jsonb;
begin
  perform private.care_require(array['care.admin', 'care.manage']);
  if jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = '22023', message = 'care_payload_must_be_object';
  end if;

  case p_kind
    when 'category' then
      if p_id is null then
        insert into public.repair_device_categories
          (parent_id, slug, name_en, name_ar, description, store_category_id, is_active, sort_order, created_by)
        values (
          private.care_json_uuid(p_payload -> 'parent_id', 'care_catalog_value_invalid', 'parent_id'), p_payload ->> 'slug',
          btrim(p_payload ->> 'name_en'), btrim(p_payload ->> 'name_ar'),
          nullif(btrim(p_payload ->> 'description'), ''),
          private.care_json_uuid(p_payload -> 'store_category_id', 'care_catalog_value_invalid', 'store_category_id'),
          coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), true),
          coalesce(private.care_json_int(p_payload -> 'sort_order', 'care_catalog_value_invalid', 'sort_order'), 0), auth.uid())
        returning id into v_id;
      else
        update public.repair_device_categories set
          parent_id = case when p_payload ? 'parent_id' then private.care_json_uuid(p_payload -> 'parent_id', 'care_catalog_value_invalid', 'parent_id') else parent_id end,
          slug = coalesce(p_payload ->> 'slug', slug),
          name_en = coalesce(btrim(p_payload ->> 'name_en'), name_en),
          name_ar = coalesce(btrim(p_payload ->> 'name_ar'), name_ar),
          description = case when p_payload ? 'description' then nullif(btrim(p_payload ->> 'description'), '') else description end,
          store_category_id = case when p_payload ? 'store_category_id' then private.care_json_uuid(p_payload -> 'store_category_id', 'care_catalog_value_invalid', 'store_category_id') else store_category_id end,
          is_active = coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), is_active),
          sort_order = coalesce(private.care_json_int(p_payload -> 'sort_order', 'care_catalog_value_invalid', 'sort_order'), sort_order)
        where id = p_id
        returning id into v_id;
      end if;
      select to_jsonb(c) into v_result from public.repair_device_categories c where c.id = v_id;
    when 'type' then
      if p_id is null then
        insert into public.repair_device_types
          (category_id, slug, name_en, name_ar, imei_policy, serial_policy, is_active, sort_order, created_by)
        values (
          private.care_json_uuid(p_payload -> 'category_id', 'care_catalog_value_invalid', 'category_id'), p_payload ->> 'slug',
          btrim(p_payload ->> 'name_en'), btrim(p_payload ->> 'name_ar'),
          coalesce(p_payload ->> 'imei_policy', 'hidden'), coalesce(p_payload ->> 'serial_policy', 'optional'),
          coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), true),
          coalesce(private.care_json_int(p_payload -> 'sort_order', 'care_catalog_value_invalid', 'sort_order'), 0), auth.uid())
        returning id into v_id;
      else
        update public.repair_device_types set
          category_id = coalesce(private.care_json_uuid(p_payload -> 'category_id', 'care_catalog_value_invalid', 'category_id'), category_id),
          slug = coalesce(p_payload ->> 'slug', slug),
          name_en = coalesce(btrim(p_payload ->> 'name_en'), name_en),
          name_ar = coalesce(btrim(p_payload ->> 'name_ar'), name_ar),
          imei_policy = coalesce(p_payload ->> 'imei_policy', imei_policy),
          serial_policy = coalesce(p_payload ->> 'serial_policy', serial_policy),
          is_active = coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), is_active),
          sort_order = coalesce(private.care_json_int(p_payload -> 'sort_order', 'care_catalog_value_invalid', 'sort_order'), sort_order)
        where id = p_id
        returning id into v_id;
      end if;
      select to_jsonb(t) into v_result from public.repair_device_types t where t.id = v_id;
    when 'brand' then
      if p_id is null then
        insert into public.repair_device_brands (slug, name, cms_brand_id, is_active, created_by)
        values (p_payload ->> 'slug', btrim(p_payload ->> 'name'),
          private.care_json_uuid(p_payload -> 'cms_brand_id', 'care_catalog_value_invalid', 'cms_brand_id'),
          coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), true), auth.uid())
        returning id into v_id;
      else
        update public.repair_device_brands set
          slug = coalesce(p_payload ->> 'slug', slug),
          name = coalesce(btrim(p_payload ->> 'name'), name),
          cms_brand_id = case when p_payload ? 'cms_brand_id' then private.care_json_uuid(p_payload -> 'cms_brand_id', 'care_catalog_value_invalid', 'cms_brand_id') else cms_brand_id end,
          is_active = coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), is_active)
        where id = p_id
        returning id into v_id;
      end if;
      select to_jsonb(b) into v_result from public.repair_device_brands b where b.id = v_id;
    when 'model' then
      if p_id is null then
        insert into public.repair_device_models (brand_id, device_type_id, name, is_active, created_by)
        values (private.care_json_uuid(p_payload -> 'brand_id', 'care_catalog_value_invalid', 'brand_id'), private.care_json_uuid(p_payload -> 'device_type_id', 'care_catalog_value_invalid', 'device_type_id'),
          btrim(p_payload ->> 'name'), coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), true), auth.uid())
        returning id into v_id;
      else
        update public.repair_device_models set
          brand_id = coalesce(private.care_json_uuid(p_payload -> 'brand_id', 'care_catalog_value_invalid', 'brand_id'), brand_id),
          device_type_id = case when p_payload ? 'device_type_id' then private.care_json_uuid(p_payload -> 'device_type_id', 'care_catalog_value_invalid', 'device_type_id') else device_type_id end,
          name = coalesce(btrim(p_payload ->> 'name'), name),
          is_active = coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), is_active)
        where id = p_id
        returning id into v_id;
      end if;
      select to_jsonb(m) into v_result from public.repair_device_models m where m.id = v_id;
    when 'field' then
      if p_id is null then
        insert into public.repair_field_definitions
          (category_id, device_type_id, key, label_en, label_ar, data_type, options, is_required,
           min_value, max_value, max_length, is_active, sort_order, created_by)
        values (
          private.care_json_uuid(p_payload -> 'category_id', 'care_catalog_value_invalid', 'category_id'), private.care_json_uuid(p_payload -> 'device_type_id', 'care_catalog_value_invalid', 'device_type_id'),
          p_payload ->> 'key', btrim(p_payload ->> 'label_en'), btrim(p_payload ->> 'label_ar'),
          p_payload ->> 'data_type', coalesce(p_payload -> 'options', '[]'::jsonb),
          coalesce(private.care_json_bool(p_payload -> 'is_required', 'care_catalog_value_invalid', 'is_required'), false),
          private.care_json_numeric(p_payload -> 'min_value', 'care_catalog_value_invalid', 'min_value'), private.care_json_numeric(p_payload -> 'max_value', 'care_catalog_value_invalid', 'max_value'),
          private.care_json_int(p_payload -> 'max_length', 'care_catalog_value_invalid', 'max_length'),
          coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), true),
          coalesce(private.care_json_int(p_payload -> 'sort_order', 'care_catalog_value_invalid', 'sort_order'), 0), auth.uid())
        returning id into v_id;
      else
        -- key, scope and data type are immutable: changing them would silently
        -- reinterpret attributes already stored on devices. Create a new field.
        if p_payload ?| array['key', 'data_type', 'category_id', 'device_type_id'] then
          raise exception using errcode = '22023', message = 'care_field_identity_immutable';
        end if;
        update public.repair_field_definitions set
          label_en = coalesce(btrim(p_payload ->> 'label_en'), label_en),
          label_ar = coalesce(btrim(p_payload ->> 'label_ar'), label_ar),
          options = coalesce(p_payload -> 'options', options),
          is_required = coalesce(private.care_json_bool(p_payload -> 'is_required', 'care_catalog_value_invalid', 'is_required'), is_required),
          min_value = case when p_payload ? 'min_value' then private.care_json_numeric(p_payload -> 'min_value', 'care_catalog_value_invalid', 'min_value') else min_value end,
          max_value = case when p_payload ? 'max_value' then private.care_json_numeric(p_payload -> 'max_value', 'care_catalog_value_invalid', 'max_value') else max_value end,
          max_length = case when p_payload ? 'max_length' then private.care_json_int(p_payload -> 'max_length', 'care_catalog_value_invalid', 'max_length') else max_length end,
          is_active = coalesce(private.care_json_bool(p_payload -> 'is_active', 'care_catalog_value_invalid', 'is_active'), is_active),
          sort_order = coalesce(private.care_json_int(p_payload -> 'sort_order', 'care_catalog_value_invalid', 'sort_order'), sort_order),
          version = version + 1
        where id = p_id
        returning id into v_id;
      end if;
      select to_jsonb(f) into v_result from public.repair_field_definitions f where f.id = v_id;
    else
      raise exception using errcode = '22023', message = 'care_catalog_kind_unknown';
  end case;

  if v_id is null then
    raise exception using errcode = 'P0002', message = 'care_catalog_entry_not_found';
  end if;
  return v_result;
end;
$$;

create function public.care_save_catalog_entry(p_kind text, p_id uuid, p_payload jsonb)
returns jsonb
language sql
set search_path = ''
as $$ select private.care_save_catalog_entry_impl(p_kind, p_id, p_payload); $$;

-- ---------------------------------------------------------------------------
-- Function privileges. Private implementations: authenticated only (the
-- private schema is not exposed, so they are reachable only via wrappers).
-- ---------------------------------------------------------------------------

revoke all on function
  private.care_all_capabilities(),
  private.care_capabilities(),
  private.has_care_capability(text),
  private.care_is_staff(),
  private.care_require(text[]),
  private.care_guard_category_cycle(),
  private.care_json_uuid(jsonb, text, text),
  private.care_json_bool(jsonb, text, text),
  private.care_json_numeric(jsonb, text, text),
  private.care_json_int(jsonb, text, text),
  private.care_json_text(jsonb, integer, text, text),
  private.care_json_date(jsonb, text, text),
  private.care_json_timestamptz(jsonb, text, text),
  private.care_effective_field_definitions(uuid, uuid),
  private.care_validate_attributes(uuid, uuid, jsonb, jsonb),
  private.care_my_access_impl(),
  private.care_save_staff_impl(uuid, text, text[], boolean),
  private.care_update_settings_impl(jsonb, integer),
  private.care_save_catalog_entry_impl(text, uuid, jsonb)
from public, anon, authenticated, service_role;

-- Used inside RLS policies and by the wrappers below.
grant execute on function
  private.care_capabilities(),
  private.has_care_capability(text),
  private.care_is_staff(),
  private.care_my_access_impl(),
  private.care_save_staff_impl(uuid, text, text[], boolean),
  private.care_update_settings_impl(jsonb, integer),
  private.care_save_catalog_entry_impl(text, uuid, jsonb)
to authenticated;

revoke all on function
  public.care_my_access(),
  public.care_save_staff(uuid, text, text[], boolean),
  public.care_update_settings(jsonb, integer),
  public.care_save_catalog_entry(text, uuid, jsonb)
from public, anon, authenticated, service_role;

grant execute on function
  public.care_my_access(),
  public.care_save_staff(uuid, text, text[], boolean),
  public.care_update_settings(jsonb, integer),
  public.care_save_catalog_entry(text, uuid, jsonb)
to authenticated;
