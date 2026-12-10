-- Test-only pre-existing RPC baseline for the isolated clean-replay database.
-- Production was inspected read-only on 2026-12-10: this exact signature and
-- implementation exist while migration 20260927091500 is already recorded.
-- The canonical repository migration 20260928060000 redefines this function.
-- Never apply this fixture to a remote project.
create or replace function public.update_store_category_with_spec_template(
  p_category_id uuid,
  p_name text,
  p_slug text,
  p_description text,
  p_image_url text,
  p_icon text,
  p_sort_order integer,
  p_is_active boolean,
  p_is_featured boolean,
  p_seo_title text,
  p_seo_description text,
  p_spec_template jsonb
)
returns void
language plpgsql
set search_path = public, private, pg_temp
as $function$
declare
  v_template jsonb := coalesce(p_spec_template, '{"sections":[]}'::jsonb);
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;

  if nullif(btrim(coalesce(p_name, '')), '') is null then
    raise exception 'category name is required';
  end if;
  if nullif(btrim(coalesce(p_slug, '')), '') is null
     or p_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'invalid category slug';
  end if;
  if jsonb_typeof(v_template) <> 'object'
     or not (v_template ? 'sections')
     or jsonb_typeof(v_template -> 'sections') <> 'array' then
    raise exception 'invalid specification template';
  end if;
  if jsonb_array_length(v_template -> 'sections') > 16
     or pg_column_size(v_template) > 65536 then
    raise exception 'specification template is too large';
  end if;

  update public.store_categories
  set name = btrim(p_name),
      slug = btrim(p_slug),
      description = nullif(btrim(coalesce(p_description, '')), ''),
      image_url = nullif(btrim(coalesce(p_image_url, '')), ''),
      icon = nullif(btrim(coalesce(p_icon, '')), ''),
      sort_order = greatest(0, coalesce(p_sort_order, 0)),
      is_active = coalesce(p_is_active, true),
      is_featured = coalesce(p_is_featured, false),
      seo_title = nullif(btrim(coalesce(p_seo_title, '')), ''),
      seo_description = nullif(btrim(coalesce(p_seo_description, '')), ''),
      spec_template = v_template,
      updated_at = now()
  where id = p_category_id;

  if not found then
    raise exception 'category not found';
  end if;

  update public.store_products
  set product_type = btrim(p_name),
      updated_at = now()
  where category_id = p_category_id;
end;
$function$;
