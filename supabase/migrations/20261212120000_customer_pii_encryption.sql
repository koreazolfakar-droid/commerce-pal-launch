-- Customer PII encryption: expand phase.
--
-- Adds AES-256-GCM ciphertext columns (written only by Edge Functions that hold
-- the keys), HMAC-SHA-256 blind indexes for exact phone lookup, guard triggers,
-- encrypted-aware versions of every database function that touches customer
-- PII, and service-role maintenance RPCs for the resumable backfill.
--
-- Safety properties:
--   * No plaintext column or value is dropped or rewritten by this migration.
--     A no-grant snapshot of all existing plaintext is kept in pii_backup.
--   * Keys never enter the database: Postgres only stores and validates the
--     shape of `pii1.<kid>.<iv>.<ct>` envelopes and `pb1.<hmac>` indexes.
--   * Legacy (plaintext) writes keep working until
--     private.pii_settings.require_encrypted_writes is switched on after the
--     backfill has been verified.
--   * RLS is untouched; customer and staff write privileges are narrowed so
--     only the Edge Function gateway (service role) can write ciphertext.
--   * Re-running the migration is safe (idempotent DDL and CREATE OR REPLACE).

-- ---------------------------------------------------------------------------
-- 0. Settings, helpers and backup of the replaced function definitions
-- ---------------------------------------------------------------------------

create schema if not exists private;

create table if not exists private.pii_settings (
  id boolean primary key default true check (id),
  require_encrypted_writes boolean not null default false,
  updated_at timestamptz not null default pg_catalog.now()
);
insert into private.pii_settings (id) values (true) on conflict (id) do nothing;
revoke all on private.pii_settings from public, anon, authenticated, service_role;

create table if not exists private.pii_migration_function_backup (
  signature text primary key,
  definition text not null,
  captured_at timestamptz not null default pg_catalog.now()
);
revoke all on private.pii_migration_function_backup from public, anon, authenticated, service_role;

insert into private.pii_migration_function_backup (signature, definition)
select p.oid::regprocedure::text, pg_catalog.pg_get_functiondef(p.oid)
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where (n.nspname, p.proname) in (
  ('public', 'create_store_order_internal'),
  ('public', 'get_store_customer_orders'),
  ('public', 'get_store_customer_orders_page'),
  ('public', 'create_store_customer'),
  ('public', 'update_store_customer_profile'),
  ('public', 'start_customer_address_edit'),
  ('public', 'finalize_customer_address'),
  ('private', 'rebuild_customer_from_phone'),
  ('private', 'sync_customer_from_order'),
  ('private', 'update_store_order_status_impl'),
  ('private', 'support_customer_profiles_impl'),
  ('private', 'support_inbox_v2_impl'),
  ('private', 'store_touch_updated_at'),
  ('private', 'touch_customer_storefront_row')
)
on conflict (signature) do nothing;

create or replace function private.pii_encrypted_writes_required()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.require_encrypted_writes from private.pii_settings s where s.id), false)
$$;

-- Maintenance mode is a transaction-local setting that only SECURITY DEFINER
-- maintenance RPCs (service role only) turn on. PostgREST clients cannot set
-- arbitrary settings, so this flag cannot be raised from the API.
create or replace function private.pii_maintenance_active()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(pg_catalog.current_setting('spacecall.pii_maintenance', true), '') = 'on'
$$;

