-- Product kinds and their attributes.
--
-- Every product gets a kind (product_kind) and one JSON object (attributes)
-- with the fields of that kind, as defined in src/lib/productKinds.ts:
--   internet-card: provider (required), package (required), validity
--   phone:         model, storage, color   (IMEI stays per device and optional)
--   headphones:    connection (required: wired/wireless), color
--   general:       no extra fields
--
-- Safety: nothing is dropped or renamed. Both columns get defaults, so every
-- existing product starts as "general" with {} and keeps working. A small
-- backfill copies (does not move) colour/storage from single-variant phones and
-- earbuds into attributes; variant options and specifications stay as they are.
-- Rollback: docs/products/product-kind-attributes-rollback.sql

alter table public.store_products
  add column if not exists product_kind text not null default 'general',
  add column if not exists attributes jsonb not null default '{}'::jsonb;

alter table public.store_products
  drop constraint if exists store_products_attributes_object;
alter table public.store_products
  add constraint store_products_attributes_object check (jsonb_typeof(attributes) = 'object');

-- product-kind-definitions:begin
-- Generated from src/lib/productKinds.ts by scripts/generate-product-kind-migration.mjs.
-- Do not edit by hand: change productKinds.ts and run the script again.
create or replace function private.store_product_kind_definitions()
returns jsonb
language sql
immutable
set search_path = pg_catalog, pg_temp
as $kinds$
select $json${
  "internet-card": {
    "fields": [
      {
        "key": "provider",
        "required": true,
        "maxLength": 120,
        "options": [
          "alfa",
          "touch",
          "ogero",
          "other"
        ]
      },
      {
        "key": "package",
        "required": true,
        "maxLength": 120
      },
      {
        "key": "validity",
        "required": false,
        "maxLength": 120
      }
    ]
  },
  "phone": {
    "fields": [
      {
        "key": "model",
        "required": false,
        "maxLength": 120
      },
      {
        "key": "storage",
        "required": false,
        "maxLength": 120
      },
      {
        "key": "color",
        "required": false,
        "maxLength": 120
      }
    ]
  },
  "headphones": {
    "fields": [
      {
        "key": "connection",
        "required": true,
        "maxLength": 120,
        "options": [
          "wired",
          "wireless"
        ]
      },
      {
        "key": "color",
        "required": false,
        "maxLength": 120
      }
    ]
  },
  "general": {
    "fields": []
  }
}$json$::jsonb
$kinds$;
revoke all on function private.store_product_kind_definitions() from public, anon;
-- The check trigger calls this as whoever writes the row, so server jobs
-- (service_role) need it too, or their product inserts would be refused.
grant execute on function private.store_product_kind_definitions() to authenticated, service_role;
-- product-kind-definitions:end

-- Backfill, before the check trigger exists. Only products still at the
-- defaults are touched, so running it twice changes nothing.
with single_variant as (
  select v.product_id,
         (select nullif(btrim(e.value), '') from jsonb_each_text(v.options) e
           where lower(e.key) = 'color' limit 1) as color,
         (select nullif(btrim(e.value), '') from jsonb_each_text(v.options) e
           where lower(e.key) = 'storage' limit 1) as storage
  from public.store_product_variants v
  where jsonb_typeof(v.options) = 'object'
    and (select count(*) from public.store_product_variants o where o.product_id = v.product_id) = 1
),
phones as (
  select p.id,
         jsonb_strip_nulls(jsonb_build_object(
           'model', left(nullif(btrim(coalesce(p.specifications -> 'values' ->> 'model', '')), ''), 120),
           'storage', left(sv.storage, 120),
           'color', left(sv.color, 120)
         )) as attributes
  from public.store_products p
  join public.store_categories c on c.id = p.category_id
  left join single_variant sv on sv.product_id = p.id
  where p.product_kind = 'general' and p.attributes = '{}'::jsonb
    and (lower(c.slug) in ('smartphone', 'smartphones', 'phone', 'phones', 'mobile-phones', 'used-phone', 'used-phones')
         or lower(coalesce(p.product_type, '')) in ('smartphone', 'smartphones', 'phone'))
)
update public.store_products p
set product_kind = 'phone', attributes = phones.attributes
from phones
where p.id = phones.id;

