-- Rollback of 20261228110000_collection_management_integrity.sql
--
-- Publish the previous dashboard first: the new one calls functions that this
-- file removes. No collection, product or membership is deleted. The older
-- functions come back with their known faults, so use this only when needed.
begin;

drop function if exists public.search_collection_products(uuid, text, uuid, uuid, text, text, integer, integer);
drop function if exists public.move_store_collection_product(uuid, uuid, uuid, uuid, integer);
drop function if exists public.remove_store_collection_products(uuid, uuid[]);
drop function if exists public.add_store_collection_products(uuid, uuid[]);
drop function if exists public.set_store_collection_products(uuid, uuid[], uuid[]);
drop function if exists public.reorder_store_collections(jsonb, uuid[]);
drop function if exists public.create_store_collection(text, text, text, text, text, boolean, boolean, text, text, uuid);
drop function if exists public.update_store_collection(uuid, text, text, text, text, text, boolean, boolean, text, text, integer);

-- As in 20260918221000_dashboard_collection_management.sql
create or replace function public.create_store_collection(
  p_title text,
  p_handle text,
  p_title_ar text default null,
  p_description text default '',
  p_image_url text default null,
  p_is_active boolean default true,
  p_is_featured boolean default false,
  p_seo_title text default null,
  p_seo_description text default null
)
returns public.store_collections
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_collection public.store_collections%rowtype;
  v_handle text;
  v_next_sort integer;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if length(btrim(coalesce(p_title,''))) < 2 then raise exception 'collection title required'; end if;

  v_handle := lower(regexp_replace(btrim(coalesce(p_handle,'')), '[^a-zA-Z0-9]+', '-', 'g'));
  v_handle := trim(both '-' from v_handle);
  if v_handle = '' then
    v_handle := lower(regexp_replace(btrim(p_title), '[^a-zA-Z0-9]+', '-', 'g'));
    v_handle := trim(both '-' from v_handle);
  end if;
  if v_handle = '' then raise exception 'valid collection handle required'; end if;

  select coalesce(max(sort_order), -1) + 1 into v_next_sort
  from public.store_collections;

  insert into public.store_collections (
    handle,title,title_ar,description,image_url,sort_order,is_active,is_featured,
    seo_title,seo_description
  ) values (
    left(v_handle,160),
    left(btrim(p_title),160),
    nullif(left(btrim(coalesce(p_title_ar,'')),160),''),
    left(coalesce(p_description,''),5000),
    nullif(left(btrim(coalesce(p_image_url,'')),2000),''),
    v_next_sort,
    coalesce(p_is_active,true),
    coalesce(p_is_featured,false),
    nullif(left(btrim(coalesce(p_seo_title,'')),200),''),
    nullif(left(btrim(coalesce(p_seo_description,'')),500),'')
  )
  returning * into v_collection;

  return v_collection;
exception
  when unique_violation then
    raise exception 'collection handle already exists';
end;
$$;

create or replace function public.update_store_collection(
  p_collection_id uuid,
  p_title text,
  p_handle text,
  p_title_ar text default null,
  p_description text default '',
  p_image_url text default null,
  p_is_active boolean default true,
  p_is_featured boolean default false,
  p_seo_title text default null,
  p_seo_description text default null
)
returns public.store_collections
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_collection public.store_collections%rowtype;
  v_handle text;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if length(btrim(coalesce(p_title,''))) < 2 then raise exception 'collection title required'; end if;

  v_handle := lower(regexp_replace(btrim(coalesce(p_handle,'')), '[^a-zA-Z0-9]+', '-', 'g'));
  v_handle := trim(both '-' from v_handle);
  if v_handle = '' then raise exception 'valid collection handle required'; end if;

  update public.store_collections
  set
    handle = left(v_handle,160),
    title = left(btrim(p_title),160),
    title_ar = nullif(left(btrim(coalesce(p_title_ar,'')),160),''),
    description = left(coalesce(p_description,''),5000),
    image_url = nullif(left(btrim(coalesce(p_image_url,'')),2000),''),
    is_active = coalesce(p_is_active,true),
    is_featured = coalesce(p_is_featured,false),
    seo_title = nullif(left(btrim(coalesce(p_seo_title,'')),200),''),
    seo_description = nullif(left(btrim(coalesce(p_seo_description,'')),500),''),
    updated_at = now()
  where id = p_collection_id
  returning * into v_collection;

  if v_collection.id is null then raise exception 'collection not found'; end if;
  return v_collection;
