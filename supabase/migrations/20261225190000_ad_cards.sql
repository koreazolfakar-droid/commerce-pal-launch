-- Home page ad cards: a logo, a phrase, a picture and up to three products that
-- open one brand or collection page.
--
-- Access works like cms_section_banners: visitors read live cards directly
-- through RLS and see only the granted columns, staff write through the RPCs.
--
-- Rollback: supabase/rollbacks/20261225190000_ad_cards.down.sql

create table if not exists public.cms_ad_cards (
  id uuid primary key default gen_random_uuid(),
  link_type text not null,
  link_slug text not null,
  title_ar text,
  title_en text,
  logo_url text,
  image_url text,
  -- The storefront replaces a product it cannot sell, so an old id is harmless.
  product_ids uuid[] not null default '{}',
  is_enabled boolean not null default false,
  sort_order integer not null default 0,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cms_ad_cards_link_type check (link_type in ('brand', 'collection')),
  constraint cms_ad_cards_link_slug check (
    link_slug = btrim(link_slug) and length(link_slug) between 1 and 200
  ),
  constraint cms_ad_cards_title check (
    title_ar = btrim(title_ar) and length(title_ar) between 1 and 80
    and title_en = btrim(title_en) and length(title_en) between 1 and 80
  ),
  constraint cms_ad_cards_logo_url check (
    logo_url ~* '^https?://[^[:space:]]+$' and length(logo_url) <= 2000
  ),
  constraint cms_ad_cards_image_url check (
    image_url ~* '^https?://[^[:space:]]+$' and length(image_url) <= 2000
  ),
  constraint cms_ad_cards_products check (
    cardinality(product_ids) <= 3 and array_position(product_ids, null) is null
  ),
  constraint cms_ad_cards_sort_order check (sort_order >= 0),
  constraint cms_ad_cards_enabled_needs_image check (not is_enabled or image_url is not null),
  constraint cms_ad_cards_enabled_needs_title check (
    not is_enabled or coalesce(title_ar, title_en) is not null
  ),
  constraint cms_ad_cards_schedule check (ends_at > starts_at)
);

comment on table public.cms_ad_cards is
  'Home page ad cards. Visitors read live rows through RLS; staff write through the *_ad_card RPCs.';

drop trigger if exists cms_ad_cards_touch on public.cms_ad_cards;
create trigger cms_ad_cards_touch before update on public.cms_ad_cards
for each row execute function private.store_touch_updated_at();

alter table public.cms_ad_cards enable row level security;

-- No delete privilege on purpose: a card is switched off or reused, not deleted.
revoke all on table public.cms_ad_cards from public, anon, authenticated;
grant select (
  id, link_type, link_slug, title_ar, title_en, logo_url, image_url, product_ids,
  sort_order, ends_at
) on table public.cms_ad_cards to anon;
grant select, insert, update on table public.cms_ad_cards to authenticated;

drop policy if exists cms_ad_cards_visitor_select on public.cms_ad_cards;
create policy cms_ad_cards_visitor_select
on public.cms_ad_cards for select to anon
using (
  is_enabled
  and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now())
);

drop policy if exists cms_ad_cards_signed_in_select on public.cms_ad_cards;
create policy cms_ad_cards_signed_in_select
on public.cms_ad_cards for select to authenticated
using (
  (
    is_enabled
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now())
  )
  or (select private.is_dashboard_staff())
);

drop policy if exists cms_ad_cards_staff_insert on public.cms_ad_cards;
create policy cms_ad_cards_staff_insert
on public.cms_ad_cards for insert to authenticated
with check ((select private.is_dashboard_staff()));

drop policy if exists cms_ad_cards_staff_update on public.cms_ad_cards;
create policy cms_ad_cards_staff_update
on public.cms_ad_cards for update to authenticated
using ((select private.is_dashboard_staff()))
with check ((select private.is_dashboard_staff()));

