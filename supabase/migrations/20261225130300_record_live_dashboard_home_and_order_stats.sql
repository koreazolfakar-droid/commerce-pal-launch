-- PRODUCTION RECORD ONLY (repository sync added 2026-12-25, finding CSC-03).
-- Production ALREADY runs these exact definitions (from production migration 20260928085807
-- dashboard_performance_realtime_hardening_20260928). Nothing here needs to be applied to production;
-- if it ever is, it is a no-op: CREATE OR REPLACE with the identical body and the same grants.
-- The function texts below are pg_get_functiondef output copied from production on 2026-12-25
-- (md5 get_dashboard_home_snapshot 9550f0f8d75e6cb0172d7ea21b6621f2, get_dashboard_order_stats
-- 387e6b4a1125b474f3d1710b68ae7c76). They supersede the unapplied definitions in
-- 20260928113000_dashboard_scale_hardening.sql (live keeps the 90-day range cap). Do not edit them.
-- Production grants: EXECUTE for authenticated and service_role (owner postgres); none for PUBLIC/anon.

-- live:get_dashboard_home_snapshot
CREATE OR REPLACE FUNCTION public.get_dashboard_home_snapshot(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_snapshot jsonb;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;
  if p_start is null or p_end is null or p_start > p_end then
    raise exception 'invalid dashboard snapshot range';
  end if;
  if p_end - p_start > interval '90 days' then
    raise exception 'dashboard snapshot range is too large';
  end if;

  with
  period_sales as (
    select s.order_id, s.payment_status, s.total, s.completed_at
    from public.store_sales s
    where s.completed_at >= p_start
      and s.completed_at <= p_end
      and s.payment_status in ('paid', 'partially_refunded')
  ),
  metrics as (
    select
      (select count(*) from public.store_products)::bigint as product_count,
      (select count(*) from public.store_products p where p.status = 'active')::bigint as active_product_count,
      (select count(*) from public.store_customers)::bigint as customer_count,
      (select count(*) from public.cms_brands b where b.is_visible = true)::bigint as visible_brand_count,
      (
        select coalesce(sum(v.stock_quantity), 0)::bigint
        from public.store_product_variants v
        where v.track_inventory = true and v.is_active = true
      ) as total_units,
      (
        select count(*)::bigint
        from public.store_product_variants v
        where v.track_inventory = true
          and v.is_active = true
          and v.stock_quantity between 1 and 10
      ) as low_stock_variants,
      (
        select count(*)::bigint
        from public.store_product_variants v
        where v.track_inventory = true
          and v.is_active = true
          and v.stock_quantity <= 0
      ) as out_of_stock_variants,
      (
        select count(*)::bigint
        from public.store_orders o
        where o.created_at >= p_start and o.created_at <= p_end
      ) as period_order_count,
      (
        select coalesce(sum(ps.total), 0)::numeric
        from period_sales ps
      ) as total_sales
  ),
  recent_orders as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'orderNumber', r.public_order_number,
          'customer', r.customer_name,
          'total', r.total,
          'currency', r.currency,
          'status', r.status,
          'paymentStatus', r.payment_status,
          'createdAt', r.created_at
        )
        order by r.created_at desc
      ),
      '[]'::jsonb
    ) as value
    from (
      select
        o.id,
        o.public_order_number,
        o.customer_name,
        o.total,
        o.currency,
        o.status,
        o.payment_status,
        o.created_at
      from public.store_orders o
      order by o.created_at desc
      limit 6
    ) r
  ),
  order_daily as (
    select date_trunc('day', o.created_at) as day, count(*)::bigint as orders
    from public.store_orders o
    where o.created_at >= p_start and o.created_at <= p_end
    group by 1
  ),
  sale_daily as (
    select date_trunc('day', ps.completed_at) as day, coalesce(sum(ps.total), 0)::numeric as revenue
    from period_sales ps
    group by 1
  ),
  trend as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'date', to_char(series.day, 'YYYY-MM-DD'),
          'label', to_char(series.day, 'Mon DD'),
          'revenue', round(coalesce(sd.revenue, 0)::numeric, 2),
          'orders', coalesce(od.orders, 0)
        )
        order by series.day
      ),
      '[]'::jsonb
    ) as value
    from generate_series(
      date_trunc('day', p_start),
      date_trunc('day', p_end),
      interval '1 day'
    ) as series(day)
    left join order_daily od on od.day = series.day
    left join sale_daily sd on sd.day = series.day
  ),
  sale_items as (
    select
      oi.product_id,
      oi.title,
      oi.quantity,
      oi.line_total
    from period_sales ps
    join public.store_order_items oi on oi.order_id = ps.order_id
  ),
  top_product_rows as (
    select
      si.product_id,
      si.title,
      sum(si.quantity)::bigint as quantity,
      coalesce(sum(si.line_total), 0)::numeric as revenue
    from sale_items si
    group by si.product_id, si.title
    order by quantity desc, revenue desc, si.title
    limit 5
  ),
  top_products as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'productId', tpr.product_id,
          'title', tpr.title,
          'quantity', tpr.quantity,
          'revenue', round(tpr.revenue, 2)
        )
        order by tpr.quantity desc, tpr.revenue desc
      ),
      '[]'::jsonb
    ) as value
    from top_product_rows tpr
  ),
  brand_rows as (
    select
      p.brand_id,
      b.name,
      coalesce(sum(si.line_total), 0)::numeric as revenue
    from sale_items si
    join public.store_products p on p.id = si.product_id
    join public.cms_brands b on b.id = p.brand_id
    where p.brand_id is not null
    group by p.brand_id, b.name
  ),
  brand_ranked as (
    select
      br.*,
      sum(br.revenue) over () as total_revenue
    from brand_rows br
  ),
  top_brands as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'brandId', x.brand_id,
          'name', x.name,
          'revenue', round(x.revenue, 2),
          'share',
            case
              when x.total_revenue > 0
                then round((x.revenue / x.total_revenue) * 100, 1)
              else 0
            end
        )
        order by x.revenue desc
      ),
      '[]'::jsonb
    ) as value
    from (
      select *
      from brand_ranked
      order by revenue desc, name
      limit 5
    ) x
  )
  select jsonb_build_object(
    'periodStart', p_start,
    'periodEnd', p_end,
    'totalSales', round(m.total_sales, 2),
    'ordersLast30Days', m.period_order_count,
    'customerCount', m.customer_count,
    'productCount', m.product_count,
    'activeProductCount', m.active_product_count,
    'totalUnits', m.total_units,
    'lowStockVariants', m.low_stock_variants,
    'outOfStockVariants', m.out_of_stock_variants,
    'visibleBrandCount', m.visible_brand_count,
    'recentOrders', ro.value,
    'trend', tr.value,
    'topProducts', tp.value,
    'topBrands', tb.value
  )
  into v_snapshot
  from metrics m
  cross join recent_orders ro
  cross join trend tr
  cross join top_products tp
  cross join top_brands tb;

  return coalesce(v_snapshot, '{}'::jsonb);
