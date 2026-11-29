alter table public.store_product_variants add column catalog_details jsonb;
grant select (catalog_details) on public.store_product_variants to anon, authenticated;

create trigger validate_store_variant_catalog_details
before insert or update of catalog_details on public.store_product_variants
for each row execute function private.validate_store_catalog_details();

create table public.store_variant_expected_costs (
  variant_id uuid primary key references public.store_product_variants(id) on delete cascade,
  expected_cost numeric(12,2) check (expected_cost >= 0 and expected_cost <> 'NaN'::numeric),
  updated_at timestamptz not null default now()
);
alter table public.store_variant_expected_costs enable row level security;
revoke all on table public.store_variant_expected_costs from public, anon, authenticated;
grant select, insert, update on public.store_variant_expected_costs to authenticated;
create policy store_variant_expected_costs_staff on public.store_variant_expected_costs
for all to authenticated using ((select private.is_dashboard_staff()))
with check ((select private.is_dashboard_staff()));

create or replace function private.audit_store_expected_variant_cost()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and old.expected_cost is not distinct from new.expected_cost then return new; end if;
  insert into public.store_catalog_audit_log(product_id, variant_id, entity_type, action, before_data, after_data, changed_by)
  select product_id, id, 'variant', lower(tg_op),
    case when tg_op = 'UPDATE' then jsonb_build_object('expected_cost', old.expected_cost) end,
    jsonb_build_object('expected_cost', new.expected_cost), auth.uid()
  from public.store_product_variants where id = new.variant_id;
  return new;
end;
$$;
revoke all on function private.audit_store_expected_variant_cost() from public, anon, authenticated;
create trigger audit_store_expected_variant_cost
after insert or update on public.store_variant_expected_costs
for each row execute function private.audit_store_expected_variant_cost();

create or replace function private.advanced_variant_option_key(options jsonb)
returns jsonb
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(jsonb_object_agg(
    case lower(btrim(key))
      when 'colour' then 'color' when 'capacity' then 'storage'
      else lower(regexp_replace(btrim(key), '[[:space:]_-]+', ' ', 'g'))
    end,
    lower(regexp_replace(btrim(value), '[[:space:]]+', ' ', 'g'))
    order by key
  ), '{}'::jsonb)
  from jsonb_each_text(case when jsonb_typeof(options) = 'object' then options else '{}'::jsonb end)
$$;
revoke all on function private.advanced_variant_option_key(jsonb) from public, anon, authenticated;