create or replace function private.is_pii_envelope(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- PostgreSQL caps regex repetition counts at 255, so the upper bound on the
  -- ciphertext is enforced with length() instead.
  select value is not null
    and pg_catalog.length(value) <= 32800
    and value operator(pg_catalog.~) '^pii1\.k[1-9][0-9]{0,3}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'
$$;

create or replace function private.is_phone_bidx(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select value is not null and value operator(pg_catalog.~) '^pb1\.[A-Za-z0-9_-]{43}$'
$$;

revoke all on function private.pii_encrypted_writes_required() from public, anon, authenticated;
revoke all on function private.pii_maintenance_active() from public, anon, authenticated;
revoke all on function private.is_pii_envelope(text) from public, anon, authenticated;
revoke all on function private.is_phone_bidx(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Backup snapshot of all existing plaintext PII (no API grants)
-- ---------------------------------------------------------------------------

create schema if not exists pii_backup;
revoke all on schema pii_backup from public, anon, authenticated, service_role;

create table if not exists pii_backup.store_orders_20261212 as
select id, customer_phone, delivery_address, delivery_location, pg_catalog.now() as captured_at
from public.store_orders;

create table if not exists pii_backup.store_customers_20261212 as
select id, phone, phone_normalized, default_address, pg_catalog.now() as captured_at
from public.store_customers;

create table if not exists pii_backup.store_customer_addresses_20261212 as
select id, user_id, formatted_address, area_street, building_name, building_number, floor, unit,
  door_details, phone, delivery_instructions, latitude, longitude, place_id, pg_catalog.now() as captured_at
from public.store_customer_addresses;

create table if not exists pii_backup.store_customer_profiles_20261212 as
select user_id, phone, pg_catalog.now() as captured_at
from public.store_customer_profiles;

create table if not exists pii_backup.store_sales_20261212 as
select id, order_id, customer_phone, pg_catalog.now() as captured_at
from public.store_sales;

revoke all on all tables in schema pii_backup from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Ciphertext, blind-index and tracking columns
-- ---------------------------------------------------------------------------

alter table public.store_orders
  add column if not exists customer_phone_enc text,
  add column if not exists customer_phone_bidx text,
  add column if not exists delivery_address_enc text,
  add column if not exists delivery_location_enc text,
  add column if not exists pii_encrypted_at timestamptz,
  add column if not exists pii_verified_at timestamptz;

alter table public.store_customers
  add column if not exists phone_enc text,
  add column if not exists phone_bidx text,
  add column if not exists default_address_enc text,
  add column if not exists pii_encrypted_at timestamptz,
  add column if not exists pii_verified_at timestamptz;

alter table public.store_customer_addresses
  add column if not exists phone_enc text,
  add column if not exists address_details_enc text,
  add column if not exists location_enc text,
  add column if not exists pii_encrypted_at timestamptz,
  add column if not exists pii_verified_at timestamptz;

alter table public.store_customer_profiles
  add column if not exists phone_enc text,
  add column if not exists phone_bidx text,
  add column if not exists phone_matches_auth boolean,
  add column if not exists pii_encrypted_at timestamptz,
  add column if not exists pii_verified_at timestamptz;

alter table public.store_sales
  add column if not exists customer_phone_enc text,
  add column if not exists customer_phone_bidx text,
  add column if not exists pii_encrypted_at timestamptz,
  add column if not exists pii_verified_at timestamptz;

-- Plaintext phone columns become optional: new rows carry only ciphertext.
alter table public.store_orders alter column customer_phone drop not null;
alter table public.store_customers alter column phone drop not null;
alter table public.store_customers alter column phone_normalized drop not null;
alter table public.store_sales alter column customer_phone drop not null;

do $$
declare
  v_envelope constant text := '^pii1\.k[1-9][0-9]{0,3}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$';
  v_bidx constant text := '^pb1\.[A-Za-z0-9_-]{43}$';
  v_check record;
begin
  for v_check in
    select * from (values
      ('store_orders', 'store_orders_customer_phone_enc_format', format('customer_phone_enc is null or (length(customer_phone_enc) <= 32800 and customer_phone_enc ~ %L)', v_envelope)),
      ('store_orders', 'store_orders_customer_phone_bidx_format', format('customer_phone_bidx is null or customer_phone_bidx ~ %L', v_bidx)),
      ('store_orders', 'store_orders_delivery_address_enc_format', format('delivery_address_enc is null or (length(delivery_address_enc) <= 32800 and delivery_address_enc ~ %L)', v_envelope)),
      ('store_orders', 'store_orders_delivery_location_enc_format', format('delivery_location_enc is null or (length(delivery_location_enc) <= 32800 and delivery_location_enc ~ %L)', v_envelope)),
      ('store_orders', 'store_orders_customer_phone_present', 'customer_phone is not null or customer_phone_enc is not null'),
      ('store_customers', 'store_customers_phone_enc_format', format('phone_enc is null or (length(phone_enc) <= 32800 and phone_enc ~ %L)', v_envelope)),
      ('store_customers', 'store_customers_phone_bidx_format', format('phone_bidx is null or phone_bidx ~ %L', v_bidx)),
      ('store_customers', 'store_customers_default_address_enc_format', format('default_address_enc is null or (length(default_address_enc) <= 32800 and default_address_enc ~ %L)', v_envelope)),
      ('store_customers', 'store_customers_phone_present', 'phone is not null or phone_enc is not null'),
      ('store_customer_addresses', 'store_customer_addresses_phone_enc_format', format('phone_enc is null or (length(phone_enc) <= 32800 and phone_enc ~ %L)', v_envelope)),
      ('store_customer_addresses', 'store_customer_addresses_details_enc_format', format('address_details_enc is null or (length(address_details_enc) <= 32800 and address_details_enc ~ %L)', v_envelope)),
      ('store_customer_addresses', 'store_customer_addresses_location_enc_format', format('location_enc is null or (length(location_enc) <= 32800 and location_enc ~ %L)', v_envelope)),
      ('store_customer_profiles', 'store_customer_profiles_phone_enc_format', format('phone_enc is null or (length(phone_enc) <= 32800 and phone_enc ~ %L)', v_envelope)),
      ('store_customer_profiles', 'store_customer_profiles_phone_bidx_format', format('phone_bidx is null or phone_bidx ~ %L', v_bidx)),
      ('store_sales', 'store_sales_customer_phone_enc_format', format('customer_phone_enc is null or (length(customer_phone_enc) <= 32800 and customer_phone_enc ~ %L)', v_envelope)),
      ('store_sales', 'store_sales_customer_phone_bidx_format', format('customer_phone_bidx is null or customer_phone_bidx ~ %L', v_bidx)),
      ('store_sales', 'store_sales_customer_phone_present', 'customer_phone is not null or customer_phone_enc is not null')
    ) as checks(table_name, constraint_name, expression)
  loop
    if not exists (
      select 1 from pg_catalog.pg_constraint c
      where c.conname = v_check.constraint_name
        and c.conrelid = format('public.%I', v_check.table_name)::regclass
    ) then
      execute format('alter table public.%I add constraint %I check (%s)',
        v_check.table_name, v_check.constraint_name, v_check.expression);
    end if;
  end loop;
end;
$$;

create index if not exists store_orders_customer_phone_bidx_idx
  on public.store_orders (customer_phone_bidx) where customer_phone_bidx is not null;
create unique index if not exists store_customers_phone_bidx_uidx
  on public.store_customers (phone_bidx) where phone_bidx is not null;
create index if not exists store_customer_profiles_phone_bidx_idx
  on public.store_customer_profiles (phone_bidx) where phone_bidx is not null;
create index if not exists store_sales_customer_phone_bidx_idx
  on public.store_sales (customer_phone_bidx) where customer_phone_bidx is not null;

-- ---------------------------------------------------------------------------
-- 3. Write privileges: ciphertext columns are written only by the gateway
--    (service role) or SECURITY DEFINER functions. RLS stays enabled.
-- ---------------------------------------------------------------------------

revoke insert, update, truncate, references, trigger on public.store_customer_addresses from authenticated;
grant insert (
  user_id, nickname, address_type, formatted_address, area_street, building_name, building_number,
  floor, unit, door_details, phone, delivery_instructions, latitude, longitude, place_id,
  photo_paths, voice_note_path, editing_address_id, is_default, is_draft, draft_step
) on public.store_customer_addresses to authenticated;
grant update (
  nickname, address_type, formatted_address, area_street, building_name, building_number,
  floor, unit, door_details, phone, delivery_instructions, latitude, longitude, place_id,
  photo_paths, voice_note_path, is_default, draft_step
) on public.store_customer_addresses to authenticated;

revoke insert, update, truncate, references, trigger on public.store_customer_profiles from authenticated;
grant insert (user_id, full_name, phone, email) on public.store_customer_profiles to authenticated;
grant update (full_name, phone, email) on public.store_customer_profiles to authenticated;

revoke insert, update, truncate, references, trigger on public.store_customers from authenticated;
grant insert (
  phone, phone_normalized, name, email, city, default_address, internal_notes, tags, is_vip,
  is_blocked, total_orders, total_spent, last_order_at, is_profile_managed
) on public.store_customers to authenticated;
grant update (
  phone, phone_normalized, name, email, city, default_address, internal_notes, tags, is_vip,
  is_blocked, total_orders, total_spent, last_order_at, is_profile_managed, updated_at
) on public.store_customers to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Guard triggers
--    * keep ciphertext consistent with legacy plaintext writes,
--    * null superseded plaintext when a new ciphertext replaces it,
--    * reject new plaintext once encrypted writes are required.
-- ---------------------------------------------------------------------------

create or replace function private.pii_reject_plaintext()
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'plaintext_pii_write_rejected' using errcode = '22023';
end;
$$;
revoke all on function private.pii_reject_plaintext() from public, anon, authenticated;

create or replace function private.guard_store_orders_pii()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_required boolean;
begin
  if private.pii_maintenance_active() then
    return new;
  end if;
  v_required := private.pii_encrypted_writes_required();

  if tg_op = 'INSERT' then
    if v_required and (new.customer_phone is not null or new.delivery_address is not null or new.delivery_location is not null) then
      perform private.pii_reject_plaintext();
    end if;
    if new.customer_phone_enc is not null or new.delivery_address_enc is not null or new.delivery_location_enc is not null then
      new.pii_encrypted_at := pg_catalog.now();
      new.pii_verified_at := null;
    end if;
    return new;
  end if;

  if new.customer_phone is distinct from old.customer_phone and new.customer_phone is not null then
    if v_required then perform private.pii_reject_plaintext(); end if;
    if new.customer_phone_enc is not distinct from old.customer_phone_enc then
      new.customer_phone_enc := null;
      new.customer_phone_bidx := null;
    end if;
  elsif new.customer_phone_enc is distinct from old.customer_phone_enc
    and new.customer_phone_enc is not null
    and new.customer_phone is not distinct from old.customer_phone then
    new.customer_phone := null;
  end if;

  if new.delivery_address is distinct from old.delivery_address and new.delivery_address is not null then
    if v_required then perform private.pii_reject_plaintext(); end if;
    if new.delivery_address_enc is not distinct from old.delivery_address_enc then
      new.delivery_address_enc := null;
    end if;
  elsif new.delivery_address_enc is distinct from old.delivery_address_enc
    and new.delivery_address_enc is not null
    and new.delivery_address is not distinct from old.delivery_address then
    new.delivery_address := null;
  end if;

  if new.delivery_location is distinct from old.delivery_location and new.delivery_location is not null then
    if v_required then perform private.pii_reject_plaintext(); end if;
    if new.delivery_location_enc is not distinct from old.delivery_location_enc then
      new.delivery_location_enc := null;
    end if;
  elsif new.delivery_location_enc is distinct from old.delivery_location_enc
    and new.delivery_location_enc is not null
    and new.delivery_location is not distinct from old.delivery_location then
    new.delivery_location := null;
  end if;

  if (new.customer_phone_enc, new.delivery_address_enc, new.delivery_location_enc)
    is distinct from (old.customer_phone_enc, old.delivery_address_enc, old.delivery_location_enc)
    or (new.customer_phone, new.delivery_address, new.delivery_location)
    is distinct from (old.customer_phone, old.delivery_address, old.delivery_location) then
    new.pii_encrypted_at := case
      when new.customer_phone_enc is null and new.delivery_address_enc is null and new.delivery_location_enc is null then null
      else pg_catalog.now()
    end;
    new.pii_verified_at := null;
  end if;
  return new;
end;
$$;

create or replace function private.guard_store_customers_pii()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_required boolean;
begin
  if private.pii_maintenance_active() then
    return new;
  end if;
  v_required := private.pii_encrypted_writes_required();

  if tg_op = 'INSERT' then
    if v_required and (new.phone is not null or new.phone_normalized is not null or new.default_address is not null) then
      perform private.pii_reject_plaintext();
    end if;
    if new.phone_enc is not null or new.default_address_enc is not null then
      new.pii_encrypted_at := pg_catalog.now();
      new.pii_verified_at := null;
    end if;
    return new;
  end if;

  if new.phone is distinct from old.phone and new.phone is not null then
    if v_required then perform private.pii_reject_plaintext(); end if;
    if new.phone_enc is not distinct from old.phone_enc then
      new.phone_enc := null;
      new.phone_bidx := null;
    end if;
  elsif new.phone_enc is distinct from old.phone_enc
    and new.phone_enc is not null
    and new.phone is not distinct from old.phone then
    new.phone := null;
  end if;

  if new.phone_normalized is distinct from old.phone_normalized and new.phone_normalized is not null and v_required then
    perform private.pii_reject_plaintext();
  end if;

  if new.default_address is distinct from old.default_address and new.default_address is not null then
    if v_required then perform private.pii_reject_plaintext(); end if;
    if new.default_address_enc is not distinct from old.default_address_enc then
      new.default_address_enc := null;
    end if;
  elsif new.default_address_enc is distinct from old.default_address_enc
    and new.default_address_enc is not null
    and new.default_address is not distinct from old.default_address then
    new.default_address := null;
  end if;

  if (new.phone_enc, new.default_address_enc) is distinct from (old.phone_enc, old.default_address_enc)
    or (new.phone, new.default_address) is distinct from (old.phone, old.default_address) then
    new.pii_encrypted_at := case
      when new.phone_enc is null and new.default_address_enc is null then null
      else pg_catalog.now()
    end;
    new.pii_verified_at := null;
  end if;
  return new;
end;
$$;

create or replace function private.guard_store_customer_addresses_pii()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_required boolean;
  v_new_details jsonb;
  v_old_details jsonb;
  v_new_has_details boolean;
begin
  if private.pii_maintenance_active() then
    return new;
  end if;
  v_required := private.pii_encrypted_writes_required();
  v_new_details := pg_catalog.jsonb_build_array(
    new.formatted_address, new.area_street, new.building_name, new.building_number, new.floor,
    new.unit, new.door_details, new.delivery_instructions, new.place_id
  );
  v_new_has_details := coalesce(
    new.formatted_address, new.area_street, new.building_name, new.building_number, new.floor,
    new.unit, new.door_details, new.delivery_instructions, new.place_id
  ) is not null;

  if tg_op = 'INSERT' then
    if v_required and (new.phone is not null or v_new_has_details or new.latitude is not null or new.longitude is not null) then
      perform private.pii_reject_plaintext();
    end if;
    if new.phone_enc is not null or new.address_details_enc is not null or new.location_enc is not null then
      new.pii_encrypted_at := pg_catalog.now();
      new.pii_verified_at := null;
    end if;
    return new;
  end if;

  v_old_details := pg_catalog.jsonb_build_array(
    old.formatted_address, old.area_street, old.building_name, old.building_number, old.floor,
    old.unit, old.door_details, old.delivery_instructions, old.place_id
  );

  if new.phone is distinct from old.phone and new.phone is not null then
    if v_required then perform private.pii_reject_plaintext(); end if;
    if new.phone_enc is not distinct from old.phone_enc then
      new.phone_enc := null;
    end if;
  elsif new.phone_enc is distinct from old.phone_enc
    and new.phone_enc is not null
    and new.phone is not distinct from old.phone then
    new.phone := null;
  end if;

  if v_new_details is distinct from v_old_details and v_new_has_details then
    if v_required then perform private.pii_reject_plaintext(); end if;
    if new.address_details_enc is not distinct from old.address_details_enc then
      new.address_details_enc := null;
    end if;
  elsif new.address_details_enc is distinct from old.address_details_enc
    and new.address_details_enc is not null
    and v_new_details is not distinct from v_old_details then
    new.formatted_address := null;
    new.area_street := null;
    new.building_name := null;
    new.building_number := null;
    new.floor := null;
    new.unit := null;
    new.door_details := null;
    new.delivery_instructions := null;
    new.place_id := null;
  end if;

  if (new.latitude, new.longitude) is distinct from (old.latitude, old.longitude)
    and (new.latitude is not null or new.longitude is not null) then
    if v_required then perform private.pii_reject_plaintext(); end if;
    if new.location_enc is not distinct from old.location_enc then
      new.location_enc := null;
    end if;
  elsif new.location_enc is distinct from old.location_enc
    and new.location_enc is not null
    and (new.latitude, new.longitude) is not distinct from (old.latitude, old.longitude) then
    new.latitude := null;
    new.longitude := null;
  end if;

  if (new.phone_enc, new.address_details_enc, new.location_enc)
    is distinct from (old.phone_enc, old.address_details_enc, old.location_enc)
    or new.phone is distinct from old.phone
    or (new.latitude, new.longitude) is distinct from (old.latitude, old.longitude)
    or pg_catalog.jsonb_build_array(
      new.formatted_address, new.area_street, new.building_name, new.building_number, new.floor,
      new.unit, new.door_details, new.delivery_instructions, new.place_id
    ) is distinct from v_old_details then
    new.pii_encrypted_at := case
      when new.phone_enc is null and new.address_details_enc is null and new.location_enc is null then null
      else pg_catalog.now()
    end;
    new.pii_verified_at := null;
  end if;
  return new;
end;
$$;

create or replace function private.guard_store_customer_profiles_pii()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.pii_maintenance_active() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.phone is not null and private.pii_encrypted_writes_required() then
      perform private.pii_reject_plaintext();
    end if;
    if new.phone is not null and new.phone_enc is null then
      new.phone_matches_auth := null;
    end if;
    if new.phone_enc is not null then
      new.pii_encrypted_at := pg_catalog.now();
      new.pii_verified_at := null;
    end if;
    return new;
  end if;

  if new.phone is distinct from old.phone and new.phone is not null then
    if private.pii_encrypted_writes_required() then perform private.pii_reject_plaintext(); end if;
    if new.phone_enc is not distinct from old.phone_enc then
      new.phone_enc := null;
      new.phone_bidx := null;
      new.phone_matches_auth := null;
    end if;
  elsif new.phone_enc is distinct from old.phone_enc
    and new.phone_enc is not null
    and new.phone is not distinct from old.phone then
    new.phone := null;
  end if;

  if new.phone_enc is distinct from old.phone_enc or new.phone is distinct from old.phone then
    if new.phone_enc is null and new.phone is null then
      new.phone_bidx := null;
      new.phone_matches_auth := null;
    end if;
    new.pii_encrypted_at := case when new.phone_enc is null then null else pg_catalog.now() end;
    new.pii_verified_at := null;
  end if;
  return new;
end;
$$;

create or replace function private.guard_store_sales_pii()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.pii_maintenance_active() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Sales rows are copied from orders inside update_store_order_status_impl;
    -- a legacy order may still carry its plaintext phone alongside ciphertext.
    if new.customer_phone is not null and new.customer_phone_enc is null
      and private.pii_encrypted_writes_required() then
      perform private.pii_reject_plaintext();
    end if;
    if new.customer_phone_enc is not null then
      new.pii_encrypted_at := pg_catalog.now();
    end if;
    return new;
  end if;

  if new.customer_phone is distinct from old.customer_phone and new.customer_phone is not null then
    if private.pii_encrypted_writes_required() then perform private.pii_reject_plaintext(); end if;
    if new.customer_phone_enc is not distinct from old.customer_phone_enc then
      new.customer_phone_enc := null;
      new.customer_phone_bidx := null;
    end if;
  end if;
  if new.customer_phone_enc is distinct from old.customer_phone_enc or new.customer_phone is distinct from old.customer_phone then
    new.pii_encrypted_at := case when new.customer_phone_enc is null then null else pg_catalog.now() end;
    new.pii_verified_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_store_orders_pii() from public, anon, authenticated;
revoke all on function private.guard_store_customers_pii() from public, anon, authenticated;
revoke all on function private.guard_store_customer_addresses_pii() from public, anon, authenticated;
revoke all on function private.guard_store_customer_profiles_pii() from public, anon, authenticated;
revoke all on function private.guard_store_sales_pii() from public, anon, authenticated;

drop trigger if exists store_orders_pii_guard on public.store_orders;
create trigger store_orders_pii_guard
  before insert or update on public.store_orders
  for each row execute function private.guard_store_orders_pii();

drop trigger if exists store_customers_pii_guard on public.store_customers;
create trigger store_customers_pii_guard
  before insert or update on public.store_customers
  for each row execute function private.guard_store_customers_pii();

drop trigger if exists store_customer_addresses_pii_guard on public.store_customer_addresses;
create trigger store_customer_addresses_pii_guard
  before insert or update on public.store_customer_addresses
  for each row execute function private.guard_store_customer_addresses_pii();

drop trigger if exists store_customer_profiles_pii_guard on public.store_customer_profiles;
create trigger store_customer_profiles_pii_guard
  before insert or update on public.store_customer_profiles
  for each row execute function private.guard_store_customer_profiles_pii();

drop trigger if exists store_sales_pii_guard on public.store_sales;
create trigger store_sales_pii_guard
  before insert or update on public.store_sales
  for each row execute function private.guard_store_sales_pii();

-- Backfill and verification must not look like customer or staff edits.
create or replace function private.store_touch_updated_at()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if coalesce(pg_catalog.current_setting('spacecall.pii_maintenance', true), '') = 'on' then
    return new;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

create or replace function private.touch_customer_storefront_row()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if coalesce(pg_catalog.current_setting('spacecall.pii_maintenance', true), '') = 'on' then
    return new;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. CRM: customers are linked to orders by phone blind index, with the
--    normalized plaintext phone as the fallback for not-yet-backfilled rows.
-- ---------------------------------------------------------------------------

create or replace function private.rebuild_store_customer(p_bidx text, p_phone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bidx text := case when private.is_phone_bidx(p_bidx) then p_bidx end;
  v_norm text := nullif(private.normalize_customer_phone(p_phone), '');
  v_latest public.store_orders%rowtype;
  v_count integer := 0;
  v_spent numeric(12,2) := 0;
  v_last timestamptz;
  v_customer public.store_customers%rowtype;
  v_maintenance boolean := private.pii_maintenance_active();
begin
  if v_bidx is null and v_norm is null then
    return;
  end if;

  if v_bidx is null then
    select o.customer_phone_bidx into v_bidx
    from public.store_orders o
    where o.customer_phone_bidx is not null
      and private.normalize_customer_phone(o.customer_phone) = v_norm
    limit 1;
    if v_bidx is null then
      select c.phone_bidx into v_bidx
      from public.store_customers c
      where c.phone_bidx is not null and c.phone_normalized = v_norm
      limit 1;
    end if;
  end if;
  if v_norm is null and v_bidx is not null then
    select nullif(private.normalize_customer_phone(o.customer_phone), '') into v_norm
    from public.store_orders o
    where o.customer_phone_bidx = v_bidx and o.customer_phone is not null
    limit 1;
    if v_norm is null then
      select c.phone_normalized into v_norm
      from public.store_customers c
      where c.phone_bidx = v_bidx and c.phone_normalized is not null
      limit 1;
    end if;
  end if;

  -- Serialize rebuilds of the same customer. Locks are taken in a fixed order.
  if v_bidx is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('store_customer|' || v_bidx, 0));
  end if;
  if v_norm is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('store_customer_norm|' || v_norm, 0));
  end if;

  select o.* into v_latest
  from public.store_orders o
  where (v_bidx is not null and o.customer_phone_bidx = v_bidx)
     or (v_norm is not null and private.normalize_customer_phone(o.customer_phone) = v_norm)
  order by (o.status <> 'cancelled') desc, o.created_at desc
  limit 1;

  select c.* into v_customer
  from public.store_customers c
  where (v_bidx is not null and c.phone_bidx = v_bidx)
     or (v_norm is not null and c.phone_normalized = v_norm)
  order by c.is_profile_managed desc, c.created_at asc
  limit 1;

  if v_latest.id is null then
    if v_customer.id is not null then
      delete from public.store_customers
      where id = v_customer.id
        and is_profile_managed = false
        and coalesce(internal_notes, '') = ''
        and pg_catalog.cardinality(tags) = 0
        and is_vip = false
        and is_blocked = false;
    end if;
    return;
  end if;

  select
    pg_catalog.count(*) filter (where o.status <> 'cancelled')::integer,
    coalesce(pg_catalog.sum(case when o.status = 'done' and o.payment_status <> 'refunded' then o.total else 0 end), 0),
    pg_catalog.max(o.created_at) filter (where o.status <> 'cancelled')
  into v_count, v_spent, v_last
  from public.store_orders o
  where (v_bidx is not null and o.customer_phone_bidx = v_bidx)
     or (v_norm is not null and private.normalize_customer_phone(o.customer_phone) = v_norm);

  if v_customer.id is null then
    insert into public.store_customers (
      phone, phone_normalized, phone_enc, phone_bidx,
      name, email, city, default_address, default_address_enc,
      total_orders, total_spent, last_order_at
    ) values (
      case when v_latest.customer_phone_enc is null then v_latest.customer_phone end,
      case when v_latest.customer_phone_enc is null then v_norm end,
      v_latest.customer_phone_enc,
      v_bidx,
      v_latest.customer_name,
      v_latest.customer_email,
      v_latest.city,
      case when v_latest.delivery_address_enc is null then v_latest.delivery_address end,
      v_latest.delivery_address_enc,
      v_count, v_spent, v_last
    );
    return;
  end if;

  update public.store_customers c set
    phone_enc = case
      when c.is_profile_managed then c.phone_enc
      else coalesce(v_latest.customer_phone_enc, c.phone_enc)
    end,
    phone = case
      when c.is_profile_managed or v_latest.customer_phone_enc is not null then c.phone
      else v_latest.customer_phone
    end,
    phone_bidx = coalesce(c.phone_bidx, v_bidx),
    name = case when c.is_profile_managed then c.name else v_latest.customer_name end,
    email = case when c.is_profile_managed then c.email else coalesce(v_latest.customer_email, c.email) end,
    city = case when c.is_profile_managed then c.city else coalesce(v_latest.city, c.city) end,
    default_address_enc = case
      when c.is_profile_managed then c.default_address_enc
      when v_latest.delivery_address_enc is not null then v_latest.delivery_address_enc
      else c.default_address_enc
    end,
    default_address = case
      when c.is_profile_managed or v_latest.delivery_address_enc is not null then c.default_address
      else coalesce(v_latest.delivery_address, c.default_address)
    end,
    total_orders = v_count,
    total_spent = v_spent,
    last_order_at = v_last,
    updated_at = case when v_maintenance then c.updated_at else pg_catalog.now() end
  where c.id = v_customer.id;
end;
$$;
revoke all on function private.rebuild_store_customer(text, text) from public, anon, authenticated, service_role;

create or replace function private.rebuild_customer_from_phone(input_phone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.rebuild_store_customer(null, input_phone);
end;
$$;
revoke all on function private.rebuild_customer_from_phone(text) from public, anon, authenticated, service_role;

create or replace function private.sync_customer_from_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Backfill only adds ciphertext to existing orders; aggregates are unchanged.
  if private.pii_maintenance_active() then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    perform private.rebuild_store_customer(old.customer_phone_bidx, old.customer_phone);
    return old;
  end if;

  perform private.rebuild_store_customer(new.customer_phone_bidx, new.customer_phone);

  if tg_op = 'UPDATE' and (
    old.customer_phone_bidx is distinct from new.customer_phone_bidx
    or private.normalize_customer_phone(old.customer_phone) <> private.normalize_customer_phone(new.customer_phone)
  ) then
    perform private.rebuild_store_customer(old.customer_phone_bidx, old.customer_phone);
  end if;

  return new;
end;
$$;

create or replace function public.get_store_customer_orders(p_customer_id uuid, p_limit integer default 20)
returns setof public.store_orders
language sql
set search_path to 'public', 'pg_temp'
as $$
  select o.*
  from public.store_orders o
  join public.store_customers c
    on c.id = p_customer_id
   and (
     (c.phone_bidx is not null and o.customer_phone_bidx = c.phone_bidx)
     or (
       coalesce(c.phone_normalized, '') <> ''
       and regexp_replace(coalesce(o.customer_phone, ''), '[^0-9]+', '', 'g') = c.phone_normalized
     )
   )
  where private.is_dashboard_staff()
  order by o.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 100))
$$;

create or replace function public.get_store_customer_orders_page(p_customer_id uuid, p_limit integer, p_offset integer)
returns setof public.store_orders
language sql
set search_path to 'public', 'pg_temp'
as $$
  select o.*
  from public.store_orders o
  join public.store_customers c
    on c.id = p_customer_id
   and (
     (c.phone_bidx is not null and o.customer_phone_bidx = c.phone_bidx)
     or (
       coalesce(c.phone_normalized, '') <> ''
       and regexp_replace(coalesce(o.customer_phone, ''), '[^0-9]+', '', 'g') = c.phone_normalized
     )
   )
  where private.is_dashboard_staff()
  order by o.created_at desc, o.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(0, coalesce(p_offset, 0))
$$;

-- Legacy plaintext CRM writers keep their behaviour while legacy writes are
-- allowed; the guard trigger rejects them once encrypted writes are required.
-- The encrypted variants are called only by the customer-pii Edge Function,
-- which verifies the caller's dashboard session (AAL2 + role) first.
create or replace function private.pii_actor_is_dashboard_staff(p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_actor is not null and exists (
    select 1 from public.user_roles r
    where r.user_id = p_actor and r.role in ('admin', 'editor')
  )
$$;
revoke all on function private.pii_actor_is_dashboard_staff(uuid) from public, anon, authenticated, service_role;

create or replace function public.create_store_customer_encrypted(
  p_actor_user_id uuid,
  p_name text,
  p_phone_enc text,
  p_phone_bidx text,
  p_email text default null,
  p_city text default null,
  p_default_address_enc text default null,
  p_tags text[] default '{}'::text[],
  p_is_vip boolean default false,
  p_is_blocked boolean default false,
  p_internal_notes text default null
)
returns public.store_customers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.store_customers%rowtype;
  v_tags text[];
begin
  if not private.pii_actor_is_dashboard_staff(p_actor_user_id) then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'customer name required';
  end if;
  if not private.is_pii_envelope(p_phone_enc) or not private.is_phone_bidx(p_phone_bidx) then
    raise exception 'valid customer phone required';
  end if;
  if p_default_address_enc is not null and not private.is_pii_envelope(p_default_address_enc) then
    raise exception 'invalid_encrypted_customer_data';
  end if;

  select coalesce(pg_catalog.array_agg(distinct tag order by tag), '{}'::text[])
  into v_tags
  from (
    select pg_catalog.left(pg_catalog.btrim(value), 60) as tag
    from pg_catalog.unnest(coalesce(p_tags, '{}'::text[])) value
    where pg_catalog.btrim(value) <> ''
    limit 50
  ) clean;

  insert into public.store_customers (
    phone, phone_normalized, phone_enc, phone_bidx, name, email, city,
    default_address, default_address_enc, internal_notes, tags, is_vip, is_blocked,
    total_orders, total_spent, last_order_at, is_profile_managed
  ) values (
    null, null, p_phone_enc, p_phone_bidx,
    pg_catalog.left(pg_catalog.btrim(p_name), 120),
    nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_email, '')), 200), ''),
    nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_city, '')), 120), ''),
    null, p_default_address_enc,
    nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_internal_notes, '')), 2000), ''),
    v_tags,
    coalesce(p_is_vip, false),
    coalesce(p_is_blocked, false),
    0, 0, null, true
  )
  returning * into v_customer;

  -- Attach any existing orders for this phone to the new CRM record.
  perform private.rebuild_store_customer(p_phone_bidx, null);
  select * into v_customer from public.store_customers where id = v_customer.id;
  return v_customer;
