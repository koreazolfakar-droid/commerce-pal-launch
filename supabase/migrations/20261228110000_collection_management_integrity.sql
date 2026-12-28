-- Collection management: safe product lists, safe ordering, safe editing.
--
-- What was wrong before this file:
--   * set_store_collection_products read a missing list as "remove everything"
--     and stopped with an ON CONFLICT error when a product was sent twice.
--   * reorder_store_collections accepted unknown, repeated and partial lists.
--   * create_store_collection could give two collections the same position.
--   * update_store_collection let the last save win and cut long text silently.
--   * set_store_product_collections (the product editor) moved the product to a
--     wrong position in every collection it already belonged to.
--   * A removal that RLS refused was reported as a success.
--
-- Access does not change: every function stays SECURITY INVOKER, checks the
-- dashboard role first, and RLS still decides which rows it may touch.
--
-- Open dashboards keep working: every new argument is optional, so a page that
-- was loaded before this file still calls the same functions.
--
-- Apply this file before the dashboard that uses it is published.
-- Rollback: supabase/rollbacks/20261228110000_collection_management_integrity.down.sql

-- 1) Version of the collection profile --------------------------------------
-- It counts profile changes only. Moving a collection or changing its products
-- must not tell a colleague that the text they are editing is out of date.

alter table public.store_collections
  add column if not exists version integer not null default 1;

comment on column public.store_collections.version is
  'Grows by one with every profile change. update_store_collection compares it to refuse stale saves.';

create or replace function private.store_collections_bump_version()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if (new.handle, new.title, new.title_ar, new.description, new.image_url,
      new.is_active, new.is_featured, new.seo_title, new.seo_description)
    is distinct from
     (old.handle, old.title, old.title_ar, old.description, old.image_url,
      old.is_active, old.is_featured, old.seo_title, old.seo_description)
  then
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  return new;
end;
$$;
revoke all on function private.store_collections_bump_version() from public, anon, authenticated;

drop trigger if exists store_collections_bump_version on public.store_collections;
create trigger store_collections_bump_version before update on public.store_collections
for each row execute function private.store_collections_bump_version();

-- 2) Shared rules ------------------------------------------------------------

