-- Fix: POS checkout failed on Supabase with "DELETE requires a WHERE clause".
-- Supabase loads pg_safeupdate for API requests, which rejects any DELETE or
-- UPDATE without a WHERE clause, including inside functions. pos_create_sale
-- cleared its temporary line table with a bare DELETE. This migration
-- re-creates the function unchanged except for that one statement, which now
-- reads "delete from pg_temp.pos_sale_lines where true;".
-- Grants and ownership are kept by CREATE OR REPLACE.

create or replace function public.pos_create_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_settings public.store_billing_settings%rowtype;
  v_shift public.store_pos_shifts%rowtype;
  v_key text;
  v_existing uuid;
  v_items jsonb;
  v_item jsonb;
  v_variant record;
  v_qty integer;
  v_line_discount numeric;
  v_cart_discount numeric;
  v_serials jsonb;
  v_serial text;
  v_serial_ids uuid[];
  v_serial_id uuid;
  v_subtotal numeric := 0;
  v_line_discounts numeric := 0;
  v_net numeric;
  v_tax numeric := 0;
  v_total numeric;
  v_expected numeric;
  v_paid numeric;
  v_noncash numeric := 0;
  v_change numeric := 0;
  v_change_currency text;
  v_change_amount numeric;
  v_tolerance numeric;
  v_methods text[];
  v_order_method text;
  v_order_id uuid;
  v_order_item_id uuid;
  v_invoice_id uuid;
  v_number bigint;
  v_display text;
  v_position integer := 0;
  v_allocated numeric;
  v_allocated_sum numeric := 0;
  v_line_count integer;
  v_line_net numeric;
  v_line_tax numeric;
  v_tender jsonb;
  v_currency text;
  v_amount numeric;
  v_customer text;
  v_assignment record;
  v_status text;
  v_order_currency text := null;
