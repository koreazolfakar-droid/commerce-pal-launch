-- Rollback for 20261212120000_customer_pii_encryption.sql (manual, not a
-- migration). Restores the exact pre-migration production definitions that
-- were captured with pg_get_functiondef on 2026-12-12.
--
-- BEFORE running this script, restore plaintext for rows that were written
-- encrypted-only, otherwise those rows would show blank phones/addresses to
-- the legacy code:
--   1. run the customer-pii maintenance operation "restore_plaintext";
--   2. confirm public.pii_encryption_status() reports ciphertext_only_rows = 0
--      for every table.
-- The ciphertext columns, the pii_backup snapshot and the audit log are kept;
-- nothing is deleted. Re-running the migration afterwards is safe.

begin;

drop trigger if exists store_orders_pii_guard on public.store_orders;
drop trigger if exists store_customers_pii_guard on public.store_customers;
drop trigger if exists store_customer_addresses_pii_guard on public.store_customer_addresses;
drop trigger if exists store_customer_profiles_pii_guard on public.store_customer_profiles;
drop trigger if exists store_sales_pii_guard on public.store_sales;

update private.pii_settings set require_encrypted_writes = false, updated_at = now();

-- Legacy CRM linking needs phone_normalized on customers created encrypted-only.
update public.store_customers c
set phone_normalized = private.normalize_customer_phone(c.phone)
where c.phone_normalized is null
  and c.phone is not null
  and private.normalize_customer_phone(c.phone) <> ''
  and not exists (
    select 1 from public.store_customers other
    where other.phone_normalized = private.normalize_customer_phone(c.phone)
  );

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

drop function if exists public.create_store_customer_encrypted(uuid, text, text, text, text, text, text, text[], boolean, boolean, text);
drop function if exists public.update_store_customer_profile_encrypted(uuid, uuid, text, text, text, text, text[], boolean, boolean, text);
drop function if exists private.rebuild_store_customer(text, text);
drop function if exists private.pii_actor_is_dashboard_staff(uuid);
drop function if exists private.guard_store_orders_pii();
drop function if exists private.guard_store_customers_pii();
drop function if exists private.guard_store_customer_addresses_pii();
drop function if exists private.guard_store_customer_profiles_pii();
drop function if exists private.guard_store_sales_pii();
drop function if exists private.pii_reject_plaintext();

-- Pre-migration privileges (table level).
grant insert, update on public.store_customer_addresses to authenticated;
grant insert, update on public.store_customer_profiles to authenticated;
grant insert, update on public.store_customers to authenticated;

revoke all on function public.create_store_order_internal(jsonb) from public, anon, authenticated;
grant execute on function public.create_store_order_internal(jsonb) to service_role;
revoke all on function private.rebuild_customer_from_phone(text) from public, anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from public.store_orders where customer_phone is null) then
    alter table public.store_orders alter column customer_phone set not null;
  end if;
  if not exists (select 1 from public.store_customers where phone is null) then
    alter table public.store_customers alter column phone set not null;
  end if;
  if not exists (select 1 from public.store_customers where phone_normalized is null) then
    alter table public.store_customers alter column phone_normalized set not null;
  end if;
  if not exists (select 1 from public.store_sales where customer_phone is null) then
    alter table public.store_sales alter column customer_phone set not null;
  end if;
end;
$$;

commit;
