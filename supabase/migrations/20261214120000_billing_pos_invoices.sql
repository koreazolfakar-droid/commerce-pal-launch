-- Billing: point of sale, invoices, credit notes, payments and cash shifts.
--
-- Design notes
-- * A POS sale is a normal store order (source = 'pos'). It is created and
--   walked through the existing order lifecycle
--   (private.update_store_order_status_impl) inside one transaction, so stock
--   reservation, serial/warranty handling, the store_sales row and analytics
--   behave exactly as they do for web orders.
-- * Walk-in customers are recorded by name only. No phone or address is
--   stored for a counter sale.
-- * Amounts are kept in the order currency (USD). Payments may be tendered in
--   USD or the secondary currency (LBP by default); each payment stores the
--   tendered amount, its currency, the rate used and the USD equivalent.
-- * Every write goes through SECURITY DEFINER functions that require dashboard
--   staff. Tables are readable by staff only and never writable directly.

-- ---------------------------------------------------------------------------
-- 1. Orders: POS payment methods and tax
-- ---------------------------------------------------------------------------

alter table public.store_orders drop constraint if exists store_orders_payment_method_check;
alter table public.store_orders add constraint store_orders_payment_method_check
  check (payment_method in ('cash', 'whish', 'card', 'transfer', 'mixed'));

alter table public.store_orders
  add column if not exists tax_total numeric(12,2) not null default 0;
alter table public.store_orders drop constraint if exists store_orders_tax_total_check;
alter table public.store_orders add constraint store_orders_tax_total_check check (tax_total >= 0);

alter table public.store_sales
  add column if not exists tax_total numeric(12,2) not null default 0;
alter table public.store_sales drop constraint if exists store_sales_tax_total_check;
alter table public.store_sales add constraint store_sales_tax_total_check check (tax_total >= 0);

-- Sales channel on the sales ledger, copied from the order on insert.
alter table public.store_sales
  add column if not exists source text not null default 'web';

create or replace function private.store_sales_copy_source()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  select coalesce(ord.source, new.source) into new.source
  from public.store_orders as ord where ord.id = new.order_id;
  return new;
end;
$$;
revoke all on function private.store_sales_copy_source() from public, anon, authenticated;

drop trigger if exists store_sales_copy_source on public.store_sales;
create trigger store_sales_copy_source
  before insert on public.store_sales
  for each row execute function private.store_sales_copy_source();

update public.store_sales as sale set source = ord.source
from public.store_orders as ord
where ord.id = sale.order_id and sale.source is distinct from ord.source;

-- Counter sales to walk-in customers carry no phone number. Every other
-- order still needs one: the NOT NULL rule becomes a check that exempts POS.
-- When the customer PII encryption migration is present the encrypted column
-- also satisfies the check, so this works before or after that rollout.
do $$
declare
  v_table text;
  v_has_enc boolean;
begin
  foreach v_table in array array['store_orders', 'store_sales'] loop
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = v_table and column_name = 'customer_phone_enc'
    ) into v_has_enc;
    execute format('alter table public.%I alter column customer_phone drop not null', v_table);
    execute format('alter table public.%I drop constraint if exists %I', v_table, v_table || '_customer_phone_present');
    execute format(
      'alter table public.%I add constraint %I check (source = %L or customer_phone is not null%s)',
      v_table,
      v_table || '_customer_phone_present',
      'pos',
      case when v_has_enc then ' or customer_phone_enc is not null' else '' end
    );
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Billing settings (single row)
-- ---------------------------------------------------------------------------

