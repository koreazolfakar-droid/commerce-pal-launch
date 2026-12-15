-- Rollback for 20261214150000_supplier_product_mapping.sql.
-- Removes the supplier mapping table and its function. Mapping rows are lost,
-- so export them first if they matter:
--   select * from public.store_supplier_products;
-- Nothing else in the schema depends on these objects.
begin;
drop function if exists public.dashboard_supplier_mapping_suggestions(uuid, integer);
drop table if exists public.store_supplier_products;
drop function if exists private.store_supplier_products_before_write();
-- Production recorded this migration as version 20261215065301 (applied 2026-12-15 through the Supabase tool),
-- so match by name rather than by the repository file's version.
delete from supabase_migrations.schema_migrations where name = 'supplier_product_mapping';
commit;
