-- Minimum and maximum stock per variant, kept apart from the catalog row so the
-- storefront never reads them and the product editor cannot overwrite them.
-- The scan screen also gets these levels and the free units of each line.
-- Requires 20261223100000_receiving_terms.sql.
-- Rollback: supabase/rollbacks/20261223100100_stock_levels.down.sql

create table if not exists public.store_stock_levels (
  variant_id uuid primary key references public.store_product_variants(id) on delete cascade,
  min_quantity integer check (min_quantity >= 0),
  max_quantity integer check (max_quantity >= 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (min_quantity is not null or max_quantity is not null),
  check (min_quantity <= max_quantity)
);

comment on table public.store_stock_levels is
  'Reorder (minimum) and ceiling (maximum) stock per variant. Written only through set_stock_level.';

alter table public.store_stock_levels enable row level security;
revoke all on public.store_stock_levels from public, anon, authenticated;
grant select on public.store_stock_levels to authenticated;
drop policy if exists store_stock_levels_staff_select on public.store_stock_levels;
create policy store_stock_levels_staff_select
on public.store_stock_levels for select to authenticated
using ((select private.is_dashboard_staff()));

create or replace function private.set_stock_level_internal(p_variant_id uuid, p_min integer, p_max integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.receiving_scan_require_staff();
  if p_min < 0 or p_max < 0 or p_min > p_max then
    raise exception 'stock_level_invalid' using errcode = '22023';
  end if;
  if not exists (select 1 from public.store_product_variants where id = p_variant_id) then
    raise exception 'variant_not_found' using errcode = 'P0002';
  end if;
  if p_min is null and p_max is null then
    delete from public.store_stock_levels where variant_id = p_variant_id;
  else
    insert into public.store_stock_levels (variant_id, min_quantity, max_quantity, updated_by)
    values (p_variant_id, p_min, p_max, auth.uid())
    on conflict (variant_id) do update
    set min_quantity = excluded.min_quantity, max_quantity = excluded.max_quantity,
        updated_by = excluded.updated_by, updated_at = now();
  end if;
  return jsonb_build_object('variantId', p_variant_id, 'min', p_min, 'max', p_max);
end;
$$;

create or replace function public.set_stock_level(p_variant_id uuid, p_min integer, p_max integer)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.set_stock_level_internal(p_variant_id, p_min, p_max); $$;

revoke all on function private.set_stock_level_internal(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.set_stock_level(uuid, integer, integer) from public, anon;
grant execute on function private.set_stock_level_internal(uuid, integer, integer) to authenticated;
grant execute on function public.set_stock_level(uuid, integer, integer) to authenticated;

CREATE OR REPLACE FUNCTION private.receiving_scan_state_internal(p_po_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'ordered', poi.expected_quantity, 'freeOrdered', poi.foc_quantity,
        'minStock', lvl.min_quantity, 'maxStock', lvl.max_quantity,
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
      left join public.store_stock_levels lvl on lvl.variant_id = poi.variant_id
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
$function$;
