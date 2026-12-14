-- Staging replica of the production schema objects behind orders, sales and
-- customers (project rtwyankpxtffqqrasyzw), captured 2026-12-12 with
-- pg_get_functiondef / information_schema. Schema only: no customer data.
-- Used by e2e/billing-pos.test.mjs to run the billing migration on PGlite.

do $$ begin
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create role authenticator nologin; create role supabase_admin nologin; create role supabase_auth_admin nologin;
  create role supabase_storage_admin nologin; create role dashboard_user nologin;
exception when duplicate_object then null; end $$;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(), email text, phone text, phone_confirmed_at timestamptz,
  email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}'::jsonb, raw_app_meta_data jsonb default '{}'::jsonb,
  is_anonymous boolean default false, created_at timestamptz default now(), updated_at timestamptz default now(), last_sign_in_at timestamptz
);
create table auth.sessions (id uuid primary key, user_id uuid, aal text, not_after timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid, provider text, identity_data jsonb, email text, created_at timestamptz default now(), updated_at timestamptz default now(), last_sign_in_at timestamptz, provider_id text);
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, factor_type text, status text, friendly_name text, created_at timestamptz default now(), updated_at timestamptz default now());
create table auth.mfa_amr_claims (id uuid primary key default gen_random_uuid(), session_id uuid, authentication_method text, created_at timestamptz default now(), updated_at timestamptz default now());
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[], owner uuid, created_at timestamptz default now(), updated_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text, metadata jsonb, path_tokens text[], created_at timestamptz default now(), updated_at timestamptz default now(), last_accessed_at timestamptz);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
create function storage.filename(name text) returns text language sql immutable as $$ select (string_to_array(name, '/'))[array_length(string_to_array(name,'/'),1)] $$;
create function storage.extension(name text) returns text language sql immutable as $$ select reverse(split_part(reverse(name), '.', 1)) $$;
grant usage on schema storage to anon, authenticated, service_role;
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, description text, secret text, key_id uuid, created_at timestamptz default now(), updated_at timestamptz default now());
create view vault.decrypted_secrets as select *, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null) returns uuid language sql as $$ insert into vault.secrets(name, description, secret) values (new_name, new_description, new_secret) returning id $$;
create schema realtime;
create publication supabase_realtime;
create schema net;
create schema cron;
create schema graphql_public;


create schema if not exists private;
grant usage on schema private to authenticated, service_role;
create table public.user_roles (user_id uuid not null, role text not null, primary key (user_id, role));
create function private.has_dashboard_aal2() returns boolean language sql stable as $$ select coalesce(auth.jwt()->>'aal', '') = 'aal2' $$;
create function private.has_dashboard_passkey_stepup() returns boolean language sql stable as $$ select false $$;
CREATE OR REPLACE FUNCTION private.is_dashboard_staff()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select ((select private.has_dashboard_aal2()) or (select private.has_dashboard_passkey_stepup()))
    and exists (select 1 from public.user_roles where user_id = (select auth.uid()) and role in ('admin', 'editor'));
$function$;
CREATE OR REPLACE FUNCTION private.is_dashboard_admin()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select ((select private.has_dashboard_aal2()) or (select private.has_dashboard_passkey_stepup()))
    and exists (select 1 from public.user_roles where user_id = (select auth.uid()) and role = 'admin');
$function$;
CREATE OR REPLACE FUNCTION public.dashboard_staff_access_ready()
 RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $function$ select private.is_dashboard_staff() $function$;

create sequence public.store_orders_order_number_seq start 1001;
create sequence public.store_orders_public_number_seq start 1;
create function public.generate_store_order_public_number() returns text language sql volatile
as $$ select lpad((10000 + nextval('public.store_orders_public_number_seq'))::text, 5, '0') || '-' || lpad((floor(random() * 90000) + 10000)::int::text, 5, '0') $$;

create table public.cms_site_settings (
  key text not null,
  value_text text,
  value_json jsonb,
  value_type text not null default 'text'::text,
  label text,
  group_name text not null default 'general'::text,
  is_public boolean not null default true,
  updated_at timestamp with time zone not null default now()
);
create table public.store_customer_addresses (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  nickname text,
  address_type text,
  formatted_address text,
  area_street text,
  building_name text,
  building_number text,
  floor text,
  unit text,
  door_details text,
  phone text,
  delivery_instructions text,
  latitude double precision,
  longitude double precision,
  place_id text,
  photo_paths text[] not null default '{}'::text[],
  voice_note_path text,
  editing_address_id uuid,
  is_default boolean not null default false,
  is_draft boolean not null default true,
  draft_step integer not null default 1,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);