create or replace function private.store_collection_handle(p_value text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select trim(both '-' from
    lower(regexp_replace(btrim(coalesce(p_value, '')), '[^a-zA-Z0-9]+', '-', 'g')));
$$;

-- Refuses text that does not fit instead of cutting it. The dashboard shows the
-- same limits (src/dashboard/lib/collectionForm.ts).
create or replace function private.check_store_collection_text(
  p_title text,
  p_title_ar text,
  p_description text,
  p_seo_title text,
  p_seo_description text
)
returns void
language plpgsql
immutable
set search_path = pg_catalog, pg_temp
as $$
begin
  if length(btrim(coalesce(p_title, ''))) < 2 then raise exception 'collection title required'; end if;
  if length(btrim(p_title)) > 160 then raise exception 'collection title too long'; end if;
  if length(btrim(p_title_ar)) > 160 then raise exception 'collection arabic title too long'; end if;
  if length(p_description) > 5000 then raise exception 'collection description too long'; end if;
  if length(btrim(p_seo_title)) > 200 then raise exception 'collection seo title too long'; end if;
  if length(btrim(p_seo_description)) > 500 then raise exception 'collection seo description too long'; end if;
end;
$$;

-- Only web addresses and paths of this site; never "javascript:" or "data:".
create or replace function private.store_collection_image_url(p_value text)
returns text
language plpgsql
immutable
set search_path = pg_catalog, pg_temp
as $$
declare
  v_url text := nullif(btrim(coalesce(p_value, '')), '');
begin
  if length(v_url) > 2000 then raise exception 'collection image url too long'; end if;
  if v_url !~* '^(https?://[^[:space:]/]|/[^/[:space:]])[^[:space:]]*$' then
    raise exception 'collection image url invalid';
  end if;
  return v_url;
end;
$$;

-- The products of one collection in the order the storefront shows them.
create or replace function private.store_collection_product_ids(p_collection_id uuid)
returns uuid[]
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(array_agg(link.product_id order by link.sort_order, link.product_id), '{}')
  from public.store_collection_products as link
  where link.collection_id = p_collection_id;
$$;

-- Locks the products, then the collection. The product editor takes its locks
-- in the same order, so the two can wait for each other but never deadlock.
create or replace function private.lock_store_collection(
  p_collection_id uuid,
  p_product_ids uuid[]
)
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  v_found integer;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if p_product_ids is null then raise exception 'product list required'; end if;
  if array_position(p_product_ids, null) is not null then
    raise exception 'product id required';
  end if;

  perform 1 from public.store_products
  where id = any(p_product_ids) order by id for key share;
  get diagnostics v_found = row_count;

  perform 1 from public.store_collections
  where id = p_collection_id for no key update;
  if not found then raise exception 'collection not found'; end if;

  if v_found <> (select count(distinct item) from unnest(p_product_ids) as item) then
    raise exception 'one or more products do not exist';
  end if;
end;
$$;

-- Writes one complete, checked list. Every membership change ends here, so
-- positions are always 0, 1, 2 … without gaps or repeats. The caller holds the
-- collection lock. Only rows that really change are written.
create or replace function private.write_store_collection_products(
  p_collection_id uuid,
  p_previous uuid[],
  p_next uuid[]
)
returns jsonb
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  v_changed boolean := p_previous is distinct from p_next;
begin
  delete from public.store_collection_products as link
  where link.collection_id = p_collection_id
    and not exists (select 1 from unnest(p_next) as item(id) where item.id = link.product_id);

  -- RLS skips rows without an error. Never report that as a removal.
  if exists (
    select 1 from public.store_collection_products as link
    where link.collection_id = p_collection_id
      and not exists (select 1 from unnest(p_next) as item(id) where item.id = link.product_id)
  ) then
    raise exception 'dashboard admin required to remove products';
  end if;

  insert into public.store_collection_products as link (collection_id, product_id, sort_order)
  select p_collection_id, item.id, item.place::integer - 1
  from unnest(p_next) with ordinality as item(id, place)
  on conflict (collection_id, product_id) do update
    set sort_order = excluded.sort_order
    where link.sort_order <> excluded.sort_order;

  if v_changed then
    update public.store_collections set updated_at = now() where id = p_collection_id;
  end if;

  return jsonb_build_object(
    'changed', v_changed,
    'previous_product_ids', to_jsonb(p_previous),
    'product_ids', to_jsonb(p_next)
  );
end;
$$;

revoke all on function private.store_collection_handle(text) from public, anon;
revoke all on function private.check_store_collection_text(text, text, text, text, text) from public, anon;
revoke all on function private.store_collection_image_url(text) from public, anon;
revoke all on function private.store_collection_product_ids(uuid) from public, anon;
revoke all on function private.lock_store_collection(uuid, uuid[]) from public, anon;
revoke all on function private.write_store_collection_products(uuid, uuid[], uuid[]) from public, anon;
grant execute on function private.store_collection_handle(text) to authenticated;
grant execute on function private.check_store_collection_text(text, text, text, text, text) to authenticated;
grant execute on function private.store_collection_image_url(text) to authenticated;
grant execute on function private.store_collection_product_ids(uuid) to authenticated;
grant execute on function private.lock_store_collection(uuid, uuid[]) to authenticated;
grant execute on function private.write_store_collection_products(uuid, uuid[], uuid[]) to authenticated;

-- 3) Create, update, delete --------------------------------------------------
-- An added argument makes a second function, and PostgREST could not choose
-- between the two. Drop the old signature first.

