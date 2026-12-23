-- Rolls back 20261223100000_receiving_terms.sql. Run
-- 20261223100100_stock_levels.down.sql first. Stock and average cost already
-- posted stay as they are. DESTROYS the free and rejected quantities and the
-- gift list: export them first. It stops, changing nothing, while a receipt
-- line holds only rejected units, because the old rule cannot store one.
begin;
drop trigger if exists store_receivings_zz_receive_gifts on public.store_receivings;
drop function if exists public.add_receiving_gift(uuid, uuid, jsonb);
drop function if exists public.remove_receiving_gift(uuid);
drop function if exists private.add_receiving_gift_internal(uuid, uuid, jsonb);
drop function if exists private.remove_receiving_gift_internal(uuid);
drop function if exists private.receive_gifts_after_approval();
drop function if exists private.receiving_gift_json(public.store_receiving_gifts);
drop table if exists public.store_receiving_gifts;
drop function if exists public.receiving_scan_create_draft(uuid, text, text, text, jsonb);
drop function if exists private.receiving_scan_create_draft_internal(uuid, text, text, text, jsonb);

CREATE OR REPLACE FUNCTION private.create_store_purchase_order_internal(p_supplier_id uuid, p_po_number text, p_currency text DEFAULT 'USD'::text, p_notes text DEFAULT NULL::text, p_items jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_po_id uuid;
  v_item jsonb;
  v_product_id uuid;
  v_variant_id uuid;
  v_variant_product_id uuid;
  v_expected integer;
  v_unit_cost numeric(12,2);
  v_product_title text;
  v_variant_title text;
  v_sku text;
begin
  if v_actor is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;

  if not exists (
    select 1 from public.store_suppliers
    where id = p_supplier_id and is_active
  ) then
    raise exception 'active supplier not found';
  end if;

  if btrim(coalesce(p_po_number, '')) = '' then
    raise exception 'PO number is required';
  end if;

  if char_length(coalesce(p_currency, '')) <> 3 then
    raise exception 'currency must be a 3-letter code';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'purchase order requires at least one item';
  end if;

  insert into public.store_purchase_orders (
    supplier_id, po_number, status, currency, notes, created_by
  ) values (
    p_supplier_id,
    btrim(p_po_number),
    'draft',
    upper(p_currency),
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_actor
  )
  returning id into v_po_id;

  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    begin
      v_product_id := nullif(v_item->>'product_id', '')::uuid;
      v_variant_id := nullif(v_item->>'variant_id', '')::uuid;
      v_expected := (v_item->>'expected_quantity')::integer;
      v_unit_cost := (v_item->>'unit_cost')::numeric(12,2);
    exception when others then
      raise exception 'invalid purchase order item payload';
    end;

    if v_product_id is null or v_expected is null or v_expected <= 0 then
      raise exception 'each PO item needs a product and positive expected quantity';
    end if;
    if v_unit_cost is null or v_unit_cost < 0 then
      raise exception 'unit cost must be zero or greater';
    end if;

    select title
      into v_product_title
    from public.store_products
    where id = v_product_id
      and track_inventory
      and status <> 'archived';

    if v_product_title is null then
      raise exception 'tracked product not found or archived';
    end if;

    if v_variant_id is not null then
      select product_id, title, sku
        into v_variant_product_id, v_variant_title, v_sku
      from public.store_product_variants
      where id = v_variant_id
        and is_active
        and track_inventory;

      if v_variant_product_id is null then
        raise exception 'tracked active variant not found';
      end if;
      if v_variant_product_id <> v_product_id then
        raise exception 'product and variant mismatch';
      end if;
    else
      if exists (
        select 1
        from public.store_product_variants
        where product_id = v_product_id
      ) then
        raise exception 'variant id is required for products with variants';
      end if;
      v_variant_title := null;
      select sku into v_sku
      from public.store_products
      where id = v_product_id;
    end if;

    insert into public.store_purchase_order_items (
      purchase_order_id,
      product_id,
      variant_id,
      sku_snapshot,
      title_snapshot,
      expected_quantity,
      unit_cost
    ) values (
      v_po_id,
      v_product_id,
      v_variant_id,
      nullif(btrim(coalesce(v_sku, '')), ''),
      case
        when nullif(btrim(coalesce(v_variant_title, '')), '') is null then v_product_title
        else v_product_title || ' · ' || v_variant_title
      end,
      v_expected,
      v_unit_cost
    );
  end loop;

  insert into public.store_procurement_events (
    purchase_order_id, event_type, details, actor_id
  ) values (
    v_po_id,
    'purchase_order_created',
    jsonb_build_object(
      'po_number', btrim(p_po_number),
      'item_count', jsonb_array_length(p_items),
      'currency', upper(p_currency)
    ),
    v_actor
  );

  return v_po_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.update_store_purchase_order_draft_internal(p_purchase_order_id uuid, p_supplier_id uuid, p_location_id uuid, p_po_number text, p_currency text, p_expected_at timestamp with time zone, p_discount_amount numeric, p_tax_amount numeric, p_shipping_amount numeric, p_exchange_rate numeric, p_notes text, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_status text;
  v_item jsonb;
  v_product_id uuid;
  v_variant_id uuid;
  v_variant_product_id uuid;
  v_expected integer;
  v_unit_cost numeric(12,2);
  v_product_title text;
  v_variant_title text;
  v_sku text;
begin
  if v_actor is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;

  select status into v_status
  from public.store_purchase_orders
  where id = p_purchase_order_id
  for update;

  if v_status is null then raise exception 'purchase order not found'; end if;
  if v_status <> 'draft' then raise exception 'only draft purchase orders can be edited'; end if;

  if not exists (select 1 from public.store_suppliers where id = p_supplier_id and is_active) then
    raise exception 'active supplier not found';
  end if;
  if p_location_id is not null and not exists (
    select 1 from public.store_procurement_locations where id = p_location_id and is_active
  ) then
    raise exception 'active location not found';
  end if;
  if btrim(coalesce(p_po_number, '')) = '' then raise exception 'PO number is required'; end if;
  if char_length(coalesce(p_currency, '')) <> 3 then raise exception 'currency must be a 3-letter code'; end if;
  if coalesce(p_discount_amount, 0) < 0 or coalesce(p_tax_amount, 0) < 0 or coalesce(p_shipping_amount, 0) < 0 then
    raise exception 'commercial amounts cannot be negative';
  end if;
  if coalesce(p_exchange_rate, 0) <= 0 then raise exception 'exchange rate must be greater than zero'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'purchase order requires at least one item';
  end if;

  update public.store_purchase_orders
  set supplier_id = p_supplier_id,
      location_id = p_location_id,
      po_number = btrim(p_po_number),
      currency = upper(p_currency),
      expected_at = p_expected_at,
      discount_amount = coalesce(p_discount_amount, 0),
      tax_amount = coalesce(p_tax_amount, 0),
      shipping_amount = coalesce(p_shipping_amount, 0),
      exchange_rate = coalesce(p_exchange_rate, 1),
      notes = nullif(btrim(coalesce(p_notes, '')), ''),
      updated_at = now()
  where id = p_purchase_order_id;

  delete from public.store_purchase_order_items
  where purchase_order_id = p_purchase_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    begin
      v_product_id := nullif(v_item->>'product_id', '')::uuid;
      v_variant_id := nullif(v_item->>'variant_id', '')::uuid;
      v_expected := (v_item->>'expected_quantity')::integer;
      v_unit_cost := (v_item->>'unit_cost')::numeric(12,2);
    exception when others then
      raise exception 'invalid purchase order item payload';
    end;

    if v_product_id is null or v_expected is null or v_expected <= 0 then
      raise exception 'each PO item needs a product and positive expected quantity';
    end if;
    if v_unit_cost is null or v_unit_cost < 0 then
      raise exception 'unit cost must be zero or greater';
    end if;

    select title, sku
      into v_product_title, v_sku
    from public.store_products
    where id = v_product_id
      and track_inventory
      and status <> 'archived';

    if v_product_title is null then raise exception 'tracked product not found or archived'; end if;

    if v_variant_id is not null then
      select product_id, title, coalesce(sku, v_sku)
        into v_variant_product_id, v_variant_title, v_sku
      from public.store_product_variants
      where id = v_variant_id and is_active and track_inventory;

      if v_variant_product_id is null then raise exception 'tracked active variant not found'; end if;
      if v_variant_product_id <> v_product_id then raise exception 'product and variant mismatch'; end if;
      v_product_title := v_product_title || ' · ' || v_variant_title;
    end if;

    insert into public.store_purchase_order_items (
      purchase_order_id, product_id, variant_id, sku_snapshot, title_snapshot,
      expected_quantity, unit_cost
    ) values (
      p_purchase_order_id, v_product_id, v_variant_id, v_sku, v_product_title,
      v_expected, v_unit_cost
    );
  end loop;

  insert into public.store_procurement_events (purchase_order_id, event_type, details, actor_id)
  values (
    p_purchase_order_id,
    'purchase_order_draft_updated',
    jsonb_build_object('po_number', btrim(p_po_number), 'line_count', jsonb_array_length(p_items)),
    v_actor
  );

  return p_purchase_order_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.create_store_receiving_internal(p_purchase_order_id uuid, p_invoice_number text, p_receiving_employee_label text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_lines jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_po_status text;
  v_receiving_id uuid;
  v_line jsonb;
  v_po_item_id uuid;
  v_seen uuid[] := '{}'::uuid[];
  v_expected integer;
  v_already_received integer;
  v_remaining integer;
  v_received integer;
  v_damaged integer;
  v_delivered integer;
  v_unit_cost numeric(12,2);
  v_default_cost numeric(12,2);
  v_confirmed boolean;
  v_reason text;
begin
  if v_actor is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;

  if btrim(coalesce(p_invoice_number, '')) = '' then
    raise exception 'invoice number is required';
  end if;

  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'receiving requires at least one line';
  end if;

  select status
    into v_po_status
  from public.store_purchase_orders
  where id = p_purchase_order_id
  for update;

  if v_po_status is null then
    raise exception 'purchase order not found';
  end if;
  if v_po_status not in ('ordered', 'partially_received') then
    raise exception 'purchase order is not open for receiving';
  end if;

  insert into public.store_receivings (
    purchase_order_id,
    invoice_number,
    status,
    received_by,
    receiving_employee_label,
    received_at,
    notes
  ) values (
    p_purchase_order_id,
    btrim(p_invoice_number),
    'draft',
    v_actor,
    nullif(btrim(coalesce(p_receiving_employee_label, '')), ''),
    now(),
    nullif(btrim(coalesce(p_notes, '')), '')
  )
  returning id into v_receiving_id;

  for v_line in
    select value from jsonb_array_elements(p_lines)
  loop
    begin
      v_po_item_id := nullif(v_line->>'purchase_order_item_id', '')::uuid;
      v_received := coalesce((v_line->>'received_quantity')::integer, 0);
      v_damaged := coalesce((v_line->>'damaged_quantity')::integer, 0);
      v_confirmed := coalesce((v_line->>'overage_confirmed')::boolean, false);
      v_reason := nullif(btrim(coalesce(v_line->>'overage_reason', '')), '');
    exception when others then
      raise exception 'invalid receiving line payload';
    end;

    if v_po_item_id is null then
      raise exception 'purchase order item is required';
    end if;
    if v_po_item_id = any(v_seen) then
      raise exception 'duplicate purchase order item in receiving';
    end if;
    v_seen := array_append(v_seen, v_po_item_id);

    select expected_quantity, unit_cost
      into v_expected, v_default_cost
    from public.store_purchase_order_items
    where id = v_po_item_id
      and purchase_order_id = p_purchase_order_id
    for update;

    if v_expected is null then
      raise exception 'purchase order item not found';
    end if;

    begin
      v_unit_cost := coalesce(nullif(v_line->>'unit_cost', '')::numeric(12,2), v_default_cost);
    exception when others then
      raise exception 'invalid unit cost';
    end;

    if v_received < 0 or v_damaged < 0 then
      raise exception 'receiving quantities cannot be negative';
    end if;
    if v_received::bigint + v_damaged::bigint > 2147483647 then
      raise exception 'receiving quantity exceeds stock limit';
    end if;
    v_delivered := v_received + v_damaged;
    if v_delivered <= 0 then
      raise exception 'each receiving line requires at least one received or damaged unit';
    end if;
    if v_unit_cost is null or v_unit_cost < 0 then
      raise exception 'unit cost must be zero or greater';
    end if;

    select coalesce(sum(ri.received_quantity), 0)::integer
      into v_already_received
    from public.store_receiving_items ri
    join public.store_receivings r on r.id = ri.receiving_id
    where ri.purchase_order_item_id = v_po_item_id
      and r.status = 'approved';

    v_remaining := greatest(0, v_expected - v_already_received);

    if v_delivered > v_remaining then
      if not v_confirmed or v_reason is null then
        raise exception 'excess delivery requires confirmation and a reason';
      end if;
      if char_length(v_reason) > 500 then
        raise exception 'excess delivery reason must be 500 characters or fewer';
      end if;
    else
      v_confirmed := false;
      v_reason := null;
    end if;

    insert into public.store_receiving_items (
      receiving_id,
      purchase_order_item_id,
      expected_quantity_snapshot,
      remaining_quantity_before,
      received_quantity,
      damaged_quantity,
      unit_cost,
      overage_confirmed,
      overage_reason
    ) values (
      v_receiving_id,
      v_po_item_id,
      v_expected,
      v_remaining,
      v_received,
      v_damaged,
      v_unit_cost,
      v_confirmed,
      v_reason
    );
  end loop;

  insert into public.store_procurement_events (
    purchase_order_id, receiving_id, event_type, details, actor_id
  ) values (
    p_purchase_order_id,
    v_receiving_id,
    'receiving_draft_created',
    jsonb_build_object(
      'invoice_number', btrim(p_invoice_number),
      'line_count', jsonb_array_length(p_lines)
    ),
    v_actor
  );

  return v_receiving_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.update_store_receiving_draft_internal(p_receiving_id uuid, p_invoice_number text, p_receiving_employee_label text, p_notes text, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_po_id uuid;
  v_status text;
  v_po_status text;
  v_supplier_id uuid;
  v_line jsonb;
  v_receiving_item_id uuid;
  v_po_item_id uuid;
  v_expected integer;
  v_remaining integer;
  v_already_received integer;
  v_received integer;
  v_damaged integer;
  v_delivered integer;
  v_unit_cost numeric(12,2);
  v_confirmed boolean;
  v_reason text;
  v_seen uuid[] := '{}'::uuid[];
  v_existing_count integer;
begin
  if v_actor is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if btrim(coalesce(p_invoice_number, '')) = '' then raise exception 'invoice number is required'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'receiving requires at least one line';
  end if;

  select r.purchase_order_id, r.status, r.supplier_id, po.status
    into v_po_id, v_status, v_supplier_id, v_po_status
  from public.store_receivings r
  join public.store_purchase_orders po on po.id = r.purchase_order_id
  where r.id = p_receiving_id
  for update of r, po;

  if v_po_id is null then raise exception 'receiving not found'; end if;
  if v_status <> 'draft' then raise exception 'only draft receiving can be edited'; end if;
  if v_po_status not in ('ordered', 'partially_received') then
    raise exception 'purchase order is not open for receiving';
  end if;

  select count(*)::integer into v_existing_count
  from public.store_receiving_items
  where receiving_id = p_receiving_id;

  if jsonb_array_length(p_lines) <> v_existing_count then
    raise exception 'all receiving lines must be included when editing a draft';
  end if;

  update public.store_receivings
  set invoice_number = btrim(p_invoice_number),
      receiving_employee_label = nullif(btrim(coalesce(p_receiving_employee_label, '')), ''),
      notes = nullif(btrim(coalesce(p_notes, '')), ''),
      updated_at = now()
  where id = p_receiving_id;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    begin
      v_receiving_item_id := nullif(v_line->>'receiving_item_id', '')::uuid;
      v_received := coalesce((v_line->>'received_quantity')::integer, 0);
      v_damaged := coalesce((v_line->>'damaged_quantity')::integer, 0);
      v_unit_cost := (v_line->>'unit_cost')::numeric(12,2);
      v_confirmed := coalesce((v_line->>'overage_confirmed')::boolean, false);
      v_reason := nullif(btrim(coalesce(v_line->>'overage_reason', '')), '');
    exception when others then
      raise exception 'invalid receiving draft line payload';
    end;

    if v_receiving_item_id is null then raise exception 'receiving item id is required'; end if;
    if v_receiving_item_id = any(v_seen) then raise exception 'duplicate receiving line'; end if;
    v_seen := array_append(v_seen, v_receiving_item_id);

    select ri.purchase_order_item_id, poi.expected_quantity
      into v_po_item_id, v_expected
    from public.store_receiving_items ri
    join public.store_purchase_order_items poi on poi.id = ri.purchase_order_item_id
    where ri.id = v_receiving_item_id
      and ri.receiving_id = p_receiving_id
      and poi.purchase_order_id = v_po_id
    for update of ri, poi;

    if v_po_item_id is null then raise exception 'receiving line not found'; end if;
    if v_received < 0 or v_damaged < 0 then raise exception 'receiving quantities cannot be negative'; end if;
    v_delivered := v_received + v_damaged;
    if v_delivered <= 0 then raise exception 'each receiving line requires at least one received or damaged unit'; end if;
    if v_unit_cost is null or v_unit_cost < 0 then raise exception 'unit cost must be zero or greater'; end if;

    select coalesce(sum(ri.received_quantity), 0)::integer
      into v_already_received
    from public.store_receiving_items ri
    join public.store_receivings r on r.id = ri.receiving_id
    where ri.purchase_order_item_id = v_po_item_id
      and r.status = 'approved';

    v_remaining := greatest(0, v_expected - v_already_received);

    if v_delivered > v_remaining then
      if not v_confirmed or v_reason is null then
        raise exception 'excess delivery requires confirmation and a reason';
      end if;
      if char_length(v_reason) > 500 then raise exception 'excess delivery reason must be 500 characters or fewer'; end if;
    else
      v_confirmed := false;
      v_reason := null;
    end if;

    update public.store_receiving_items
    set expected_quantity_snapshot = v_expected,
        remaining_quantity_before = v_remaining,
        received_quantity = v_received,
        damaged_quantity = v_damaged,
        unit_cost = v_unit_cost,
        overage_confirmed = v_confirmed,
        overage_reason = v_reason
    where id = v_receiving_item_id;
  end loop;

  insert into public.store_procurement_events (purchase_order_id, receiving_id, event_type, details, actor_id)
  values (
    v_po_id,
    p_receiving_id,
    'receiving_draft_updated',
    jsonb_build_object('invoice_number', btrim(p_invoice_number), 'line_count', jsonb_array_length(p_lines)),
    v_actor
  );

  return p_receiving_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.update_average_cost_after_receiving_approval()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_line record;
  v_current_stock integer;
  v_old_stock integer;
  v_old_average numeric(12,2);
  v_new_average numeric(12,2);
begin
  if new.status <> 'approved' or old.status is not distinct from new.status then
    return new;
  end if;

  for v_line in
    select
      ri.received_quantity,
      ri.unit_cost,
      po.exchange_rate,
      poi.product_id,
      poi.variant_id
    from public.store_receiving_items ri
    join public.store_purchase_order_items poi on poi.id = ri.purchase_order_item_id
    join public.store_purchase_orders po on po.id = new.purchase_order_id
    where ri.receiving_id = new.id
      and ri.received_quantity > 0
  loop
    if v_line.variant_id is not null then
      select stock_quantity, average_cost
        into v_current_stock, v_old_average
      from public.store_product_variants
      where id = v_line.variant_id
      for update;

      v_old_stock := greatest(0, v_current_stock - v_line.received_quantity);
      if v_current_stock > 0 then
        v_new_average := round(
          ((v_old_stock::numeric * v_old_average) + (v_line.received_quantity::numeric * v_line.unit_cost * coalesce(v_line.exchange_rate, 1)))
          / v_current_stock::numeric,
          2
        );
        update public.store_product_variants
        set average_cost = greatest(0, v_new_average),
            updated_at = now()
        where id = v_line.variant_id;
      end if;

      update public.store_products p
      set average_cost = coalesce((
            select round(
              sum(v.stock_quantity::numeric * v.average_cost) / nullif(sum(v.stock_quantity), 0)::numeric,
              2
            )
            from public.store_product_variants v
            where v.product_id = v_line.product_id
              and v.is_active
          ), 0),
          updated_at = now()
      where p.id = v_line.product_id;
    else
      select stock_quantity, average_cost
        into v_current_stock, v_old_average
      from public.store_products
      where id = v_line.product_id
      for update;

      v_old_stock := greatest(0, v_current_stock - v_line.received_quantity);
      if v_current_stock > 0 then
        v_new_average := round(
          ((v_old_stock::numeric * v_old_average) + (v_line.received_quantity::numeric * v_line.unit_cost * coalesce(v_line.exchange_rate, 1)))
          / v_current_stock::numeric,
          2
        );
        update public.store_products
        set average_cost = greatest(0, v_new_average),
            updated_at = now()
        where id = v_line.product_id;
      end if;
    end if;
  end loop;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.guard_receiving_overage_approval()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'approved'
     and old.status = 'draft'
     and exists (
       select 1
       from public.store_receiving_items ri
       where ri.receiving_id = new.id
         and ri.delivered_quantity > ri.remaining_quantity_before
     )
     and not private.is_dashboard_admin()
  then
    raise exception 'admin approval is required for excess delivery';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.receiving_scan_create_draft_internal(p_po_id uuid, p_invoice_number text, p_employee_label text, p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_status text;
  v_lines jsonb;
  v_receiving_id uuid;
begin
  perform private.receiving_scan_require_staff();
  select status into v_status from public.store_purchase_orders where id = p_po_id for update;
  if not found then raise exception 'purchase_order_not_found' using errcode = 'P0002'; end if;
  if v_status not in ('ordered', 'partially_received') then
    raise exception 'purchase_order_not_open' using errcode = '55000';
  end if;
  if exists (select 1 from public.store_receivings where purchase_order_id = p_po_id and status = 'draft') then
    raise exception 'receiving_draft_exists' using errcode = '55000';
  end if;
  -- Possible when stock was also received through the manual form meanwhile.
  if exists (
    select 1 from private.receiving_scan_counts(p_po_id) c
    where c.usable + c.damaged > private.receiving_line_remaining(c.po_item_id)
  ) then
    raise exception 'scan_count_exceeds_remaining' using errcode = '55000';
  end if;

  -- No unit_cost: the existing function takes the purchase-order cost.
  select jsonb_agg(jsonb_build_object(
    'purchase_order_item_id', c.po_item_id,
    'received_quantity', c.usable, 'damaged_quantity', c.damaged
  )) into v_lines from private.receiving_scan_counts(p_po_id) c;
  if v_lines is null then raise exception 'nothing_scanned' using errcode = '55000'; end if;

  v_receiving_id := private.create_store_receiving_internal(
    p_po_id, p_invoice_number, p_employee_label, p_notes, v_lines
  );
  update public.store_receiving_scans s set receiving_id = v_receiving_id
  where s.purchase_order_id = p_po_id and s.result = 'accepted' and s.undone_at is null
    and (s.receiving_id is null
      or exists (select 1 from public.store_receivings r where r.id = s.receiving_id and r.status = 'voided'));
  return v_receiving_id;
end;
$function$;

create or replace function public.receiving_scan_create_draft(
  p_po_id uuid, p_invoice_number text, p_employee_label text default null, p_notes text default null
)
returns uuid language sql security invoker set search_path = ''
as $$ select private.receiving_scan_create_draft_internal(p_po_id, p_invoice_number, p_employee_label, p_notes); $$;
revoke all on function private.receiving_scan_create_draft_internal(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.receiving_scan_create_draft(uuid, text, text, text) from public, anon;
grant execute on function private.receiving_scan_create_draft_internal(uuid, text, text, text) to authenticated;
grant execute on function public.receiving_scan_create_draft(uuid, text, text, text) to authenticated;

drop function if exists private.receiving_expected_foc(uuid, integer);
alter table public.store_receiving_items
  drop constraint if exists store_receiving_items_foc_quantity_check,
  drop constraint if exists store_receiving_items_rejection_check,
  drop constraint if exists store_receiving_items_check1,
  add constraint store_receiving_items_check1 check (received_quantity + damaged_quantity > 0),
  drop column if exists foc_quantity,
  drop column if exists rejected_quantity,
  drop column if exists rejection_reason;
alter table public.store_purchase_order_items
  drop constraint if exists store_purchase_order_items_foc_quantity_check,
  drop column if exists foc_quantity;
commit;
