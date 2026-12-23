-- Scan-driven receiving. Staff scan against one open purchase order; the
-- database alone decides whether a code is accepted. Accepted scans are the
-- count, and finishing turns them into an ordinary receiving draft through the
-- existing create_store_receiving_internal, so approval, stock, ledger, serial
-- and average-cost behaviour stay exactly as they are.
--
-- Additive only: one table, one trigger on store_product_barcodes, RPCs.
-- Requires 20261222100000_product_barcodes.sql.
-- Rollback: supabase/rollbacks/20261222100100_receiving_scan.down.sql

create table if not exists public.store_receiving_scans (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  purchase_order_id uuid not null references public.store_purchase_orders(id) on delete restrict,
  purchase_order_item_id uuid references public.store_purchase_order_items(id) on delete restrict,
  receiving_id uuid references public.store_receivings(id) on delete set null,
  product_id uuid references public.store_products(id) on delete set null,
  variant_id uuid references public.store_product_variants(id) on delete set null,
  barcode_id uuid references public.store_product_barcodes(id) on delete set null,
  method text not null check (method in ('scan', 'manual')),
  code text,
  code_key text,
  condition text not null check (condition in ('usable', 'damaged')),
  quantity integer not null check (quantity between 1 and 10000),
  units integer not null check (units > 0),
  result text not null check (result in (
    'accepted', 'unknown_code', 'not_on_po', 'inactive_product',
    'supplier_link_inactive', 'exceeds_remaining', 'ambiguous'
  )),
  candidates uuid[] not null default '{}',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  undone_by uuid references auth.users(id) on delete set null,
  undone_at timestamptz,
  exception_closed_by uuid references auth.users(id) on delete set null,
  exception_closed_at timestamptz,
  exception_note text,
  check (result <> 'accepted' or purchase_order_item_id is not null)
);

comment on table public.store_receiving_scans is
  'Append-only log of every receiving scan, accepted or refused. Written only through the receiving_scan* RPCs; a scan is undone, never deleted.';

create index if not exists store_receiving_scans_po_idx
  on public.store_receiving_scans (purchase_order_id, created_at desc);
create index if not exists store_receiving_scans_counted_idx
  on public.store_receiving_scans (purchase_order_item_id) where result = 'accepted' and undone_at is null;
create index if not exists store_receiving_scans_receiving_idx
  on public.store_receiving_scans (receiving_id) where receiving_id is not null;
create index if not exists store_receiving_scans_open_exception_idx
  on public.store_receiving_scans (code_key, created_at desc)
  where exception_closed_at is null
    and result in ('unknown_code', 'not_on_po', 'inactive_product', 'supplier_link_inactive');

alter table public.store_receiving_scans enable row level security;
revoke all on public.store_receiving_scans from public, anon, authenticated;
grant select on public.store_receiving_scans to authenticated;
drop policy if exists store_receiving_scans_staff_select on public.store_receiving_scans;
create policy store_receiving_scans_staff_select
on public.store_receiving_scans for select to authenticated
using ((select private.is_dashboard_staff()));

create or replace function private.receiving_scan_require_staff()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard_staff_required' using errcode = '42501';
  end if;
end;
$$;

