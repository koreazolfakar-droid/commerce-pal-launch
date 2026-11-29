-- Allow unpriced drafts. Preserve the deployed editor's variant-owned field
-- validation, stock transaction, and image alt text on edits.
create or replace function public.save_store_product_editor(
  p_product_id uuid,
  p_title text,
  p_description text,
  p_brand_id uuid,
  p_category_id uuid,
  p_status text,
  p_price numeric,
  p_compare_at_price numeric,
  p_sku text,
  p_barcode text,
  p_stock integer,
  p_image_url text,
  p_seo_title text,
  p_seo_description text,
  p_specifications jsonb,
  p_collection_ids uuid[],
  p_expected_stock integer
)
returns jsonb
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_product public.store_products%rowtype;
  v_variant public.store_product_variants%rowtype;
  v_product_id uuid;
  v_category_name text;
  v_spec_template jsonb := '{"sections":[]}'::jsonb;
  v_specifications jsonb := coalesce(p_specifications, '{}'::jsonb);
  v_stored_specifications jsonb;
  v_variant_count integer := 0;
  v_variant_delta integer := 0;
  v_base_handle text;
  v_handle text;
  v_suffix integer := 2;
  v_image_id uuid;
  v_normalized_image_url text;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;

  if nullif(btrim(coalesce(p_title, '')), '') is null then
    raise exception 'product title is required';
  end if;
  if char_length(btrim(p_title)) > 180 then
    raise exception 'product title is too long';
  end if;
  if p_status not in ('active', 'draft', 'archived') then
    raise exception 'invalid product status';
  end if;


  if p_brand_id is not null
     and not exists (select 1 from public.cms_brands where id = p_brand_id) then
    raise exception 'selected brand no longer exists';
  end if;

  if p_category_id is not null then
    select category.name, category.spec_template
      into v_category_name, v_spec_template
    from public.store_categories as category
    where category.id = p_category_id;

    if v_category_name is null then
      raise exception 'selected category no longer exists';
    end if;
  end if;

  if jsonb_typeof(v_specifications) <> 'object' then
    raise exception 'product specifications must be an object';
  end if;
  if pg_column_size(v_specifications) > 65536 then
    raise exception 'product specifications are too large';
  end if;
  if p_category_id is null and v_specifications <> '{}'::jsonb then
    raise exception 'product specifications require a category';
  end if;
  if exists (
    select 1
    from jsonb_each(v_specifications) as entry(key, value)
    where jsonb_typeof(entry.value) not in ('string', 'number', 'boolean')
  ) then
    raise exception 'product specification values must be scalar';
  end if;
  if exists (
    select 1
    from jsonb_object_keys(v_specifications) as supplied(key)
    where not exists (
      select 1
      from jsonb_array_elements(coalesce(v_spec_template -> 'sections', '[]'::jsonb)) as section(value)
      cross join lateral jsonb_array_elements(
        coalesce(section.value -> 'fields', '[]'::jsonb)
      ) as field(value)
      where field.value ->> 'key' = supplied.key
    )
  ) then
    raise exception 'product specification field is not allowed for this category';
  end if;

  if p_product_id is not null then
    select *
      into v_product
    from public.store_products
    where id = p_product_id
    for update;

    if not found then
      raise exception 'product not found';
    end if;

    v_product_id := v_product.id;

    -- Keep previously selected key specification IDs when they still exist
    -- in the newly edited set of category-validated specification values.
    v_stored_specifications := jsonb_build_object(
      'values', v_specifications,
      'keySpecs', coalesce((
        select jsonb_agg(prior_key.key_name order by prior_key.position)
        from jsonb_array_elements_text(
          coalesce(v_product.specifications -> 'keySpecs', '[]'::jsonb)
        ) with ordinality as prior_key(key_name, position)
        where v_specifications ? prior_key.key_name
      ), '[]'::jsonb)
    );

    select count(*)
      into v_variant_count
    from public.store_product_variants
    where product_id = v_product_id;

    if v_variant_count <= 1 then
      if p_price is null or p_price < 0 or (p_status = 'active' and p_price = 0) then
        raise exception 'published price must be greater than zero';
      end if;
      if p_compare_at_price is not null and p_compare_at_price < p_price then
        raise exception 'compare-at price cannot be lower than price';
      end if;
      if p_stock is null or p_stock < 0 then
        raise exception 'stock cannot be negative';
      end if;
    end if;

    update public.store_products
    set
      title = btrim(p_title),
      description = btrim(coalesce(p_description, '')),
      brand_id = p_brand_id,
      category_id = p_category_id,
      product_type = v_category_name,
      status = p_status,
      currency = 'USD',
      track_inventory = v_product.track_inventory,
      sku = case
        when v_variant_count <= 1 then nullif(btrim(coalesce(p_sku, '')), '')
        else v_product.sku
      end,
      barcode = case
        when v_variant_count <= 1 then nullif(btrim(coalesce(p_barcode, '')), '')
        else v_product.barcode
      end,
      seo_title = nullif(btrim(coalesce(p_seo_title, '')), ''),
      seo_description = nullif(btrim(coalesce(p_seo_description, '')), ''),
      specifications = v_stored_specifications,
      published_at = case
        when p_status = 'active' then coalesce(v_product.published_at, now())
        else null
      end
    where id = v_product_id
    returning * into v_product;
  else
    if p_price is null or p_price < 0 or (p_status = 'active' and p_price = 0) then
      raise exception 'published price must be greater than zero';
    end if;
    if p_compare_at_price is not null and p_compare_at_price < p_price then
      raise exception 'compare-at price cannot be lower than price';
    end if;
    if p_stock is null or p_stock < 0 then
      raise exception 'stock cannot be negative';
    end if;

    v_product_id := gen_random_uuid();

    -- The browser sends flat values, but the live catalog CHECK and trigger
    -- require a JSON document with values:{} and keySpecs:[].
    v_stored_specifications := jsonb_build_object(
      'values', v_specifications,
      'keySpecs', '[]'::jsonb
    );

    v_base_handle := lower(btrim(p_title));
    v_base_handle := regexp_replace(v_base_handle, '[^a-z0-9]+', '-', 'g');
    v_base_handle := btrim(v_base_handle, '-');
    if v_base_handle = '' then
      v_base_handle := 'product';
    end if;

    -- Serialize handle allocation for the same base slug so two simultaneous
    -- creates cannot both choose the same unique handle.
    perform pg_advisory_xact_lock(hashtextextended(v_base_handle, 0));

    v_handle := v_base_handle;
    while exists (
      select 1
      from public.store_products
      where handle = v_handle
    ) loop
      v_handle := left(v_base_handle, 170) || '-' || v_suffix::text;
      v_suffix := v_suffix + 1;
    end loop;

    insert into public.store_products (
      id,
      title,
      handle,
      description,
      brand_id,
      category_id,
      product_type,
      status,
      currency,
      base_price,
      compare_at_price,
      sku,
      barcode,
      stock_quantity,
      track_inventory,
      seo_title,
      seo_description,
      specifications,
      published_at
    ) values (
      v_product_id,
      btrim(p_title),
      v_handle,
      btrim(coalesce(p_description, '')),
      p_brand_id,
      p_category_id,
      v_category_name,
      p_status,
      'USD',
      p_price,
      p_compare_at_price,
      nullif(btrim(coalesce(p_sku, '')), ''),
      nullif(btrim(coalesce(p_barcode, '')), ''),
      p_stock,
      true,
      nullif(btrim(coalesce(p_seo_title, '')), ''),
      nullif(btrim(coalesce(p_seo_description, '')), ''),
      v_stored_specifications,
      case when p_status = 'active' then now() else null end
    )
    returning * into v_product;

    v_variant_count := 0;
  end if;

  -- The compact product editor owns pricing/inventory only while the product has
  -- zero or one variant. Multi-variant products stay fully managed by Variant Manager.
  if v_variant_count <= 1 then
    select *
      into v_variant
    from public.store_product_variants
    where product_id = v_product_id
    order by sort_order, created_at
    limit 1
    for update;

    -- NULL means that this save did not request an inventory change. Preserve
    -- the locked, current stock even when the editor was opened before a sale.
    -- A requested adjustment must match the snapshot the user actually edited.
    if p_product_id is not null then
      if p_expected_stock is null then
        p_stock := coalesce(v_variant.stock_quantity, v_product.stock_quantity);
      elsif coalesce(v_variant.stock_quantity, v_product.stock_quantity)
            is distinct from p_expected_stock then
        raise exception 'product_editor_stock_conflict';
      end if;
    end if;

    if v_variant.id is null then
      insert into public.store_product_variants (
        product_id,
        title,
        sku,
        barcode,
        price,
        compare_at_price,
        stock_quantity,
        track_inventory,
        allow_backorder,
        options,
        image_url,
        sort_order,
        is_active
      ) values (
        v_product_id,
        'Default',
        nullif(btrim(coalesce(p_sku, '')), ''),
        nullif(btrim(coalesce(p_barcode, '')), ''),
        p_price,
        p_compare_at_price,
        p_stock,
        true,
        false,
        '{}'::jsonb,
        null,
        0,
        true
      )
      returning * into v_variant;

      if v_variant.stock_quantity <> 0 then
        insert into public.store_inventory_movements (
          product_id,
          variant_id,
          movement_type,
          quantity_delta,
          reference_type,
          note,
          created_by
        ) values (
          v_product_id,
          v_variant.id,
          'adjustment',
          v_variant.stock_quantity,
          'product_editor',
          'Initial product-editor stock',
          auth.uid()
        );
      end if;
    else
      v_variant_delta := p_stock - v_variant.stock_quantity;

      update public.store_product_variants
      set
        title = coalesce(nullif(btrim(v_variant.title), ''), 'Default'),
        sku = nullif(btrim(coalesce(p_sku, '')), ''),
        barcode = nullif(btrim(coalesce(p_barcode, '')), ''),
        price = p_price,
        compare_at_price = p_compare_at_price,
        stock_quantity = p_stock,
        track_inventory = v_variant.track_inventory,
        allow_backorder = v_variant.allow_backorder,
        options = v_variant.options,
        image_url = v_variant.image_url,
        sort_order = v_variant.sort_order,
        is_active = v_variant.is_active,
        updated_at = now()
      where id = v_variant.id
      returning * into v_variant;

      if v_variant_delta <> 0 then
        insert into public.store_inventory_movements (
          product_id,
          variant_id,
          movement_type,
          quantity_delta,
          reference_type,
          note,
          created_by
        ) values (
          v_product_id,
          v_variant.id,
          'adjustment',
          v_variant_delta,
          'product_editor',
          'Product editor stock change',
          auth.uid()
        );
      end if;
    end if;
  end if;

  -- Collection membership is part of the same SQL transaction. Any invalid
  -- collection raises inside this call and rolls the product/variant changes back.
  perform public.set_store_product_collections(
    v_product_id,
    coalesce(p_collection_ids, '{}'::uuid[])
  );

  -- Product media files are uploaded separately, but the primary image database
  -- metadata can still be committed atomically with the editor save.
  v_normalized_image_url := nullif(btrim(coalesce(p_image_url, '')), '');
  if v_normalized_image_url is not null then
    select image.id
      into v_image_id
    from public.store_product_images as image
    where image.product_id = v_product_id
      and image.url = v_normalized_image_url
    order by image.is_primary desc, image.sort_order, image.created_at
    limit 1
    for update;

    if v_image_id is null then
      select image.id
        into v_image_id
      from public.store_product_images as image
      where image.product_id = v_product_id
      order by image.is_primary desc, image.sort_order, image.created_at
      limit 1
      for update;
    end if;

    update public.store_product_images
    set is_primary = false
    where product_id = v_product_id
      and is_primary = true
      and (v_image_id is null or id <> v_image_id);

    if v_image_id is null then
      insert into public.store_product_images (
        product_id,
        url,
        alt_text,
        sort_order,
        is_primary
      ) values (
        v_product_id,
        v_normalized_image_url,
        btrim(p_title),
        0,
        true
      )
      returning id into v_image_id;
    else
      update public.store_product_images
      set
        url = v_normalized_image_url,
        is_primary = true
      where id = v_image_id;
    end if;
  end if;

  select *
    into v_product
  from public.store_products
  where id = v_product_id;

  return jsonb_build_object(
    'id', v_product.id,
    'handle', v_product.handle,
    'variant_managed_separately', v_variant_count > 1,
    'stock', case when v_variant_count <= 1 then v_variant.stock_quantity else v_product.stock_quantity end
  );