create table public.store_customer_profiles (
  user_id uuid not null,
  full_name text,
  phone text,
  email text,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);
create table public.store_customers (
  id uuid not null default gen_random_uuid(),
  phone text not null,
  phone_normalized text not null,
  name text not null,
  email text,
  city text,
  default_address text,
  internal_notes text,
  tags text[] not null default '{}'::text[],
  is_vip boolean not null default false,
  is_blocked boolean not null default false,
  total_orders integer not null default 0,
  total_spent numeric(12,2) not null default 0,
  last_order_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  is_profile_managed boolean not null default false
);
create table public.store_order_audit_log (
  id uuid not null default gen_random_uuid(),
  order_id uuid not null,
  action text not null,
  from_state jsonb not null default '{}'::jsonb,
  to_state jsonb not null default '{}'::jsonb,
  actor_user_id uuid,
  actor_kind text not null default 'system'::text,
  request_key text,
  created_at timestamp with time zone not null default now()
);
create table public.store_order_items (
  id uuid not null default gen_random_uuid(),
  order_id uuid not null,
  product_id uuid,
  variant_id uuid,
  title text not null,
  variant_title text,
  sku text,
  unit_price numeric(12,2) not null,
  quantity integer not null,
  line_total numeric(12,2) not null,
  options jsonb not null default '{}'::jsonb,
  created_at timestamp with time zone not null default now(),
  warranty_snapshot jsonb,
  warranty_sale_date date,
  warranty_activation_date date,
  warranty_activated_by uuid,
  warranty_activated_at timestamp with time zone,
  warranty_expires_on date
);
create table public.store_orders (
  id uuid not null default gen_random_uuid(),
  order_number bigint not null default nextval('public.store_orders_order_number_seq'),
  status text not null default 'pending'::text,
  payment_status text not null default 'unpaid'::text,
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  delivery_address text,
  city text,
  notes text,
  currency text not null default 'USD'::text,
  subtotal numeric(12,2) not null default 0,
  shipping_total numeric(12,2) not null default 0,
  discount_total numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  source text not null default 'web'::text,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  payment_method text not null default 'cash'::text,
  customer_reference text,
  idempotency_key text,
  idempotency_fingerprint text,
  version integer not null default 1,
  delivery_type text not null default 'pending'::text,
  delivery_location jsonb,
  completed_at timestamp with time zone,
  customer_user_id uuid,
  public_order_number text not null default generate_store_order_public_number()
);
create table public.store_product_variants (
  id uuid not null default gen_random_uuid(),
  product_id uuid not null,
  title text not null default 'Default'::text,
  sku text,
  barcode text,
  price numeric(12,2) not null default 0,
  compare_at_price numeric(12,2),
  stock_quantity integer not null default 0,
  track_inventory boolean not null default true,
  allow_backorder boolean not null default false,
  options jsonb not null default '{}'::jsonb,
  image_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  average_cost numeric(12,2) not null default 0,
  catalog_details jsonb
);
create table public.store_products (
  id uuid not null default gen_random_uuid(),
  title text not null,
  title_ar text,
  handle text not null,
  description text not null default ''::text,
  description_ar text,
  description_html text,
  brand_id uuid,
  category_id uuid,
  product_type text,
  status text not null default 'draft'::text,
  currency text not null default 'USD'::text,
  base_price numeric(12,2) not null default 0,
  compare_at_price numeric(12,2),
  sku text,
  barcode text,
  stock_quantity integer not null default 0,
  track_inventory boolean not null default true,
  allow_backorder boolean not null default false,
  featured boolean not null default false,
  best_seller boolean not null default false,
  tags text[] not null default '{}'::text[],
  specifications jsonb not null default '{"values": {}, "keySpecs": []}'::jsonb,
  seo_title text,
  seo_description text,
  sort_order integer not null default 0,
  published_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  average_cost numeric(12,2) not null default 0,
  catalog_details jsonb,
  serial_tracking boolean not null default false
);
create table public.store_sales (
  id uuid not null default gen_random_uuid(),
  order_id uuid not null,
  order_number bigint not null,
  customer_name text not null,
  customer_phone text not null,
  payment_method text not null,
  payment_status text not null,
  currency text not null,
  subtotal numeric(12,2) not null,
  shipping_total numeric(12,2) not null,
  discount_total numeric(12,2) not null,
  total numeric(12,2) not null,
  completed_at timestamp with time zone not null,
  created_at timestamp with time zone not null default now()
);
create table public.store_support_messages (
  id uuid not null default gen_random_uuid(),
  customer_id uuid not null,
  sender text not null,
  body_ciphertext bytea not null,
  key_version integer not null,
  created_at timestamp with time zone not null default now(),
  context_ciphertext bytea,
  reply_to_message_id uuid,
  author_id uuid,
  client_request_id uuid
);

