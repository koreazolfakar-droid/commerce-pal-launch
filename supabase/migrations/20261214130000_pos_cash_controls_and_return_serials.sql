-- POS cash controls and serial checks on returns.
--
-- 1. Cash movements and closing a shift: a cashier (non-admin staff) may record
--    pay-ins/pay-outs and close only a shift they opened. A pay-out may never
--    exceed the cash the drawer should hold in that currency, and a cashier's
--    pay-outs on one shift are capped by the new setting
--    max_cashier_pay_out_usd (USD equivalent, default 50). Admins are not capped.
-- 2. Returns of serialized items without restocking now check every serial
--    against the units sold on that invoice line, exactly like restocked
--    returns, release the unit, and mark it 'returned' instead of leaving it
--    'sold'. Before, any text was accepted.
-- 3. update_billing_settings also maps a CHECK violation (for example a
--    negative cap or an exchange rate of 0) to 'invalid_settings' instead of
--    returning the raw database message.
--
-- Every function below is the previous definition with only these changes.
-- Grants are kept by CREATE OR REPLACE.

alter table public.store_billing_settings
  add column if not exists max_cashier_pay_out_usd numeric(12,2) not null default 50
    check (max_cashier_pay_out_usd >= 0);

create or replace function public.get_billing_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v public.store_billing_settings%rowtype;
begin
  perform private.billing_require_staff();
  select * into v from public.store_billing_settings where id;
  return jsonb_build_object(
    'businessName', v.business_name,
    'taxNumber', v.tax_number,
    'businessAddress', v.business_address,
    'businessPhone', v.business_phone,
    'secondaryCurrency', v.secondary_currency,
    'exchangeRate', v.exchange_rate,
    'secondaryRounding', v.secondary_rounding,
    'taxEnabled', v.tax_enabled,
    'taxRate', v.tax_rate,
    'taxInclusive', v.tax_inclusive,
    'taxLabel', v.tax_label,
    'invoicePrefix', v.invoice_prefix,
    'creditNotePrefix', v.credit_note_prefix,
    'maxCashierDiscountPercent', v.max_cashier_discount_percent,
    'maxCashierPayOutUsd', v.max_cashier_pay_out_usd,
    'requireOpenShift', v.require_open_shift,
    'footerEn', v.footer_en,
    'footerAr', v.footer_ar,
    'version', v.version,
    'updatedAt', v.updated_at,
    'canEdit', private.billing_is_admin()
  );
end;
$$;