exception
  when unique_violation then
    raise exception 'collection handle already exists';
end;
$$;

create or replace function public.delete_store_collection(p_collection_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  delete from public.store_collections where id=p_collection_id;
  if not found then raise exception 'collection not found'; end if;
end;
$$;

create or replace function public.set_store_collection_products(
  p_collection_id uuid,
  p_product_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  if not exists (select 1 from public.store_collections where id=p_collection_id) then
    raise exception 'collection not found';
  end if;

  select count(*) into v_count
  from unnest(coalesce(p_product_ids,'{}'::uuid[])) product_id
  left join public.store_products p on p.id=product_id
  where p.id is null;
  if v_count > 0 then raise exception 'one or more products do not exist'; end if;

  delete from public.store_collection_products
  where collection_id=p_collection_id
    and product_id <> all(coalesce(p_product_ids,'{}'::uuid[]));

  insert into public.store_collection_products(collection_id,product_id,sort_order)
  select p_collection_id, product_id, ordinality::integer - 1
  from unnest(coalesce(p_product_ids,'{}'::uuid[])) with ordinality as items(product_id,ordinality)
  on conflict (collection_id,product_id) do update
    set sort_order=excluded.sort_order;
end;
$$;

create or replace function public.reorder_store_collections(p_items jsonb)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  item jsonb;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'items must be an array'; end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    update public.store_collections
    set sort_order = greatest(0, coalesce((item->>'sort_order')::integer,0)),
        updated_at = now()
    where id=(item->>'id')::uuid;
  end loop;
end;
$$;

revoke all on function public.create_store_collection(text,text,text,text,text,boolean,boolean,text,text) from public,anon;
revoke all on function public.update_store_collection(uuid,text,text,text,text,text,boolean,boolean,text,text) from public,anon;
revoke all on function public.delete_store_collection(uuid) from public,anon;
revoke all on function public.set_store_collection_products(uuid,uuid[]) from public,anon;
revoke all on function public.reorder_store_collections(jsonb) from public,anon;

grant execute on function public.create_store_collection(text,text,text,text,text,boolean,boolean,text,text) to authenticated;
grant execute on function public.update_store_collection(uuid,text,text,text,text,text,boolean,boolean,text,text) to authenticated;
grant execute on function public.delete_store_collection(uuid) to authenticated;
grant execute on function public.set_store_collection_products(uuid,uuid[]) to authenticated;
grant execute on function public.reorder_store_collections(jsonb) to authenticated;

-- As in 20260919082451_product_management_step5.sql
create or replace function public.set_store_product_collections(
  p_product_id uuid,
  p_collection_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_missing integer;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;

  if not exists (select 1 from public.store_products where id = p_product_id) then
    raise exception 'product not found';
  end if;

  select count(*) into v_missing
  from (
    select distinct collection_id
    from unnest(coalesce(p_collection_ids, '{}'::uuid[])) as ids(collection_id)
  ) requested
  left join public.store_collections c on c.id = requested.collection_id
  where c.id is null;

  if v_missing > 0 then
    raise exception 'one or more collections do not exist';
  end if;

  delete from public.store_collection_products
  where product_id = p_product_id
    and collection_id <> all(coalesce(p_collection_ids, '{}'::uuid[]));

  insert into public.store_collection_products(collection_id, product_id, sort_order)
  select collection_id, p_product_id, ordinality::integer - 1
  from unnest(coalesce(p_collection_ids, '{}'::uuid[]))
    with ordinality as ids(collection_id, ordinality)
  on conflict (collection_id, product_id) do update
    set sort_order = excluded.sort_order;
end;
$$;

drop function if exists private.write_store_collection_products(uuid, uuid[], uuid[]);
drop function if exists private.lock_store_collection(uuid, uuid[]);
drop function if exists private.store_collection_product_ids(uuid);
drop function if exists private.store_collection_image_url(text);
drop function if exists private.check_store_collection_text(text, text, text, text, text);
drop function if exists private.store_collection_handle(text);

drop trigger if exists store_collections_bump_version on public.store_collections;
drop function if exists private.store_collections_bump_version();
alter table public.store_collections drop column if exists version;

notify pgrst, 'reload schema';
commit;