create table if not exists public.store_billing_settings (
  id boolean primary key default true check (id),
  business_name text check (business_name is null or char_length(business_name) <= 160),
  tax_number text check (tax_number is null or char_length(tax_number) <= 60),
  business_address text check (business_address is null or char_length(business_address) <= 300),
  business_phone text check (business_phone is null or char_length(business_phone) <= 40),
  secondary_currency text not null default 'LBP' check (secondary_currency ~ '^[A-Z]{3}$' and secondary_currency <> 'USD'),
  exchange_rate numeric(14,4) not null default 89500 check (exchange_rate > 0 and exchange_rate < 100000000),
  secondary_rounding numeric(14,2) not null default 1000 check (secondary_rounding >= 0 and secondary_rounding <= 1000000),
  tax_enabled boolean not null default false,
  tax_rate numeric(5,2) not null default 11 check (tax_rate >= 0 and tax_rate <= 100),
  tax_inclusive boolean not null default false,
  tax_label text not null default 'TVA' check (char_length(btrim(tax_label)) between 1 and 24),
  invoice_prefix text not null default 'INV' check (invoice_prefix ~ '^[A-Z0-9]{1,8}$'),
  credit_note_prefix text not null default 'CN' check (credit_note_prefix ~ '^[A-Z0-9]{1,8}$'),
  max_cashier_discount_percent numeric(5,2) not null default 20
    check (max_cashier_discount_percent >= 0 and max_cashier_discount_percent <= 100),
  require_open_shift boolean not null default true,
  footer_en text check (footer_en is null or char_length(footer_en) <= 500),
  footer_ar text check (footer_ar is null or char_length(footer_ar) <= 500),
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.store_billing_settings (id) values (true) on conflict (id) do nothing;

alter table public.store_billing_settings enable row level security;
revoke all on public.store_billing_settings from public, anon, authenticated;
grant select on public.store_billing_settings to authenticated;
drop policy if exists store_billing_settings_staff_read on public.store_billing_settings;
create policy store_billing_settings_staff_read on public.store_billing_settings
  for select to authenticated using ((select private.is_dashboard_staff()));

-- ---------------------------------------------------------------------------
-- 3. Cash shifts
-- ---------------------------------------------------------------------------

create table if not exists public.store_pos_shifts (
  id uuid primary key default gen_random_uuid(),
  shift_number bigint generated always as identity unique,
  register_label text not null default 'Main' check (char_length(btrim(register_label)) between 1 and 40),
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_by uuid not null references auth.users(id) on delete restrict,
  opened_at timestamptz not null default now(),
  opening_usd numeric(12,2) not null default 0 check (opening_usd >= 0),
  opening_secondary numeric(16,2) not null default 0 check (opening_secondary >= 0),
  secondary_currency text not null,
  closed_by uuid references auth.users(id) on delete restrict,
  closed_at timestamptz,
  expected_usd numeric(12,2),
  expected_secondary numeric(16,2),
  counted_usd numeric(12,2) check (counted_usd is null or counted_usd >= 0),
  counted_secondary numeric(16,2) check (counted_secondary is null or counted_secondary >= 0),
  notes text check (notes is null or char_length(notes) <= 1000),
  check (
    (status = 'open' and closed_at is null and closed_by is null)
    or (status = 'closed' and closed_at is not null and closed_by is not null
        and counted_usd is not null and counted_secondary is not null)
  )
);
create unique index if not exists store_pos_shifts_one_open_per_register
  on public.store_pos_shifts (lower(register_label)) where status = 'open';
create index if not exists store_pos_shifts_opened_at on public.store_pos_shifts (opened_at desc);

create table if not exists public.store_pos_cash_movements (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.store_pos_shifts(id) on delete restrict,
  kind text not null check (kind in ('pay_in', 'pay_out')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount numeric(16,2) not null check (amount > 0),
  reason text not null check (char_length(btrim(reason)) between 2 and 300),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists store_pos_cash_movements_shift on public.store_pos_cash_movements (shift_id);

-- ---------------------------------------------------------------------------
-- 4. Invoices, lines and payments
-- ---------------------------------------------------------------------------

create sequence if not exists public.store_invoice_number_seq start 1;
create sequence if not exists public.store_credit_note_number_seq start 1;

create table if not exists public.store_invoices (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('invoice', 'credit_note')),
  number bigint not null,
  display_number text not null unique,
  order_id uuid references public.store_orders(id) on delete restrict,
  original_invoice_id uuid references public.store_invoices(id) on delete restrict,
  channel text not null check (channel in ('pos', 'web')),
  status text not null check (status in ('unpaid', 'partial', 'paid', 'refunded', 'void')),
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 120),
  customer_tax_number text check (customer_tax_number is null or char_length(customer_tax_number) <= 60),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  secondary_currency text check (secondary_currency is null or secondary_currency ~ '^[A-Z]{3}$'),
  exchange_rate numeric(14,4) check (exchange_rate is null or exchange_rate > 0),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  discount_total numeric(12,2) not null default 0 check (discount_total >= 0),
  shipping_total numeric(12,2) not null default 0 check (shipping_total >= 0),
  tax_label text,
  tax_rate numeric(5,2) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  tax_inclusive boolean not null default false,
  tax_total numeric(12,2) not null default 0 check (tax_total >= 0),
  total numeric(12,2) not null check (total >= 0),
  paid_total numeric(12,2) not null default 0 check (paid_total >= 0),
  credited_total numeric(12,2) not null default 0 check (credited_total >= 0),
  change_total numeric(12,2) not null default 0 check (change_total >= 0),
  notes text check (notes is null or char_length(notes) <= 1000),
  reason text check (reason is null or char_length(reason) <= 500),
  shift_id uuid references public.store_pos_shifts(id) on delete restrict,
  issued_by uuid references auth.users(id) on delete set null,
  issued_at timestamptz not null default now(),
  idempotency_key text unique check (idempotency_key is null or char_length(idempotency_key) between 16 and 128),
  voided_by uuid references auth.users(id) on delete set null,
  voided_at timestamptz,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, number),
  check ((kind = 'credit_note') = (original_invoice_id is not null)),
  check (credited_total <= total)
);
create unique index if not exists store_invoices_one_live_per_order
  on public.store_invoices (order_id)
  where kind = 'invoice' and status <> 'void' and order_id is not null;
create index if not exists store_invoices_issued_at on public.store_invoices (issued_at desc, id desc);
create index if not exists store_invoices_original on public.store_invoices (original_invoice_id) where original_invoice_id is not null;
create index if not exists store_invoices_shift on public.store_invoices (shift_id) where shift_id is not null;

