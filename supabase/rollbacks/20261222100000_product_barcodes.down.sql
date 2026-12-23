-- Rolls back 20261222100000_product_barcodes.sql.
-- Run 20261222100100_receiving_scan.down.sql first. DESTROYS every linked
-- barcode: export store_product_barcodes before running.
begin;
drop function if exists public.review_product_barcode(uuid, text);
drop function if exists public.save_product_barcode(jsonb);
drop function if exists private.review_product_barcode_internal(uuid, text);
drop function if exists private.save_product_barcode_internal(jsonb);
drop function if exists private.assert_product_barcode_free(text, uuid, uuid, uuid);
drop function if exists private.product_barcode_json(public.store_product_barcodes);
drop table if exists public.store_product_barcodes;
drop function if exists private.scan_code_key(text);
commit;
