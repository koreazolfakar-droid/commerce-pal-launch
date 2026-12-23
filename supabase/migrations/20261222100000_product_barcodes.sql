-- Barcode registry: every code that may be scanned for a variant, beyond the
-- single barcode/SKU stored on the catalog row. A row is either global (GTIN,
-- EAN, UPC, internal label) or private to one supplier, and one scan can stand
-- for several units (a box of 12).
--
-- Additive only: one table, helpers and two RPCs. Catalog rows are not changed.
-- Rollback: supabase/rollbacks/20261222100000_product_barcodes.down.sql

-- One comparable key per physical code. Scanners report the same GTIN as 12
-- (UPC-A), 13 (EAN-13) or 14 digits, so those are left-padded to 14.
-- Shorter or alphanumeric codes keep their exact characters.
create or replace function private.scan_code_key(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when btrim(p_code) ~ '^[0-9]{12,14}$' then lpad(btrim(p_code), 14, '0')
    else nullif(lower(btrim(p_code)), '')
  end;
$$;

create table if not exists public.store_product_barcodes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.store_products(id) on delete cascade,
  variant_id uuid not null references public.store_product_variants(id) on delete cascade,
  supplier_id uuid references public.store_suppliers(id) on delete cascade,
  code text not null check (char_length(code) between 1 and 120),
  code_key text not null,
  units_per_scan integer not null default 1 check (units_per_scan between 1 and 10000),
  package_label text check (package_label is null or char_length(package_label) between 1 and 80),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'retired')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz
);

comment on table public.store_product_barcodes is
  'Scannable codes per variant. supplier_id null = valid for every supplier. Written only through save_product_barcode / review_product_barcode; rows are retired, never edited or deleted.';

create unique index if not exists store_product_barcodes_live_code
  on public.store_product_barcodes (supplier_id, code_key) nulls not distinct
  where status in ('pending', 'approved');
create index if not exists store_product_barcodes_key_idx
  on public.store_product_barcodes (code_key) where status in ('pending', 'approved');
create index if not exists store_product_barcodes_variant_idx on public.store_product_barcodes (variant_id);
create index if not exists store_product_barcodes_product_idx on public.store_product_barcodes (product_id);
create index if not exists store_product_barcodes_pending_idx
  on public.store_product_barcodes (created_at desc) where status = 'pending';

alter table public.store_product_barcodes enable row level security;
revoke all on public.store_product_barcodes from public, anon, authenticated;
grant select on public.store_product_barcodes to authenticated;
drop policy if exists store_product_barcodes_staff_select on public.store_product_barcodes;
create policy store_product_barcodes_staff_select
on public.store_product_barcodes for select to authenticated
using ((select private.is_dashboard_staff()));

create or replace function private.product_barcode_json(p_row public.store_product_barcodes)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id, 'productId', p_row.product_id, 'variantId', p_row.variant_id,
    'supplierId', p_row.supplier_id, 'code', p_row.code, 'unitsPerScan', p_row.units_per_scan,
    'packageLabel', p_row.package_label, 'status', p_row.status, 'createdAt', p_row.created_at
  );
$$;