drop function if exists public.create_store_collection(text, text, text, text, text, boolean, boolean, text, text);
create or replace function public.create_store_collection(
  p_title text,
  p_handle text,
  p_title_ar text default null,
  p_description text default '',
  p_image_url text default null,
  p_is_active boolean default true,
  p_is_featured boolean default false,
  p_seo_title text default null,
  p_seo_description text default null,
  -- The dashboard chooses the id. When the answer to a create is lost, sending
  -- the same id again returns the collection instead of adding a second one.
  p_id uuid default null
)
returns public.store_collections
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_collection public.store_collections%rowtype;
  v_handle text;
  v_image text;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  perform private.check_store_collection_text(
    p_title, p_title_ar, p_description, p_seo_title, p_seo_description
  );
  v_image := private.store_collection_image_url(p_image_url);

  v_handle := private.store_collection_handle(p_handle);
  if v_handle = '' then v_handle := private.store_collection_handle(p_title); end if;
  if v_handle = '' then raise exception 'valid collection handle required'; end if;
  if length(v_handle) > 160 then raise exception 'collection handle too long'; end if;

  -- One at a time: two creates must not read the same last position.
  perform pg_advisory_xact_lock(hashtextextended('store_collections:order', 0));

  if p_id is not null then
    select * into v_collection from public.store_collections where id = p_id;
    if found then return v_collection; end if;
  end if;

  insert into public.store_collections (
    id, handle, title, title_ar, description, image_url, sort_order, is_active, is_featured,
    seo_title, seo_description
  ) values (
    coalesce(p_id, gen_random_uuid()),
    v_handle,
    btrim(p_title),
    nullif(btrim(coalesce(p_title_ar, '')), ''),
    coalesce(p_description, ''),
    v_image,
    (select coalesce(max(sort_order), -1) + 1 from public.store_collections),
    coalesce(p_is_active, true),
    coalesce(p_is_featured, false),
    nullif(btrim(coalesce(p_seo_title, '')), ''),
    nullif(btrim(coalesce(p_seo_description, '')), '')
  )
  returning * into v_collection;

  return v_collection;
exception
  when unique_violation then
    raise exception 'collection handle already exists';
end;
$$;

drop function if exists public.update_store_collection(uuid, text, text, text, text, text, boolean, boolean, text, text);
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
  p_seo_description text default null,
  -- The version the editor was opened with. Null keeps the old behaviour for
  -- dashboards that were loaded before this file.
  p_expected_version integer default null
)
returns public.store_collections
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_current public.store_collections%rowtype;
  v_next public.store_collections%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  select * into v_current from public.store_collections where id = p_collection_id for update;
  if not found then raise exception 'collection not found'; end if;

  perform private.check_store_collection_text(
    p_title, p_title_ar, p_description, p_seo_title, p_seo_description
  );

  v_next := v_current;
  v_next.title := btrim(p_title);
  v_next.title_ar := nullif(btrim(coalesce(p_title_ar, '')), '');
  v_next.description := coalesce(p_description, '');
  v_next.is_active := coalesce(p_is_active, v_current.is_active);
  v_next.is_featured := coalesce(p_is_featured, v_current.is_featured);
  v_next.seo_title := nullif(btrim(coalesce(p_seo_title, '')), '');
  v_next.seo_description := nullif(btrim(coalesce(p_seo_description, '')), '');

  -- An unchanged handle or picture stays exactly as stored, also when it is
  -- older than these rules (handles in Arabic letters).
  if btrim(coalesce(p_handle, '')) <> v_current.handle then
    v_next.handle := private.store_collection_handle(p_handle);
    if v_next.handle = '' then raise exception 'valid collection handle required'; end if;
    if length(v_next.handle) > 160 then raise exception 'collection handle too long'; end if;
  end if;
  if nullif(btrim(coalesce(p_image_url, '')), '') is distinct from v_current.image_url then
    v_next.image_url := private.store_collection_image_url(p_image_url);
  end if;

  -- Nothing to write: also the answer to a save that is sent twice.
  if v_next is not distinct from v_current then return v_current; end if;

  if p_expected_version is not null and p_expected_version <> v_current.version then
    raise exception 'collection was changed by someone else';
  end if;

  update public.store_collections set
    handle = v_next.handle,
    title = v_next.title,
    title_ar = v_next.title_ar,
    description = v_next.description,
    image_url = v_next.image_url,
    is_active = v_next.is_active,
    is_featured = v_next.is_featured,
    seo_title = v_next.seo_title,
    seo_description = v_next.seo_description,
    updated_at = now()
  where id = p_collection_id
  returning * into v_current;
  if not found then raise exception 'collection not found'; end if;
  return v_current;