end;
$$;

alter table public.store_products add column catalog_details jsonb,
  add column serial_tracking boolean not null default false;
grant select (catalog_details) on public.store_products to anon, authenticated;

create or replace function private.validate_store_catalog_details()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  details jsonb := new.catalog_details;
  warranty jsonb;
  spec jsonb;
  field text;
  field_type text;
begin
  if details is null then return new; end if;
  if jsonb_typeof(details) <> 'object' or octet_length(details::text) > 24000
     or details - array['condition','grade','batteryHealth','batteryCycles','defects',
        'repairs','accessories','originalBox','modelNumber','noindex','canonicalPath','customSpecs','warranty'] <> '{}'::jsonb then
    raise exception 'invalid product catalog details';
  end if;
  if coalesce(details->>'condition', '') not in ('','brand_new','open_box','refurbished','used')
     or coalesce(details->>'grade', '') not in ('','A+','A','B','C') then
    raise exception 'invalid product condition or grade';
  end if;
  foreach field in array array['defects', 'repairs', 'accessories', 'modelNumber'] loop
    if details ? field and (jsonb_typeof(details->field) <> 'string'
       or char_length(details->>field) > (case when field = 'modelNumber' then 120 else 1000 end)) then
      raise exception 'invalid product detail field';
    end if;
  end loop;
  foreach field in array array['batteryHealth','batteryCycles'] loop
    field_type := jsonb_typeof(details->field);
    if field_type is null or field_type = 'null' then continue; end if;
    if field_type <> 'number' then raise exception 'invalid battery measurement'; end if;
    if (details->>field)::numeric <> trunc((details->>field)::numeric)
       or (details->>field)::numeric not between 0 and (case when field = 'batteryHealth' then 100 else 100000 end) then
      raise exception 'invalid battery measurement';
    end if;
  end loop;
  if details ? 'canonicalPath' and (jsonb_typeof(details->'canonicalPath') <> 'string'
     or char_length(details->>'canonicalPath') > 189
     or (details->>'canonicalPath' <> '' and details->>'canonicalPath' !~ '^/product/[a-z0-9]+(-[a-z0-9]+)*$')) then
    raise exception 'invalid canonical product URL';
  end if;
  if (details ? 'originalBox' and jsonb_typeof(details->'originalBox') not in ('null', 'boolean'))
     or (details ? 'noindex' and jsonb_typeof(details->'noindex') <> 'boolean') then
    raise exception 'invalid product settings';
  end if;
  if coalesce(details->>'condition', '') not in ('used','refurbished') and (
    coalesce(details->>'grade', '') <> '' or details->>'batteryHealth' is not null
    or details->>'batteryCycles' is not null or details->>'originalBox' is not null
    or coalesce(details->>'defects', '') <> '' or coalesce(details->>'repairs', '') <> ''
    or coalesce(details->>'accessories', '') <> ''
  ) then
    raise exception 'device condition details require a used or refurbished product';
  end if;
  if details ? 'customSpecs' then
    if jsonb_typeof(details->'customSpecs') <> 'array' or jsonb_array_length(details->'customSpecs') > 24 then
      raise exception 'invalid custom specifications';
    end if;
    for spec in select value from jsonb_array_elements(details->'customSpecs') loop
      if jsonb_typeof(spec) <> 'object' or spec - array['name','value'] <> '{}'::jsonb
         or jsonb_typeof(spec->'name') is distinct from 'string'
         or jsonb_typeof(spec->'value') is distinct from 'string'
         or char_length(btrim(spec->>'name')) not between 1 and 100
         or char_length(btrim(spec->>'value')) not between 1 and 500 then
        raise exception 'invalid custom specification';
      end if;
    end loop;
    if exists (
      select 1 from jsonb_array_elements(details->'customSpecs') as element(value)
      group by lower(btrim(element.value->>'name')) having count(*) > 1
    ) then
      raise exception 'duplicate custom specification';
    end if;
  end if;
  warranty := details->'warranty';
  if warranty is not null then
    if jsonb_typeof(warranty) <> 'object'
       or warranty - array['type','duration','unit','start','provider','terms'] <> '{}'::jsonb
       or coalesce(warranty->>'type', '') not in ('none','store','local','international')
       or coalesce(warranty->>'unit', '') not in ('days','months','years')
       or coalesce(warranty->>'start', '') not in ('sale','activation')
       or jsonb_typeof(warranty->'provider') is distinct from 'string'
       or jsonb_typeof(warranty->'terms') is distinct from 'string'
       or char_length(warranty->>'provider') > 160 or char_length(warranty->>'terms') > 2000 then
      raise exception 'invalid warranty policy';
    end if;
    if warranty->>'type' <> 'none' then
      if jsonb_typeof(warranty->'duration') is distinct from 'number' then
        raise exception 'warranty duration is required';
      end if;
      if (warranty->>'duration')::numeric <> trunc((warranty->>'duration')::numeric)
         or (warranty->>'duration')::numeric not between 1 and
            (case warranty->>'unit' when 'days' then 9125 when 'months' then 300 else 25 end) then
        raise exception 'invalid warranty duration';
      end if;
    elsif warranty->>'duration' is not null then
      raise exception 'no warranty cannot have a duration';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.validate_store_catalog_details() from public, anon, authenticated;
