-- Lets staff choose where an ad card stands on the home page. Until now every
-- card stood under the deals, which stays the place of the existing cards.
--
-- Apply this before the storefront that reads the column.
-- Rollback: supabase/rollbacks/20261225220000_ad_card_placement.down.sql

alter table public.cms_ad_cards
  add column if not exists placement text not null default 'after_deals';

alter table public.cms_ad_cards drop constraint if exists cms_ad_cards_placement;
alter table public.cms_ad_cards add constraint cms_ad_cards_placement check (
  placement in (
    'after_hero', 'after_categories', 'after_brands', 'after_featured',
    'after_deals', 'after_new_items', 'after_brand_sections'
  )
);

grant select (placement) on table public.cms_ad_cards to anon;

-- A new argument would leave two functions of the same name, and a call that
-- fits both is refused, so the old one goes first.
drop function if exists public.save_cms_ad_card(uuid, text, text, text, text, text, text, uuid[], boolean, timestamptz, timestamptz);

-- Same function as 20261225190000 with the place added. Without p_placement a
-- new card goes under the deals and an existing one stays where it is, so a
-- dashboard that was opened before this change keeps working.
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
  p_ends_at timestamptz default null,
  p_placement text default null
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
      is_enabled, starts_at, ends_at, placement, sort_order
    ) values (
      p_link_type, v_slug, v_title_ar, v_title_en, v_logo, v_image, v_products,
      coalesce(p_is_enabled, false), p_starts_at, p_ends_at,
      coalesce(p_placement, 'after_deals'),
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
      ends_at = p_ends_at,
      placement = coalesce(p_placement, placement)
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
      'is_enabled', v_card.is_enabled,
      'placement', v_card.placement
    )
  );
  return v_card;
end;
$$;

revoke all on function public.save_cms_ad_card(uuid, text, text, text, text, text, text, uuid[], boolean, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.save_cms_ad_card(uuid, text, text, text, text, text, text, uuid[], boolean, timestamptz, timestamptz, text) to authenticated;

notify pgrst, 'reload schema';
