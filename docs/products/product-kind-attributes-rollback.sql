-- Rollback for 20261216090000_product_kind_attributes.sql.
-- Removes the kind check, the typed save RPC and the two columns. Values typed
-- into attributes after the migration are lost; variant options and
-- specifications were never changed, so the storefront is unaffected.
-- Deploy the frontend without the kind fields first (it falls back to the old
-- save when save_store_typed_product is missing).
begin;
drop function if exists public.save_store_typed_product(jsonb,jsonb,jsonb,numeric,text,boolean,text,jsonb);
drop trigger if exists store_products_validate_attributes on public.store_products;
drop function if exists private.validate_store_product_attributes();
alter table public.store_products drop constraint if exists store_products_attributes_object;
alter table public.store_products drop column if exists attributes, drop column if exists product_kind;
drop function if exists private.store_product_kind_definitions();
-- The live database recorded this migration under its own version
-- (20261216071218), not the file's 20261216090000, so remove it by name.
delete from supabase_migrations.schema_migrations
where name = 'product_kind_attributes' and version in ('20261216071218', '20261216090000');
commit;
