-- Optional image banner for a brand or category section of the home page.
--
-- Visitors read this table directly through RLS, like brands and products, and
-- unlike the hero, which stays behind the public-cms Edge Function. The owner
-- approved this exception: a banner is public content with nothing private in
-- it. RLS decides which rows a visitor sees. The storefront always reads as
-- anon, and column grants keep the management columns away from that role. A
-- signed-in account that calls the API itself can read them, for live rows only.
--
-- Rollback: supabase/rollbacks/20261224195835_section_banners.down.sql

create table if not exists public.cms_section_banners (
  id uuid primary key default gen_random_uuid(),
  section_type text not null,
  section_slug text not null,
  image_url text,
  desktop_image_url text,
  image_focal_x smallint not null default 50,
  image_focal_y smallint not null default 50,
  desktop_focal_x smallint not null default 50,
  desktop_focal_y smallint not null default 50,
  product_id uuid references public.store_products(id) on delete set null,
  is_enabled boolean not null default false,
  sort_order integer not null default 0,
  starts_at timestamptz,
  ends_at timestamptz,
  hide_when_out_of_stock boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cms_section_banners_section_key unique (section_type, section_slug),
  constraint cms_section_banners_section_type check (section_type in ('brand', 'category')),
  constraint cms_section_banners_section_slug check (
    section_slug = btrim(section_slug) and length(section_slug) between 1 and 200
  ),
  constraint cms_section_banners_image_url check (
    image_url ~* '^https?://[^[:space:]]+$' and length(image_url) <= 2000
  ),
  constraint cms_section_banners_desktop_image_url check (
    desktop_image_url ~* '^https?://[^[:space:]]+$' and length(desktop_image_url) <= 2000
  ),
  constraint cms_section_banners_focal check (
    image_focal_x between 0 and 100 and image_focal_y between 0 and 100
    and desktop_focal_x between 0 and 100 and desktop_focal_y between 0 and 100
  ),
  constraint cms_section_banners_sort_order check (sort_order >= 0),
  constraint cms_section_banners_enabled_needs_image check (not is_enabled or image_url is not null),
  constraint cms_section_banners_schedule check (ends_at > starts_at)
);

create index if not exists cms_section_banners_product_id_idx
  on public.cms_section_banners (product_id) where product_id is not null;

comment on table public.cms_section_banners is
  'Optional image banner per home page brand or category section. Visitors read live rows through RLS; staff write through the *_section_banner RPCs.';

drop trigger if exists cms_section_banners_touch on public.cms_section_banners;
create trigger cms_section_banners_touch before update on public.cms_section_banners
for each row execute function private.store_touch_updated_at();

alter table public.cms_section_banners enable row level security;

-- No delete privilege on purpose: a banner is switched off, not deleted.
revoke all on table public.cms_section_banners from public, anon, authenticated;
grant select (
  id, section_type, section_slug, image_url, desktop_image_url,
  image_focal_x, image_focal_y, desktop_focal_x, desktop_focal_y,
  product_id, sort_order, ends_at, hide_when_out_of_stock
) on table public.cms_section_banners to anon;
grant select, insert, update on table public.cms_section_banners to authenticated;

drop policy if exists cms_section_banners_visitor_select on public.cms_section_banners;
create policy cms_section_banners_visitor_select
on public.cms_section_banners for select to anon
using (
  is_enabled
  and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now())
);

drop policy if exists cms_section_banners_signed_in_select on public.cms_section_banners;
create policy cms_section_banners_signed_in_select
on public.cms_section_banners for select to authenticated
using (
  (
    is_enabled
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now())
  )
  or (select private.is_dashboard_staff())
);

drop policy if exists cms_section_banners_staff_insert on public.cms_section_banners;
create policy cms_section_banners_staff_insert
on public.cms_section_banners for insert to authenticated
with check ((select private.is_dashboard_staff()));

drop policy if exists cms_section_banners_staff_update on public.cms_section_banners;
create policy cms_section_banners_staff_update
on public.cms_section_banners for update to authenticated
using ((select private.is_dashboard_staff()))
with check ((select private.is_dashboard_staff()));