end;
$function$
;
-- end:get_dashboard_home_snapshot

-- live:get_dashboard_order_stats
CREATE OR REPLACE FUNCTION public.get_dashboard_order_stats()
 RETURNS TABLE(all_count bigint, new_count bigint, confirmed_count bigint, processing_count bigint, ready_count bigint, out_for_delivery_count bigint, delivered_count bigint, done_count bigint, cancelled_count bigint)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;

  return query
  select
    count(*)::bigint,
    count(*) filter (where o.status = 'new')::bigint,
    count(*) filter (where o.status = 'confirmed')::bigint,
    count(*) filter (where o.status = 'processing')::bigint,
    count(*) filter (where o.status = 'ready')::bigint,
    count(*) filter (where o.status = 'out_for_delivery')::bigint,
    count(*) filter (where o.status = 'delivered')::bigint,
    count(*) filter (where o.status = 'done')::bigint,
    count(*) filter (where o.status = 'cancelled')::bigint
  from public.store_orders o;
end;
$function$
;
-- end:get_dashboard_order_stats

revoke all on function public.get_dashboard_home_snapshot(timestamptz, timestamptz) from public, anon;
grant execute on function public.get_dashboard_home_snapshot(timestamptz, timestamptz) to authenticated, service_role;
revoke all on function public.get_dashboard_order_stats() from public, anon;
grant execute on function public.get_dashboard_order_stats() to authenticated, service_role;

notify pgrst, 'reload schema';