create table if not exists public.store_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.store_invoices(id) on delete restrict,
  position integer not null check (position >= 0),
  order_item_id uuid references public.store_order_items(id) on delete restrict,
  original_line_id uuid references public.store_invoice_lines(id) on delete restrict,
  product_id uuid,
  variant_id uuid,
  title text not null,
  variant_title text,
  sku text,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  discount_total numeric(12,2) not null default 0 check (discount_total >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  -- Share of the invoice total (after cart discount and tax) that this line
  -- represents; the sum over lines equals the invoice total. Refunds use it.
  allocated_total numeric(12,2) not null check (allocated_total >= 0),
  tax_total numeric(12,2) not null default 0 check (tax_total >= 0),
  returned_quantity integer not null default 0 check (returned_quantity >= 0),
  serials jsonb not null default '[]'::jsonb check (jsonb_typeof(serials) = 'array'),
  check (returned_quantity <= quantity),
  unique (invoice_id, position)
);
create index if not exists store_invoice_lines_invoice on public.store_invoice_lines (invoice_id);

create table if not exists public.store_invoice_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.store_invoices(id) on delete restrict,
  kind text not null check (kind in ('payment', 'change', 'refund')),
  method text not null check (method in ('cash', 'card', 'whish', 'transfer')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount numeric(16,2) not null check (amount > 0),
  amount_usd numeric(12,2) not null check (amount_usd >= 0),
  exchange_rate numeric(14,4) not null check (exchange_rate > 0),
  reference text check (reference is null or char_length(reference) <= 120),
  shift_id uuid references public.store_pos_shifts(id) on delete restrict,
  received_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind = 'payment' or method = 'cash' or kind = 'refund')
);
create index if not exists store_invoice_payments_invoice on public.store_invoice_payments (invoice_id);
create index if not exists store_invoice_payments_shift on public.store_invoice_payments (shift_id) where shift_id is not null;

do $$
declare
  t text;
begin
  foreach t in array array[
    'store_pos_shifts', 'store_pos_cash_movements', 'store_invoices',
    'store_invoice_lines', 'store_invoice_payments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_staff_read', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select private.is_dashboard_staff()))',
      t || '_staff_read', t
    );
  end loop;
end;
$$;

revoke all on sequence public.store_invoice_number_seq, public.store_credit_note_number_seq
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Helpers
-- ---------------------------------------------------------------------------

create or replace function private.billing_require_staff()
returns void
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  if not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;
end;
$$;

create or replace function private.billing_is_admin()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select private.is_dashboard_admin();
$$;

-- Converts an amount tendered in p_currency to USD using the settings rate.
create or replace function private.billing_to_usd(p_amount numeric, p_currency text, p_rate numeric)
returns numeric
language sql
immutable
set search_path to ''
as $$
  select case when p_currency = 'USD' then round(p_amount, 2) else round(p_amount / p_rate, 2) end;
$$;

-- Converts USD to the secondary currency, rounded to the cash rounding step.
create or replace function private.billing_from_usd(p_usd numeric, p_rate numeric, p_step numeric)
returns numeric
language sql
immutable
set search_path to ''
as $$
  select case
    when coalesce(p_step, 0) <= 0 then round(p_usd * p_rate, 2)
    else round(p_usd * p_rate / p_step) * p_step
  end;
$$;

create or replace function private.billing_invoice_json(p_invoice_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object(
    'id', invoice.id,
    'kind', invoice.kind,
    'number', invoice.display_number,
    'orderId', invoice.order_id,
    'orderNumber', ord.public_order_number,
    'originalInvoiceId', invoice.original_invoice_id,
    'originalNumber', original.display_number,
    'channel', invoice.channel,
    'status', invoice.status,
    'customerName', invoice.customer_name,
    'customerTaxNumber', invoice.customer_tax_number,
    'currency', invoice.currency,
    'secondaryCurrency', invoice.secondary_currency,
    'exchangeRate', invoice.exchange_rate,
    'subtotal', invoice.subtotal,
    'discountTotal', invoice.discount_total,
    'shippingTotal', invoice.shipping_total,
    'taxLabel', invoice.tax_label,
    'taxRate', invoice.tax_rate,
    'taxInclusive', invoice.tax_inclusive,
    'taxTotal', invoice.tax_total,
    'total', invoice.total,
    'paidTotal', invoice.paid_total,
    'creditedTotal', invoice.credited_total,
    'changeTotal', invoice.change_total,
    'notes', invoice.notes,
    'reason', invoice.reason,
    'shiftId', invoice.shift_id,
    'issuedAt', invoice.issued_at,
    'issuedBy', invoice.issued_by,
    'version', invoice.version,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', line.id,
        'position', line.position,
        'productId', line.product_id,
        'variantId', line.variant_id,
        'title', line.title,
        'variantTitle', line.variant_title,
        'sku', line.sku,
        'quantity', line.quantity,
        'unitPrice', line.unit_price,
        'discountTotal', line.discount_total,
        'lineTotal', line.line_total,
        'allocatedTotal', line.allocated_total,
        'taxTotal', line.tax_total,
        'returnedQuantity', line.returned_quantity,
        'serials', line.serials,
        'refundedTotal', coalesce((
          select sum(returned.allocated_total) from public.store_invoice_lines as returned
          where returned.original_line_id = line.id
        ), 0),
        'refundedTax', coalesce((
          select sum(returned.tax_total) from public.store_invoice_lines as returned
          where returned.original_line_id = line.id
        ), 0),
        'returnedSerials', coalesce((
          select jsonb_agg(serial_value)
          from public.store_invoice_lines as returned,
            jsonb_array_elements(returned.serials) as serial_value
          where returned.original_line_id = line.id
        ), '[]'::jsonb)
      ) order by line.position)
      from public.store_invoice_lines as line
      where line.invoice_id = invoice.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', payment.id,
        'kind', payment.kind,
        'method', payment.method,
        'currency', payment.currency,
        'amount', payment.amount,
        'amountUsd', payment.amount_usd,
        'exchangeRate', payment.exchange_rate,
        'reference', payment.reference,
        'createdAt', payment.created_at
      ) order by payment.created_at, payment.id)
      from public.store_invoice_payments as payment
      where payment.invoice_id = invoice.id
    ), '[]'::jsonb),
    'creditNotes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', note.id, 'number', note.display_number, 'total', note.total, 'issuedAt', note.issued_at
      ) order by note.issued_at)
      from public.store_invoices as note
      where note.original_invoice_id = invoice.id
    ), '[]'::jsonb)
  )
  from public.store_invoices as invoice
  left join public.store_orders as ord on ord.id = invoice.order_id
  left join public.store_invoices as original on original.id = invoice.original_invoice_id
  where invoice.id = p_invoice_id;