-- Earbuds are wireless by name, so the required "connection" is known. Other
-- headphones stay "general" until someone picks wired or wireless.
with single_variant as (
  select v.product_id,
         (select nullif(btrim(e.value), '') from jsonb_each_text(v.options) e
           where lower(e.key) = 'color' limit 1) as color
  from public.store_product_variants v
  where jsonb_typeof(v.options) = 'object'
    and (select count(*) from public.store_product_variants o where o.product_id = v.product_id) = 1
),
earbuds as (
  select p.id,
         jsonb_strip_nulls(jsonb_build_object('connection', 'wireless', 'color', left(sv.color, 120))) as attributes
  from public.store_products p
  left join public.store_categories c on c.id = p.category_id
  left join single_variant sv on sv.product_id = p.id
  where p.product_kind = 'general' and p.attributes = '{}'::jsonb
    and (lower(coalesce(c.slug, '')) in ('wireless-earbuds', 'earbuds')
         or lower(coalesce(p.product_type, '')) = 'wireless earbuds')
)
update public.store_products p
set product_kind = 'headphones', attributes = earbuds.attributes
from earbuds
where p.id = earbuds.id;

-- The same rules as validateProductAttributes() in src/lib/productKinds.ts:
-- known kind, only that kind's keys, text values, allowed options, length and
-- required fields. Runs on every insert and whenever kind or attributes change.
create or replace function private.validate_store_product_attributes()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  v_kind jsonb;
  v_field jsonb;
  v_key text;
  v_value jsonb;
  v_text text;
begin
  new.product_kind := coalesce(nullif(btrim(new.product_kind), ''), 'general');
  new.attributes := coalesce(new.attributes, '{}'::jsonb);
  v_kind := private.store_product_kind_definitions() -> new.product_kind;
  if v_kind is null then
    raise exception 'unknown product kind: %', new.product_kind using errcode = '22023';
  end if;
  if jsonb_typeof(new.attributes) <> 'object' then
    raise exception 'product attributes must be an object' using errcode = '22023';
  end if;

  for v_key, v_value in select key, value from jsonb_each(new.attributes) loop
    select field into v_field
    from jsonb_array_elements(v_kind -> 'fields') as field
    where field ->> 'key' = v_key;
    if v_field is null then
      raise exception 'product attribute % is not allowed for kind %', v_key, new.product_kind
        using errcode = '22023';
    end if;
    if jsonb_typeof(v_value) <> 'string' then
      raise exception 'product attribute % must be text', v_key using errcode = '22023';
    end if;
    v_text := btrim(v_value #>> '{}');
    if v_text = '' then
      raise exception 'product attribute % is empty', v_key using errcode = '22023';
    end if;
    if char_length(v_text) > coalesce((v_field ->> 'maxLength')::int, 120) then
      raise exception 'product attribute % is too long', v_key using errcode = '22023';
    end if;
    if v_field ? 'options' and not (v_field -> 'options') ? v_text then
      raise exception 'product attribute % has an unknown option', v_key using errcode = '22023';
    end if;
  end loop;

  for v_field in select field from jsonb_array_elements(v_kind -> 'fields') as field loop
    if coalesce((v_field ->> 'required')::boolean, false)
       and nullif(btrim(coalesce(new.attributes ->> (v_field ->> 'key'), '')), '') is null then
      raise exception 'product attribute % is required for kind %', v_field ->> 'key', new.product_kind
        using errcode = '23502';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists store_products_validate_attributes on public.store_products;
create trigger store_products_validate_attributes
before insert or update of product_kind, attributes on public.store_products
for each row execute function private.validate_store_product_attributes();

-- The dashboard editor's save, with kind and attributes in the same
-- transaction: if the attributes are rejected, nothing of the product is saved.
create or replace function public.save_store_typed_product(
  p_editor jsonb, p_details jsonb, p_catalog_details jsonb, p_expected_cost numeric, p_slug text,
  p_serial_tracking boolean, p_kind text, p_attributes jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  result jsonb;
  v_kind text := coalesce(nullif(btrim(p_kind), ''), 'general');
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required';
  end if;
  if private.store_product_kind_definitions() -> v_kind is null then
    raise exception 'unknown product kind: %', v_kind using errcode = '22023';
  end if;
  result := public.save_store_advanced_product(
    p_editor, p_details, p_catalog_details, p_expected_cost, p_slug, p_serial_tracking
  );
  update public.store_products
  set product_kind = v_kind, attributes = coalesce(p_attributes, '{}'::jsonb)
  where id = (result ->> 'id')::uuid;
  return result || jsonb_build_object('product_kind', v_kind);
end;
$$;
revoke all on function public.save_store_typed_product(jsonb,jsonb,jsonb,numeric,text,boolean,text,jsonb) from public, anon;
grant execute on function public.save_store_typed_product(jsonb,jsonb,jsonb,numeric,text,boolean,text,jsonb) to authenticated;

comment on column public.store_products.product_kind is 'Product kind from src/lib/productKinds.ts; decides which attributes apply.';
comment on column public.store_products.attributes is 'Kind-specific fields (see private.store_product_kind_definitions()).';