exception
  when unique_violation then
    raise exception 'customer phone already exists';
end;
$$;
revoke all on function public.create_store_customer_encrypted(uuid, text, text, text, text, text, text, text[], boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.create_store_customer_encrypted(uuid, text, text, text, text, text, text, text[], boolean, boolean, text) to service_role;

create or replace function public.update_store_customer_profile_encrypted(
  p_actor_user_id uuid,
  p_customer_id uuid,
  p_name text,
  p_email text default null,
  p_city text default null,
  p_default_address_enc text default null,
  p_tags text[] default '{}'::text[],
  p_is_vip boolean default false,
  p_is_blocked boolean default false,
  p_internal_notes text default null
)
returns public.store_customers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.store_customers%rowtype;
  v_tags text[];
begin
  if not private.pii_actor_is_dashboard_staff(p_actor_user_id) then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'customer name required';
  end if;
  if p_default_address_enc is not null and not private.is_pii_envelope(p_default_address_enc) then
    raise exception 'invalid_encrypted_customer_data';
  end if;

  select coalesce(pg_catalog.array_agg(distinct tag order by tag), '{}'::text[])
  into v_tags
  from (
    select pg_catalog.left(pg_catalog.btrim(value), 60) as tag
    from pg_catalog.unnest(coalesce(p_tags, '{}'::text[])) value
    where pg_catalog.btrim(value) <> ''
    limit 50
  ) clean;

  update public.store_customers
  set
    name = pg_catalog.left(pg_catalog.btrim(p_name), 120),
    email = nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_email, '')), 200), ''),
    city = nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_city, '')), 120), ''),
    -- An emptied address clears both the legacy plaintext and the ciphertext.
    default_address = null,
    default_address_enc = p_default_address_enc,
    internal_notes = nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_internal_notes, '')), 2000), ''),
    tags = v_tags,
    is_vip = coalesce(p_is_vip, false),
    is_blocked = coalesce(p_is_blocked, false),
    is_profile_managed = true,
    updated_at = pg_catalog.now()
  where id = p_customer_id
  returning * into v_customer;

  if v_customer.id is null then raise exception 'customer not found'; end if;
  return v_customer;