$$;

create or replace function private.billing_next_number(p_kind text)
returns table (number bigint, display_number text)
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_number bigint;
  v_prefix text;
begin
  if p_kind = 'invoice' then
    v_number := nextval('public.store_invoice_number_seq');
    select invoice_prefix into v_prefix from public.store_billing_settings where id;
  else
    v_number := nextval('public.store_credit_note_number_seq');
    select credit_note_prefix into v_prefix from public.store_billing_settings where id;
  end if;
  number := v_number;
  display_number := coalesce(v_prefix, upper(p_kind)) || '-' || lpad(v_number::text, 6, '0');
  return next;
end;
$$;

-- Validates tenders and returns their USD total. Raises on bad input.
-- Each tender: {method, currency, amount, reference?}
create or replace function private.billing_validate_tenders(
  p_tenders jsonb,
  p_settings public.store_billing_settings,
  p_allow_empty boolean
)
returns numeric
language plpgsql
stable
set search_path to ''
as $$
declare
  v_tender jsonb;
  v_method text;
  v_currency text;
  v_amount numeric;
  v_total numeric := 0;
begin
  if p_tenders is null or jsonb_typeof(p_tenders) <> 'array' then
    raise exception 'invalid_payments';
  end if;
  if jsonb_array_length(p_tenders) = 0 and not p_allow_empty then
    raise exception 'payment_required';
  end if;
  if jsonb_array_length(p_tenders) > 10 then
    raise exception 'invalid_payments';
  end if;
  for v_tender in select value from jsonb_array_elements(p_tenders) loop
    v_method := v_tender ->> 'method';
    v_currency := upper(coalesce(v_tender ->> 'currency', 'USD'));
    begin
      v_amount := (v_tender ->> 'amount')::numeric;
    exception when others then
      raise exception 'invalid_payment_amount';
    end;
    if v_method not in ('cash', 'card', 'whish', 'transfer') then
      raise exception 'invalid_payment_method';
    end if;
    if v_currency not in ('USD', p_settings.secondary_currency) then
      raise exception 'invalid_payment_currency';
    end if;
    if v_amount is null or v_amount <= 0 or v_amount > 1000000000000 then
      raise exception 'invalid_payment_amount';
    end if;
    if v_tender ? 'reference' and char_length(coalesce(v_tender ->> 'reference', '')) > 120 then
      raise exception 'invalid_payment_reference';
    end if;
    v_total := v_total + private.billing_to_usd(v_amount, v_currency, p_settings.exchange_rate);
  end loop;
  return v_total;
end;
$$;

create or replace function private.billing_tolerance(p_settings public.store_billing_settings)
returns numeric
language sql
immutable
set search_path to ''
as $$
  select greatest(0.01, round(coalesce(p_settings.secondary_rounding, 0) / p_settings.exchange_rate, 2));
$$;

create or replace function private.billing_open_shift(p_shift_id uuid)
returns public.store_pos_shifts
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_shift public.store_pos_shifts%rowtype;
begin
  select * into v_shift from public.store_pos_shifts where id = p_shift_id for update;
  if not found then
    raise exception 'shift_not_found';
  end if;
  if v_shift.status <> 'open' then
    raise exception 'shift_closed';
  end if;
  return v_shift;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Settings
-- ---------------------------------------------------------------------------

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
    require_open_shift = case when p_settings ? 'requireOpenShift' then (p_settings ->> 'requireOpenShift')::boolean else require_open_shift end,
    footer_en = case when p_settings ? 'footerEn' then nullif(btrim(p_settings ->> 'footerEn'), '') else footer_en end,
    footer_ar = case when p_settings ? 'footerAr' then nullif(btrim(p_settings ->> 'footerAr'), '') else footer_ar end,
    version = version + 1,
    updated_by = auth.uid(),
    updated_at = now()
  where id;

  return public.get_billing_settings();
exception
  when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'invalid_settings';
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Shifts
-- ---------------------------------------------------------------------------