exception
  when unique_violation then
    raise exception 'collection handle already exists';
end;
$$;

create or replace function public.delete_store_collection(p_collection_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  delete from public.store_collections where id = p_collection_id;
  if not found then
    -- Deleting is for admins (RLS). Say so instead of "not found".
    if exists (select 1 from public.store_collections where id = p_collection_id) then
      raise exception 'dashboard admin required to delete a collection';
    end if;
    raise exception 'collection not found';
  end if;
end;
$$;

-- 4) Products of a collection ------------------------------------------------

-- Replaces the complete list. p_expected_product_ids is the list the caller
-- believes is stored; a different stored list is refused. Undo depends on it.
drop function if exists public.set_store_collection_products(uuid, uuid[]);
create or replace function public.set_store_collection_products(
  p_collection_id uuid,
  p_product_ids uuid[],
  p_expected_product_ids uuid[] default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_previous uuid[];
  v_next uuid[];
begin
  perform private.lock_store_collection(p_collection_id, p_product_ids);
  v_previous := private.store_collection_product_ids(p_collection_id);

  -- A product sent twice keeps its first place.
  select coalesce(array_agg(item.id order by item.place), '{}') into v_next
  from (
    select id, min(place) as place
    from unnest(p_product_ids) with ordinality as sent(id, place)
    group by id
  ) as item;

  -- The same request may arrive twice when its first answer was lost. A list
  -- that is already in place is not a conflict.
  if p_expected_product_ids is not null
    and p_expected_product_ids <> v_previous
    and v_next <> v_previous
  then
    raise exception 'collection products were changed by someone else';
  end if;

  return private.write_store_collection_products(p_collection_id, v_previous, v_next);
end;
$$;

-- Adds products after the last one. A product that is already there keeps its
-- place, so sending the same request twice changes nothing.
create or replace function public.add_store_collection_products(
  p_collection_id uuid,
  p_product_ids uuid[]
)
returns jsonb
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_previous uuid[];
  v_added uuid[];
begin
  perform private.lock_store_collection(p_collection_id, p_product_ids);
  v_previous := private.store_collection_product_ids(p_collection_id);
  select coalesce(array_agg(item.id order by item.place), '{}') into v_added
  from (
    select id, min(place) as place
    from unnest(p_product_ids) with ordinality as sent(id, place)
    where id <> all(v_previous)
    group by id
  ) as item;

  return private.write_store_collection_products(
    p_collection_id, v_previous, v_previous || v_added
  );
end;
$$;

-- Removes only the named products. Everything else stays, loaded or not.
create or replace function public.remove_store_collection_products(
  p_collection_id uuid,
  p_product_ids uuid[]
)
returns jsonb
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_previous uuid[];
  v_next uuid[];
begin
  -- A product that was deleted meanwhile is already out of the collection.
  perform private.lock_store_collection(p_collection_id, '{}'::uuid[]);
  if p_product_ids is null then raise exception 'product list required'; end if;
  if array_position(p_product_ids, null) is not null then
    raise exception 'product id required';
  end if;
  v_previous := private.store_collection_product_ids(p_collection_id);
  select coalesce(array_agg(item.id order by item.place), '{}') into v_next
  from unnest(v_previous) with ordinality as item(id, place)
  where item.id <> all(p_product_ids);

  return private.write_store_collection_products(p_collection_id, v_previous, v_next);
end;
$$;

-- Moves one product: next to another product, or to a place counted from 1.
-- The page never sends the whole list, so it cannot lose what it did not load.
create or replace function public.move_store_collection_product(
  p_collection_id uuid,
  p_product_id uuid,
  p_before_product_id uuid default null,
  p_after_product_id uuid default null,
  p_position integer default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_previous uuid[];
  v_rest uuid[];
  v_index integer;
begin
  if num_nonnulls(p_before_product_id, p_after_product_id, p_position) <> 1 then
    raise exception 'one target position required';
  end if;
  if p_position < 1 then raise exception 'one target position required'; end if;
  perform private.lock_store_collection(p_collection_id, '{}'::uuid[]);

  v_previous := private.store_collection_product_ids(p_collection_id);
  if p_product_id is null or p_product_id <> all(v_previous) then
    raise exception 'product is not in this collection';
  end if;
  if p_product_id in (p_before_product_id, p_after_product_id) then
    raise exception 'one target position required';
  end if;

  v_rest := array_remove(v_previous, p_product_id);
  if p_position is not null then
    v_index := least(p_position, cardinality(v_previous)) - 1;
  else
    v_index := array_position(v_rest, coalesce(p_before_product_id, p_after_product_id));
    if v_index is null then raise exception 'collection products were changed by someone else'; end if;
    if p_before_product_id is not null then v_index := v_index - 1; end if;
  end if;

  return private.write_store_collection_products(
    p_collection_id,
    v_previous,
    v_rest[1:v_index] || p_product_id || v_rest[v_index + 1:]
  );
end;
$$;

-- The product editor sends the collections of one product. It never decides
-- where the product stands inside them: existing places stay, new ones go last.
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
  v_wanted uuid[] := coalesce(p_collection_ids, '{}'::uuid[]);
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;
  if array_position(v_wanted, null) is not null then raise exception 'collection id required'; end if;

  perform 1 from public.store_products where id = p_product_id for key share;
  if not found then raise exception 'product not found'; end if;

  if exists (
    select 1 from unnest(v_wanted) as wanted(id)
    where not exists (select 1 from public.store_collections c where c.id = wanted.id)
  ) then
    raise exception 'one or more collections do not exist';
  end if;

  -- Lock the collections that gain or lose this product, always in the same
  -- order, so that a move on the collection page cannot bring it back.
  perform 1 from public.store_collections as c
  where (c.id = any(v_wanted)) <> exists (
    select 1 from public.store_collection_products as link
    where link.collection_id = c.id and link.product_id = p_product_id
  )
  order by c.id
  for no key update;

  delete from public.store_collection_products
  where product_id = p_product_id and collection_id <> all(v_wanted);
  if exists (
    select 1 from public.store_collection_products
    where product_id = p_product_id and collection_id <> all(v_wanted)
  ) then
    raise exception 'dashboard admin required to remove products';
  end if;

  insert into public.store_collection_products (collection_id, product_id, sort_order)
  select wanted.id, p_product_id, coalesce(
    (select max(link.sort_order) + 1 from public.store_collection_products as link
     where link.collection_id = wanted.id), 0)
  from (select distinct id from unnest(v_wanted) as item(id)) as wanted
  on conflict (collection_id, product_id) do nothing;
end;
$$;

-- 5) Order of the collections ------------------------------------------------

-- p_items: [{"id": …, "sort_order": …}] for every collection. A list that does
-- not match the table is refused as a whole; nothing is written halfway.
-- p_expected_ids: the order the page showed before the move.
drop function if exists public.reorder_store_collections(jsonb);
create or replace function public.reorder_store_collections(
  p_items jsonb,
  p_expected_ids uuid[] default null
)
returns void
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_items integer;
  v_known integer;
  v_current uuid[];
  v_wanted uuid[];
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'items must be an array';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as entry(item)
    where case when jsonb_typeof(item) <> 'object' then true else
      coalesce(jsonb_typeof(item -> 'id') <> 'string', true)
      or not pg_input_is_valid(item ->> 'id', 'uuid')
      or coalesce(jsonb_typeof(item -> 'sort_order') <> 'number', true)
      or not pg_input_is_valid(item ->> 'sort_order', 'integer')
      or left(item ->> 'sort_order', 1) = '-'
    end
  ) then
    raise exception 'each item needs an id and a sort_order';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as entry(item)
    group by (item ->> 'id')::uuid having count(*) > 1
  ) then
    raise exception 'a collection is listed twice';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as entry(item)
    group by (item ->> 'sort_order')::integer having count(*) > 1
  ) then
    raise exception 'two collections have the same position';
  end if;

  -- Same lock as create_store_collection, so no collection appears meanwhile.
  perform pg_advisory_xact_lock(hashtextextended('store_collections:order', 0));
  perform 1 from public.store_collections order by id for no key update;

  select jsonb_array_length(p_items), count(*) into v_items, v_known
  from jsonb_array_elements(p_items) as entry(item)
  join public.store_collections as c on c.id = (item ->> 'id')::uuid;
  if v_known <> v_items then raise exception 'one or more collections do not exist'; end if;
  if v_items <> (select count(*) from public.store_collections) then
    raise exception 'the collection list was changed by someone else';
  end if;
  select coalesce(array_agg(id order by sort_order, title, id), '{}') into v_current
  from public.store_collections;
  select coalesce(array_agg((item ->> 'id')::uuid order by (item ->> 'sort_order')::integer), '{}')
  into v_wanted
  from jsonb_array_elements(p_items) as entry(item);
  -- An order that is already in place is a repeated request, not a conflict.
  if p_expected_ids is not null and p_expected_ids <> v_current and v_wanted <> v_current then
    raise exception 'the collection list was changed by someone else';
  end if;

  update public.store_collections as c
  set sort_order = ranked.place::integer - 1
  from unnest(v_wanted) with ordinality as ranked(id, place)
  where c.id = ranked.id and c.sort_order <> ranked.place::integer - 1;
