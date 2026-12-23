-- Rolls back 20261223100100_stock_levels.sql. Run before the
-- 20261223100000_receiving_terms rollback. DESTROYS the stock levels:
-- export store_stock_levels first.
begin;
drop function if exists public.set_stock_level(uuid, integer, integer);
drop function if exists private.set_stock_level_internal(uuid, integer, integer);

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
$function$;

drop table if exists public.store_stock_levels;
commit;