end;
$$;
revoke all on function public.update_store_customer_profile_encrypted(uuid, uuid, text, text, text, text, text[], boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.update_store_customer_profile_encrypted(uuid, uuid, text, text, text, text, text[], boolean, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Order creation accepts gateway-encrypted customer data
-- ---------------------------------------------------------------------------

create or replace function public.create_store_order_internal(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_items jsonb;
  v_item jsonb;
  v_customer jsonb;
  v_order_id uuid;
  v_order_number bigint;
  v_product_id uuid;
  v_variant_id uuid;
  v_qty integer;
  v_title text;
  v_variant_title text;
  v_sku text;
  v_options jsonb;
  v_price numeric(12,2);
  v_currency text;
  v_order_currency text := null;
  v_stock integer;
  v_track boolean;
  v_backorder boolean;
  v_subtotal numeric(12,2) := 0;
  v_shipping_total numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_delivery_type text := 'free';
  v_payment text;
  v_name text;
  v_phone text;
  v_email text;
  v_address text;
  v_city text;
  v_notes text;
  v_reference text;
  v_idempotency_key text;
  v_payload_fingerprint text;
  v_legacy_payload_fingerprint text;
  v_location jsonb;
  v_expected_subtotal numeric(12,2);
  v_expected_delivery_fee numeric(12,2);
  v_delivery_fee_text text;
  v_existing public.store_orders%rowtype;
  v_stock_decrement integer := 0;
  v_pii jsonb;
  v_phone_enc text;
  v_phone_bidx text;
  v_address_enc text;
  v_location_enc text;
begin
  if payload is null or pg_catalog.jsonb_typeof(payload) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  v_items := payload -> 'items';
  v_customer := coalesce(payload -> 'customer', '{}'::jsonb);

  if v_items is null
    or pg_catalog.jsonb_typeof(v_items) <> 'array'
    or pg_catalog.jsonb_array_length(v_items) < 1
    or pg_catalog.jsonb_array_length(v_items) > 50 then
    raise exception 'invalid_items';
  end if;

  v_idempotency_key := pg_catalog.left(
    pg_catalog.btrim(coalesce(payload ->> 'idempotency_key', '')),
    128
  );
  if pg_catalog.length(v_idempotency_key) < 16 then
    raise exception 'idempotency_key_required';
  end if;

  -- Encrypted payloads carry keyed fingerprints (never plaintext) in
  -- `customer` and `delivery_location`, so these hashes stay deterministic
  -- across retries even though every ciphertext uses a fresh nonce.
  v_legacy_payload_fingerprint := pg_catalog.md5(
    pg_catalog.jsonb_build_object(
      'customer', payload -> 'customer',
      'items', payload -> 'items',
      'payment_method', payload -> 'payment_method',
      'notes', payload -> 'notes'
    )::text
  );

  v_payload_fingerprint := pg_catalog.md5(
    pg_catalog.jsonb_build_object(
      'customer', payload -> 'customer',
      'items', payload -> 'items',
      'payment_method', payload -> 'payment_method',
      'notes', payload -> 'notes',
      'reference', payload -> 'reference',
      'delivery_location', payload -> 'delivery_location',
      'expected_subtotal', payload -> 'expected_subtotal',
      'expected_delivery_fee', payload -> 'expected_delivery_fee'
    )::text
  );

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_idempotency_key, 0)
  );

  select *
  into v_existing
  from public.store_orders
  where idempotency_key = v_idempotency_key
  limit 1;

  if found then
    if v_existing.idempotency_fingerprint is distinct from v_payload_fingerprint then
      if v_existing.idempotency_fingerprint is distinct from v_legacy_payload_fingerprint
        or coalesce(v_existing.customer_reference, '') is distinct from
          coalesce(pg_catalog.left(pg_catalog.btrim(coalesce(payload ->> 'reference', '')), 120), '')
        or coalesce(v_existing.delivery_location, 'null'::jsonb) is distinct from
          coalesce(payload -> 'delivery_location', 'null'::jsonb)
        or v_existing.subtotal is distinct from
          coalesce((payload ->> 'expected_subtotal')::numeric(12,2), -1)
        or v_existing.shipping_total is distinct from
          coalesce((payload ->> 'expected_delivery_fee')::numeric(12,2), -1)
      then
        raise exception 'idempotency_key_conflict';
      end if;
    end if;

    return pg_catalog.jsonb_build_object(
      'order_id', v_existing.id,
      'order_number', v_existing.order_number,
      'currency', v_existing.currency,
      'subtotal', v_existing.subtotal,
      'shipping_total', v_existing.shipping_total,
      'delivery_type', v_existing.delivery_type,
      'total', v_existing.total,
      'status', v_existing.status,
      'version', v_existing.version,
      'replayed', true
    );
  end if;

  v_name := pg_catalog.left(
    pg_catalog.btrim(coalesce(v_customer ->> 'name', '')),
    120
  );
  v_phone := pg_catalog.left(
    pg_catalog.regexp_replace(
      coalesce(v_customer ->> 'phone', ''),
      '[^0-9+]',
      '',
      'g'
    ),
    32
  );
  v_email := nullif(
    pg_catalog.left(pg_catalog.btrim(coalesce(v_customer ->> 'email', '')), 200),
    ''
  );
  v_address := nullif(
    pg_catalog.left(pg_catalog.btrim(coalesce(v_customer ->> 'address', '')), 500),
    ''
  );
  v_city := nullif(
    pg_catalog.left(pg_catalog.btrim(coalesce(v_customer ->> 'city', '')), 120),
    ''
  );
  v_notes := nullif(
    pg_catalog.left(pg_catalog.btrim(coalesce(payload ->> 'notes', '')), 1000),
    ''
  );
  v_reference := nullif(
    pg_catalog.left(pg_catalog.btrim(coalesce(payload ->> 'reference', '')), 120),
    ''
  );
  v_payment := coalesce(nullif(payload ->> 'payment_method', ''), 'cash');
  v_location := payload -> 'delivery_location';

  v_pii := payload -> 'pii';
  if v_pii is not null then
    if pg_catalog.jsonb_typeof(v_pii) <> 'object' then
      raise exception 'invalid_encrypted_customer_data';
    end if;
    v_phone_enc := v_pii ->> 'phone_enc';
    v_phone_bidx := v_pii ->> 'phone_bidx';
    v_address_enc := v_pii ->> 'address_enc';
    v_location_enc := nullif(v_pii ->> 'location_enc', '');
    if not private.is_pii_envelope(v_phone_enc)
      or not private.is_phone_bidx(v_phone_bidx)
      or not private.is_pii_envelope(v_address_enc)
      or (v_location_enc is not null and not private.is_pii_envelope(v_location_enc)) then
      raise exception 'invalid_encrypted_customer_data';
    end if;
    -- Plaintext must never travel next to ciphertext.
    if v_phone <> ''
      or v_address is not null
      or (v_location is not null and v_location <> 'null'::jsonb and (
        pg_catalog.jsonb_typeof(v_location) <> 'object'
        or (select pg_catalog.array_agg(k order by k) from pg_catalog.jsonb_object_keys(v_location) k) <> array['fp']
      ))
      or (v_location_enc is null) <> (v_location is null or v_location = 'null'::jsonb) then
      raise exception 'invalid_encrypted_customer_data';
    end if;
    v_phone := null;
    v_address := null;
    v_location := null;
  elsif private.pii_encrypted_writes_required() then
    raise exception 'encrypted_customer_data_required';
  end if;

  if pg_catalog.length(v_name) < 2 then
    raise exception 'customer_name_required';
  end if;
  if v_pii is null and pg_catalog.length(v_phone) < 7 then
    raise exception 'customer_phone_required';
  end if;
  if v_city is null or pg_catalog.length(v_city) < 2 then
    raise exception 'customer_city_required';
  end if;
  if v_pii is null and (v_address is null or pg_catalog.length(v_address) < 2) then
    raise exception 'customer_address_required';
  end if;

  begin
    v_expected_subtotal := (payload ->> 'expected_subtotal')::numeric(12,2);
    v_expected_delivery_fee := (payload ->> 'expected_delivery_fee')::numeric(12,2);
  exception when others then
    raise exception 'invalid_expected_pricing';
  end;

  if v_expected_subtotal < 0 or v_expected_subtotal > 1000000000 then
    raise exception 'invalid_expected_subtotal';
  end if;
  if v_expected_delivery_fee < 0 or v_expected_delivery_fee > 10000 then
    raise exception 'invalid_expected_delivery_fee';
  end if;

  if v_payment not in ('cash', 'whish') then
    raise exception 'invalid_payment_method';
  end if;

  if v_location is not null then
    if pg_catalog.jsonb_typeof(v_location) <> 'object'
      or not (v_location ? 'latitude')
      or not (v_location ? 'longitude')
      or (v_location ->> 'latitude')::numeric not between -90 and 90
      or (v_location ->> 'longitude')::numeric not between -180 and 180 then
      raise exception 'invalid_delivery_location';
    end if;
  end if;

  for v_item in
    select value from pg_catalog.jsonb_array_elements(v_items)
  loop
    begin
      v_product_id := (v_item ->> 'product_id')::uuid;
      v_variant_id := (v_item ->> 'variant_id')::uuid;
      v_qty := (v_item ->> 'quantity')::integer;
    exception when others then
      raise exception 'invalid_item_identifier';
    end;

    if v_qty < 1 or v_qty > 99 then
      raise exception 'invalid_quantity';
    end if;
  end loop;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(v_items) as duplicate_item
    group by (duplicate_item ->> 'variant_id')::uuid
    having pg_catalog.count(*) > 1
  ) then
    raise exception 'duplicate_variant';
  end if;

  perform 1
  from public.store_product_variants as locked_variant
  where locked_variant.id in (
    select distinct (requested_item ->> 'variant_id')::uuid
    from pg_catalog.jsonb_array_elements(v_items) as requested_item
  )
  order by locked_variant.id
  for update;

  for v_item in
    select value from pg_catalog.jsonb_array_elements(v_items)
  loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_variant_id := (v_item ->> 'variant_id')::uuid;
    v_qty := (v_item ->> 'quantity')::integer;

    select
      product.title,
      variant.title,
      variant.sku,
      variant.options,
      variant.price,
      product.currency,
      variant.stock_quantity,
      variant.track_inventory,
      variant.allow_backorder
    into
      v_title,
      v_variant_title,
      v_sku,
      v_options,
      v_price,
      v_currency,
      v_stock,
      v_track,
      v_backorder
    from public.store_product_variants as variant
    join public.store_products as product on product.id = variant.product_id
    where variant.id = v_variant_id
      and variant.product_id = v_product_id
      and variant.is_active = true
      and product.status = 'active'
      and (product.published_at is null or product.published_at <= pg_catalog.now());

    if not found then
      raise exception 'product_or_variant_unavailable';
    end if;
    if v_track and not v_backorder and v_stock < v_qty then
      raise exception 'insufficient_stock';
    end if;

    if v_order_currency is null then
      v_order_currency := v_currency;
    elsif v_order_currency <> v_currency then
      raise exception 'mixed_currency_order';
    end if;

    v_subtotal := v_subtotal + (v_price * v_qty);
  end loop;

  select setting.value_text
  into v_delivery_fee_text
  from public.cms_site_settings as setting
  where setting.key = 'delivery_fee'
  limit 1;

  if v_delivery_fee_text is null
    or v_delivery_fee_text !~ '^[0-9]+([.][0-9]{1,2})?$' then
    raise exception 'invalid_delivery_fee_config';
  end if;

  v_shipping_total := v_delivery_fee_text::numeric(12,2);
  if v_shipping_total < 0 or v_shipping_total > 10000 then
    raise exception 'invalid_delivery_fee_config';
  end if;

  if v_expected_subtotal is distinct from v_subtotal
    or v_expected_delivery_fee is distinct from v_shipping_total then
    raise exception 'pricing_changed';
  end if;

  v_delivery_type := case when v_shipping_total = 0 then 'free' else 'paid' end;
  v_total := v_subtotal + v_shipping_total;

  insert into public.store_orders (
    status,
    payment_status,
    payment_method,
    customer_name,
    customer_phone,
    customer_phone_enc,
    customer_phone_bidx,
    customer_email,
    delivery_address,
    delivery_address_enc,
    city,
    notes,
    customer_reference,
    currency,
    subtotal,
    shipping_total,
    discount_total,
    total,
    source,
    idempotency_key,
    idempotency_fingerprint,
    delivery_type,
    delivery_location,
    delivery_location_enc,
    version
  ) values (
    'new',
    'unpaid',
    v_payment,
    v_name,
    v_phone,
    v_phone_enc,
    v_phone_bidx,
    v_email,
    v_address,
    v_address_enc,
    v_city,
    v_notes,
    v_reference,
    coalesce(v_order_currency, 'USD'),
    v_subtotal,
    v_shipping_total,
    0,
    v_total,
    'web',
    v_idempotency_key,
    v_payload_fingerprint,
    v_delivery_type,
    v_location,
    v_location_enc,
    1
  )
  returning id, order_number into v_order_id, v_order_number;

  for v_item in
    select value from pg_catalog.jsonb_array_elements(v_items)
  loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_variant_id := (v_item ->> 'variant_id')::uuid;
    v_qty := (v_item ->> 'quantity')::integer;

    select
      product.title,
      variant.title,
      variant.sku,
      variant.options,
      variant.price,
      variant.stock_quantity,
      variant.track_inventory,
      variant.allow_backorder
    into
      v_title,
      v_variant_title,
      v_sku,
      v_options,
      v_price,
      v_stock,
      v_track,
      v_backorder
    from public.store_product_variants as variant
    join public.store_products as product on product.id = variant.product_id
    where variant.id = v_variant_id
      and variant.product_id = v_product_id;

    insert into public.store_order_items (
      order_id,
      product_id,
      variant_id,
      title,
      variant_title,
      sku,
      unit_price,
      quantity,
      line_total,
      options
    ) values (
      v_order_id,
      v_product_id,
      v_variant_id,
      v_title,
      v_variant_title,
      v_sku,
      v_price,
      v_qty,
      v_price * v_qty,
      coalesce(v_options, '{}'::jsonb)
    );
  end loop;

  insert into public.store_order_audit_log (
    order_id,
    action,
    from_state,
    to_state,
    actor_kind,
    request_key
  ) values (
    v_order_id,
    'created',
    '{}'::jsonb,
    pg_catalog.jsonb_build_object(
      'status', 'new',
      'payment_status', 'unpaid',
      'delivery_type', v_delivery_type,
      'subtotal', v_subtotal,
      'shipping_total', v_shipping_total,
      'total', v_total,
      'version', 1
    ),
    'system',
    v_idempotency_key
  );

  return pg_catalog.jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'currency', coalesce(v_order_currency, 'USD'),
    'subtotal', v_subtotal,
    'shipping_total', v_shipping_total,
    'delivery_type', v_delivery_type,
    'total', v_total,
    'status', 'new',
    'version', 1,
    'replayed', false
  );