end;
$$;

-- 6) Product search for the picker -------------------------------------------
-- One page of the catalog, searched in the database, with the membership of
-- every row. The dashboard never has to load the whole catalog.

create or replace function public.search_collection_products(
  p_collection_id uuid,
  p_search text default null,
  p_brand_id uuid default null,
  p_category_id uuid default null,
  p_status text default null,
  p_membership text default 'all',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_search text := nullif(btrim(left(coalesce(p_search, ''), 120)), '');
  v_codes text[];
  v_words text[];
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if p_membership is null or p_membership not in ('all', 'in', 'out') then
    raise exception 'unknown membership filter';
  end if;
  if not exists (select 1 from public.store_collections where id = p_collection_id) then
    raise exception 'collection not found';
  end if;

  -- Scanners report one GTIN with 12, 13 or 14 digits. All of them find it.
  v_codes := array[lower(v_search)];
  if v_search ~ '^[0-9]{12,14}$' then
    select array_agg(right(lpad(v_search, 14, '0'), digits)) into v_codes
    from generate_series(12, 14) as digits
    where digits = 14 or left(lpad(v_search, 14, '0'), 14 - digits) = repeat('0', 14 - digits);
  end if;

  -- Every word must match. "%", "_" and "\" are ordinary letters here.
  select array_agg('%' || regexp_replace(word, '([\\%_])', '\\\1', 'g') || '%') into v_words
  from regexp_split_to_table(v_search, '\s+') as word
  where word <> '';

  with member as (
    -- The place among all members, also when a search shows only some of them.
    select product_id, row_number() over (order by sort_order, product_id) as place
    from public.store_collection_products
    where collection_id = p_collection_id
  ),
  exact_code as (
    select id as product_id from public.store_products
    where lower(btrim(sku)) = any(v_codes) or lower(btrim(barcode)) = any(v_codes)
    union
    select product_id from public.store_product_variants
    where lower(btrim(sku)) = any(v_codes) or lower(btrim(barcode)) = any(v_codes)
    union
    select product_id from public.store_product_barcodes
    where code_key = any(v_codes) and status = 'approved'
  ),
  matched as (
    select
      product.id,
      product.title,
      member.place,
      product.id in (select product_id from exact_code) as is_exact_code
    from public.store_products as product
    left join member on member.product_id = product.id
    where (p_brand_id is null or product.brand_id = p_brand_id)
      and (p_category_id is null or product.category_id = p_category_id)
      and (p_status is null or product.status = p_status)
      and (p_membership = 'all' or (member.place is not null) = (p_membership = 'in'))
      and (
        v_words is null
        or product.id in (select product_id from exact_code)
        or concat_ws(' ', product.title, product.title_ar, product.sku, product.barcode,
          (select string_agg(concat_ws(' ', variant.sku, variant.barcode), ' ')
           from public.store_product_variants as variant
           where variant.product_id = product.id)
        ) ilike all (v_words)
      )
  ),
  page as (
    select * from matched
    order by
      case when p_membership = 'in' then place end,
      is_exact_code desc,
      title,
      id
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', product.id,
        'title', product.title,
        'title_ar', product.title_ar,
        'status', product.status,
        'published_at', product.published_at,
        'sku', coalesce(nullif(btrim(first_variant.sku), ''), product.sku),
        'price', coalesce(first_variant.price, product.base_price),
        'currency', product.currency,
        'stock_quantity', product.stock_quantity,
        'track_inventory', product.track_inventory,
        'variant_count', coalesce(first_variant.variant_count, 0),
        'image_url', (
          select coalesce(image.thumbnail_url, image.url)
          from public.store_product_images as image
          where image.product_id = product.id
          order by image.is_primary desc, image.sort_order, image.id
          limit 1
        ),
        'is_member', page.place is not null,
        'position', page.place
      ) order by
        case when p_membership = 'in' then page.place end,
        page.is_exact_code desc,
        page.title,
        page.id)
      from page
      join public.store_products as product on product.id = page.id
      left join lateral (
        select variant.sku, variant.price, count(*) over () as variant_count
        from public.store_product_variants as variant
        where variant.product_id = product.id
        order by variant.sort_order, variant.id
        limit 1
      ) as first_variant on true
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