create table public.store_inventory_movements (
  id uuid primary key default gen_random_uuid(), product_id uuid, variant_id uuid, movement_type text not null,
  quantity_delta integer not null, reference_type text, reference_id text, note text, created_by uuid,
  created_at timestamptz not null default now()
);
create table private.support_inbox_preferences (customer_id uuid primary key, pinned boolean, archived boolean, category text, read_at timestamptz, read_id uuid);
create table private.support_conversation_state (customer_id uuid primary key, closure_id uuid, blocked_at timestamptz);
create function private.store_support_key(p_version integer) returns text language sql stable as $$ select 'fixture-support-key-' || p_version $$;
create function private.support_thread_key(p_version integer) returns text language plpgsql stable set search_path to 'pg_catalog', 'pg_temp' as $$
begin
  if to_regprocedure('private.store_support_key(integer)') is not null then
    return private.store_support_key(p_version);
  end if;
  if p_version = 1 then return private.store_support_key(); end if;
  raise exception 'Support encryption key unavailable';
end;
$$;

alter table public.cms_site_settings add primary key (key);
alter table public.store_products add primary key (id);
alter table public.store_product_variants add primary key (id);
alter table public.store_orders add primary key (id);
alter table public.store_orders add constraint store_orders_order_number_key unique (order_number);
alter table public.store_orders add constraint store_orders_status_check check (status = any (array['new','confirmed','processing','ready','out_for_delivery','delivered','done','cancelled']));
alter table public.store_orders add constraint store_orders_payment_method_check check (payment_method = any (array['cash','whish']));
alter table public.store_orders add constraint store_orders_customer_user_id_fkey foreign key (customer_user_id) references auth.users(id) on delete set null;
create unique index store_orders_idempotency_key_uidx on public.store_orders (idempotency_key) where idempotency_key is not null;
alter table public.store_order_items add primary key (id);
alter table public.store_order_audit_log add primary key (id);
alter table public.store_customers add primary key (id);
alter table public.store_customers add constraint store_customers_phone_normalized_key unique (phone_normalized);
alter table public.store_sales add primary key (id);
alter table public.store_sales add constraint store_sales_order_id_key unique (order_id);
alter table public.store_sales add constraint store_sales_order_id_fkey foreign key (order_id) references public.store_orders(id) on delete restrict;
alter table public.store_customer_profiles add primary key (user_id);
alter table public.store_customer_profiles add constraint store_customer_profiles_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.store_customer_profiles add constraint store_customer_profiles_phone_length_check check ((phone is null) or (char_length(phone) <= 32));
alter table public.store_customer_addresses add primary key (id);
alter table public.store_customer_addresses add constraint store_customer_addresses_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.store_customer_addresses add constraint store_customer_addresses_editing_address_id_fkey foreign key (editing_address_id) references public.store_customer_addresses(id) on delete set null;
alter table public.store_customer_addresses add constraint store_customer_addresses_phone_length_check check ((phone is null) or (char_length(phone) <= 32));
alter table public.store_customer_addresses add constraint store_customer_addresses_draft_step_check check ((draft_step >= 1) and (draft_step <= 3));
create unique index store_customer_addresses_one_default_uidx on public.store_customer_addresses (user_id) where ((is_default = true) and (is_draft = false));
create unique index store_customer_addresses_one_draft_uidx on public.store_customer_addresses (user_id) where (is_draft = true);
alter table public.store_support_messages add primary key (id);