create or replace function private.billing_shift_json(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v public.store_pos_shifts%rowtype;
  v_cash_usd numeric;
  v_cash_secondary numeric;
begin
  select * into v from public.store_pos_shifts where id = p_shift_id;
  if not found then
    return null;
  end if;

  select
    coalesce(sum(case when payment.currency = 'USD' then
      case payment.kind when 'payment' then payment.amount else -payment.amount end end), 0),
    coalesce(sum(case when payment.currency <> 'USD' then
      case payment.kind when 'payment' then payment.amount else -payment.amount end end), 0)
  into v_cash_usd, v_cash_secondary
  from public.store_invoice_payments as payment
  where payment.shift_id = v.id and payment.method = 'cash';

  select
    v_cash_usd + coalesce(sum(case when movement.currency = 'USD' then
      case movement.kind when 'pay_in' then movement.amount else -movement.amount end end), 0),
    v_cash_secondary + coalesce(sum(case when movement.currency <> 'USD' then
      case movement.kind when 'pay_in' then movement.amount else -movement.amount end end), 0)
  into v_cash_usd, v_cash_secondary
  from public.store_pos_cash_movements as movement
  where movement.shift_id = v.id;

  return jsonb_build_object(
    'id', v.id,
    'number', v.shift_number,
    'registerLabel', v.register_label,
    'status', v.status,
    'openedBy', v.opened_by,
    'openedAt', v.opened_at,
    'openingUsd', v.opening_usd,
    'openingSecondary', v.opening_secondary,
    'secondaryCurrency', v.secondary_currency,
    'closedAt', v.closed_at,
    'countedUsd', v.counted_usd,
    'countedSecondary', v.counted_secondary,
    'expectedUsd', coalesce(v.expected_usd, v.opening_usd + v_cash_usd),
    'expectedSecondary', coalesce(v.expected_secondary, v.opening_secondary + v_cash_secondary),
    'notes', v.notes,
    'salesCount', (select count(*) from public.store_invoices where shift_id = v.id and kind = 'invoice'),
    'returnsCount', (select count(*) from public.store_invoices where shift_id = v.id and kind = 'credit_note'),
    'salesTotal', (select coalesce(sum(total), 0) from public.store_invoices where shift_id = v.id and kind = 'invoice'),
    'returnsTotal', (select coalesce(sum(total), 0) from public.store_invoices where shift_id = v.id and kind = 'credit_note'),
    'byMethod', coalesce((
      select jsonb_agg(jsonb_build_object('method', grouped.method, 'currency', grouped.currency,
        'kind', grouped.kind, 'amount', grouped.amount, 'amountUsd', grouped.amount_usd)
        order by grouped.method, grouped.currency, grouped.kind)
      from (
        select payment.method, payment.currency, payment.kind,
          sum(payment.amount) as amount, sum(payment.amount_usd) as amount_usd
        from public.store_invoice_payments as payment
        where payment.shift_id = v.id
        group by payment.method, payment.currency, payment.kind
      ) as grouped
    ), '[]'::jsonb),
    'cashMovements', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'currency', m.currency,
        'amount', m.amount, 'reason', m.reason, 'createdAt', m.created_at) order by m.created_at)
      from public.store_pos_cash_movements as m where m.shift_id = v.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.pos_current_shift(p_register_label text default 'Main')
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_id uuid;
begin
  perform private.billing_require_staff();
  select id into v_id from public.store_pos_shifts
  where status = 'open' and lower(register_label) = lower(btrim(coalesce(p_register_label, 'Main')))
  limit 1;
  return private.billing_shift_json(v_id);
end;
$$;