-- 7) Who may call them --------------------------------------------------------

revoke all on function public.create_store_collection(text, text, text, text, text, boolean, boolean, text, text, uuid) from public, anon;
revoke all on function public.update_store_collection(uuid, text, text, text, text, text, boolean, boolean, text, text, integer) from public, anon;
revoke all on function public.delete_store_collection(uuid) from public, anon;
revoke all on function public.set_store_collection_products(uuid, uuid[], uuid[]) from public, anon;
revoke all on function public.add_store_collection_products(uuid, uuid[]) from public, anon;
revoke all on function public.remove_store_collection_products(uuid, uuid[]) from public, anon;
revoke all on function public.move_store_collection_product(uuid, uuid, uuid, uuid, integer) from public, anon;
revoke all on function public.set_store_product_collections(uuid, uuid[]) from public, anon;
revoke all on function public.reorder_store_collections(jsonb, uuid[]) from public, anon;
revoke all on function public.search_collection_products(uuid, text, uuid, uuid, text, text, integer, integer) from public, anon;

grant execute on function public.create_store_collection(text, text, text, text, text, boolean, boolean, text, text, uuid) to authenticated;
grant execute on function public.update_store_collection(uuid, text, text, text, text, text, boolean, boolean, text, text, integer) to authenticated;
grant execute on function public.delete_store_collection(uuid) to authenticated;
grant execute on function public.set_store_collection_products(uuid, uuid[], uuid[]) to authenticated;
grant execute on function public.add_store_collection_products(uuid, uuid[]) to authenticated;
grant execute on function public.remove_store_collection_products(uuid, uuid[]) to authenticated;
grant execute on function public.move_store_collection_product(uuid, uuid, uuid, uuid, integer) to authenticated;
grant execute on function public.set_store_product_collections(uuid, uuid[]) to authenticated;
grant execute on function public.reorder_store_collections(jsonb, uuid[]) to authenticated;
grant execute on function public.search_collection_products(uuid, text, uuid, uuid, text, text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