-- Adds a banner when p_banner_id is null, otherwise changes that banner.
create or replace function public.save_cms_section_banner(
  p_banner_id uuid,
  p_section_type text,
  p_section_slug text,
  p_image_url text default null,
  p_desktop_image_url text default null,
  p_image_focal_x integer default 50,
  p_image_focal_y integer default 50,
  p_desktop_focal_x integer default 50,
  p_desktop_focal_y integer default 50,
  p_product_id uuid default null,
  p_is_enabled boolean default false,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_hide_when_out_of_stock boolean default true
)
returns public.cms_section_banners
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_slug text := btrim(coalesce(p_section_slug, ''));
  v_image text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_desktop text := nullif(btrim(coalesce(p_desktop_image_url, '')), '');
  v_banner public.cms_section_banners%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if not (
    (p_section_type = 'brand' and exists (select 1 from public.cms_brands where slug = v_slug))
    or (p_section_type = 'category'
      and exists (select 1 from public.store_categories where slug = v_slug))
  ) then
    raise exception 'section_not_found';
  end if;

  if p_banner_id is null then
    insert into public.cms_section_banners (
      section_type, section_slug, image_url, desktop_image_url,
      image_focal_x, image_focal_y, desktop_focal_x, desktop_focal_y,
      product_id, is_enabled, starts_at, ends_at, hide_when_out_of_stock, sort_order
    ) values (
      p_section_type, v_slug, v_image, v_desktop,
      coalesce(p_image_focal_x, 50), coalesce(p_image_focal_y, 50),
      coalesce(p_desktop_focal_x, 50), coalesce(p_desktop_focal_y, 50),
      p_product_id, coalesce(p_is_enabled, false), p_starts_at, p_ends_at,
      coalesce(p_hide_when_out_of_stock, true),
      (select coalesce(max(sort_order) + 1, 0) from public.cms_section_banners)
    )
    returning * into v_banner;
  else
    update public.cms_section_banners set
      section_type = p_section_type,
      section_slug = v_slug,
      image_url = v_image,
      desktop_image_url = v_desktop,
      image_focal_x = coalesce(p_image_focal_x, 50),
      image_focal_y = coalesce(p_image_focal_y, 50),
      desktop_focal_x = coalesce(p_desktop_focal_x, 50),
      desktop_focal_y = coalesce(p_desktop_focal_y, 50),
      product_id = p_product_id,
      is_enabled = coalesce(p_is_enabled, false),
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      hide_when_out_of_stock = coalesce(p_hide_when_out_of_stock, true)
    where id = p_banner_id
    returning * into v_banner;
    if not found then raise exception 'section_banner_not_found'; end if;
  end if;

  perform private.log_cms_action(
    case when p_banner_id is null then 'create' else 'update' end,
    'section_banner',
    v_banner.id::text,
    jsonb_build_object(
      'section_type', v_banner.section_type,
      'section_slug', v_banner.section_slug,
      'is_enabled', v_banner.is_enabled
    )
  );
  return v_banner;
end;
$$;

create or replace function public.set_cms_section_banner_enabled(
  p_banner_id uuid,
  p_is_enabled boolean
)
returns public.cms_section_banners
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_banner public.cms_section_banners%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  update public.cms_section_banners
  set is_enabled = coalesce(p_is_enabled, false)
  where id = p_banner_id
  returning * into v_banner;
  if not found then raise exception 'section_banner_not_found'; end if;

  perform private.log_cms_action(
    case when v_banner.is_enabled then 'enable' else 'disable' end,
    'section_banner',
    v_banner.id::text,
    jsonb_build_object(
      'section_type', v_banner.section_type,
      'section_slug', v_banner.section_slug
    )
  );
  return v_banner;
end;
$$;

-- Takes every banner id in its new order. A list that no longer matches the
-- table is refused, so that two open dashboards cannot scramble the order.
create or replace function public.reorder_cms_section_banners(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_total integer;
  v_matched integer;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  perform 1 from public.cms_section_banners order by id for update;
  select count(*), count(*) filter (where id = any(p_ids))
  into v_total, v_matched
  from public.cms_section_banners;
  if v_total <> v_matched or v_total <> coalesce(cardinality(p_ids), 0) then
    raise exception 'section_banners_changed';
  end if;

  update public.cms_section_banners as banner
  set sort_order = item.position - 1
  from unnest(p_ids) with ordinality as item(id, position)
  where banner.id = item.id and banner.sort_order <> item.position - 1;

  perform private.log_cms_action(
    'reorder', 'section_banner', null, jsonb_build_object('count', v_total)
  );
end;
$$;

revoke all on function public.save_cms_section_banner(uuid, text, text, text, text, integer, integer, integer, integer, uuid, boolean, timestamptz, timestamptz, boolean) from public, anon;
revoke all on function public.set_cms_section_banner_enabled(uuid, boolean) from public, anon;
revoke all on function public.reorder_cms_section_banners(uuid[]) from public, anon;
grant execute on function public.save_cms_section_banner(uuid, text, text, text, text, integer, integer, integer, integer, uuid, boolean, timestamptz, timestamptz, boolean) to authenticated;
grant execute on function public.set_cms_section_banner_enabled(uuid, boolean) to authenticated;
grant execute on function public.reorder_cms_section_banners(uuid[]) to authenticated;

-- Same function as 20261005002000, with cms_section_banners added to the list,
-- so that the media library refuses to delete an image a banner still uses.
create or replace function public.get_dashboard_media_usage(p_asset_id uuid)
returns table(source text, record_id text) language plpgsql security invoker
set search_path = public, private, pg_temp as $$
declare v_asset public.cms_media_assets%rowtype; v_table text;
begin
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  select * into v_asset from public.cms_media_assets where id = p_asset_id;
  if not found then raise exception 'media asset not found'; end if;
  foreach v_table in array array[
    'store_product_images','store_product_variants','store_categories','store_collections',
    'cms_brands','cms_hero_slides','cms_section_banners','cms_sections','cms_seo_pages',
    'cms_navigation_items','cms_site_settings','cms_settings'
  ] loop
    if to_regclass('public.' || v_table) is not null then
      return query execute format(
        'select %L::text, coalesce(to_jsonb(r)->>''id'',to_jsonb(r)->>''key'',to_jsonb(r)->>''page_slug'',''content'') from public.%I r where private.dashboard_document_uses_media(to_jsonb(r),$1,$2)',
        v_table, v_table
      ) using v_asset.bucket_id, v_asset.object_path;
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