create or replace function private.guard_advanced_variant_options()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  signature jsonb;
begin
  if tg_op = 'UPDATE' and new.options is not distinct from old.options then return new; end if;
  if jsonb_typeof(new.options) <> 'object' or octet_length(new.options::text) > 8192
     or (select count(*) from jsonb_object_keys(new.options)) > 24
     or exists (
       select 1 from jsonb_each(new.options) as option
       where char_length(btrim(option.key)) not between 1 and 64
       or lower(btrim(option.key)) in ('__proto__','prototype','constructor')
       or jsonb_typeof(option.value) not in ('string','number','boolean')
       or char_length(btrim(option.value #>> '{}')) not between 1 and 160
     ) then
    raise exception 'invalid variant options';
  end if;
  if new.options ? 'condition' and coalesce(new.options->>'condition', '') not in ('brand_new','open_box','refurbished','used') then
    raise exception 'invalid variant condition';
  end if;
  signature := private.advanced_variant_option_key(new.options);
  if signature <> '{}'::jsonb then
    perform pg_advisory_xact_lock(hashtextextended(new.product_id::text, 51029));
    if exists (
      select 1 from public.store_product_variants as variant
      where variant.product_id = new.product_id and variant.id <> new.id
      and private.advanced_variant_option_key(variant.options) = signature
    ) then
      raise exception 'duplicate variant option combination';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_advanced_variant_options() from public, anon, authenticated;
create trigger guard_advanced_variant_options
before insert or update of options on public.store_product_variants
for each row execute function private.guard_advanced_variant_options();

create or replace function public.save_store_advanced_variants(p_product_id uuid, p_batch jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  item jsonb;
  variant public.store_product_variants%rowtype;
  product public.store_products%rowtype;
  variant_id uuid;
  variant_cost numeric;
  variant_details jsonb;
  price numeric;
  compare_at numeric;
  stock integer;
  saved jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if jsonb_typeof(p_batch) is distinct from 'array' or pg_column_size(p_batch) > 524288
     or jsonb_array_length(p_batch) not between 1 and 100 then
    raise exception 'variant batch must have 1 to 100 rows';
  end if;
  select * into product from public.store_products where id = p_product_id for update;
  if not found then raise exception 'product not found'; end if;
  for item in select value from jsonb_array_elements(p_batch) loop
    variant_id := (item->>'id')::uuid;
    variant_cost := (item->>'expectedCost')::numeric;
    variant_details := item->'details';
    if variant_details = 'null'::jsonb then variant_details := null; end if;
    price := (item->>'p_price')::numeric;
    compare_at := (item->>'p_compare_at_price')::numeric;
    stock := (item->>'p_stock')::integer;
    if price is null or price < 0 or price > 9999999999.99
       or (compare_at is not null and (compare_at < price or compare_at > 9999999999.99))
       or stock is null or stock < 0 then
      raise exception 'invalid variant price or stock';
    end if;
    if product.status = 'active' and product.catalog_details is not null
       and coalesce((item->>'p_is_active')::boolean, true) and price <= 0 then
      raise exception 'published variants require a positive price';
    end if;
    if variant_cost is not null and (variant_cost < 0 or variant_cost > 9999999999.99
       or scale(trim_scale(variant_cost)) > 2) then
      raise exception 'invalid expected variant cost';
    end if;
    if variant_id is null then
      variant := public.create_store_product_variant(
        p_product_id, item->>'p_title', item->>'p_sku', item->>'p_barcode', price, compare_at, stock,
        (item->>'p_track_inventory')::boolean, (item->>'p_allow_backorder')::boolean,
        item->'p_options', (
          select image.url from public.store_product_images as image
          where image.product_id = p_product_id and image.url = item->>'p_image_url' limit 1
        ), (item->>'p_sort_order')::integer, (item->>'p_is_active')::boolean
      );
    else
      select * into variant from public.store_product_variants where product_id = p_product_id and id = variant_id for update;
      if not found then raise exception 'variant not found'; end if;
      if (item->>'stockBaseline')::integer is distinct from stock
         and (item->>'stockBaseline')::integer is distinct from variant.stock_quantity then
        raise exception 'variant stock changed. Reload before making a stock adjustment.';
      end if;
      stock := case when (item->>'stockBaseline')::integer = stock then variant.stock_quantity else stock end;
      variant := public.update_store_product_variant(
        variant_id, item->>'p_title', item->>'p_sku', item->>'p_barcode', price, compare_at, stock,
        (item->>'p_track_inventory')::boolean, (item->>'p_allow_backorder')::boolean,
        item->'p_options',
        case when item->>'p_image_url' is distinct from coalesce(item->>'imageBaseline', '')
          and exists (select 1 from public.store_product_images where product_id = p_product_id and url = item->>'p_image_url')
          then item->>'p_image_url' else coalesce(variant.image_url, '') end,
        (item->>'p_sort_order')::integer, (item->>'p_is_active')::boolean
      );
    end if;
    if variant_details is distinct from variant.catalog_details then
      update public.store_product_variants set catalog_details = variant_details
      where id = variant.id returning * into variant;
    end if;
    if variant_cost is not null then
      insert into public.store_variant_expected_costs(variant_id, expected_cost)
      values (variant.id, variant_cost)
      on conflict on constraint store_variant_expected_costs_pkey do update
        set expected_cost = excluded.expected_cost, updated_at = now()
      where store_variant_expected_costs.expected_cost is distinct from excluded.expected_cost;
    else
      update public.store_variant_expected_costs as cost set expected_cost = null, updated_at = now()
      where cost.variant_id = variant.id and cost.expected_cost is not null;
    end if;
    saved := saved || jsonb_build_array(to_jsonb(variant) || jsonb_build_object('expected_cost', variant_cost));
  end loop;
  return saved;
end;
$$;

revoke all on function public.save_store_advanced_variants(uuid,jsonb) from public, anon;
grant execute on function public.save_store_advanced_variants(uuid,jsonb) to authenticated;