create trigger validate_store_catalog_details
before insert or update of catalog_details on public.store_products
for each row execute function private.validate_store_catalog_details();

create table public.store_product_expected_costs (
  product_id uuid primary key references public.store_products(id) on delete cascade,
  expected_cost numeric(12,2) check (expected_cost >= 0 and expected_cost <> 'NaN'::numeric),
  updated_at timestamptz not null default now()
);
alter table public.store_product_expected_costs enable row level security;
revoke all on table public.store_product_expected_costs from public, anon, authenticated;
grant select, insert, update on public.store_product_expected_costs to authenticated;
create policy store_product_expected_costs_staff on public.store_product_expected_costs
for all to authenticated using ((select private.is_dashboard_staff()))
with check ((select private.is_dashboard_staff()));

create or replace function private.audit_store_expected_product_cost()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and old.expected_cost is not distinct from new.expected_cost then return new; end if;
  insert into public.store_catalog_audit_log(product_id, entity_type, action, before_data, after_data, changed_by)
  values (new.product_id, 'product', lower(tg_op),
    case when tg_op = 'UPDATE' then jsonb_build_object('expected_cost', old.expected_cost) end,
    jsonb_build_object('expected_cost', new.expected_cost), auth.uid());
  return new;
end;
$$;
revoke all on function private.audit_store_expected_product_cost() from public, anon, authenticated;
create trigger audit_store_expected_product_cost
after insert or update on public.store_product_expected_costs
for each row execute function private.audit_store_expected_product_cost();