begin
  perform private.billing_require_staff();

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload';
  end if;

  v_key := btrim(coalesce(p_payload ->> 'idempotency_key', ''));
  if char_length(v_key) not between 16 and 128 then
    raise exception 'idempotency_key_required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pos-sale:' || v_key, 0));
  select id into v_existing from public.store_invoices where idempotency_key = v_key;
  if found then
    return private.billing_invoice_json(v_existing) || jsonb_build_object('replayed', true);
  end if;

  select * into v_settings from public.store_billing_settings where id;
  v_tolerance := private.billing_tolerance(v_settings);

  if p_payload ? 'shift_id' and nullif(p_payload ->> 'shift_id', '') is not null then
    v_shift := private.billing_open_shift((p_payload ->> 'shift_id')::uuid);
  elsif v_settings.require_open_shift then
    raise exception 'shift_required';
  end if;

  v_items := p_payload -> 'items';
  if v_items is null or jsonb_typeof(v_items) <> 'array'
     or jsonb_array_length(v_items) < 1 or jsonb_array_length(v_items) > 100 then
    raise exception 'invalid_items';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_items) as entry
    group by entry ->> 'variant_id' having count(*) > 1
  ) then
    raise exception 'duplicate_variant';
  end if;

  v_customer := left(btrim(coalesce(p_payload ->> 'customer_name', '')), 120);
  if v_customer = '' then
    v_customer := 'Walk-in customer';
  end if;

  begin
    v_cart_discount := round(coalesce((p_payload ->> 'cart_discount')::numeric, 0), 2);
    v_expected := round((p_payload ->> 'expected_total')::numeric, 2);
  exception when others then
    raise exception 'invalid_pricing';
  end;
  if v_cart_discount < 0 or v_expected is null then
    raise exception 'invalid_pricing';
  end if;

  -- Lock every requested variant in a stable order before reading stock.
  perform 1 from public.store_product_variants
  where id in (select (entry ->> 'variant_id')::uuid from jsonb_array_elements(v_items) as entry)
  order by id
  for update;

  create temporary table if not exists pg_temp.pos_sale_lines (
    position integer, product_id uuid, variant_id uuid, title text, variant_title text, sku text,
    options jsonb, quantity integer, unit_price numeric, unit_cost numeric, discount numeric,
    line_total numeric, serial_tracking boolean, serial_ids uuid[], serial_values jsonb
  ) on commit drop;
  delete from pg_temp.pos_sale_lines where true;

  for v_item in select value from jsonb_array_elements(v_items) loop
    begin
      v_qty := (v_item ->> 'quantity')::integer;
      v_line_discount := round(coalesce((v_item ->> 'discount')::numeric, 0), 2);
    exception when others then
      raise exception 'invalid_item';
    end;
    if v_qty is null or v_qty < 1 or v_qty > 999 then
      raise exception 'invalid_quantity';
    end if;

    select product.id as product_id, variant.id as variant_id, product.title, variant.title as variant_title,
      coalesce(variant.sku, product.sku) as sku, variant.options, variant.price, variant.average_cost,
      product.currency, variant.stock_quantity, variant.track_inventory, variant.allow_backorder,
      product.serial_tracking
    into v_variant
    from public.store_product_variants as variant
    join public.store_products as product on product.id = variant.product_id
    where variant.id = (v_item ->> 'variant_id')::uuid
      and variant.is_active
      and product.status = 'active';
    if not found then
      raise exception 'product_or_variant_unavailable';
    end if;
    if v_order_currency is null then
      v_order_currency := v_variant.currency;
    elsif v_order_currency <> v_variant.currency then
      raise exception 'mixed_currency_order';
    end if;
    if v_variant.track_inventory and not v_variant.allow_backorder and v_variant.stock_quantity < v_qty then
      raise exception 'insufficient_stock';
    end if;
    if v_line_discount < 0 or v_line_discount > v_variant.price * v_qty then
      raise exception 'invalid_discount';
    end if;

    v_serial_ids := array[]::uuid[];
    v_serials := coalesce(v_item -> 'serials', '[]'::jsonb);
    if jsonb_typeof(v_serials) <> 'array' then
      raise exception 'invalid_serials';
    end if;
    if v_variant.serial_tracking then
      if jsonb_array_length(v_serials) <> v_qty then
        raise exception 'serials_required';
      end if;
      for v_serial in select btrim(value) from jsonb_array_elements_text(v_serials) loop
        select serial.id into v_serial_id
        from public.store_receiving_serials as serial
        join public.store_receiving_items as receiving_item on receiving_item.id = serial.receiving_item_id
        join public.store_purchase_order_items as po_item on po_item.id = receiving_item.purchase_order_item_id
        where po_item.variant_id = v_variant.variant_id
          and serial.inventory_status = 'in_stock'
          and (lower(serial.serial_number) = lower(v_serial) or serial.imei1 = v_serial or serial.imei2 = v_serial)
        limit 1
        for update of serial;
        if not found then
          raise exception 'serial_not_available';
        end if;
        if v_serial_id = any(v_serial_ids) then
          raise exception 'duplicate_serial';
        end if;
        v_serial_ids := v_serial_ids || v_serial_id;
      end loop;
    elsif jsonb_array_length(v_serials) > 0 then
      raise exception 'serials_not_tracked';
    end if;

    insert into pg_temp.pos_sale_lines values (
      v_position, v_variant.product_id, v_variant.variant_id, v_variant.title, v_variant.variant_title,
      v_variant.sku, coalesce(v_variant.options, '{}'::jsonb), v_qty, v_variant.price,
      coalesce(v_variant.average_cost, 0), v_line_discount, v_variant.price * v_qty - v_line_discount,
      v_variant.serial_tracking, v_serial_ids, v_serials
    );
    v_position := v_position + 1;
    v_subtotal := v_subtotal + v_variant.price * v_qty;
    v_line_discounts := v_line_discounts + v_line_discount;
  end loop;

  if v_cart_discount > v_subtotal - v_line_discounts then
    raise exception 'invalid_discount';
  end if;
  if v_subtotal > 0
     and (v_line_discounts + v_cart_discount) / v_subtotal * 100 > v_settings.max_cashier_discount_percent + 0.001
     and not private.billing_is_admin() then
    raise exception 'discount_limit_exceeded';
  end if;

  v_net := v_subtotal - v_line_discounts - v_cart_discount;
  if v_settings.tax_enabled and v_settings.tax_rate > 0 then
    if v_settings.tax_inclusive then
      v_tax := round(v_net - v_net / (1 + v_settings.tax_rate / 100), 2);
      v_total := v_net;
    else
      v_tax := round(v_net * v_settings.tax_rate / 100, 2);
      v_total := v_net + v_tax;
    end if;
  else
    v_total := v_net;
  end if;

  if abs(v_total - v_expected) > 0.005 then
    raise exception 'pricing_changed';
  end if;

  -- Payments
  v_paid := private.billing_validate_tenders(coalesce(p_payload -> 'payments', '[]'::jsonb), v_settings, v_total = 0);
  select coalesce(sum(private.billing_to_usd((t ->> 'amount')::numeric, upper(coalesce(t ->> 'currency', 'USD')), v_settings.exchange_rate)), 0),
         array_agg(distinct t ->> 'method')
  into v_noncash, v_methods
  from jsonb_array_elements(coalesce(p_payload -> 'payments', '[]'::jsonb)) as t
  where t ->> 'method' <> 'cash';
  if v_paid + v_tolerance < v_total then
    raise exception 'payment_insufficient';
  end if;
  if v_noncash > v_total + 0.005 then
    raise exception 'non_cash_overpayment';
  end if;
  v_change := greatest(0, round(v_paid - v_total, 2));
  if v_change <= v_tolerance then
    -- Within one cash-rounding step: a rounding difference, not change.
    v_change := 0;
  end if;
  v_change_currency := upper(coalesce(nullif(p_payload ->> 'change_currency', ''), 'USD'));
  if v_change_currency not in ('USD', v_settings.secondary_currency) then
    raise exception 'invalid_payment_currency';
  end if;

  select array_agg(distinct t ->> 'method') into v_methods
  from jsonb_array_elements(coalesce(p_payload -> 'payments', '[]'::jsonb)) as t;
  v_order_method := case
    when v_methods is null then 'cash'
    when array_length(v_methods, 1) > 1 then 'mixed'
    else v_methods[1]
  end;

  -- Order, walked through the standard lifecycle.
  insert into public.store_orders (
    status, payment_status, payment_method, customer_name, currency, subtotal, shipping_total,
    discount_total, tax_total, total, source, idempotency_key, delivery_type, notes, version
  ) values (
    'new', 'unpaid', v_order_method, v_customer, coalesce(v_order_currency, 'USD'), v_subtotal, 0,
    v_line_discounts + v_cart_discount, v_tax, v_total, 'pos', 'pos:' || v_key, 'free',
    nullif(left(btrim(coalesce(p_payload ->> 'notes', '')), 1000), ''), 1
  ) returning id into v_order_id;

  for v_variant in select * from pg_temp.pos_sale_lines order by position loop
    insert into public.store_order_items (
      order_id, product_id, variant_id, title, variant_title, sku, unit_price, quantity, line_total, options
    ) values (
      v_order_id, v_variant.product_id, v_variant.variant_id, v_variant.title, v_variant.variant_title,
      v_variant.sku, v_variant.unit_price, v_variant.quantity, v_variant.unit_price * v_variant.quantity,
      v_variant.options
    );
  end loop;

  insert into public.store_order_audit_log (order_id, action, from_state, to_state, actor_user_id, actor_kind, request_key)
  values (v_order_id, 'created', '{}'::jsonb,
    jsonb_build_object('status', 'new', 'source', 'pos', 'total', v_total, 'version', 1),
    auth.uid(), 'staff', 'pos:' || v_key);

  -- Reserve stock (and auto-assign serials) exactly like a confirmed web order.
  perform private.update_store_order_status_impl(v_order_id, 'confirmed', null);

  -- Replace automatic (oldest-first) serial assignments with the devices
  -- the cashier actually scanned, already verified at the counter.
  for v_variant in select * from pg_temp.pos_sale_lines where serial_tracking order by position loop
    select id into v_order_item_id from public.store_order_items
    where order_id = v_order_id and variant_id = v_variant.variant_id;
    for v_assignment in
      delete from private.store_order_serial_assignments as assignment
      where assignment.order_item_id = v_order_item_id and assignment.released_at is null
      returning assignment.serial_id
    loop
      update public.store_receiving_serials set inventory_status = 'in_stock' where id = v_assignment.serial_id;
    end loop;
    foreach v_serial_id in array v_variant.serial_ids loop
      update public.store_receiving_serials set inventory_status = 'sold'
      where id = v_serial_id and inventory_status = 'in_stock';
      if not found then
        raise exception 'serial_not_available';
      end if;
      insert into private.store_order_serial_assignments (
        order_item_id, serial_id, reserved_by, verified_at, verified_by
      ) values (v_order_item_id, v_serial_id, auth.uid(), now(), auth.uid());
    end loop;
  end loop;

  foreach v_status in array array['processing', 'ready', 'out_for_delivery', 'delivered'] loop
    perform private.update_store_order_status_impl(v_order_id, v_status, null);
  end loop;

  update public.store_orders set payment_status = 'paid', version = version + 1 where id = v_order_id;
  insert into public.store_order_audit_log (order_id, action, from_state, to_state, actor_user_id, actor_kind)
  values (v_order_id, 'payment_status_changed', jsonb_build_object('payment_status', 'unpaid'),
    jsonb_build_object('payment_status', 'paid', 'source', 'pos'), auth.uid(), 'staff');

  perform private.update_store_order_status_impl(v_order_id, 'done', null);
  update public.store_sales set tax_total = v_tax where order_id = v_order_id;

  -- Invoice
  select n.number, n.display_number into v_number, v_display from private.billing_next_number('invoice') as n;
  insert into public.store_invoices (
    kind, number, display_number, order_id, channel, status, customer_name, customer_tax_number,
    currency, secondary_currency, exchange_rate, subtotal, discount_total, shipping_total, tax_label,
    tax_rate, tax_inclusive, tax_total, total, paid_total, change_total, notes, shift_id, issued_by,
    idempotency_key
  ) values (
    'invoice', v_number, v_display, v_order_id, 'pos', 'paid', v_customer,
    nullif(left(btrim(coalesce(p_payload ->> 'customer_tax_number', '')), 60), ''),
    coalesce(v_order_currency, 'USD'), v_settings.secondary_currency, v_settings.exchange_rate,
    v_subtotal, v_line_discounts + v_cart_discount, 0,
    case when v_settings.tax_enabled then v_settings.tax_label end,
    case when v_settings.tax_enabled then v_settings.tax_rate else 0 end,
    v_settings.tax_inclusive and v_settings.tax_enabled, v_tax, v_total, v_total, v_change,
    nullif(left(btrim(coalesce(p_payload ->> 'notes', '')), 1000), ''), v_shift.id, auth.uid(), v_key
  ) returning id into v_invoice_id;

  -- Lines, with the invoice total allocated in proportion to each line's net.
  select count(*) into v_line_count from pg_temp.pos_sale_lines;
  for v_variant in select * from pg_temp.pos_sale_lines order by position loop
    if v_variant.position = v_line_count - 1 then
      v_allocated := v_total - v_allocated_sum;
    elsif v_subtotal - v_line_discounts > 0 then
      v_allocated := round(v_total * v_variant.line_total / (v_subtotal - v_line_discounts), 2);
    else
      v_allocated := 0;
    end if;
    v_allocated_sum := v_allocated_sum + v_allocated;
    v_line_tax := case
      when v_total > 0 then round(v_tax * v_allocated / v_total, 2)
      else 0
    end;
    select id into v_order_item_id from public.store_order_items
    where order_id = v_order_id and variant_id = v_variant.variant_id;
    insert into public.store_invoice_lines (
      invoice_id, position, order_item_id, product_id, variant_id, title, variant_title, sku, quantity,
      unit_price, unit_cost, discount_total, line_total, allocated_total, tax_total, serials
    ) values (
      v_invoice_id, v_variant.position, v_order_item_id, v_variant.product_id, v_variant.variant_id,
      v_variant.title, v_variant.variant_title, v_variant.sku, v_variant.quantity, v_variant.unit_price,
      v_variant.unit_cost, v_variant.discount, v_variant.line_total, greatest(v_allocated, 0), v_line_tax,
      v_variant.serial_values
    );
  end loop;

  for v_tender in select value from jsonb_array_elements(coalesce(p_payload -> 'payments', '[]'::jsonb)) loop
    v_currency := upper(coalesce(v_tender ->> 'currency', 'USD'));
    v_amount := round((v_tender ->> 'amount')::numeric, 2);
    insert into public.store_invoice_payments (
      invoice_id, kind, method, currency, amount, amount_usd, exchange_rate, reference, shift_id, received_by
    ) values (
      v_invoice_id, 'payment', v_tender ->> 'method', v_currency, v_amount,
      private.billing_to_usd(v_amount, v_currency, v_settings.exchange_rate),
      case when v_currency = 'USD' then 1 else v_settings.exchange_rate end,
      nullif(left(btrim(coalesce(v_tender ->> 'reference', '')), 120), ''), v_shift.id, auth.uid()
    );
  end loop;

  if v_change > 0 then
    v_change_amount := case
      when v_change_currency = 'USD' then v_change
      else private.billing_from_usd(v_change, v_settings.exchange_rate, v_settings.secondary_rounding)
    end;
    if v_change_amount > 0 then
      insert into public.store_invoice_payments (
        invoice_id, kind, method, currency, amount, amount_usd, exchange_rate, shift_id, received_by
      ) values (
        v_invoice_id, 'change', 'cash', v_change_currency, v_change_amount, v_change,
        case when v_change_currency = 'USD' then 1 else v_settings.exchange_rate end, v_shift.id, auth.uid()
      );
    end if;
  end if;

  return private.billing_invoice_json(v_invoice_id) || jsonb_build_object('replayed', false);
end;
$$;