-- Live function definitions (pre-migration), verbatim.
-- create_store_order_internal(jsonb)
CREATE OR REPLACE FUNCTION public.create_store_order_internal(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  -- Serialize requests that reuse the same checkout key before checking whether
  -- an order already exists. This prevents duplicate stock deduction.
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
      -- Orders created before this migration used the narrower legacy
      -- fingerprint. Permit replay only when every newly-covered persisted
      -- field still matches the existing order.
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

  if pg_catalog.length(v_name) < 2 then
    raise exception 'customer_name_required';
  end if;
  if pg_catalog.length(v_phone) < 7 then
    raise exception 'customer_phone_required';
  end if;
  if v_city is null or pg_catalog.length(v_city) < 2 then
    raise exception 'customer_city_required';
  end if;
  if v_address is null or pg_catalog.length(v_address) < 2 then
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

  -- Validate all identifiers and quantities before acquiring product locks.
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

  -- Lock requested variants in deterministic UUID order. Competing checkouts
  -- for the same stock therefore serialize instead of overselling or deadlocking.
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

  -- Price-consent barrier: the browser sends only the amounts the shopper saw.
  -- The database remains authoritative and recalculates both values itself.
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
    customer_email,
    delivery_address,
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
    version
  ) values (
    'new',
    'unpaid',
    v_payment,
    v_name,
    v_phone,
    v_email,
    v_address,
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

    -- Guest-created orders are soft reservations. Inventory is reserved
    -- atomically only after dashboard staff confirms the order.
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
$function$
;

-- create_store_order_for_customer_internal(jsonb,uuid)
CREATE OR REPLACE FUNCTION public.create_store_order_for_customer_internal(payload jsonb, p_customer_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
  v_order_id uuid;
  v_existing_customer_user_id uuid;
begin
  if p_customer_user_id is null then
    raise exception 'authentication_required';
  end if;

  -- Reuse the established pricing, inventory, idempotency and audit workflow.
  -- Because this call and the account link happen inside the same PostgreSQL
  -- function invocation, any failure below rolls back the order creation too.
  v_result := public.create_store_order_internal(payload);

  begin
    v_order_id := (v_result ->> 'order_id')::uuid;
  exception when others then
    raise exception 'invalid_order_response';
  end;

  select customer_user_id
  into v_existing_customer_user_id
  from public.store_orders
  where id = v_order_id
  for update;

  if not found then
    raise exception 'order_not_found_after_create';
  end if;

  if v_existing_customer_user_id is not null
    and v_existing_customer_user_id <> p_customer_user_id then
    raise exception 'order_account_conflict';
  end if;

  update public.store_orders
  set customer_user_id = p_customer_user_id
  where id = v_order_id
    and (
      customer_user_id is null
      or customer_user_id = p_customer_user_id
    );

  if not found then
    raise exception 'order_account_link_failed';
  end if;

  return v_result;
end;
$function$
;

-- get_store_customer_orders_page(uuid,integer,integer)
CREATE OR REPLACE FUNCTION public.get_store_customer_orders_page(p_customer_id uuid, p_limit integer, p_offset integer)
 RETURNS SETOF store_orders
 LANGUAGE sql
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select o.*
  from public.store_orders o
  join public.store_customers c
    on c.id = p_customer_id
   and regexp_replace(coalesce(o.customer_phone, ''), '[^0-9]+', '', 'g') = c.phone_normalized
  where private.is_dashboard_staff()
  order by o.created_at desc, o.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(0, coalesce(p_offset, 0))
$function$
;

-- private.normalize_customer_phone(text)
CREATE OR REPLACE FUNCTION private.normalize_customer_phone(value text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  select regexp_replace(coalesce(value, ''), '[^0-9]+', '', 'g')
$function$
;

-- private.rebuild_customer_from_phone(text)
CREATE OR REPLACE FUNCTION private.rebuild_customer_from_phone(input_phone text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  normalized text := private.normalize_customer_phone(input_phone);
  latest_order public.store_orders%rowtype;
  order_count integer := 0;
  spent numeric(12,2) := 0;
  last_valid_order_at timestamptz;
begin
  if normalized = '' then
    return;
  end if;

  -- Prefer the latest non-cancelled order for contact/profile fields, but keep
  -- cancelled-only customers discoverable instead of silently losing history.
  select *
    into latest_order
  from public.store_orders
  where private.normalize_customer_phone(customer_phone) = normalized
  order by (status <> 'cancelled') desc, created_at desc
  limit 1;

  if latest_order.id is null then
    delete from public.store_customers
    where phone_normalized = normalized
      and is_profile_managed = false
      and coalesce(internal_notes, '') = ''
      and cardinality(tags) = 0
      and is_vip = false
      and is_blocked = false;
    return;
  end if;

  select
    count(*) filter (where status <> 'cancelled')::integer,
    coalesce(
      sum(
        case
          when status = 'done' and payment_status <> 'refunded' then total
          else 0
        end
      ),
      0
    ),
    max(created_at) filter (where status <> 'cancelled')
  into order_count, spent, last_valid_order_at
  from public.store_orders
  where private.normalize_customer_phone(customer_phone) = normalized;

  insert into public.store_customers (
    phone,
    phone_normalized,
    name,
    email,
    city,
    default_address,
    total_orders,
    total_spent,
    last_order_at
  ) values (
    latest_order.customer_phone,
    normalized,
    latest_order.customer_name,
    latest_order.customer_email,
    latest_order.city,
    latest_order.delivery_address,
    order_count,
    spent,
    last_valid_order_at
  )
  on conflict (phone_normalized) do update set
    phone = case
      when public.store_customers.is_profile_managed then public.store_customers.phone
      else excluded.phone
    end,
    name = case
      when public.store_customers.is_profile_managed then public.store_customers.name
      else excluded.name
    end,
    email = case
      when public.store_customers.is_profile_managed then public.store_customers.email
      else coalesce(excluded.email, public.store_customers.email)
    end,
    city = case
      when public.store_customers.is_profile_managed then public.store_customers.city
      else coalesce(excluded.city, public.store_customers.city)
    end,
    default_address = case
      when public.store_customers.is_profile_managed then public.store_customers.default_address
      else coalesce(excluded.default_address, public.store_customers.default_address)
    end,
    total_orders = excluded.total_orders,
    total_spent = excluded.total_spent,
    last_order_at = excluded.last_order_at,
    updated_at = now();
end;
$function$
;

-- private.sync_customer_from_order()
CREATE OR REPLACE FUNCTION private.sync_customer_from_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
begin
  if tg_op = 'DELETE' then
    perform private.rebuild_customer_from_phone(old.customer_phone);
    return old;
  end if;

  perform private.rebuild_customer_from_phone(new.customer_phone);

  if tg_op = 'UPDATE' and private.normalize_customer_phone(old.customer_phone) <> private.normalize_customer_phone(new.customer_phone) then
    perform private.rebuild_customer_from_phone(old.customer_phone);
  end if;

  return new;
end;
$function$
;

-- create_store_customer(text,text,text,text,text,text[],boolean,boolean,text)
CREATE OR REPLACE FUNCTION public.create_store_customer(p_name text, p_phone text, p_email text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_default_address text DEFAULT NULL::text, p_tags text[] DEFAULT '{}'::text[], p_is_vip boolean DEFAULT false, p_is_blocked boolean DEFAULT false, p_internal_notes text DEFAULT NULL::text)
 RETURNS store_customers
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_customer public.store_customers%rowtype;
  v_phone_normalized text;
  v_tags text[];
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  if length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'customer name required';
  end if;

  v_phone_normalized := regexp_replace(coalesce(p_phone, ''), '[^0-9]+', '', 'g');
  if length(v_phone_normalized) < 6 then
    raise exception 'valid customer phone required';
  end if;

  select coalesce(array_agg(distinct tag order by tag), '{}'::text[])
  into v_tags
  from (
    select left(btrim(value), 60) as tag
    from unnest(coalesce(p_tags, '{}'::text[])) value
    where btrim(value) <> ''
    limit 50
  ) clean;

  insert into public.store_customers (
    phone, phone_normalized, name, email, city, default_address,
    internal_notes, tags, is_vip, is_blocked,
    total_orders, total_spent, last_order_at, is_profile_managed
  ) values (
    left(btrim(p_phone), 32),
    v_phone_normalized,
    left(btrim(p_name), 120),
    nullif(left(btrim(coalesce(p_email, '')), 200), ''),
    nullif(left(btrim(coalesce(p_city, '')), 120), ''),
    nullif(left(btrim(coalesce(p_default_address, '')), 500), ''),
    nullif(left(btrim(coalesce(p_internal_notes, '')), 2000), ''),
    v_tags,
    coalesce(p_is_vip, false),
    coalesce(p_is_blocked, false),
    0, 0, null, true
  )
  returning * into v_customer;

  return v_customer;
exception
  when unique_violation then
    raise exception 'customer phone already exists';
end;
$function$
;

-- update_store_customer_profile(uuid,text,text,text,text,text[],boolean,boolean,text)
CREATE OR REPLACE FUNCTION public.update_store_customer_profile(p_customer_id uuid, p_name text, p_email text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_default_address text DEFAULT NULL::text, p_tags text[] DEFAULT '{}'::text[], p_is_vip boolean DEFAULT false, p_is_blocked boolean DEFAULT false, p_internal_notes text DEFAULT NULL::text)
 RETURNS store_customers
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_customer public.store_customers%rowtype;
  v_tags text[];
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  if length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'customer name required';
  end if;

  select coalesce(array_agg(distinct tag order by tag), '{}'::text[])
  into v_tags
  from (
    select left(btrim(value), 60) as tag
    from unnest(coalesce(p_tags, '{}'::text[])) value
    where btrim(value) <> ''
    limit 50
  ) clean;

  update public.store_customers
  set
    name = left(btrim(p_name), 120),
    email = nullif(left(btrim(coalesce(p_email, '')), 200), ''),
    city = nullif(left(btrim(coalesce(p_city, '')), 120), ''),
    default_address = nullif(left(btrim(coalesce(p_default_address, '')), 500), ''),
    internal_notes = nullif(left(btrim(coalesce(p_internal_notes, '')), 2000), ''),
    tags = v_tags,
    is_vip = coalesce(p_is_vip, false),
    is_blocked = coalesce(p_is_blocked, false),
    is_profile_managed = true,
    updated_at = now()
  where id = p_customer_id
  returning * into v_customer;

  if v_customer.id is null then raise exception 'customer not found'; end if;
  return v_customer;
end;
$function$
;

-- get_store_customer_orders(uuid,integer)
CREATE OR REPLACE FUNCTION public.get_store_customer_orders(p_customer_id uuid, p_limit integer DEFAULT 20)
 RETURNS SETOF store_orders
 LANGUAGE sql
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select o.*
  from public.store_orders o
  join public.store_customers c
    on c.id = p_customer_id
   and regexp_replace(coalesce(o.customer_phone, ''), '[^0-9]+', '', 'g') = c.phone_normalized
  where private.is_dashboard_staff()
  order by o.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 100))
$function$
;

-- set_customer_default_address(uuid)
CREATE OR REPLACE FUNCTION public.set_customer_default_address(p_address_id uuid)
 RETURNS store_customer_addresses
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_address public.store_customer_addresses%rowtype;
begin
  if v_user_id is null then
    raise exception 'authentication required';
  end if;

  select * into v_address
  from public.store_customer_addresses
  where id = p_address_id
    and user_id = v_user_id
    and is_draft = false
  for update;

  if not found then
    raise exception 'address not found';
  end if;

  update public.store_customer_addresses
  set is_default = false
  where user_id = v_user_id
    and id <> p_address_id
    and is_default = true;

  update public.store_customer_addresses
  set is_default = true
  where id = p_address_id
  returning * into v_address;

  return v_address;
end;
$function$
;

-- private.support_customer_profiles_impl(uuid[])
CREATE OR REPLACE FUNCTION private.support_customer_profiles_impl(p_customer_ids uuid[])
 RETURNS TABLE(customer_id uuid, full_name text, phone text, email text, phone_verified boolean, google_account boolean, avatar_url text, order_count bigint, account_created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_customer_ids), 0) > 50 then
    raise exception 'Too many customer profiles';
  end if;
  return query select u.id,
    left(coalesce(nullif(btrim(p.full_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),nullif(btrim(u.raw_user_meta_data->>'name'),''),''),200),
    left(coalesce(p.phone,''),64),
    coalesce(u.email::text,''),
    coalesce(u.phone_confirmed_at is not null and nullif(regexp_replace(p.phone,'[^0-9]','','g'),'') = nullif(regexp_replace(u.phone,'[^0-9]','','g'),''),false),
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
$function$
;

-- start_customer_address_edit(uuid)
CREATE OR REPLACE FUNCTION public.start_customer_address_edit(p_address_id uuid)
 RETURNS store_customer_addresses
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    v_source.formatted_address,
    v_source.area_street,
    v_source.building_name,
    v_source.building_number,
    v_source.floor,
    v_source.unit,
    v_source.door_details,
    v_source.phone,
    v_source.delivery_instructions,
    v_source.latitude,
    v_source.longitude,
    v_source.place_id,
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
$function$
;

-- finalize_customer_address(uuid)
CREATE OR REPLACE FUNCTION public.finalize_customer_address(p_address_id uuid)
 RETURNS store_customer_addresses
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  if v_address.latitude is null or v_address.longitude is null then
    raise exception 'address location required';
  end if;
  if v_address.address_type is null then
    raise exception 'address type required';
  end if;
  if length(btrim(coalesce(v_address.nickname, ''))) < 1 then
    raise exception 'address nickname required';
  end if;
  if length(btrim(coalesce(v_address.area_street, v_address.formatted_address, ''))) < 2 then
    raise exception 'address details required';
  end if;
  if length(regexp_replace(coalesce(v_address.phone, ''), '[^0-9]+', '', 'g')) < 7 then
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
  returning * into v_result;

  return v_result;
end;
$function$
;

-- private.support_inbox_v2_impl(integer,text,text)
CREATE OR REPLACE FUNCTION private.support_inbox_v2_impl(p_offset integer, p_filter text, p_search text)
 RETURNS TABLE(customer_id uuid, sender text, body text, created_at timestamp with time zone, pinned boolean, archived boolean, category text, closed boolean, blocked boolean, unread_count bigint, product_inquiry boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare term text := lower(btrim(coalesce(p_search,'')));
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required' using errcode = '42501'; end if;
  if p_filter is null or p_filter not in ('all','needs_reply','unread','open','closed','archived','blocked','pinned','vip') or char_length(term)>100 then raise exception 'Invalid inbox filter' using errcode = '22023'; end if;
  return query
  with latest as (
    select distinct on (m.customer_id) m.customer_id,m.id,m.sender,m.body_ciphertext,m.created_at,m.context_ciphertext,m.key_version
    from public.store_support_messages m order by m.customer_id,m.created_at desc,m.id desc
  ), recent_search as materialized (
    select m.customer_id,m.body_ciphertext,m.context_ciphertext,m.key_version from public.store_support_messages m
    where char_length(term)>=2 order by m.created_at desc,m.id desc limit 1000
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
      and (char_length(term)<2 or exists(select 1 from matched x where x.customer_id=l.customer_id)
        or strpos(lower(coalesce(p.category,'')),term)>0
        or exists(select 1 from auth.users u left join public.store_customer_profiles cp on cp.user_id=u.id where u.id=l.customer_id and strpos(lower(concat_ws(' ',cp.full_name,cp.phone,u.email,u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name')),term)>0)
        or exists(select 1 from public.store_orders o where o.customer_user_id=l.customer_id and strpos(lower(o.public_order_number),term)>0))
    order by coalesce(p.pinned,false) desc,l.created_at desc,l.id desc
    limit 51 offset greatest(0,least(coalesce(p_offset,0),100000))
  )
  select c.customer_id,c.sender,extensions.pgp_sym_decrypt(c.body_ciphertext,private.store_support_key(c.key_version)),c.created_at,c.pin_flag,c.archive_flag,c.tag,c.closed_flag,c.blocked_flag,
    (select count(*) from public.store_support_messages m where m.customer_id=c.customer_id and m.sender='customer' and (c.read_at is null or (m.created_at,m.id)>(c.read_at,c.read_id))),
    c.context_ciphertext is not null
  from candidates c order by c.pin_flag desc,c.created_at desc,c.id desc;
end;
$function$
;

-- trigger store_orders_touch_updated_at
CREATE OR REPLACE FUNCTION private.store_touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$
;


-- trigger touch_store_customer_profiles
CREATE OR REPLACE FUNCTION private.touch_customer_storefront_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  new.updated_at := now();
  return new;
end;
$function$
;


CREATE OR REPLACE FUNCTION private.update_store_order_status_impl(p_order_id uuid, p_status text, p_expected_version integer DEFAULT NULL::integer)
 RETURNS store_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      v_after.customer_phone,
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
$function$
;


create function private.apply_order_serial_and_warranty_lifecycle() returns trigger language plpgsql as $$ begin return new; end $$;
CREATE OR REPLACE FUNCTION public.update_store_order_status(p_order_id uuid, p_status text, p_expected_version integer DEFAULT NULL)
 RETURNS store_orders LANGUAGE sql SET search_path TO '' AS $$ select * from private.update_store_order_status_impl(p_order_id, p_status, p_expected_version) $$;
CREATE OR REPLACE FUNCTION public.support_customer_profiles(p_customer_ids uuid[])
 RETURNS TABLE(customer_id uuid, full_name text, phone text, email text, phone_verified boolean, google_account boolean, avatar_url text, order_count bigint, account_created_at timestamp with time zone)
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog', 'pg_temp' AS $function$ select * from private.support_customer_profiles_impl(p_customer_ids); $function$;
CREATE OR REPLACE FUNCTION public.support_inbox_v2(p_offset integer DEFAULT 0, p_filter text DEFAULT 'all', p_search text DEFAULT '')
 RETURNS TABLE(customer_id uuid, sender text, body text, created_at timestamp with time zone, pinned boolean, archived boolean, category text, closed boolean, blocked boolean, unread_count bigint, product_inquiry boolean)
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog', 'pg_temp' AS $function$ select * from private.support_inbox_v2_impl(p_offset,p_filter,p_search); $function$;

CREATE TRIGGER store_orders_touch_updated_at BEFORE UPDATE ON public.store_orders FOR EACH ROW EXECUTE FUNCTION private.store_touch_updated_at();
CREATE TRIGGER store_orders_sync_customer AFTER INSERT OR DELETE OR UPDATE ON public.store_orders FOR EACH ROW EXECUTE FUNCTION private.sync_customer_from_order();
CREATE TRIGGER apply_order_serial_and_warranty_lifecycle AFTER UPDATE OF status ON public.store_orders FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status)) EXECUTE FUNCTION private.apply_order_serial_and_warranty_lifecycle();
CREATE TRIGGER touch_store_customer_profiles BEFORE UPDATE ON public.store_customer_profiles FOR EACH ROW EXECUTE FUNCTION private.touch_customer_storefront_row();
CREATE TRIGGER touch_store_customer_addresses BEFORE UPDATE ON public.store_customer_addresses FOR EACH ROW EXECUTE FUNCTION private.touch_customer_storefront_row();

-- Live RLS policies and grants.
alter table public.store_orders enable row level security;
alter table public.store_sales enable row level security;
alter table public.store_customers enable row level security;
alter table public.store_customer_addresses enable row level security;
alter table public.store_customer_profiles enable row level security;
create policy store_orders_staff_select on public.store_orders for select to authenticated using ((select private.is_dashboard_staff()));
create policy store_sales_staff_select on public.store_sales for select to authenticated using ((select private.is_dashboard_staff()));
create policy store_customers_staff_read on public.store_customers for select to authenticated using ((select private.is_dashboard_staff()));
create policy store_customers_staff_insert on public.store_customers for insert to authenticated with check ((select private.is_dashboard_staff()));
create policy store_customers_staff_update on public.store_customers for update to authenticated using ((select private.is_dashboard_staff())) with check ((select private.is_dashboard_staff()));
create policy dashboard_admin_delete_store_customers on public.store_customers for delete to authenticated using ((select private.is_dashboard_admin()));
create policy customer_addresses_owner_select on public.store_customer_addresses for select to authenticated using (((select auth.uid()) = user_id));
create policy customer_addresses_owner_insert on public.store_customer_addresses for insert to authenticated with check (((select auth.uid()) = user_id));
create policy customer_addresses_owner_update on public.store_customer_addresses for update to authenticated using (((select auth.uid()) = user_id)) with check (((select auth.uid()) = user_id));
create policy customer_addresses_owner_delete on public.store_customer_addresses for delete to authenticated using (((select auth.uid()) = user_id));
create policy customer_profiles_owner_select on public.store_customer_profiles for select to authenticated using (((select auth.uid()) = user_id));
create policy customer_profiles_owner_insert on public.store_customer_profiles for insert to authenticated with check (((select auth.uid()) = user_id));
create policy customer_profiles_owner_update on public.store_customer_profiles for update to authenticated using (((select auth.uid()) = user_id)) with check (((select auth.uid()) = user_id));

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role, authenticated;
grant select on public.store_orders, public.store_sales to authenticated;
grant select, insert, update, delete on public.store_customers to authenticated;
grant select, insert, update, delete, truncate, references, trigger on public.store_customer_addresses, public.store_customer_profiles to authenticated;
grant select on public.store_products, public.store_product_variants, public.cms_site_settings to anon, authenticated;
grant select on public.user_roles to authenticated;
revoke all on function public.create_store_order_internal(jsonb) from public;
grant execute on function public.create_store_order_internal(jsonb) to service_role;
revoke all on function public.create_store_order_for_customer_internal(jsonb, uuid) from public;
grant execute on function public.create_store_order_for_customer_internal(jsonb, uuid) to service_role;
revoke all on function private.rebuild_customer_from_phone(text) from public;
revoke all on function private.support_customer_profiles_impl(uuid[]) from public;
grant execute on function private.support_customer_profiles_impl(uuid[]) to authenticated;
revoke all on function private.support_inbox_v2_impl(integer, text, text) from public;
grant execute on function private.support_inbox_v2_impl(integer, text, text) to authenticated;
grant execute on function private.is_dashboard_staff(), private.is_dashboard_admin() to authenticated;
