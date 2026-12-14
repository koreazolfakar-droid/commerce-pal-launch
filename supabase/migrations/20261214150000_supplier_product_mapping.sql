-- Supplier mapping: which supplier sells which product or variant, under what
-- code, at what cost, how many at least and how fast. One preferred supplier
-- per product/variant drives restocking and purchase-order cost prefill.
--
-- Additive only: one new table, two triggers and one read-only RPC.
-- Rollback: docs/procurement/supplier-mapping-rollback.sql (kept out of migrations/ so it never runs by accident).

create table if not exists public.store_supplier_products (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.store_suppliers(id) on delete cascade,
  product_id uuid not null references public.store_products(id) on delete cascade,
  variant_id uuid references public.store_product_variants(id) on delete cascade,
  supplier_sku text check (supplier_sku is null or char_length(btrim(supplier_sku)) between 1 and 120),
  supplier_product_name text check (supplier_product_name is null or char_length(btrim(supplier_product_name)) between 1 and 240),
  unit_cost numeric(12,2) check (unit_cost is null or (unit_cost >= 0 and unit_cost <> 'NaN'::numeric)),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  min_order_quantity integer not null default 1 check (min_order_quantity between 1 and 1000000),
  lead_time_days integer check (lead_time_days is null or lead_time_days between 0 and 365),
  is_preferred boolean not null default false,
  is_active boolean not null default true,
  notes text check (notes is null or char_length(notes) <= 1000),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  updated_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_supplier_products_unique_link
    unique nulls not distinct (supplier_id, product_id, variant_id),
  constraint store_supplier_products_preferred_is_active
    check (not is_preferred or is_active)
);

comment on table public.store_supplier_products is
  'Supplier mapping: links a product (or one variant) to a supplier with the supplier''s code, cost, minimum order and lead time. At most one preferred supplier per product/variant.';

-- At most one preferred supplier per product/variant (null variant = whole product).
create unique index if not exists store_supplier_products_one_preferred
  on public.store_supplier_products (product_id, variant_id) nulls not distinct
  where is_preferred;

create index if not exists store_supplier_products_supplier_idx
  on public.store_supplier_products (supplier_id, is_active);
create index if not exists store_supplier_products_product_idx
  on public.store_supplier_products (product_id, variant_id);
create index if not exists store_supplier_products_variant_idx
  on public.store_supplier_products (variant_id) where variant_id is not null;
create index if not exists store_supplier_products_supplier_sku_idx
  on public.store_supplier_products (supplier_id, lower(btrim(supplier_sku)))
  where supplier_sku is not null;

-- Keep the row consistent: trimmed text, variant belongs to product,
-- updated_by/updated_at stamped, and a new preferred row demotes the others.
-- security definer: the variant check and the demotion of other preferred rows
-- must not depend on the caller's column grants. The row itself has already
-- passed the staff RLS policy before this trigger runs.
create or replace function private.store_supplier_products_before_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  new.supplier_sku := nullif(btrim(new.supplier_sku), '');
  new.supplier_product_name := nullif(btrim(new.supplier_product_name), '');
  new.notes := nullif(btrim(new.notes), '');
  new.currency := upper(btrim(coalesce(new.currency, 'USD')));
  if not new.is_active then
    new.is_preferred := false;
  end if;

  if new.variant_id is not null and not exists (
    select 1 from public.store_product_variants v
    where v.id = new.variant_id and v.product_id = new.product_id
  ) then
    raise exception 'variant_not_in_product' using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    if new.supplier_id is distinct from old.supplier_id
      or new.product_id is distinct from old.product_id
      or new.variant_id is distinct from old.variant_id then
      raise exception 'mapping_target_immutable' using errcode = '23514';
    end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);

  if new.is_preferred and (tg_op = 'INSERT' or not old.is_preferred) then
    update public.store_supplier_products
    set is_preferred = false
    where product_id = new.product_id
      and variant_id is not distinct from new.variant_id
      and is_preferred
      and id <> new.id;
  end if;

  return new;
end;
$$;

revoke all on function private.store_supplier_products_before_write() from public, anon, authenticated;

drop trigger if exists store_supplier_products_before_write on public.store_supplier_products;
create trigger store_supplier_products_before_write
before insert or update on public.store_supplier_products
for each row execute function private.store_supplier_products_before_write();

alter table public.store_supplier_products enable row level security;
revoke all on public.store_supplier_products from public, anon, authenticated;
grant select, insert, update, delete on public.store_supplier_products to authenticated;

drop policy if exists store_supplier_products_staff_select on public.store_supplier_products;
create policy store_supplier_products_staff_select
on public.store_supplier_products for select to authenticated
using ((select private.is_dashboard_staff()));

drop policy if exists store_supplier_products_staff_insert on public.store_supplier_products;
create policy store_supplier_products_staff_insert
on public.store_supplier_products for insert to authenticated
with check ((select private.is_dashboard_staff()));

drop policy if exists store_supplier_products_staff_update on public.store_supplier_products;
create policy store_supplier_products_staff_update
on public.store_supplier_products for update to authenticated
using ((select private.is_dashboard_staff()))
with check ((select private.is_dashboard_staff()));

drop policy if exists store_supplier_products_staff_delete on public.store_supplier_products;
create policy store_supplier_products_staff_delete
on public.store_supplier_products for delete to authenticated
using ((select private.is_dashboard_staff()));

-- Read-only suggestions: product/supplier pairs already bought on real purchase
-- orders but not mapped yet, with the latest unit cost. Runs as the caller, so
-- the existing staff RLS on purchase orders still applies.
create or replace function public.dashboard_supplier_mapping_suggestions(
  p_supplier_id uuid default null,
  p_limit integer default 200
)
returns table (
  supplier_id uuid,
  product_id uuid,
  variant_id uuid,
  last_unit_cost numeric,
  currency text,
  last_ordered_at timestamptz,
  order_count integer,
  total_quantity integer
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if not (select private.is_dashboard_staff()) then
    raise exception 'dashboard_staff_required' using errcode = '42501';
  end if;

  return query
  with lines as (
    select po.supplier_id, poi.product_id, poi.variant_id, poi.unit_cost,
      upper(po.currency) as currency, po.created_at, po.id as purchase_order_id,
      poi.expected_quantity,
      row_number() over (
        partition by po.supplier_id, poi.product_id, poi.variant_id
        order by po.created_at desc, poi.created_at desc
      ) as recency
    from public.store_purchase_order_items poi
    join public.store_purchase_orders po on po.id = poi.purchase_order_id
    where po.status in ('approved', 'ordered', 'partially_received', 'received', 'closed')
      and poi.product_id is not null
      and (p_supplier_id is null or po.supplier_id = p_supplier_id)
  )
  select l.supplier_id, l.product_id, l.variant_id,
    max(l.unit_cost) filter (where l.recency = 1),
    max(l.currency) filter (where l.recency = 1),
    max(l.created_at),
    count(distinct l.purchase_order_id)::integer,
    coalesce(sum(l.expected_quantity), 0)::integer
  from lines l
  where not exists (
    select 1 from public.store_supplier_products m
    where m.supplier_id = l.supplier_id
      and m.product_id = l.product_id
      and m.variant_id is not distinct from l.variant_id
  )
  group by l.supplier_id, l.product_id, l.variant_id
  order by max(l.created_at) desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.dashboard_supplier_mapping_suggestions(uuid, integer) from public, anon;
grant execute on function public.dashboard_supplier_mapping_suggestions(uuid, integer) to authenticated;