create or replace function private.guard_advanced_product_publication()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  product public.store_products%rowtype;
begin
  if tg_op = 'UPDATE' and old.status = 'active' then return null; end if;
  select * into product from public.store_products where id = new.id;
  if product.status is distinct from 'active' or product.catalog_details is null then return null; end if;
  if btrim(product.title) = ''
     or not exists (select 1 from public.store_product_images where product_id = new.id and btrim(url) <> '')
     or not exists (select 1 from public.store_product_variants where product_id = new.id and is_active)
     or exists (select 1 from public.store_product_variants where product_id = new.id and is_active and price <= 0) then
    raise exception 'publication requires a title, an image and positive prices for active variants';
  end if;
  return null;
end;
$$;
revoke all on function private.guard_advanced_product_publication() from public, anon, authenticated;
create constraint trigger guard_advanced_product_publication
after insert or update of status on public.store_products deferrable initially deferred
for each row when (new.status = 'active')
execute function private.guard_advanced_product_publication();

create or replace function public.save_store_advanced_product(
  p_editor jsonb, p_details jsonb, p_catalog_details jsonb, p_expected_cost numeric, p_slug text,
  p_serial_tracking boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  result jsonb;
  product_id uuid;
  slug text := nullif(btrim(p_slug), '');
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;
  if p_catalog_details is null or jsonb_typeof(p_catalog_details) <> 'object' then
    raise exception 'catalog details are required';
  end if;
  if p_expected_cost is not null and (p_expected_cost < 0 or p_expected_cost > 9999999999.99
     or scale(trim_scale(p_expected_cost)) > 2) then
    raise exception 'invalid expected cost';
  end if;
  if slug is not null and (char_length(slug) > 180 or slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$') then
    raise exception 'invalid product slug';
  end if;
  result := public.save_store_product_editor_details(p_editor, p_details);
  product_id := (result->>'id')::uuid;
  update public.store_products as product
  set catalog_details = p_catalog_details, handle = coalesce(slug, product.handle),
      serial_tracking = coalesce(p_serial_tracking, false)
  where id = product_id
  returning jsonb_set(result, '{handle}', to_jsonb(product.handle)) into result;

  if p_expected_cost is not null then
    insert into public.store_product_expected_costs(product_id, expected_cost)
    values (product_id, p_expected_cost)
    on conflict on constraint store_product_expected_costs_pkey do update
      set expected_cost = excluded.expected_cost, updated_at = now()
    where store_product_expected_costs.expected_cost is distinct from excluded.expected_cost;
  else
    update public.store_product_expected_costs as cost set expected_cost = null, updated_at = now()
    where cost.product_id = (result->>'id')::uuid and cost.expected_cost is not null;
  end if;
  return result;
end;
$$;
revoke all on function public.save_store_advanced_product(jsonb,jsonb,jsonb,numeric,text,boolean) from public, anon;
grant execute on function public.save_store_advanced_product(jsonb,jsonb,jsonb,numeric,text,boolean) to authenticated;