create or replace function public.pos_open_shift(
  p_register_label text,
  p_opening_usd numeric,
  p_opening_secondary numeric
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_settings public.store_billing_settings%rowtype;
  v_label text := btrim(coalesce(p_register_label, 'Main'));
  v_id uuid;
begin
  perform private.billing_require_staff();
  if char_length(v_label) not between 1 and 40 then
    raise exception 'invalid_register';
  end if;
  if coalesce(p_opening_usd, -1) < 0 or coalesce(p_opening_secondary, -1) < 0 then
    raise exception 'invalid_opening_cash';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pos-shift:' || lower(v_label), 0));
  if exists (select 1 from public.store_pos_shifts where status = 'open' and lower(register_label) = lower(v_label)) then
    raise exception 'shift_already_open';
  end if;
  select * into v_settings from public.store_billing_settings where id;
  insert into public.store_pos_shifts (register_label, opened_by, opening_usd, opening_secondary, secondary_currency)
  values (v_label, auth.uid(), round(p_opening_usd, 2), round(p_opening_secondary, 2), v_settings.secondary_currency)
  returning id into v_id;
  return private.billing_shift_json(v_id);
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

create or replace function public.pos_shift_summary(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  perform private.billing_require_staff();
  return private.billing_shift_json(p_shift_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Catalog lookup for the register (barcode, SKU, serial/IMEI or name)
-- ---------------------------------------------------------------------------

create or replace function public.pos_catalog_search(p_query text, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_pattern text;
begin
  perform private.billing_require_staff();
  if char_length(v_query) < 1 or char_length(v_query) > 120 then
    return '[]'::jsonb;
  end if;
  v_pattern := '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return coalesce((
    select jsonb_agg(row_json order by rank, title)
    from (
      select distinct on (variant.id)
        jsonb_build_object(
          'productId', product.id,
          'variantId', variant.id,
          'title', product.title,
          'titleAr', product.title_ar,
          'variantTitle', variant.title,
          'sku', coalesce(variant.sku, product.sku),
          'barcode', coalesce(variant.barcode, product.barcode),
          'price', variant.price,
          'currency', product.currency,
          'stock', variant.stock_quantity,
          'trackInventory', variant.track_inventory,
          'allowBackorder', variant.allow_backorder,
          'serialTracking', product.serial_tracking,
          'imageUrl', coalesce(variant.image_url, (
            select image.url from public.store_product_images as image
            where image.product_id = product.id
            order by image.is_primary desc, image.sort_order, image.id limit 1
          )),
          'matchedSerial', matched.serial_value
        ) as row_json,
        case
          when matched.serial_value is not null then 0
          when lower(coalesce(variant.barcode, '')) = lower(v_query) or lower(coalesce(product.barcode, '')) = lower(v_query) then 1
          when lower(coalesce(variant.sku, '')) = lower(v_query) or lower(coalesce(product.sku, '')) = lower(v_query) then 2
          else 3
        end as rank,
        product.title as title
      from public.store_product_variants as variant
      join public.store_products as product on product.id = variant.product_id
      left join lateral (
        select coalesce(
          case when lower(serial.serial_number) = lower(v_query) then serial.serial_number end,
          case when serial.imei1 = v_query then serial.imei1 end,
          case when serial.imei2 = v_query then serial.imei2 end
        ) as serial_value
        from public.store_receiving_serials as serial
        join public.store_receiving_items as receiving_item on receiving_item.id = serial.receiving_item_id
        join public.store_purchase_order_items as po_item on po_item.id = receiving_item.purchase_order_item_id
        where product.serial_tracking
          and po_item.variant_id = variant.id
          and serial.inventory_status = 'in_stock'
          and (lower(serial.serial_number) = lower(v_query) or serial.imei1 = v_query or serial.imei2 = v_query)
        limit 1
      ) as matched on true
      where variant.is_active
        and product.status = 'active'
        and (
          matched.serial_value is not null
          or lower(coalesce(variant.barcode, '')) = lower(v_query)
          or lower(coalesce(product.barcode, '')) = lower(v_query)
          or lower(coalesce(variant.sku, '')) = lower(v_query)
          or lower(coalesce(product.sku, '')) = lower(v_query)
          or product.title ilike v_pattern
          or coalesce(product.title_ar, '') ilike v_pattern
          or variant.title ilike v_pattern
          or coalesce(variant.sku, '') ilike v_pattern
        )
      order by variant.id
    ) as found
    limit v_limit
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. POS sale
-- ---------------------------------------------------------------------------
-- payload:
-- {
--   idempotency_key, shift_id, customer_name?, customer_tax_number?, notes?,
--   items: [{ variant_id, quantity, discount?, serials?: [identifier] }],
--   cart_discount?, expected_total,
--   payments: [{ method, currency, amount, reference? }],
--   change_currency?: 'USD' | secondary
-- }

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
  delete from pg_temp.pos_sale_lines;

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

-- ---------------------------------------------------------------------------
-- 10. Returns (credit notes)
-- ---------------------------------------------------------------------------
-- payload:
-- {
--   idempotency_key, invoice_id, shift_id?, reason,
--   lines: [{ line_id, quantity, serials?: [identifier] }],
--   restock?: true,
--   refunds: [{ method, currency, amount, reference? }]
-- }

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

    if v_restock and v_line.variant_id is not null then
      if jsonb_array_length(v_line.serials) > 0 then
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
          update public.store_receiving_serials set inventory_status = 'in_stock' where id = v_unit.serial_id;
        end loop;
      end if;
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

-- ---------------------------------------------------------------------------
-- 11. Invoices for web orders and payments against invoices
-- ---------------------------------------------------------------------------

create or replace function public.issue_order_invoice(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_order public.store_orders%rowtype;
  v_settings public.store_billing_settings%rowtype;
  v_existing uuid;
  v_invoice_id uuid;
  v_number bigint;
  v_display text;
  v_tax numeric := 0;
  v_item record;
  v_position integer := 0;
  v_allocated numeric;
  v_allocated_sum numeric := 0;
  v_line_count integer;
  v_items_total numeric;
  v_status text;
  v_paid numeric := 0;
begin
  perform private.billing_require_staff();
  select * into v_order from public.store_orders where id = p_order_id for update;
  if not found then
    raise exception 'order not found';
  end if;
  select id into v_existing from public.store_invoices
  where order_id = p_order_id and kind = 'invoice' and status <> 'void';
  if found then
    return private.billing_invoice_json(v_existing);
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'order_cancelled';
  end if;

  select * into v_settings from public.store_billing_settings where id;
  -- Web prices are final; tax can only be shown as the included portion.
  if v_settings.tax_enabled and v_settings.tax_inclusive and v_settings.tax_rate > 0 then
    v_tax := round(v_order.total - v_order.total / (1 + v_settings.tax_rate / 100), 2);
  end if;

  v_status := case v_order.payment_status
    when 'paid' then 'paid'
    when 'refunded' then 'refunded'
    when 'partially_refunded' then 'paid'
    else 'unpaid'
  end;
  if v_status in ('paid', 'refunded') then
    v_paid := v_order.total;
  end if;

  select n.number, n.display_number into v_number, v_display from private.billing_next_number('invoice') as n;
  insert into public.store_invoices (
    kind, number, display_number, order_id, channel, status, customer_name, currency,
    secondary_currency, exchange_rate, subtotal, discount_total, shipping_total, tax_label, tax_rate,
    tax_inclusive, tax_total, total, paid_total, issued_by
  ) values (
    'invoice', v_number, v_display, v_order.id, case when v_order.source = 'pos' then 'pos' else 'web' end,
    v_status, left(coalesce(nullif(btrim(v_order.customer_name), ''), 'Customer'), 120), v_order.currency,
    v_settings.secondary_currency, v_settings.exchange_rate, v_order.subtotal, v_order.discount_total,
    v_order.shipping_total, case when v_tax > 0 then v_settings.tax_label end,
    case when v_tax > 0 then v_settings.tax_rate else 0 end, v_tax > 0, v_tax, v_order.total, v_paid, auth.uid()
  ) returning id into v_invoice_id;

  select count(*), coalesce(sum(line_total), 0) into v_line_count, v_items_total
  from public.store_order_items where order_id = v_order.id;
  for v_item in
    select item.*, coalesce(variant.average_cost, 0) as unit_cost
    from public.store_order_items as item
    left join public.store_product_variants as variant on variant.id = item.variant_id
    where item.order_id = v_order.id
    order by item.created_at, item.id
  loop
    if v_position = v_line_count - 1 then
      v_allocated := v_order.total - v_allocated_sum;
    elsif v_items_total > 0 then
      v_allocated := round(v_order.total * v_item.line_total / v_items_total, 2);
    else
      v_allocated := 0;
    end if;
    v_allocated_sum := v_allocated_sum + v_allocated;
    insert into public.store_invoice_lines (
      invoice_id, position, order_item_id, product_id, variant_id, title, variant_title, sku, quantity,
      unit_price, unit_cost, discount_total, line_total, allocated_total, tax_total
    ) values (
      v_invoice_id, v_position, v_item.id, v_item.product_id, v_item.variant_id, v_item.title,
      v_item.variant_title, v_item.sku, v_item.quantity, v_item.unit_price, v_item.unit_cost, 0,
      v_item.line_total, greatest(v_allocated, 0),
      case when v_order.total > 0 then round(v_tax * greatest(v_allocated, 0) / v_order.total, 2) else 0 end
    );
    v_position := v_position + 1;
  end loop;

  if v_paid > 0 then
    insert into public.store_invoice_payments (
      invoice_id, kind, method, currency, amount, amount_usd, exchange_rate, reference, received_by
    ) values (
      v_invoice_id, 'payment',
      case when v_order.payment_method in ('cash', 'card', 'whish', 'transfer') then v_order.payment_method else 'cash' end,
      'USD', v_paid, v_paid, 1, 'Recorded from order payment status', auth.uid()
    );
  end if;

  return private.billing_invoice_json(v_invoice_id);
end;
$$;

create or replace function public.record_invoice_payment(p_invoice_id uuid, p_payments jsonb, p_shift_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_invoice public.store_invoices%rowtype;
  v_settings public.store_billing_settings%rowtype;
  v_shift public.store_pos_shifts%rowtype;
  v_paid numeric;
  v_due numeric;
  v_tolerance numeric;
  v_tender jsonb;
  v_currency text;
  v_amount numeric;
  v_status text;
begin
  perform private.billing_require_staff();
  select * into v_invoice from public.store_invoices where id = p_invoice_id and kind = 'invoice' for update;
  if not found then
    raise exception 'invoice_not_found';
  end if;
  if v_invoice.status not in ('unpaid', 'partial') then
    raise exception 'invoice_not_payable';
  end if;
  select * into v_settings from public.store_billing_settings where id;
  v_tolerance := private.billing_tolerance(v_settings);
  if p_shift_id is not null then
    v_shift := private.billing_open_shift(p_shift_id);
  end if;

  v_paid := private.billing_validate_tenders(p_payments, v_settings, false);
  v_due := v_invoice.total - v_invoice.paid_total;
  if v_paid > v_due + v_tolerance then
    raise exception 'payment_exceeds_balance';
  end if;

  for v_tender in select value from jsonb_array_elements(p_payments) loop
    v_currency := upper(coalesce(v_tender ->> 'currency', 'USD'));
    v_amount := round((v_tender ->> 'amount')::numeric, 2);
    insert into public.store_invoice_payments (
      invoice_id, kind, method, currency, amount, amount_usd, exchange_rate, reference, shift_id, received_by
    ) values (
      v_invoice.id, 'payment', v_tender ->> 'method', v_currency, v_amount,
      private.billing_to_usd(v_amount, v_currency, v_settings.exchange_rate),
      case when v_currency = 'USD' then 1 else v_settings.exchange_rate end,
      nullif(left(btrim(coalesce(v_tender ->> 'reference', '')), 120), ''), v_shift.id, auth.uid()
    );
  end loop;

  v_status := case when v_invoice.paid_total + v_paid >= v_invoice.total - v_tolerance then 'paid' else 'partial' end;
  update public.store_invoices set
    paid_total = least(total, paid_total + v_paid),
    status = v_status,
    version = version + 1,
    updated_at = now()
  where id = v_invoice.id;

  if v_status = 'paid' and v_invoice.order_id is not null then
    update public.store_orders set payment_status = 'paid', version = version + 1
    where id = v_invoice.order_id and payment_status = 'unpaid';
    if found then
      update public.store_sales set payment_status = 'paid' where order_id = v_invoice.order_id;
      insert into public.store_order_audit_log (order_id, action, from_state, to_state, actor_user_id, actor_kind)
      values (v_invoice.order_id, 'payment_status_changed', jsonb_build_object('payment_status', 'unpaid'),
        jsonb_build_object('payment_status', 'paid', 'invoice', v_invoice.display_number), auth.uid(), 'staff');
    end if;
  end if;

  return private.billing_invoice_json(v_invoice.id);
end;
$$;

create or replace function public.void_invoice(p_invoice_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_invoice public.store_invoices%rowtype;
begin
  perform private.billing_require_staff();
  if not private.billing_is_admin() then
    raise exception 'admin_required';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 500 then
    raise exception 'void_reason_required';
  end if;
  select * into v_invoice from public.store_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'invoice_not_found';
  end if;
  -- POS sales are reversed with a return so stock and cash stay balanced.
  if v_invoice.kind <> 'invoice' or v_invoice.channel = 'pos' or v_invoice.paid_total > 0 or v_invoice.status = 'void' then
    raise exception 'invoice_not_voidable';
  end if;
  update public.store_invoices set
    status = 'void', voided_at = now(), voided_by = auth.uid(), reason = btrim(p_reason),
    version = version + 1, updated_at = now()
  where id = v_invoice.id;
  return private.billing_invoice_json(v_invoice.id);
end;
$$;

create or replace function public.get_invoice(p_invoice_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  perform private.billing_require_staff();
  return private.billing_invoice_json(p_invoice_id);
end;
$$;

create or replace function public.list_invoices(
  p_search text default null,
  p_kind text default null,
  p_status text default null,
  p_channel text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  perform private.billing_require_staff();
  return (
    with filtered as (
      select invoice.*, ord.public_order_number
      from public.store_invoices as invoice
      left join public.store_orders as ord on ord.id = invoice.order_id
      where (p_kind is null or invoice.kind = p_kind)
        and (p_status is null or invoice.status = p_status)
        and (p_channel is null or invoice.channel = p_channel)
        and (p_from is null or invoice.issued_at >= p_from)
        and (p_to is null or invoice.issued_at < p_to)
        and (
          v_search is null
          or invoice.display_number ilike '%' || v_search || '%'
          or invoice.customer_name ilike '%' || v_search || '%'
          or coalesce(ord.public_order_number, '') ilike '%' || v_search || '%'
        )
    )
    select jsonb_build_object(
      'total', (select count(*) from filtered),
      'summary', (
        select jsonb_build_object(
          'invoiced', coalesce(sum(total) filter (where kind = 'invoice' and status <> 'void'), 0),
          'credited', coalesce(sum(total) filter (where kind = 'credit_note'), 0),
          'outstanding', coalesce(sum(total - paid_total) filter (where kind = 'invoice' and status in ('unpaid', 'partial')), 0),
          'tax', coalesce(sum(tax_total) filter (where kind = 'invoice' and status <> 'void'), 0)
            - coalesce(sum(tax_total) filter (where kind = 'credit_note'), 0)
        ) from filtered
      ),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', page.id, 'kind', page.kind, 'number', page.display_number, 'channel', page.channel,
          'status', page.status, 'customerName', page.customer_name, 'orderNumber', page.public_order_number,
          'orderId', page.order_id, 'total', page.total, 'paidTotal', page.paid_total,
          'creditedTotal', page.credited_total, 'taxTotal', page.tax_total, 'currency', page.currency,
          'issuedAt', page.issued_at
        ) order by page.issued_at desc, page.id desc)
        from (
          select * from filtered order by issued_at desc, id desc limit v_limit offset v_offset
        ) as page
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. Grants
-- ---------------------------------------------------------------------------

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'private.billing_require_staff()',
    'private.billing_is_admin()',
    'private.billing_to_usd(numeric, text, numeric)',
    'private.billing_from_usd(numeric, numeric, numeric)',
    'private.billing_invoice_json(uuid)',
    'private.billing_next_number(text)',
    'private.billing_validate_tenders(jsonb, public.store_billing_settings, boolean)',
    'private.billing_tolerance(public.store_billing_settings)',
    'private.billing_open_shift(uuid)',
    'private.billing_shift_json(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
  end loop;

  foreach fn in array array[
    'public.get_billing_settings()',
    'public.update_billing_settings(jsonb, integer)',
    'public.pos_current_shift(text)',
    'public.pos_open_shift(text, numeric, numeric)',
    'public.pos_record_cash_movement(uuid, text, text, numeric, text)',
    'public.pos_close_shift(uuid, numeric, numeric, text)',
    'public.pos_shift_summary(uuid)',
    'public.pos_catalog_search(text, integer)',
    'public.pos_create_sale(jsonb)',
    'public.pos_create_return(jsonb)',
    'public.issue_order_invoice(uuid)',
    'public.record_invoice_payment(uuid, jsonb, uuid)',
    'public.void_invoice(uuid, text)',
    'public.get_invoice(uuid)',
    'public.list_invoices(text, text, text, text, timestamptz, timestamptz, integer, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;