end;
$function$;
revoke all on function public.create_store_order_internal(jsonb) from public, anon, authenticated;
grant execute on function public.create_store_order_internal(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Completed sales keep only the encrypted phone and its blind index
-- ---------------------------------------------------------------------------

create or replace function private.update_store_order_status_impl(p_order_id uuid, p_status text, p_expected_version integer default null::integer)
returns public.store_orders
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_before public.store_orders%rowtype;
  v_after public.store_orders%rowtype;
  v_item record;
  v_existing_reservation integer;
  v_stock integer;
  v_stock_decrement integer;
  v_track boolean;
  v_backorder boolean;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  if not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;

  select *
  into v_before
  from public.store_orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'order not found';
  end if;

  if p_expected_version is not null and p_expected_version <> v_before.version then
    raise exception 'order_version_conflict';
  end if;

  if p_status not in (
    'new',
    'confirmed',
    'processing',
    'ready',
    'out_for_delivery',
    'delivered',
    'done',
    'cancelled'
  ) then
    raise exception 'invalid order status';
  end if;

  if p_status = v_before.status then
    return v_before;
  end if;

  if v_before.status in ('done', 'cancelled') then
    raise exception 'final order status cannot be changed';
  end if;

  if not (
    (v_before.status = 'new' and p_status in ('confirmed', 'cancelled'))
    or (v_before.status = 'confirmed' and p_status in ('processing', 'cancelled'))
    or (v_before.status = 'processing' and p_status in ('ready', 'out_for_delivery', 'cancelled'))
    or (v_before.status = 'ready' and p_status in ('out_for_delivery', 'cancelled'))
    or (v_before.status = 'out_for_delivery' and p_status in ('delivered', 'cancelled'))
    or (v_before.status = 'delivered' and p_status = 'done')
  ) then
    raise exception 'invalid order status transition';
  end if;

  if p_status = 'done' and v_before.payment_status = 'unpaid' then
    raise exception 'order_payment_required_before_done';
  end if;


  -- Reserve stock only when staff confirms. Orders created before this migration
  -- may already have sale movements; those reservations are preserved and not duplicated.
  if p_status = 'confirmed' and v_before.status = 'new' then
    perform 1
    from public.store_product_variants as variant
    where variant.id in (
      select order_item.variant_id
      from public.store_order_items as order_item
      where order_item.order_id = p_order_id
        and order_item.variant_id is not null
    )
    order by variant.id
    for update;

    for v_item in
      select order_item.product_id, order_item.variant_id, order_item.quantity
      from public.store_order_items as order_item
      where order_item.order_id = p_order_id
      order by order_item.variant_id
    loop
      if v_item.variant_id is null then
        raise exception 'order variant is unavailable';
      end if;

      select variant.stock_quantity, variant.track_inventory, variant.allow_backorder
      into v_stock, v_track, v_backorder
      from public.store_product_variants as variant
      where variant.id = v_item.variant_id;

      if not found then
        raise exception 'order variant is unavailable';
      end if;

      select coalesce(-sum(movement.quantity_delta), 0)::integer
      into v_existing_reservation
      from public.store_inventory_movements as movement
      where movement.reference_type = 'order'
        and movement.reference_id = p_order_id::text
        and movement.variant_id = v_item.variant_id
        and movement.movement_type = 'sale'
        and movement.quantity_delta < 0;

      if coalesce(v_existing_reservation, 0) > 0 then
        continue;
      end if;

      if coalesce(v_track, false) then
        if not coalesce(v_backorder, false) and v_stock < v_item.quantity then
          raise exception 'insufficient_stock_on_confirm';
        end if;

        v_stock_decrement := least(greatest(v_stock, 0), v_item.quantity);
        if v_stock_decrement > 0 then
          update public.store_product_variants
          set stock_quantity = stock_quantity - v_stock_decrement,
              updated_at = pg_catalog.now()
          where id = v_item.variant_id;

          insert into public.store_inventory_movements (
            product_id, variant_id, movement_type, quantity_delta,
            reference_type, reference_id, note, created_by
          ) values (
            v_item.product_id,
            v_item.variant_id,
            'sale',
            -v_stock_decrement,
            'order',
            p_order_id::text,
            'Reserved on staff confirmation for order #' || v_before.order_number::text,
            auth.uid()
          );
        end if;
      end if;
    end loop;
  end if;

  if p_status = 'cancelled' then
    for v_item in
      select
        order_item.product_id,
        order_item.variant_id,
        coalesce((
          select -pg_catalog.sum(movement.quantity_delta)
          from public.store_inventory_movements as movement
          where movement.reference_type = 'order'
            and movement.reference_id = p_order_id::text
            and movement.variant_id = order_item.variant_id
            and movement.movement_type = 'sale'
            and movement.quantity_delta < 0
        ), 0)::integer as quantity_to_release
      from public.store_order_items as order_item
      where order_item.order_id = p_order_id
      order by order_item.variant_id
    loop
      if v_item.variant_id is not null
        and v_item.quantity_to_release > 0 then
        update public.store_product_variants
        set
          stock_quantity = stock_quantity + v_item.quantity_to_release,
          updated_at = pg_catalog.now()
        where id = v_item.variant_id;

        insert into public.store_inventory_movements (
          product_id,
          variant_id,
          movement_type,
          quantity_delta,
          reference_type,
          reference_id,
          note,
          created_by
        ) values (
          v_item.product_id,
          v_item.variant_id,
          'release',
          v_item.quantity_to_release,
          'order_cancel',
          p_order_id::text,
          'Released after cancellation of order #' || v_before.order_number::text,
          auth.uid()
        );
      end if;
    end loop;
  end if;

  update public.store_orders
  set
    status = p_status,
    version = version + 1,
    completed_at = case
      when p_status = 'done' then coalesce(completed_at, pg_catalog.now())
      else completed_at
    end
  where id = p_order_id
  returning * into v_after;

  if p_status = 'done' then
    insert into public.store_sales (
      order_id,
      order_number,
      customer_name,
      customer_phone,
      customer_phone_enc,
      customer_phone_bidx,
      payment_method,
      payment_status,
      currency,
      subtotal,
      shipping_total,
      discount_total,
      total,
      completed_at
    ) values (
      v_after.id,
      v_after.order_number,
      v_after.customer_name,
      -- Copy legacy plaintext only when the order has no ciphertext yet.
      case when v_after.customer_phone_enc is null then v_after.customer_phone end,
      v_after.customer_phone_enc,
      v_after.customer_phone_bidx,
      v_after.payment_method,
      v_after.payment_status,
      v_after.currency,
      v_after.subtotal,
      v_after.shipping_total,
      v_after.discount_total,
      v_after.total,
      coalesce(v_after.completed_at, pg_catalog.now())
    )
    on conflict (order_id) do nothing;
  end if;

  insert into public.store_order_audit_log (
    order_id,
    action,
    from_state,
    to_state,
    actor_user_id,
    actor_kind
  ) values (
    p_order_id,
    'status_changed',
    pg_catalog.jsonb_build_object(
      'status', v_before.status,
      'version', v_before.version
    ),
    pg_catalog.jsonb_build_object(
      'status', v_after.status,
      'version', v_after.version
    ),
    auth.uid(),
    'staff'
  );

  return v_after;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 8. Saved addresses: draft/edit/finalize copy ciphertext between the
--    caller's own rows. SECURITY DEFINER is required because customers cannot
--    write ciphertext columns directly; every statement filters by auth.uid().
-- ---------------------------------------------------------------------------

create or replace function public.start_customer_address_edit(p_address_id uuid)
returns public.store_customer_addresses
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_source public.store_customer_addresses%rowtype;
  v_draft public.store_customer_addresses%rowtype;
begin
  if v_user_id is null then
    raise exception 'authentication required';
  end if;

  select * into v_source
  from public.store_customer_addresses
  where id = p_address_id
    and user_id = v_user_id
    and is_draft = false;

  if not found then
    raise exception 'address not found';
  end if;

  delete from public.store_customer_addresses
  where user_id = v_user_id
    and is_draft = true;

  insert into public.store_customer_addresses (
    user_id,
    nickname,
    address_type,
    formatted_address,
    area_street,
    building_name,
    building_number,
    floor,
    unit,
    door_details,
    phone,
    delivery_instructions,
    latitude,
    longitude,
    place_id,
    phone_enc,
    address_details_enc,
    location_enc,
    photo_paths,
    voice_note_path,
    editing_address_id,
    is_default,
    is_draft,
    draft_step
  ) values (
    v_user_id,
    v_source.nickname,
    v_source.address_type,
    case when v_source.address_details_enc is null then v_source.formatted_address end,
    case when v_source.address_details_enc is null then v_source.area_street end,
    case when v_source.address_details_enc is null then v_source.building_name end,
    case when v_source.address_details_enc is null then v_source.building_number end,
    case when v_source.address_details_enc is null then v_source.floor end,
    case when v_source.address_details_enc is null then v_source.unit end,
    case when v_source.address_details_enc is null then v_source.door_details end,
    case when v_source.phone_enc is null then v_source.phone end,
    case when v_source.address_details_enc is null then v_source.delivery_instructions end,
    case when v_source.location_enc is null then v_source.latitude end,
    case when v_source.location_enc is null then v_source.longitude end,
    case when v_source.address_details_enc is null then v_source.place_id end,
    v_source.phone_enc,
    v_source.address_details_enc,
    v_source.location_enc,
    v_source.photo_paths,
    v_source.voice_note_path,
    v_source.id,
    false,
    true,
    1
  )
  returning * into v_draft;

  return v_draft;
end;
$$;
revoke all on function public.start_customer_address_edit(uuid) from public, anon;
grant execute on function public.start_customer_address_edit(uuid) to authenticated, service_role;

create or replace function public.finalize_customer_address(p_address_id uuid)
returns public.store_customer_addresses
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_address public.store_customer_addresses%rowtype;
  v_has_default boolean;
  v_result public.store_customer_addresses%rowtype;
begin
  if v_user_id is null then
    raise exception 'authentication required';
  end if;

  select * into v_address
  from public.store_customer_addresses
  where id = p_address_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'address not found';
  end if;
  -- Ciphertext content is validated by the customer-pii gateway before it is
  -- written; here we require that every mandatory group is present.
  if v_address.location_enc is null and (v_address.latitude is null or v_address.longitude is null) then
    raise exception 'address location required';
  end if;
  if v_address.address_type is null then
    raise exception 'address type required';
  end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(v_address.nickname, ''))) < 1 then
    raise exception 'address nickname required';
  end if;
  if v_address.address_details_enc is null
    and pg_catalog.length(pg_catalog.btrim(coalesce(v_address.area_street, v_address.formatted_address, ''))) < 2 then
    raise exception 'address details required';
  end if;
  if v_address.phone_enc is null
    and pg_catalog.length(pg_catalog.regexp_replace(coalesce(v_address.phone, ''), '[^0-9]+', '', 'g')) < 7 then
    raise exception 'address phone required';
  end if;

  if v_address.editing_address_id is not null then
    update public.store_customer_addresses
    set
      nickname = v_address.nickname,
      address_type = v_address.address_type,
      formatted_address = v_address.formatted_address,
      area_street = v_address.area_street,
      building_name = v_address.building_name,
      building_number = v_address.building_number,
      floor = v_address.floor,
      unit = v_address.unit,
      door_details = v_address.door_details,
      phone = v_address.phone,
      delivery_instructions = v_address.delivery_instructions,
      latitude = v_address.latitude,
      longitude = v_address.longitude,
      place_id = v_address.place_id,
      phone_enc = v_address.phone_enc,
      address_details_enc = v_address.address_details_enc,
      location_enc = v_address.location_enc,
      photo_paths = v_address.photo_paths,
      voice_note_path = v_address.voice_note_path
    where id = v_address.editing_address_id
      and user_id = v_user_id
      and is_draft = false
    returning * into v_result;

    if v_result.id is null then
      raise exception 'address edit target not found';
    end if;

    delete from public.store_customer_addresses
    where id = p_address_id and user_id = v_user_id;

    return v_result;
  end if;

  select exists(
    select 1
    from public.store_customer_addresses
    where user_id = v_user_id
      and is_draft = false
      and is_default = true
      and id <> p_address_id
  ) into v_has_default;

  update public.store_customer_addresses
  set
    is_draft = false,
    draft_step = 3,
    is_default = case when v_has_default then is_default else true end
  where id = p_address_id
    and user_id = v_user_id
  returning * into v_result;

  return v_result;
