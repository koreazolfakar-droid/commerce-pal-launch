-- Free-text product specifications.
--
-- Merchants write specifications the way manufacturers publish them, such as
-- "12 GB LPDDR5X", "6.83 inches AMOLED" or "100W wired, 50W wireless". The
-- previous trigger accepted only "<number> <unit>" for fields whose template
-- has a unit (GB, TB, mAh, W, Hz, inches, Bluetooth) and capped values at 240
-- characters, while the dashboard allows 500. A unit is now only a display
-- hint: the store still adds it to a bare number ("6.7" -> "6.7 in").
--
-- Unchanged: a specification key must exist in the category template, values
-- cannot be blank, key specifications stay unique, at most 6, and filled.
-- Rollback: restore the previous body (kept outside the repository with the
-- change notes) with CREATE OR REPLACE.

create or replace function private.validate_store_product_specifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  template jsonb;
  field jsonb;
  spec_key text;
  spec_value text;
  valid_keys text[] := array[]::text[];
begin
  -- Empty structured specs remain valid even for uncategorized legacy products.
  if coalesce(new.specifications->'values', '{}'::jsonb) = '{}'::jsonb
    and coalesce(new.specifications->'keySpecs', '[]'::jsonb) = '[]'::jsonb then
    return new;
  end if;

  if new.category_id is null then
    raise exception 'A category is required for specifications';
  end if;

  select category.spec_template
  into template
  from public.store_categories as category
  where category.id = new.category_id
  for share;

  if template is null then
    raise exception 'Specification template is unavailable';
  end if;

  if jsonb_typeof(new.specifications->'values') <> 'object'
    or jsonb_typeof(new.specifications->'keySpecs') <> 'array' then
    raise exception 'Invalid specification document';
  end if;

  for field in
    select spec_field.field_value
    from jsonb_array_elements(template->'sections') as section(section_value)
    cross join lateral jsonb_array_elements(section.section_value->'fields')
      as spec_field(field_value)
  loop
    valid_keys := array_append(valid_keys, field->>'key');
  end loop;

  for spec_key, spec_value in
    select entry.key, entry.value
    from jsonb_each_text(new.specifications->'values') as entry(key, value)
  loop
    if not (spec_key = any(valid_keys))
      or length(trim(spec_value)) < 1
      or length(spec_value) > 500 then
      raise exception 'Invalid specification field: %', spec_key;
    end if;
  end loop;

  if jsonb_array_length(new.specifications->'keySpecs') > 6 then
    raise exception 'Too many key specifications';
  end if;

  if (
    select count(*)
    from jsonb_array_elements_text(new.specifications->'keySpecs')
      as key_spec(value)
  ) <> (
    select count(distinct key_spec.value)
    from jsonb_array_elements_text(new.specifications->'keySpecs')
      as key_spec(value)
  ) then
    raise exception 'Key specifications must be unique';
  end if;

  if exists (
    select 1
    from jsonb_array_elements_text(new.specifications->'keySpecs')
      as key_spec(value)
    where not (new.specifications->'values' ? key_spec.value)
       or not (key_spec.value = any(valid_keys))
  ) then
    raise exception 'Invalid key specification';
  end if;

  return new;
end;
$function$;

-- A trigger function is never called through the API. Firing a trigger does
-- not check EXECUTE, so no API role needs it.
revoke all on function private.validate_store_product_specifications() from public, anon, authenticated;
