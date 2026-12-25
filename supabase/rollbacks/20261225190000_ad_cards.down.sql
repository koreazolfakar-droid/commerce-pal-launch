-- Rolls back 20261225190000_ad_cards.sql.
-- DESTROYS the ad card rows (image files stay in the media library). To keep
-- them, first run: create table private.cms_ad_cards_backup as
--   table public.cms_ad_cards;
-- The storefront keeps working without this table: it shows no ad card.
begin;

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

drop function if exists public.reorder_cms_ad_cards(uuid[]);
drop function if exists public.set_cms_ad_card_enabled(uuid, boolean);
drop function if exists public.save_cms_ad_card(uuid, text, text, text, text, text, text, uuid[], boolean, timestamptz, timestamptz);
drop table if exists public.cms_ad_cards;

notify pgrst, 'reload schema';
commit;