-- Refuse a code that already identifies another variant anywhere a scan would
-- look: the registry, catalog barcodes, SKUs or supplier SKUs. Supplier-private
-- codes only clash with the same supplier and with global sources.
-- Callers hold the advisory lock for the key, so two links cannot race.
create or replace function private.assert_product_barcode_free(
  p_key text, p_supplier_id uuid, p_variant_id uuid, p_ignore_id uuid default null
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_product_id uuid;
begin
  select product_id into v_product_id from public.store_product_variants where id = p_variant_id;
  if exists (
    select 1 from public.store_product_barcodes b
    where b.code_key = p_key and b.status in ('pending', 'approved')
      and b.id is distinct from p_ignore_id
      and (
        (b.variant_id <> p_variant_id
          and (b.supplier_id is null or p_supplier_id is null or b.supplier_id = p_supplier_id))
        or b.supplier_id is not distinct from p_supplier_id
      )
  ) or exists (
    select 1 from public.store_product_variants v
    where v.id <> p_variant_id
      and (private.scan_code_key(v.barcode) = p_key or private.scan_code_key(v.sku) = p_key)
  ) or exists (
    select 1 from public.store_products p
    -- A product-level code shared by several variants stays ambiguous on
    -- purpose: tying it to one variant would silently miscount the others.
    where (p.id <> v_product_id or exists (
        select 1 from public.store_product_variants o
        where o.product_id = p.id and o.id <> p_variant_id))
      and (private.scan_code_key(p.barcode) = p_key or private.scan_code_key(p.sku) = p_key)
  ) or exists (
    select 1 from public.store_supplier_products m
    where private.scan_code_key(m.supplier_sku) = p_key and m.is_active
      and (p_supplier_id is null or m.supplier_id = p_supplier_id)
      and (m.product_id <> v_product_id or (m.variant_id is not null and m.variant_id <> p_variant_id))
  ) then
    raise exception 'barcode_in_use' using errcode = '23505';
  end if;
end;
$$;

-- p_input: {code, variantId, supplierId?, unitsPerScan?, packageLabel?}
-- Admin rows are live at once. Staff rows wait for an admin, because a wrong
-- link would add the wrong product to stock on every later delivery.
create or replace function private.save_product_barcode_internal(p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := btrim(coalesce(p_input->>'code', ''));
  v_key text := private.scan_code_key(p_input->>'code');
  v_supplier uuid := nullif(p_input->>'supplierId', '')::uuid;
  v_units integer := coalesce((p_input->>'unitsPerScan')::integer, 1);
  v_label text := nullif(btrim(coalesce(p_input->>'packageLabel', '')), '');
  v_admin boolean := private.is_dashboard_admin();
  v_variant public.store_product_variants%rowtype;
  v_row public.store_product_barcodes%rowtype;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard_staff_required' using errcode = '42501';
  end if;
  if v_key is null then raise exception 'barcode_required' using errcode = '22023'; end if;
  if char_length(v_code) > 120 then raise exception 'barcode_too_long' using errcode = '22023'; end if;
  if v_units not between 1 and 10000 then raise exception 'barcode_units_invalid' using errcode = '22023'; end if;

  select * into v_variant from public.store_product_variants
  where id = nullif(p_input->>'variantId', '')::uuid;
  if not found then raise exception 'variant_not_found' using errcode = 'P0002'; end if;
  if v_supplier is not null
     and not exists (select 1 from public.store_suppliers where id = v_supplier) then
    raise exception 'supplier_not_found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('product_barcode:' || v_key, 0));
  perform private.assert_product_barcode_free(v_key, v_supplier, v_variant.id);

  insert into public.store_product_barcodes (
    product_id, variant_id, supplier_id, code, code_key, units_per_scan, package_label,
    status, created_by, reviewed_by, reviewed_at
  ) values (
    v_variant.product_id, v_variant.id, v_supplier, v_code, v_key, v_units, v_label,
    case when v_admin then 'approved' else 'pending' end, auth.uid(),
    case when v_admin then auth.uid() end, case when v_admin then now() end
  ) returning * into v_row;
  return private.product_barcode_json(v_row);
end;
$$;

create or replace function private.review_product_barcode_internal(p_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.store_product_barcodes%rowtype;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard_staff_required' using errcode = '42501';
  end if;
  if not private.is_dashboard_admin() then
    raise exception 'dashboard_admin_required' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected', 'retired') then
    raise exception 'barcode_decision_invalid' using errcode = '22023';
  end if;

  select * into v_row from public.store_product_barcodes where id = p_id;
  if not found then raise exception 'barcode_not_found' using errcode = 'P0002'; end if;
  -- Same lock order as save: key first, then the row.
  perform pg_advisory_xact_lock(hashtextextended('product_barcode:' || v_row.code_key, 0));
  select * into v_row from public.store_product_barcodes where id = p_id for update;

  if p_decision = 'retired' then
    if v_row.status <> 'approved' then raise exception 'barcode_not_approved' using errcode = '55000'; end if;
  elsif v_row.status <> 'pending' then
    raise exception 'barcode_not_pending' using errcode = '55000';
  end if;
  if p_decision = 'approved' then
    -- The catalog may have changed since the proposal.
    perform private.assert_product_barcode_free(v_row.code_key, v_row.supplier_id, v_row.variant_id, v_row.id);
  end if;

  update public.store_product_barcodes
  set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id returning * into v_row;
  return private.product_barcode_json(v_row);
end;
$$;

create or replace function public.save_product_barcode(p_input jsonb)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.save_product_barcode_internal(p_input); $$;

create or replace function public.review_product_barcode(p_id uuid, p_decision text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.review_product_barcode_internal(p_id, p_decision); $$;

revoke all on function private.scan_code_key(text) from public, anon, authenticated;
revoke all on function private.product_barcode_json(public.store_product_barcodes) from public, anon, authenticated;
revoke all on function private.assert_product_barcode_free(text, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.save_product_barcode_internal(jsonb) from public, anon, authenticated;
revoke all on function private.review_product_barcode_internal(uuid, text) from public, anon, authenticated;
revoke all on function public.save_product_barcode(jsonb) from public, anon;
revoke all on function public.review_product_barcode(uuid, text) from public, anon;
grant execute on function private.save_product_barcode_internal(jsonb) to authenticated;
grant execute on function private.review_product_barcode_internal(uuid, text) to authenticated;
grant execute on function public.save_product_barcode(jsonb) to authenticated;
grant execute on function public.review_product_barcode(uuid, text) to authenticated;