end;
$$;
revoke all on function public.finalize_customer_address(uuid) from public, anon;
grant execute on function public.finalize_customer_address(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. Support inbox: no plaintext phone in results; exact phone search by
--    blind index (the dashboard obtains the token from the gateway).
-- ---------------------------------------------------------------------------

create or replace function private.support_customer_profiles_impl(p_customer_ids uuid[])
returns table(customer_id uuid, full_name text, phone text, email text, phone_verified boolean, google_account boolean, avatar_url text, order_count bigint, account_created_at timestamp with time zone)
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_customer_ids), 0) > 50 then
    raise exception 'Too many customer profiles';
  end if;
  -- The phone is returned only through the customer-pii gateway (decrypted,
  -- rate limited and audited). phone_verified compares against the auth phone
  -- recorded when the profile phone was last written.
  return query select u.id,
    left(coalesce(nullif(btrim(p.full_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),nullif(btrim(u.raw_user_meta_data->>'name'),''),''),200),
    ''::text,
    coalesce(u.email::text,''),
    coalesce(u.phone_confirmed_at is not null and coalesce(
      p.phone_matches_auth,
      case when p.phone_enc is null then
        nullif(regexp_replace(p.phone,'[^0-9]','','g'),'') = nullif(regexp_replace(u.phone,'[^0-9]','','g'),'')
      end
    ), false),
    g.provider is not null,
    case when g.picture ~ '^https://lh[0-9]+[.]googleusercontent[.]com/[A-Za-z0-9_./=-]+$' and length(g.picture) <= 1024 then g.picture else '' end,
    (select count(*) from public.store_orders o where o.customer_user_id = u.id),
    u.created_at
  from auth.users u
  left join public.store_customer_profiles p on p.user_id = u.id
  left join lateral (
    select i.provider, coalesce(i.identity_data->>'picture',i.identity_data->>'avatar_url') as picture
    from auth.identities i where i.user_id = u.id and i.provider = 'google'
    order by i.created_at desc limit 1
  ) g on true
  where u.id = any(p_customer_ids)
    and exists (select 1 from public.store_support_messages m where m.customer_id = u.id);
end;
$function$;

create or replace function private.support_inbox_v2_impl(p_offset integer, p_filter text, p_search text)
returns table(customer_id uuid, sender text, body text, created_at timestamp with time zone, pinned boolean, archived boolean, category text, closed boolean, blocked boolean, unread_count bigint, product_inquiry boolean)
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  term text := lower(btrim(coalesce(p_search,'')));
  -- Staff phone search sends up to four keyed blind-index tokens (the number
  -- in its local and international spellings) instead of the phone itself.
  v_bidx text[] := case
    when btrim(coalesce(p_search,'')) ~ '^pb1\.[A-Za-z0-9_-]{43}(,pb1\.[A-Za-z0-9_-]{43}){0,3}$'
      then string_to_array(btrim(p_search), ',')
  end;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required' using errcode = '42501'; end if;
  if p_filter is null or p_filter not in ('all','needs_reply','unread','open','closed','archived','blocked','pinned','vip') or (char_length(term)>100 and v_bidx is null) then raise exception 'Invalid inbox filter' using errcode = '22023'; end if;
  return query
  with latest as (
    select distinct on (m.customer_id) m.customer_id,m.id,m.sender,m.body_ciphertext,m.created_at,m.context_ciphertext,m.key_version
    from public.store_support_messages m order by m.customer_id,m.created_at desc,m.id desc
  ), recent_search as materialized (
    select m.customer_id,m.body_ciphertext,m.context_ciphertext,m.key_version from public.store_support_messages m
    where char_length(term)>=2 and v_bidx is null order by m.created_at desc,m.id desc limit 1000
  ), matched as materialized (
    select distinct m.customer_id from recent_search m
    where strpos(lower(extensions.pgp_sym_decrypt(m.body_ciphertext,private.store_support_key(m.key_version))),term)>0
       or (m.context_ciphertext is not null and strpos(lower(extensions.pgp_sym_decrypt(m.context_ciphertext,private.store_support_key(m.key_version))),term)>0)
  ), candidates as (
    select l.*,coalesce(p.pinned,false) as pin_flag,coalesce(p.archived,false) as archive_flag,coalesce(p.category,'') as tag,
      s.closure_id is not null as closed_flag,s.blocked_at is not null as blocked_flag,p.read_at,p.read_id
    from latest l left join private.support_inbox_preferences p on p.customer_id=l.customer_id
      left join private.support_conversation_state s on s.customer_id=l.customer_id
    where (case when p_filter='archived' then coalesce(p.archived,false) else not coalesce(p.archived,false) end)
      and (case p_filter when 'needs_reply' then l.sender='customer' and s.closure_id is null and s.blocked_at is null
        when 'unread' then exists(select 1 from public.store_support_messages m where m.customer_id=l.customer_id and m.sender='customer' and (p.read_at is null or (m.created_at,m.id)>(p.read_at,p.read_id)))
        when 'open' then s.closure_id is null and s.blocked_at is null when 'closed' then s.closure_id is not null
        when 'blocked' then s.blocked_at is not null when 'pinned' then coalesce(p.pinned,false) when 'vip' then p.category='vip' else true end)
      and (char_length(term)<2
        or (v_bidx is not null and exists(select 1 from public.store_customer_profiles cp where cp.user_id=l.customer_id and cp.phone_bidx = any(v_bidx)))
        or (v_bidx is null and (
          exists(select 1 from matched x where x.customer_id=l.customer_id)
          or strpos(lower(coalesce(p.category,'')),term)>0
          or exists(select 1 from auth.users u left join public.store_customer_profiles cp on cp.user_id=u.id where u.id=l.customer_id and strpos(lower(concat_ws(' ',cp.full_name,u.email,u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name')),term)>0)
          or exists(select 1 from public.store_orders o where o.customer_user_id=l.customer_id and strpos(lower(o.public_order_number),term)>0))))
    order by coalesce(p.pinned,false) desc,l.created_at desc,l.id desc
    limit 51 offset greatest(0,least(coalesce(p_offset,0),100000))
  )
  select c.customer_id,c.sender,extensions.pgp_sym_decrypt(c.body_ciphertext,private.store_support_key(c.key_version)),c.created_at,c.pin_flag,c.archive_flag,c.tag,c.closed_flag,c.blocked_flag,
    (select count(*) from public.store_support_messages m where m.customer_id=c.customer_id and m.sender='customer' and (c.read_at is null or (m.created_at,m.id)>(c.read_at,c.read_id))),
    c.context_ciphertext is not null
  from candidates c order by c.pin_flag desc,c.created_at desc,c.id desc;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 10. Decryption audit log (no PII is ever stored here)
-- ---------------------------------------------------------------------------

create table if not exists private.pii_access_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default pg_catalog.now(),
  actor_user_id uuid,
  actor_kind text not null check (actor_kind in ('customer', 'staff', 'admin', 'maintenance', 'system')),
  operation text not null check (operation ~ '^[a-z_.]{2,48}$'),
  table_name text check (table_name is null or table_name ~ '^[a-z_]{2,48}$'),
  row_count integer not null default 0 check (row_count between 0 and 100000),
  outcome text not null check (outcome in ('ok', 'denied', 'rate_limited', 'error', 'partial')),
  request_fingerprint text check (request_fingerprint is null or request_fingerprint ~ '^fp1\.[A-Za-z0-9_-]{43}$')
);
create index if not exists pii_access_log_created_idx on private.pii_access_log (created_at desc);
create index if not exists pii_access_log_actor_idx on private.pii_access_log (actor_user_id, created_at desc);
revoke all on private.pii_access_log from public, anon, authenticated, service_role;

create or replace function public.log_pii_access(
  p_actor_user_id uuid,
  p_actor_kind text,
  p_operation text,
  p_table_name text,
  p_row_count integer,
  p_outcome text,
  p_request_fingerprint text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.pii_access_log (
    actor_user_id, actor_kind, operation, table_name, row_count, outcome, request_fingerprint
  ) values (
    p_actor_user_id, p_actor_kind, p_operation, p_table_name,
    greatest(0, least(coalesce(p_row_count, 0), 100000)), p_outcome, p_request_fingerprint
  );
  delete from private.pii_access_log where created_at < pg_catalog.now() - interval '400 days';
end;
$$;
revoke all on function public.log_pii_access(uuid, text, text, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.log_pii_access(uuid, text, text, text, integer, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 11. Maintenance: one-time tokens, row export for encryption/verification,
--     and the guarded writer. All service-role only; tokens are issued only by
--     the database owner from SQL and are stored hashed.
-- ---------------------------------------------------------------------------

create table if not exists private.pii_maintenance_tokens (
  token_hash text primary key,
  operation text not null check (operation in ('status', 'backfill', 'verify', 'rewrap', 'restore_plaintext')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default pg_catalog.now()
);
revoke all on private.pii_maintenance_tokens from public, anon, authenticated, service_role;

create or replace function private.issue_pii_maintenance_token(p_operation text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token text := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
begin
  if p_operation not in ('status', 'backfill', 'verify', 'rewrap', 'restore_plaintext') then
    raise exception 'invalid maintenance operation';
  end if;
  delete from private.pii_maintenance_tokens where expires_at < pg_catalog.now() - interval '1 day';
  insert into private.pii_maintenance_tokens (token_hash, operation, expires_at)
  values (
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), 'hex'),
    p_operation,
    pg_catalog.now() + interval '10 minutes'
  );
  return v_token;
end;
$$;
revoke all on function private.issue_pii_maintenance_token(text) from public, anon, authenticated, service_role;

create or replace function public.consume_pii_maintenance_token(p_token text, p_operation text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex');
  update private.pii_maintenance_tokens
  set used_at = pg_catalog.now()
  where token_hash = v_hash
    and operation = p_operation
    and used_at is null
    and expires_at > pg_catalog.now();
  return found;
end;
$$;
revoke all on function public.consume_pii_maintenance_token(text, text) from public, anon, authenticated;
grant execute on function public.consume_pii_maintenance_token(text, text) to service_role;

-- Table specification shared by the row export and the writer.
create or replace function private.pii_table_spec(p_table text)
returns table(key_col text, plain_cols text[], enc_cols text[], needs_encryption text, has_ciphertext text)
language sql
immutable
set search_path = ''
as $$
  select spec.key_col, spec.plain_cols, spec.enc_cols, spec.needs_encryption, spec.has_ciphertext
  from (values
    ('store_orders', 'id',
      array['customer_phone', 'delivery_address', 'delivery_location'],
      array['customer_phone_enc', 'customer_phone_bidx', 'delivery_address_enc', 'delivery_location_enc'],
      '(t.customer_phone is not null and t.customer_phone_enc is null) or (t.delivery_address is not null and t.delivery_address_enc is null) or (t.delivery_location is not null and t.delivery_location_enc is null)',
      't.customer_phone_enc is not null or t.delivery_address_enc is not null or t.delivery_location_enc is not null'),
    ('store_customers', 'id',
      array['phone', 'default_address'],
      array['phone_enc', 'phone_bidx', 'default_address_enc'],
      '(t.phone is not null and t.phone_enc is null) or (t.default_address is not null and t.default_address_enc is null)',
      't.phone_enc is not null or t.default_address_enc is not null'),
    ('store_customer_addresses', 'id',
      array['phone', 'formatted_address', 'area_street', 'building_name', 'building_number', 'floor', 'unit', 'door_details', 'delivery_instructions', 'place_id', 'latitude', 'longitude'],
      array['phone_enc', 'address_details_enc', 'location_enc'],
      '(t.phone is not null and t.phone_enc is null) or (coalesce(t.formatted_address, t.area_street, t.building_name, t.building_number, t.floor, t.unit, t.door_details, t.delivery_instructions, t.place_id) is not null and t.address_details_enc is null) or ((t.latitude is not null or t.longitude is not null) and t.location_enc is null)',
      't.phone_enc is not null or t.address_details_enc is not null or t.location_enc is not null'),
    ('store_customer_profiles', 'user_id',
      array['phone'],
      array['phone_enc', 'phone_bidx'],
      't.phone is not null and t.phone_enc is null',
      't.phone_enc is not null'),
    ('store_sales', 'id',
      array['customer_phone'],
      array['customer_phone_enc', 'customer_phone_bidx'],
      't.customer_phone is not null and t.customer_phone_enc is null',
      't.customer_phone_enc is not null')
  ) as spec(table_name, key_col, plain_cols, enc_cols, needs_encryption, has_ciphertext)
  where spec.table_name = p_table
$$;
revoke all on function private.pii_table_spec(text) from public, anon, authenticated, service_role;

create or replace function private.pii_object_expr(p_cols text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select 'pg_catalog.jsonb_build_object(' || pg_catalog.string_agg(pg_catalog.format('%L, t.%I', c, c), ', ' order by o) || ')'
  from pg_catalog.unnest(p_cols) with ordinality as cols(c, o)
$$;
revoke all on function private.pii_object_expr(text[]) from public, anon, authenticated, service_role;

create or replace function private.pii_digest_expr(p_cols text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select 'pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(' || private.pii_object_expr(p_cols) || '::text, ''UTF8'')), ''hex'')'
$$;
revoke all on function private.pii_digest_expr(text[]) from public, anon, authenticated, service_role;

-- Exports rows for the gateway's maintenance operations. Returned plaintext
-- leaves Postgres only to the service-role Edge Function that holds the keys.
create or replace function public.pii_maintenance_rows(
  p_table text,
  p_mode text,
  p_after text default null,
  p_limit integer default 100,
  p_active_key_id text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_spec record;
  v_filter text;
  v_rows jsonb;
begin
  select * into v_spec from private.pii_table_spec(p_table);
  if v_spec.key_col is null then
    raise exception 'invalid maintenance table';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'invalid maintenance limit';
  end if;

  v_filter := case p_mode
    when 'backfill' then '(' || v_spec.needs_encryption || ')'
    when 'verify' then '(' || v_spec.has_ciphertext || ') and t.pii_verified_at is null'
    when 'verify_all' then '(' || v_spec.has_ciphertext || ')'
    when 'rewrap' then 'false' -- replaced below once the active key id is validated
    when 'restore_plaintext' then '(' || v_spec.has_ciphertext || ')'
    else null
  end;
  if v_filter is null then
    raise exception 'invalid maintenance mode';
  end if;
  if p_mode = 'rewrap' then
    if p_active_key_id is null or p_active_key_id !~ '^k[1-9][0-9]{0,3}$' then
      raise exception 'invalid active key id';
    end if;
    select '(' || pg_catalog.string_agg(pg_catalog.format('(t.%I is not null and pg_catalog.split_part(t.%I, ''.'', 2) <> %L)', c, c, p_active_key_id), ' or ') || ')'
    into v_filter
    from pg_catalog.unnest(v_spec.enc_cols) c
    where c like '%\_enc';
  end if;

  execute pg_catalog.format(
    'select coalesce(pg_catalog.jsonb_agg(r order by r.key), ''[]''::jsonb) from (
       select t.%1$I::text as key,
         %2$s as plain,
         %3$s as enc,
         %4$s as src_digest,
         %5$s as enc_digest
       from public.%6$I t
       where (%7$s) and ($1::text is null or t.%1$I::text > $1::text)
       order by t.%1$I::text
       limit $2
     ) r',
    v_spec.key_col,
    private.pii_object_expr(v_spec.plain_cols),
    private.pii_object_expr(v_spec.enc_cols),
    private.pii_digest_expr(v_spec.plain_cols),
    private.pii_digest_expr(v_spec.enc_cols),
    p_table,
    v_filter
  )
  into v_rows
  using p_after, p_limit;

  return v_rows;
end;
$$;
revoke all on function public.pii_maintenance_rows(text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.pii_maintenance_rows(text, text, text, integer, text) to service_role;

-- Applies gateway results. Every row is guarded by digests of the plaintext
-- and ciphertext the gateway read, so concurrent edits are never overwritten.
--   encrypt: fills ciphertext columns that are still null
--   verify:  stamps pii_verified_at after the gateway decrypted and compared
--   rewrap:  replaces ciphertext with the same plaintext under the active key
--   restore_plaintext: rewrites missing plaintext from verified ciphertext
create or replace function public.pii_maintenance_apply(p_table text, p_mode text, p_rows jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_spec record;
  v_row jsonb;
  v_sql text;
  v_set text;
  v_cols text[];
  v_updated integer := 0;
  v_skipped integer := 0;
  v_count integer;
  v_value text;
  v_col text;
begin
  select * into v_spec from private.pii_table_spec(p_table);
  if v_spec.key_col is null then
    raise exception 'invalid maintenance table';
  end if;
  if p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' or pg_catalog.jsonb_array_length(p_rows) > 200 then
    raise exception 'invalid maintenance rows';
  end if;
  if p_mode not in ('encrypt', 'verify', 'rewrap', 'restore_plaintext') then
    raise exception 'invalid maintenance mode';
  end if;

  perform pg_catalog.set_config('spacecall.pii_maintenance', 'on', true);

  for v_row in select value from pg_catalog.jsonb_array_elements(p_rows)
  loop
    if pg_catalog.jsonb_typeof(v_row) <> 'object'
      or coalesce(v_row ->> 'key', '') = ''
      or coalesce(v_row ->> 'src_digest', '') !~ '^[0-9a-f]{64}$'
      or coalesce(v_row ->> 'enc_digest', '') !~ '^[0-9a-f]{64}$' then
      raise exception 'invalid maintenance row';
    end if;

    if p_mode in ('encrypt', 'rewrap') then
      v_cols := array(
        select k from pg_catalog.jsonb_object_keys(coalesce(v_row -> 'values', '{}'::jsonb)) k
      );
      if pg_catalog.cardinality(v_cols) = 0 or not (v_cols <@ v_spec.enc_cols) then
        raise exception 'invalid maintenance columns';
      end if;
      foreach v_col in array v_cols loop
        v_value := v_row -> 'values' ->> v_col;
        if v_value is null then
          raise exception 'invalid maintenance value';
        end if;
        if v_col like '%\_bidx' then
          if not private.is_phone_bidx(v_value) then raise exception 'invalid maintenance value'; end if;
        elsif not private.is_pii_envelope(v_value) then
          raise exception 'invalid maintenance value';
        end if;
      end loop;
      select pg_catalog.string_agg(
        case when p_mode = 'encrypt'
          then pg_catalog.format('%I = coalesce(t.%I, ($1 -> ''values'' ->> %L))', c, c, c)
          else pg_catalog.format('%I = ($1 -> ''values'' ->> %L)', c, c)
        end, ', ')
      into v_set
      from pg_catalog.unnest(v_cols) c;
      v_set := v_set || ', pii_encrypted_at = coalesce(t.pii_encrypted_at, pg_catalog.now()), pii_verified_at = null';
    elsif p_mode = 'verify' then
      v_set := 'pii_verified_at = pg_catalog.now()';
    else
      v_cols := array(
        select k from pg_catalog.jsonb_object_keys(coalesce(v_row -> 'values', '{}'::jsonb)) k
      );
      if pg_catalog.cardinality(v_cols) = 0 or not (v_cols <@ v_spec.plain_cols) then
        raise exception 'invalid maintenance columns';
      end if;
      select pg_catalog.string_agg(
        pg_catalog.format('%I = coalesce(t.%I, (pg_catalog.jsonb_populate_record(null::public.%I, $1 -> ''values'')).%I)', c, c, p_table, c),
        ', ')
      into v_set
      from pg_catalog.unnest(v_cols) c;
    end if;

    if p_table = 'store_customer_profiles' and p_mode = 'encrypt' then
      v_set := v_set || ', phone_matches_auth = coalesce(t.phone_matches_auth, (
        select nullif(private.normalize_customer_phone(t.phone), '''') = nullif(private.normalize_customer_phone(u.phone), '''')
        from auth.users u where u.id = t.user_id))';
    end if;

    v_sql := pg_catalog.format(
      'update public.%1$I t set %2$s where t.%3$I::text = ($1 ->> ''key'') and %4$s = ($1 ->> ''src_digest'') and %5$s = ($1 ->> ''enc_digest'')',
      p_table,
      v_set,
      v_spec.key_col,
      private.pii_digest_expr(v_spec.plain_cols),
      private.pii_digest_expr(v_spec.enc_cols)
    );
    execute v_sql using v_row;
    get diagnostics v_count = row_count;
    if v_count = 1 then
      v_updated := v_updated + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  return pg_catalog.jsonb_build_object('updated', v_updated, 'skipped', v_skipped);
end;
$$;
revoke all on function public.pii_maintenance_apply(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.pii_maintenance_apply(text, text, jsonb) to service_role;

-- Aggregate rollout status (counts only).
create or replace function public.pii_encryption_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_table text;
  v_spec record;
  v_result jsonb := '{}'::jsonb;
  v_entry jsonb;
begin
  foreach v_table in array array['store_orders', 'store_customers', 'store_customer_addresses', 'store_customer_profiles', 'store_sales']
  loop
    select * into v_spec from private.pii_table_spec(v_table);
    execute pg_catalog.format(
      'select pg_catalog.jsonb_build_object(
         ''total'', pg_catalog.count(*),
         ''needs_encryption'', pg_catalog.count(*) filter (where %1$s),
         ''encrypted'', pg_catalog.count(*) filter (where %2$s),
         ''verified'', pg_catalog.count(*) filter (where (%2$s) and t.pii_verified_at is not null),
         ''unverified'', pg_catalog.count(*) filter (where (%2$s) and t.pii_verified_at is null),
         ''plaintext_rows'', pg_catalog.count(*) filter (where pg_catalog.jsonb_strip_nulls(%3$s) <> ''{}''::jsonb),
         ''ciphertext_only_rows'', pg_catalog.count(*) filter (where (%2$s) and pg_catalog.jsonb_strip_nulls(%3$s) = ''{}''::jsonb)
       ) from public.%4$I t',
      v_spec.needs_encryption, v_spec.has_ciphertext, private.pii_object_expr(v_spec.plain_cols), v_table
    ) into v_entry;
    v_result := v_result || pg_catalog.jsonb_build_object(v_table, v_entry);
  end loop;
  return v_result || pg_catalog.jsonb_build_object(
    'require_encrypted_writes', private.pii_encrypted_writes_required()
  );
end;
$$;
revoke all on function public.pii_encryption_status() from public, anon, authenticated;
grant execute on function public.pii_encryption_status() to service_role;
