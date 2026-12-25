-- One fixed home slot, independent of merchant brand and category slugs.
alter table public.cms_section_banners
  drop constraint cms_section_banners_section_type,
  add constraint cms_section_banners_section_type check (
    section_type in ('brand', 'category')
    or (section_type = 'deals' and section_slug = 'deals')
  );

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
    (p_section_type = 'deals' and v_slug = 'deals')
    or (p_section_type = 'brand' and exists (select 1 from public.cms_brands where slug = v_slug))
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
