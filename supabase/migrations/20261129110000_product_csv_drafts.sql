create or replace function private.consume_product_csv_import_budget()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  return (select allowed from public.consume_edge_rate_limit('product_csv:' || auth.uid()::text, 60, 5));
end;
$$;
revoke all on function private.consume_product_csv_import_budget() from public, anon, authenticated;
grant execute on function private.consume_product_csv_import_budget() to authenticated;

create or replace function public.import_store_product_drafts(p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  entry jsonb;
  slug text;
  row_title text;
  description text;
  row_sku text;
  row_barcode text;
  condition text;
  options jsonb;
  catalog jsonb;
  category_id uuid;
  draft_id uuid;
  first_variant_id uuid;
  variants jsonb := '{}'::jsonb;
  drafts jsonb := '{}'::jsonb;
  original jsonb;
  created integer := 0;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or pg_column_size(p_rows) > 1048576
     or jsonb_array_length(p_rows) not between 1 and 100 then
    raise exception 'CSV import limit is 100 rows and 1 MB of parsed data';
  end if;

  if not private.consume_product_csv_import_budget() then
    raise exception 'CSV import limit reached. Try again in a minute.';
  end if;

  -- Imports use one transaction. Serialize import batches to keep duplicate
  -- detection consistent while the normal editor allocates each new slug.
  perform pg_advisory_xact_lock(89215416);
  for entry in select value from jsonb_array_elements(p_rows) loop
    slug := btrim(entry->>'slug');
    row_title := btrim(entry->>'title');
    description := btrim(coalesce(entry->>'description', ''));
    row_sku := btrim(coalesce(entry->>'sku', ''));
    row_barcode := btrim(coalesce(entry->>'barcode', ''));
    condition := coalesce(entry->>'condition', '');
    options := entry->'options';
    category_id := (entry->>'categoryId')::uuid;
    if slug is null or slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(slug) > 180
       or char_length(coalesce(row_title, '')) not between 1 and 180 or char_length(description) > 5000
       or char_length(row_sku) > 120 or char_length(row_barcode) > 120
       or condition not in ('','brand_new','open_box','refurbished','used')
       or jsonb_typeof(options) is distinct from 'object' or options ? 'condition' then
      raise exception 'invalid product data';
    end if;
    if exists (
      select 1 from public.store_product_variants
      where (row_sku <> '' and lower(btrim(store_product_variants.sku)) = lower(row_sku))
         or (row_barcode <> '' and lower(btrim(store_product_variants.barcode)) = lower(row_barcode))
    ) then
      raise exception 'SKU or barcode already exists';
    end if;
    if condition <> '' then options := options || jsonb_build_object('condition', condition); end if;
    catalog := jsonb_build_object('condition', condition, 'customSpecs', entry->'customSpecs');

    original := drafts->slug;
    first_variant_id := null;
    if original is null then
      if exists (
        select 1 from public.store_products as product
        where product.handle = slug or lower(btrim(product.title)) = lower(row_title)
      ) then
        raise exception 'product title or slug already exists';
      end if;
      draft_id := (public.save_store_advanced_product(
        jsonb_build_object(
          'p_title', row_title, 'p_description', description, 'p_category_id', category_id,
          'p_status', 'draft', 'p_price', coalesce((entry->>'price')::numeric, 0),
          'p_compare_at_price', (entry->>'compareAt')::numeric, 'p_stock', 0,
          'p_collection_ids', '[]'::jsonb, 'p_specifications', '{}'::jsonb
        ),
        '{"tags":[]}'::jsonb, catalog, null, slug
      )->>'id')::uuid;
      select id into first_variant_id from public.store_product_variants where product_id = draft_id;
      drafts := drafts || jsonb_build_object(slug, jsonb_build_object(
        'id', draft_id, 'title', row_title, 'description', description, 'categoryId', category_id
      ));
      created := created + 1;
    else
      draft_id := (original->>'id')::uuid;
      if original->>'title' is distinct from row_title or original->>'description' is distinct from description
         or (original->>'categoryId')::uuid is distinct from category_id or options = '{}'::jsonb then
        raise exception 'repeated slug requires matching product data and distinct variant options';
      end if;
    end if;

    perform public.save_store_advanced_variants(draft_id, jsonb_build_array(jsonb_build_object(
      'id', first_variant_id, 'stockBaseline', 0, 'expectedCost', null, 'details', catalog,
      'p_title', case when options = '{}'::jsonb then 'Default' else (
        select left(string_agg(value, ' / ' order by key), 180) from jsonb_each_text(options)
      ) end, 'p_sku', row_sku, 'p_barcode', row_barcode, 'p_price', coalesce((entry->>'price')::numeric, 0),
      'p_compare_at_price', (entry->>'compareAt')::numeric, 'p_stock', 0,
      'p_track_inventory', true, 'p_allow_backorder', false, 'p_options', options, 'p_image_url', '',
      'p_sort_order', coalesce((variants->>slug)::integer, 0) * 10, 'p_is_active', true
    )));
    variants := variants || jsonb_build_object(slug, coalesce((variants->>slug)::integer, 0) + 1);
  end loop;
  return created;
exception when others then
  if entry is null then raise; end if;
  raise exception 'CSV row %: %', coalesce((entry->>'row')::integer, 1), sqlerrm;
end;
$$;

revoke all on function public.import_store_product_drafts(jsonb) from public, anon;
grant execute on function public.import_store_product_drafts(jsonb) to authenticated;

create or replace function public.check_store_product_csv_conflicts(p_rows jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or pg_column_size(p_rows) > 1048576
     or jsonb_array_length(p_rows) not between 1 and 100 then
    raise exception 'CSV validation limit is 100 rows and 1 MB of parsed data';
  end if;
  return (
    with supplied as (
      select (entry->>'row')::integer as row_number, entry->>'slug' as slug,
        lower(btrim(entry->>'title')) as title,
        nullif(lower(btrim(entry->>'sku')), '') as sku,
        nullif(lower(btrim(entry->>'barcode')), '') as barcode
      from jsonb_array_elements(p_rows) as item(entry)
    ), errors as (
      select input.row_number, 'Product title or slug already exists.' as message from supplied as input
      where exists (
        select 1 from public.store_products as product
        where product.handle = input.slug or lower(btrim(product.title)) = input.title
      )
      union all
      select input.row_number, 'SKU or barcode already exists.' from supplied as input
      where exists (
        select 1 from public.store_product_variants as variant
        where lower(btrim(variant.sku)) = input.sku or lower(btrim(variant.barcode)) = input.barcode
      )
    )
    select coalesce(jsonb_agg(jsonb_build_object('row', row_number, 'message', message) order by row_number, message), '[]'::jsonb)
    from errors
  );
end;
$$;
revoke all on function public.check_store_product_csv_conflicts(jsonb) from public, anon;
grant execute on function public.check_store_product_csv_conflicts(jsonb) to authenticated;