create or replace function public.update_billing_settings(p_settings jsonb, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v public.store_billing_settings%rowtype;
  v_text text;
begin
  perform private.billing_require_staff();
  if not private.billing_is_admin() then
    raise exception 'admin_required';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'invalid_settings';
  end if;
  select * into v from public.store_billing_settings where id for update;
  if p_expected_version is distinct from v.version then
    raise exception 'settings_version_conflict';
  end if;

  update public.store_billing_settings set
    business_name = case when p_settings ? 'businessName' then nullif(btrim(p_settings ->> 'businessName'), '') else business_name end,
    tax_number = case when p_settings ? 'taxNumber' then nullif(btrim(p_settings ->> 'taxNumber'), '') else tax_number end,
    business_address = case when p_settings ? 'businessAddress' then nullif(btrim(p_settings ->> 'businessAddress'), '') else business_address end,
    business_phone = case when p_settings ? 'businessPhone' then nullif(btrim(p_settings ->> 'businessPhone'), '') else business_phone end,
    secondary_currency = case when p_settings ? 'secondaryCurrency' then upper(btrim(p_settings ->> 'secondaryCurrency')) else secondary_currency end,
    exchange_rate = case when p_settings ? 'exchangeRate' then (p_settings ->> 'exchangeRate')::numeric else exchange_rate end,
    secondary_rounding = case when p_settings ? 'secondaryRounding' then (p_settings ->> 'secondaryRounding')::numeric else secondary_rounding end,
    tax_enabled = case when p_settings ? 'taxEnabled' then (p_settings ->> 'taxEnabled')::boolean else tax_enabled end,
    tax_rate = case when p_settings ? 'taxRate' then (p_settings ->> 'taxRate')::numeric else tax_rate end,
    tax_inclusive = case when p_settings ? 'taxInclusive' then (p_settings ->> 'taxInclusive')::boolean else tax_inclusive end,
    tax_label = case when p_settings ? 'taxLabel' then btrim(p_settings ->> 'taxLabel') else tax_label end,
    invoice_prefix = case when p_settings ? 'invoicePrefix' then upper(btrim(p_settings ->> 'invoicePrefix')) else invoice_prefix end,
    credit_note_prefix = case when p_settings ? 'creditNotePrefix' then upper(btrim(p_settings ->> 'creditNotePrefix')) else credit_note_prefix end,
    max_cashier_discount_percent = case when p_settings ? 'maxCashierDiscountPercent' then (p_settings ->> 'maxCashierDiscountPercent')::numeric else max_cashier_discount_percent end,
    max_cashier_pay_out_usd = case when p_settings ? 'maxCashierPayOutUsd' then (p_settings ->> 'maxCashierPayOutUsd')::numeric else max_cashier_pay_out_usd end,
    require_open_shift = case when p_settings ? 'requireOpenShift' then (p_settings ->> 'requireOpenShift')::boolean else require_open_shift end,
    footer_en = case when p_settings ? 'footerEn' then nullif(btrim(p_settings ->> 'footerEn'), '') else footer_en end,
    footer_ar = case when p_settings ? 'footerAr' then nullif(btrim(p_settings ->> 'footerAr'), '') else footer_ar end,
    version = version + 1,
    updated_by = auth.uid(),
    updated_at = now()
  where id;

  return public.get_billing_settings();
exception
  when invalid_text_representation or numeric_value_out_of_range or check_violation then
    raise exception 'invalid_settings';
end;
$$;

create or replace function public.pos_record_cash_movement(
  p_shift_id uuid,
  p_kind text,
  p_currency text,
  p_amount numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_shift public.store_pos_shifts%rowtype;
  v_settings public.store_billing_settings%rowtype;
  v_summary jsonb;
  v_drawer numeric;
  v_paid_out_usd numeric;
  v_amount_usd numeric;
begin
  perform private.billing_require_staff();
  v_shift := private.billing_open_shift(p_shift_id);
  if p_kind not in ('pay_in', 'pay_out') then
    raise exception 'invalid_cash_movement';
  end if;
  if upper(coalesce(p_currency, '')) not in ('USD', v_shift.secondary_currency) then
    raise exception 'invalid_payment_currency';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    raise exception 'invalid_payment_amount';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 300 then
    raise exception 'cash_movement_reason_required';
  end if;
  -- Cashiers move cash only on their own shift. Admins may act on any shift.
  if not private.billing_is_admin() and v_shift.opened_by is distinct from auth.uid() then
    raise exception 'shift_not_yours';
  end if;

  if p_kind = 'pay_out' then
    -- Never take out more cash than the drawer should hold in that currency.
    v_summary := private.billing_shift_json(v_shift.id);
    v_drawer := case when upper(p_currency) = 'USD'
      then (v_summary ->> 'expectedUsd')::numeric
      else (v_summary ->> 'expectedSecondary')::numeric end;
    if round(p_amount, 2) > v_drawer then
      raise exception 'cash_out_exceeds_drawer';
    end if;

    -- A cashier's pay-outs on one shift are capped (USD equivalent); more needs an admin.
    if not private.billing_is_admin() then
      select * into v_settings from public.store_billing_settings where id;
      v_amount_usd := private.billing_to_usd(round(p_amount, 2), upper(p_currency), v_settings.exchange_rate);
      select coalesce(sum(private.billing_to_usd(movement.amount, movement.currency, v_settings.exchange_rate)), 0)
      into v_paid_out_usd
      from public.store_pos_cash_movements as movement
      where movement.shift_id = v_shift.id and movement.kind = 'pay_out' and movement.created_by = auth.uid();
      if v_paid_out_usd + v_amount_usd > v_settings.max_cashier_pay_out_usd + 0.005 then
        raise exception 'cash_out_limit_exceeded';
      end if;
    end if;
  end if;

  insert into public.store_pos_cash_movements (shift_id, kind, currency, amount, reason, created_by)
  values (v_shift.id, p_kind, upper(p_currency), round(p_amount, 2), btrim(p_reason), auth.uid());
  return private.billing_shift_json(v_shift.id);
end;
$$;

create or replace function public.pos_close_shift(
  p_shift_id uuid,
  p_counted_usd numeric,
  p_counted_secondary numeric,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_shift public.store_pos_shifts%rowtype;
  v_summary jsonb;
begin
  perform private.billing_require_staff();
  v_shift := private.billing_open_shift(p_shift_id);
  -- Cashiers close only the shift they opened. Admins may close any shift.
  if not private.billing_is_admin() and v_shift.opened_by is distinct from auth.uid() then
    raise exception 'shift_not_yours';
  end if;
  if coalesce(p_counted_usd, -1) < 0 or coalesce(p_counted_secondary, -1) < 0 then
    raise exception 'invalid_counted_cash';
  end if;
  v_summary := private.billing_shift_json(v_shift.id);
  update public.store_pos_shifts set
    status = 'closed',
    closed_by = auth.uid(),
    closed_at = now(),
    expected_usd = (v_summary ->> 'expectedUsd')::numeric,
    expected_secondary = (v_summary ->> 'expectedSecondary')::numeric,
    counted_usd = round(p_counted_usd, 2),
    counted_secondary = round(p_counted_secondary, 2),
    notes = nullif(btrim(coalesce(p_notes, '')), '')
  where id = v_shift.id;
  return private.billing_shift_json(v_shift.id);
end;
$$;

create or replace function public.pos_create_return(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_settings public.store_billing_settings%rowtype;
  v_shift public.store_pos_shifts%rowtype;
  v_invoice public.store_invoices%rowtype;
  v_key text;
  v_existing uuid;
  v_entry jsonb;
  v_line public.store_invoice_lines%rowtype;
  v_qty integer;
  v_refund numeric := 0;
  v_line_refund numeric;
  v_line_tax numeric;
  v_tax_refund numeric := 0;
  v_subtotal_refund numeric := 0;
  v_paid_refund numeric;
  v_tolerance numeric;
  v_note_id uuid;
  v_number bigint;
  v_display text;
  v_position integer := 0;
  v_restock boolean;
  v_serial text;
  v_serials jsonb;
  v_unit record;
  v_reason text;
  v_tender jsonb;
  v_currency text;
  v_amount numeric;
  v_remaining_qty integer;
  v_new_payment_status text;
begin
  perform private.billing_require_staff();
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload';
  end if;
  v_key := btrim(coalesce(p_payload ->> 'idempotency_key', ''));
  if char_length(v_key) not between 16 and 128 then
    raise exception 'idempotency_key_required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pos-return:' || v_key, 0));
  select id into v_existing from public.store_invoices where idempotency_key = v_key;
  if found then
    return private.billing_invoice_json(v_existing) || jsonb_build_object('replayed', true);
  end if;

  v_reason := btrim(coalesce(p_payload ->> 'reason', ''));
  if char_length(v_reason) not between 2 and 500 then
    raise exception 'return_reason_required';
  end if;
  v_restock := coalesce((p_payload ->> 'restock')::boolean, true);

  select * into v_settings from public.store_billing_settings where id;
  v_tolerance := private.billing_tolerance(v_settings);

  select * into v_invoice from public.store_invoices
  where id = (p_payload ->> 'invoice_id')::uuid and kind = 'invoice'
  for update;
  if not found then
    raise exception 'invoice_not_found';
  end if;
  if v_invoice.status not in ('paid', 'partial') then
    raise exception 'invoice_not_returnable';
  end if;

  if nullif(p_payload ->> 'shift_id', '') is not null then
    v_shift := private.billing_open_shift((p_payload ->> 'shift_id')::uuid);
  elsif v_settings.require_open_shift and v_invoice.channel = 'pos' then
    raise exception 'shift_required';
  end if;

  if jsonb_typeof(p_payload -> 'lines') <> 'array' or jsonb_array_length(p_payload -> 'lines') < 1 then
    raise exception 'invalid_items';
  end if;

  select n.number, n.display_number into v_number, v_display from private.billing_next_number('credit_note') as n;
  insert into public.store_invoices (
    kind, number, display_number, order_id, original_invoice_id, channel, status, customer_name,
    customer_tax_number, currency, secondary_currency, exchange_rate, subtotal, discount_total,
    tax_label, tax_rate, tax_inclusive, tax_total, total, paid_total, reason, shift_id, issued_by,
    idempotency_key
  ) values (
    'credit_note', v_number, v_display, v_invoice.order_id, v_invoice.id, v_invoice.channel, 'refunded',
    v_invoice.customer_name, v_invoice.customer_tax_number, v_invoice.currency,
    v_settings.secondary_currency, v_settings.exchange_rate, 0, 0, v_invoice.tax_label, v_invoice.tax_rate,
    v_invoice.tax_inclusive, 0, 0, 0, v_reason, v_shift.id, auth.uid(), v_key
  ) returning id into v_note_id;

  for v_entry in select value from jsonb_array_elements(p_payload -> 'lines') loop
    select * into v_line from public.store_invoice_lines
    where id = (v_entry ->> 'line_id')::uuid and invoice_id = v_invoice.id
    for update;
    if not found then
      raise exception 'invoice_line_not_found';
    end if;
    v_qty := (v_entry ->> 'quantity')::integer;
    if v_qty is null or v_qty < 1 or v_qty > v_line.quantity - v_line.returned_quantity then
      raise exception 'invalid_return_quantity';
    end if;

    v_remaining_qty := v_line.quantity - v_line.returned_quantity - v_qty;
    if v_remaining_qty = 0 then
      -- Last units of the line: refund whatever of its allocation is left.
      v_line_refund := v_line.allocated_total - coalesce((
        select sum(returned.allocated_total) from public.store_invoice_lines as returned
        where returned.original_line_id = v_line.id
      ), 0);
      v_line_tax := v_line.tax_total - coalesce((
        select sum(returned.tax_total) from public.store_invoice_lines as returned
        where returned.original_line_id = v_line.id
      ), 0);
    else
      v_line_refund := round(v_line.allocated_total * v_qty / v_line.quantity, 2);
      v_line_tax := round(v_line.tax_total * v_qty / v_line.quantity, 2);
    end if;

    v_serials := coalesce(v_entry -> 'serials', '[]'::jsonb);
    if jsonb_array_length(v_line.serials) > 0 then
      if jsonb_typeof(v_serials) <> 'array' or jsonb_array_length(v_serials) <> v_qty then
        raise exception 'serials_required';
      end if;
    end if;

    -- Serialized lines: every returned serial must be a unit sold on this
    -- invoice line and not already returned, whether or not it is restocked.
    if jsonb_array_length(v_line.serials) > 0 and v_line.variant_id is not null then
      for v_serial in select btrim(value) from jsonb_array_elements_text(v_serials) loop
        select assignment.id as assignment_id, assignment.serial_id
        into v_unit
        from private.store_order_serial_assignments as assignment
        join public.store_receiving_serials as serial on serial.id = assignment.serial_id
        where assignment.order_item_id = v_line.order_item_id
          and assignment.released_at is null
          and (lower(serial.serial_number) = lower(v_serial) or serial.imei1 = v_serial or serial.imei2 = v_serial)
        for update of assignment;
        if not found then
          raise exception 'serial_not_on_invoice';
        end if;
        update private.store_order_serial_assignments
        set released_at = now(), released_by = auth.uid(), release_reason = 'customer_return'
        where id = v_unit.assignment_id;
        -- Restocked units go back on sale; kept-aside units are marked returned.
        update public.store_receiving_serials
        set inventory_status = case when v_restock then 'in_stock' else 'returned' end
        where id = v_unit.serial_id;
      end loop;
    end if;

    if v_restock and v_line.variant_id is not null then
      update public.store_product_variants
      set stock_quantity = stock_quantity + v_qty, updated_at = now()
      where id = v_line.variant_id;
      insert into public.store_inventory_movements (
        product_id, variant_id, movement_type, quantity_delta, reference_type, reference_id, note, created_by
      ) values (
        v_line.product_id, v_line.variant_id, 'return', v_qty, 'credit_note', v_note_id::text,
        'Returned on ' || v_display || ' against ' || v_invoice.display_number, auth.uid()
      );
    end if;

    update public.store_invoice_lines set returned_quantity = returned_quantity + v_qty where id = v_line.id;

    insert into public.store_invoice_lines (
      invoice_id, position, order_item_id, original_line_id, product_id, variant_id, title, variant_title,
      sku, quantity, unit_price, unit_cost, discount_total, line_total, allocated_total, tax_total, serials
    ) values (
      v_note_id, v_position, v_line.order_item_id, v_line.id, v_line.product_id, v_line.variant_id,
      v_line.title, v_line.variant_title, v_line.sku, v_qty, v_line.unit_price, v_line.unit_cost,
      round(v_line.discount_total * v_qty / v_line.quantity, 2), v_line_refund, v_line_refund,
      greatest(v_line_tax, 0), v_serials
    );
    v_position := v_position + 1;
    v_refund := v_refund + v_line_refund;
    v_tax_refund := v_tax_refund + greatest(v_line_tax, 0);
    v_subtotal_refund := v_subtotal_refund + v_line.unit_price * v_qty;
  end loop;

  if v_invoice.credited_total + v_refund > v_invoice.total + 0.005 then
    raise exception 'refund_exceeds_invoice';
  end if;

  v_paid_refund := private.billing_validate_tenders(coalesce(p_payload -> 'refunds', '[]'::jsonb), v_settings, v_refund = 0);
  if abs(v_paid_refund - v_refund) > v_tolerance then
    raise exception 'refund_amount_mismatch';
  end if;

  for v_tender in select value from jsonb_array_elements(coalesce(p_payload -> 'refunds', '[]'::jsonb)) loop
    v_currency := upper(coalesce(v_tender ->> 'currency', 'USD'));
    v_amount := round((v_tender ->> 'amount')::numeric, 2);
    insert into public.store_invoice_payments (
      invoice_id, kind, method, currency, amount, amount_usd, exchange_rate, reference, shift_id, received_by
    ) values (
      v_note_id, 'refund', v_tender ->> 'method', v_currency, v_amount,
      private.billing_to_usd(v_amount, v_currency, v_settings.exchange_rate),
      case when v_currency = 'USD' then 1 else v_settings.exchange_rate end,
      nullif(left(btrim(coalesce(v_tender ->> 'reference', '')), 120), ''), v_shift.id, auth.uid()
    );
  end loop;

  update public.store_invoices set
    subtotal = v_subtotal_refund,
    discount_total = greatest(0, v_subtotal_refund - v_refund + case when tax_inclusive then 0 else v_tax_refund end),
    tax_total = v_tax_refund,
    total = v_refund,
    paid_total = v_refund
  where id = v_note_id;

  update public.store_invoices set
    credited_total = credited_total + v_refund,
    status = case
      when not exists (
        select 1 from public.store_invoice_lines
        where invoice_id = v_invoice.id and returned_quantity < quantity
      ) then 'refunded'
      else status
    end,
    version = version + 1,
    updated_at = now()
  where id = v_invoice.id;

  if v_invoice.order_id is not null then
    select case
      when not exists (
        select 1 from public.store_invoice_lines
        where invoice_id = v_invoice.id and returned_quantity < quantity
      ) then 'refunded'
      else 'partially_refunded'
    end into v_new_payment_status;
    update public.store_orders set payment_status = v_new_payment_status, version = version + 1
    where id = v_invoice.order_id and payment_status in ('paid', 'partially_refunded')
      and payment_status is distinct from v_new_payment_status;
    update public.store_sales set payment_status = v_new_payment_status
    where order_id = v_invoice.order_id and payment_status is distinct from v_new_payment_status;
    insert into public.store_order_audit_log (order_id, action, from_state, to_state, actor_user_id, actor_kind)
    values (v_invoice.order_id, 'refund_recorded', jsonb_build_object('invoice', v_invoice.display_number),
      jsonb_build_object('credit_note', v_display, 'amount', v_refund, 'payment_status', v_new_payment_status),
      auth.uid(), 'staff');
  end if;

  return private.billing_invoice_json(v_note_id) || jsonb_build_object('replayed', false);
end;
$$;