-- Adds a card when p_card_id is null, otherwise changes that card.
create or replace function public.save_cms_ad_card(
  p_card_id uuid,
  p_link_type text,
  p_link_slug text,
  p_title_ar text default null,
  p_title_en text default null,
  p_logo_url text default null,
  p_image_url text default null,
  p_product_ids uuid[] default '{}',
  p_is_enabled boolean default false,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null
)
returns public.cms_ad_cards
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_slug text := btrim(coalesce(p_link_slug, ''));
  v_title_ar text := nullif(btrim(coalesce(p_title_ar, '')), '');
  v_title_en text := nullif(btrim(coalesce(p_title_en, '')), '');
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_image text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_products uuid[] := coalesce(p_product_ids, '{}');
  v_card public.cms_ad_cards%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  if not (
    (p_link_type = 'brand' and exists (select 1 from public.cms_brands where slug = v_slug))
    or (p_link_type = 'collection'
      and exists (select 1 from public.store_collections where handle = v_slug))
  ) then
    raise exception 'ad_card_link_not_found';
  end if;
  -- Also catches a product that is listed twice.
  if (select count(*) from public.store_products where id = any(v_products))
    <> cardinality(v_products) then
    raise exception 'ad_card_product_not_found';
  end if;

  if p_card_id is null then
    insert into public.cms_ad_cards (
      link_type, link_slug, title_ar, title_en, logo_url, image_url, product_ids,
      is_enabled, starts_at, ends_at, sort_order
    ) values (
      p_link_type, v_slug, v_title_ar, v_title_en, v_logo, v_image, v_products,
      coalesce(p_is_enabled, false), p_starts_at, p_ends_at,
      (select coalesce(max(sort_order) + 1, 0) from public.cms_ad_cards)
    )
    returning * into v_card;
  else
    update public.cms_ad_cards set
      link_type = p_link_type,
      link_slug = v_slug,
      title_ar = v_title_ar,
      title_en = v_title_en,
      logo_url = v_logo,
      image_url = v_image,
      product_ids = v_products,
      is_enabled = coalesce(p_is_enabled, false),
      starts_at = p_starts_at,
      ends_at = p_ends_at
    where id = p_card_id
    returning * into v_card;
    if not found then raise exception 'ad_card_not_found'; end if;
  end if;

  perform private.log_cms_action(
    case when p_card_id is null then 'create' else 'update' end,
    'ad_card',
    v_card.id::text,
    jsonb_build_object(
      'link_type', v_card.link_type,
      'link_slug', v_card.link_slug,
      'is_enabled', v_card.is_enabled
    )
  );
  return v_card;
end;
$$;

create or replace function public.set_cms_ad_card_enabled(p_card_id uuid, p_is_enabled boolean)
returns public.cms_ad_cards
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
declare
  v_card public.cms_ad_cards%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;

  update public.cms_ad_cards
  set is_enabled = coalesce(p_is_enabled, false)
  where id = p_card_id
  returning * into v_card;
  if not found then raise exception 'ad_card_not_found'; end if;

  perform private.log_cms_action(
    case when v_card.is_enabled then 'enable' else 'disable' end,
    'ad_card',
    v_card.id::text,
    jsonb_build_object('link_type', v_card.link_type, 'link_slug', v_card.link_slug)
  );
  return v_card;
end;
$$;

-- Takes every card id in its new order. A list that no longer matches the
-- table is refused, so that two open dashboards cannot scramble the order.
create or replace function public.reorder_cms_ad_cards(p_ids uuid[])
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

  perform 1 from public.cms_ad_cards order by id for update;
  select count(*), count(*) filter (where id = any(p_ids))
  into v_total, v_matched
  from public.cms_ad_cards;
  if v_total <> v_matched or v_total <> coalesce(cardinality(p_ids), 0) then
    raise exception 'ad_cards_changed';
  end if;

  update public.cms_ad_cards as card
  set sort_order = item.position - 1
  from unnest(p_ids) with ordinality as item(id, position)
  where card.id = item.id and card.sort_order <> item.position - 1;

  perform private.log_cms_action(
    'reorder', 'ad_card', null, jsonb_build_object('count', v_total)
  );
end;
$$;

revoke all on function public.save_cms_ad_card(uuid, text, text, text, text, text, text, uuid[], boolean, timestamptz, timestamptz) from public, anon;
revoke all on function public.set_cms_ad_card_enabled(uuid, boolean) from public, anon;
revoke all on function public.reorder_cms_ad_cards(uuid[]) from public, anon;
grant execute on function public.save_cms_ad_card(uuid, text, text, text, text, text, text, uuid[], boolean, timestamptz, timestamptz) to authenticated;
grant execute on function public.set_cms_ad_card_enabled(uuid, boolean) to authenticated;
grant execute on function public.reorder_cms_ad_cards(uuid[]) to authenticated;

-- Same function as 20261224195835, with cms_ad_cards added to the list, so that
-- the media library refuses to delete a picture or logo a card still uses.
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
    'cms_brands','cms_hero_slides','cms_section_banners','cms_ad_cards','cms_sections','cms_seo_pages',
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