-- Who a code belongs to. The most specific source that knows the code wins:
-- this supplier's own barcode, a global linked barcode, the variant barcode,
-- the product barcode, the variant SKU, the supplier SKU, the product SKU.
create or replace function private.resolve_product_code(p_key text, p_supplier_id uuid)
returns table (product_id uuid, variant_id uuid, units integer, barcode_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with hits as (
    select case when b.supplier_id is null then 2 else 1 end as tier,
      b.product_id, b.variant_id, b.units_per_scan as units, b.id as barcode_id
    from public.store_product_barcodes b
    where b.code_key = p_key and b.status = 'approved'
      and (b.supplier_id is null or b.supplier_id = p_supplier_id)
    union all
    select 3, v.product_id, v.id, 1, null::uuid from public.store_product_variants v
    where private.scan_code_key(v.barcode) = p_key
    union all
    select 4, p.id, null::uuid, 1, null::uuid from public.store_products p
    where private.scan_code_key(p.barcode) = p_key
    union all
    select 5, v.product_id, v.id, 1, null::uuid from public.store_product_variants v
    where private.scan_code_key(v.sku) = p_key
    union all
    select 6, m.product_id, m.variant_id, 1, null::uuid from public.store_supplier_products m
    where m.supplier_id = p_supplier_id and m.is_active
      and private.scan_code_key(m.supplier_sku) = p_key
    union all
    select 7, p.id, null::uuid, 1, null::uuid from public.store_products p
    where private.scan_code_key(p.sku) = p_key
  )
  select h.product_id, h.variant_id, h.units, h.barcode_id
  from hits h where h.tier = (select min(tier) from hits);
$$;

create or replace function private.receiving_scan_product_json(p_product_id uuid, p_variant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'title', p.title || case
      when v.id is null or lower(v.title) in ('default', 'default title') then ''
      else ' · ' || v.title end,
    'imageUrl', coalesce(v.image_url, (
      select i.url from public.store_product_images i
      where i.product_id = p.id order by i.is_primary desc, i.sort_order, i.id limit 1
    ))
  )
  from public.store_products p
  left join public.store_product_variants v on v.id = p_variant_id and v.product_id = p.id
  where p.id = p_product_id;
$$;

-- Accepted scans still waiting to become a receipt: not undone, and either not
-- attached to a draft or attached to one that was voided.
create or replace function private.receiving_scan_counts(p_po_id uuid)
returns table (po_item_id uuid, usable integer, damaged integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.purchase_order_item_id,
    coalesce(sum(s.units) filter (where s.condition = 'usable'), 0)::integer,
    coalesce(sum(s.units) filter (where s.condition = 'damaged'), 0)::integer
  from public.store_receiving_scans s
  left join public.store_receivings r on r.id = s.receiving_id
  where s.purchase_order_id = p_po_id and s.result = 'accepted' and s.undone_at is null
    and (s.receiving_id is null or r.status = 'voided')
  group by s.purchase_order_item_id;
$$;

create or replace function private.receiving_line_remaining(p_po_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(0, poi.expected_quantity - coalesce((
    select sum(ri.received_quantity)
    from public.store_receiving_items ri
    join public.store_receivings r on r.id = ri.receiving_id
    where ri.purchase_order_item_id = poi.id and r.status = 'approved'
  ), 0))::integer
  from public.store_purchase_order_items poi where poi.id = p_po_item_id;
$$;

create or replace function private.receiving_scan_json(
  p_scan public.store_receiving_scans, p_replayed boolean default false
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'scanId', p_scan.id, 'result', p_scan.result, 'code', p_scan.code, 'units', p_scan.units,
    'condition', p_scan.condition, 'poItemId', p_scan.purchase_order_item_id,
    'counted', (select c.usable + c.damaged from private.receiving_scan_counts(p_scan.purchase_order_id) c
      where c.po_item_id = p_scan.purchase_order_item_id),
    'remaining', private.receiving_line_remaining(p_scan.purchase_order_item_id),
    'product', case when p_scan.product_id is null then null
      else private.receiving_scan_product_json(p_scan.product_id, p_scan.variant_id) end,
    'candidates', to_jsonb(p_scan.candidates), 'replayed', p_replayed
  );
$$;

create or replace function private.receiving_scan_internal(
  p_po_id uuid, p_request_id uuid, p_code text, p_po_item_id uuid, p_quantity integer, p_condition text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_key text := private.scan_code_key(p_code);
  v_po public.store_purchase_orders%rowtype;
  v_scan public.store_receiving_scans%rowtype;
  v_line public.store_purchase_order_items%rowtype;
  v_product_id uuid;
  v_variant_id uuid;
  v_barcode_id uuid;
  v_units integer := 1;
  v_candidates uuid[] := '{}';
  v_result text;
  v_counted integer;
begin
  perform private.receiving_scan_require_staff();
  if p_request_id is null then raise exception 'scan_request_required' using errcode = '22023'; end if;
  if p_quantity is null or p_quantity not between 1 and 10000 then
    raise exception 'scan_quantity_invalid' using errcode = '22023';
  end if;
  if p_condition is null or p_condition not in ('usable', 'damaged') then
    raise exception 'scan_condition_invalid' using errcode = '22023';
  end if;
  if v_key is null and p_po_item_id is null then
    raise exception 'scan_code_required' using errcode = '22023';
  end if;
  if char_length(v_code) > 120 then raise exception 'scan_code_too_long' using errcode = '22023'; end if;

  -- One lock per purchase order: parallel scanners are counted one at a time.
  select * into v_po from public.store_purchase_orders where id = p_po_id for update;
  if not found then raise exception 'purchase_order_not_found' using errcode = 'P0002'; end if;

  -- A retry after a lost response returns the first answer, even if the
  -- session has moved on since.
  select * into v_scan from public.store_receiving_scans where request_id = p_request_id;
  if found then
    if v_scan.purchase_order_id <> p_po_id or v_scan.code_key is distinct from v_key
       or v_scan.quantity <> p_quantity or v_scan.condition <> p_condition then
      raise exception 'scan_request_reused' using errcode = '23505';
    end if;
    return private.receiving_scan_json(v_scan, true);
  end if;

  if v_po.status not in ('ordered', 'partially_received') then
    raise exception 'purchase_order_not_open' using errcode = '55000';
  end if;
  -- A second draft would be counted against the same remaining quantity.
  if exists (select 1 from public.store_receivings where purchase_order_id = p_po_id and status = 'draft') then
    raise exception 'receiving_draft_exists' using errcode = '55000';
  end if;

  if v_key is null then
    select * into v_line from public.store_purchase_order_items
    where id = p_po_item_id and purchase_order_id = p_po_id;
    if not found then raise exception 'purchase_order_item_not_found' using errcode = 'P0002'; end if;
  else
    select min(m.product_id::text)::uuid, min(m.variant_id::text)::uuid, max(m.units), min(m.barcode_id::text)::uuid
      into v_product_id, v_variant_id, v_units, v_barcode_id
    from private.resolve_product_code(v_key, v_po.supplier_id) m;

    if v_product_id is null then
      v_result := 'unknown_code';
      v_units := 1;
    else
      select coalesce(array_agg(distinct poi.id), '{}') into v_candidates
      from public.store_purchase_order_items poi
      join private.resolve_product_code(v_key, v_po.supplier_id) m
        on m.product_id = poi.product_id
        and (m.variant_id is null or poi.variant_id is null or poi.variant_id = m.variant_id)
      where poi.purchase_order_id = p_po_id;

      if cardinality(v_candidates) = 0 then
        v_result := 'not_on_po';
      elsif p_po_item_id is not null then
        if not p_po_item_id = any (v_candidates) then
          raise exception 'scan_line_mismatch' using errcode = '22023';
        end if;
        select * into v_line from public.store_purchase_order_items where id = p_po_item_id;
      elsif cardinality(v_candidates) > 1 then
        v_result := 'ambiguous';
      else
        select * into v_line from public.store_purchase_order_items where id = v_candidates[1];
      end if;
    end if;
  end if;

  v_units := v_units * p_quantity;

  if v_result is null then
    v_product_id := v_line.product_id;
    v_variant_id := v_line.variant_id;
    if not exists (
      select 1 from public.store_products p
      left join public.store_product_variants v on v.id = v_line.variant_id
      where p.id = v_line.product_id and p.status <> 'archived'
        and case when v_line.variant_id is null then p.track_inventory
          else v.is_active and v.track_inventory end
    ) then
      v_result := 'inactive_product';
    elsif exists (
      select 1 from public.store_supplier_products m
      where m.supplier_id = v_po.supplier_id and m.product_id = v_line.product_id
        and (m.variant_id is null or m.variant_id = v_line.variant_id)
      having bool_or(m.is_active) is false
    ) then
      v_result := 'supplier_link_inactive';
    else
      select coalesce(max(c.usable + c.damaged), 0) into v_counted
      from private.receiving_scan_counts(p_po_id) c where c.po_item_id = v_line.id;
      v_result := case
        when v_counted + v_units > private.receiving_line_remaining(v_line.id) then 'exceeds_remaining'
        else 'accepted' end;
    end if;
  end if;

  insert into public.store_receiving_scans (
    request_id, purchase_order_id, purchase_order_item_id, product_id, variant_id, barcode_id,
    method, code, code_key, condition, quantity, units, result, candidates, created_by
  ) values (
    p_request_id, p_po_id, v_line.id, v_product_id, v_variant_id, v_barcode_id,
    case when v_key is null then 'manual' else 'scan' end, v_code, v_key, p_condition, p_quantity,
    v_units, v_result, case when v_result = 'ambiguous' then v_candidates else '{}' end, auth.uid()
  ) returning * into v_scan;
  return private.receiving_scan_json(v_scan);
end;
$$;

create or replace function private.receiving_scan_state_internal(p_po_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_po public.store_purchase_orders%rowtype;
  v_draft uuid;
begin
  perform private.receiving_scan_require_staff();
  select * into v_po from public.store_purchase_orders where id = p_po_id;
  if not found then raise exception 'purchase_order_not_found' using errcode = 'P0002'; end if;
  select id into v_draft from public.store_receivings
  where purchase_order_id = p_po_id and status = 'draft' order by created_at desc limit 1;

  return jsonb_build_object(
    'poId', v_po.id, 'poNumber', v_po.po_number, 'status', v_po.status, 'currency', v_po.currency,
    'supplierId', v_po.supplier_id,
    'supplierName', (select name from public.store_suppliers where id = v_po.supplier_id),
    'draftId', v_draft,
    'blockedReason', case
      when v_po.status not in ('ordered', 'partially_received') then 'not_open'
      when v_draft is not null then 'draft_exists' end,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'poItemId', poi.id, 'productId', poi.product_id, 'variantId', poi.variant_id,
        'title', poi.title_snapshot, 'sku', coalesce(v.sku, poi.sku_snapshot, p.sku),
        'barcode', coalesce(v.barcode, (
          select b.code from public.store_product_barcodes b
          where b.variant_id = poi.variant_id and b.status = 'approved'
            and (b.supplier_id is null or b.supplier_id = v_po.supplier_id)
          order by b.units_per_scan, b.supplier_id nulls last, b.created_at limit 1
        ), p.barcode),
        'imageUrl', private.receiving_scan_product_json(poi.product_id, poi.variant_id)->>'imageUrl',
        'ordered', poi.expected_quantity,
        'previouslyReceived', coalesce((
          select sum(ri.received_quantity) from public.store_receiving_items ri
          join public.store_receivings r on r.id = ri.receiving_id
          where ri.purchase_order_item_id = poi.id and r.status = 'approved'), 0),
        'remaining', private.receiving_line_remaining(poi.id),
        'counted', coalesce(c.usable + c.damaged, 0), 'usable', coalesce(c.usable, 0),
        'damaged', coalesce(c.damaged, 0), 'unitCost', poi.unit_cost,
        'currentStock', coalesce(v.stock_quantity, p.stock_quantity),
        'serialTracking', p.serial_tracking
      ) order by poi.created_at, poi.title_snapshot, poi.id)
      from public.store_purchase_order_items poi
      join public.store_products p on p.id = poi.product_id
      left join public.store_product_variants v on v.id = poi.variant_id
      left join private.receiving_scan_counts(p_po_id) c on c.po_item_id = poi.id
      where poi.purchase_order_id = p_po_id
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'scanId', s.id, 'result', s.result, 'code', s.code, 'units', s.units, 'condition', s.condition,
        'method', s.method, 'poItemId', s.purchase_order_item_id, 'createdAt', s.created_at,
        'undone', s.undone_at is not null,
        'title', coalesce(
          (select title_snapshot from public.store_purchase_order_items where id = s.purchase_order_item_id),
          private.receiving_scan_product_json(s.product_id, s.variant_id)->>'title')
      ) order by s.created_at desc)
      from (
        select x.* from public.store_receiving_scans x
        left join public.store_receivings r on r.id = x.receiving_id
        where x.purchase_order_id = p_po_id and (x.receiving_id is null or r.status = 'voided')
        order by x.created_at desc limit 20
      ) s
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function private.receiving_scan_undo_internal(p_scan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan public.store_receiving_scans%rowtype;
begin
  perform private.receiving_scan_require_staff();
  select * into v_scan from public.store_receiving_scans where id = p_scan_id;
  if not found then raise exception 'scan_not_found' using errcode = 'P0002'; end if;
  perform 1 from public.store_purchase_orders where id = v_scan.purchase_order_id for update;
  select * into v_scan from public.store_receiving_scans where id = p_scan_id for update;
  if v_scan.result <> 'accepted' then raise exception 'scan_not_undoable' using errcode = '55000'; end if;
  if exists (select 1 from public.store_receivings where id = v_scan.receiving_id and status <> 'voided') then
    raise exception 'scan_locked' using errcode = '55000';
  end if;
  update public.store_receiving_scans set undone_at = now(), undone_by = auth.uid()
  where id = p_scan_id and undone_at is null;
  return private.receiving_scan_state_internal(v_scan.purchase_order_id);
end;
$$;

-- Start the count again: every open scan of this order is undone, not deleted.
create or replace function private.receiving_scan_reset_internal(p_po_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.receiving_scan_require_staff();
  perform 1 from public.store_purchase_orders where id = p_po_id for update;
  update public.store_receiving_scans s set undone_at = now(), undone_by = auth.uid()
  where s.purchase_order_id = p_po_id and s.result = 'accepted' and s.undone_at is null
    and not exists (select 1 from public.store_receivings r where r.id = s.receiving_id and r.status <> 'voided');
  return private.receiving_scan_state_internal(p_po_id);
end;
$$;

create or replace function private.receiving_scan_create_draft_internal(
  p_po_id uuid, p_invoice_number text, p_employee_label text, p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

-- Open exceptions, repeats of one code grouped into one entry.
create or replace function private.receiving_scan_exceptions_internal(p_po_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.receiving_scan_require_staff();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'scanId', g.id, 'code', g.code, 'result', g.result, 'times', g.times, 'lastAt', g.created_at,
      'poId', po.id, 'poNumber', po.po_number, 'supplierId', po.supplier_id, 'supplierName', sup.name,
      'product', case when g.product_id is null then null
        else private.receiving_scan_product_json(g.product_id, g.variant_id) end
    ) order by g.created_at desc)
    from (
      select distinct on (s.purchase_order_id, s.code_key, s.product_id, s.variant_id, s.result)
        s.*, count(*) over (
          partition by s.purchase_order_id, s.code_key, s.product_id, s.variant_id, s.result) as times
      from public.store_receiving_scans s
      where s.exception_closed_at is null
        and s.result in ('unknown_code', 'not_on_po', 'inactive_product', 'supplier_link_inactive')
        and (p_po_id is null or s.purchase_order_id = p_po_id)
      order by s.purchase_order_id, s.code_key, s.product_id, s.variant_id, s.result, s.created_at desc
    ) g
    join public.store_purchase_orders po on po.id = g.purchase_order_id
    join public.store_suppliers sup on sup.id = po.supplier_id
  ), '[]'::jsonb);
end;
$$;

create or replace function private.receiving_scan_dismiss_exception_internal(p_scan_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := left(btrim(coalesce(p_note, '')), 500);
  v_scan public.store_receiving_scans%rowtype;
begin
  perform private.receiving_scan_require_staff();
  if v_note = '' then raise exception 'exception_note_required' using errcode = '22023'; end if;
  select * into v_scan from public.store_receiving_scans where id = p_scan_id;
  if not found or v_scan.result not in ('unknown_code', 'not_on_po', 'inactive_product', 'supplier_link_inactive') then
    raise exception 'exception_not_found' using errcode = 'P0002';
  end if;
  update public.store_receiving_scans s
  set exception_closed_at = now(), exception_closed_by = auth.uid(), exception_note = v_note
  where s.purchase_order_id = v_scan.purchase_order_id and s.result = v_scan.result
    and s.code_key is not distinct from v_scan.code_key
    and s.product_id is not distinct from v_scan.product_id
    and s.variant_id is not distinct from v_scan.variant_id
    and s.exception_closed_at is null;
end;
$$;

-- Once a code is linked, the "unknown code" entries it caused are settled.
create or replace function private.close_linked_scan_exceptions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.store_receiving_scans s
  set exception_closed_at = now(), exception_closed_by = auth.uid(), exception_note = 'barcode_linked'
  from public.store_purchase_orders po
  where po.id = s.purchase_order_id and s.result = 'unknown_code' and s.code_key = new.code_key
    and s.exception_closed_at is null
    and (new.supplier_id is null or new.supplier_id = po.supplier_id);
  return null;
end;
$$;

drop trigger if exists store_product_barcodes_close_exceptions on public.store_product_barcodes;
create trigger store_product_barcodes_close_exceptions
after insert or update of status on public.store_product_barcodes
for each row when (new.status = 'approved')
execute function private.close_linked_scan_exceptions();

-- Public API: security invoker wrappers, as in the rest of procurement.
create or replace function public.receiving_scan(
  p_po_id uuid, p_request_id uuid, p_code text default null, p_po_item_id uuid default null,
  p_quantity integer default 1, p_condition text default 'usable'
)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.receiving_scan_internal(p_po_id, p_request_id, p_code, p_po_item_id, p_quantity, p_condition); $$;

create or replace function public.receiving_scan_state(p_po_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.receiving_scan_state_internal(p_po_id); $$;

create or replace function public.receiving_scan_undo(p_scan_id uuid)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.receiving_scan_undo_internal(p_scan_id); $$;

create or replace function public.receiving_scan_reset(p_po_id uuid)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.receiving_scan_reset_internal(p_po_id); $$;

create or replace function public.receiving_scan_create_draft(
  p_po_id uuid, p_invoice_number text, p_employee_label text default null, p_notes text default null
)
returns uuid language sql security invoker set search_path = ''
as $$ select private.receiving_scan_create_draft_internal(p_po_id, p_invoice_number, p_employee_label, p_notes); $$;

create or replace function public.receiving_scan_exceptions(p_po_id uuid default null)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.receiving_scan_exceptions_internal(p_po_id); $$;

create or replace function public.receiving_scan_dismiss_exception(p_scan_id uuid, p_note text)
returns void language sql security invoker set search_path = ''
as $$ select private.receiving_scan_dismiss_exception_internal(p_scan_id, p_note); $$;

do $$
declare
  v_fn regprocedure;
begin
  for v_fn in
    select p.oid::regprocedure from pg_proc p
    where (p.pronamespace = 'private'::regnamespace and (
        p.proname like 'receiving\_scan%' or p.proname in (
          'resolve_product_code', 'receiving_line_remaining', 'close_linked_scan_exceptions')))
      or (p.pronamespace = 'public'::regnamespace and p.proname like 'receiving\_scan%')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
  for v_fn in
    select p.oid::regprocedure from pg_proc p
    where (p.pronamespace = 'private'::regnamespace and p.proname like 'receiving\_scan%\_internal')
      or (p.pronamespace = 'public'::regnamespace and p.proname like 'receiving\_scan%')
  loop
    execute format('grant execute on function %s to authenticated', v_fn);
  end loop;
end;
$$;
