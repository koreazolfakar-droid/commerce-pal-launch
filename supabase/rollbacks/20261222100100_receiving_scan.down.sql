-- Rolls back 20261222100100_receiving_scan.sql. Receipts already created from
-- scans are ordinary receivings and are untouched. DESTROYS the scan log:
-- export store_receiving_scans before running.
begin;
drop trigger if exists store_product_barcodes_close_exceptions on public.store_product_barcodes;
drop function if exists public.receiving_scan(uuid, uuid, text, uuid, integer, text);
drop function if exists public.receiving_scan_state(uuid);
drop function if exists public.receiving_scan_undo(uuid);
drop function if exists public.receiving_scan_reset(uuid);
drop function if exists public.receiving_scan_create_draft(uuid, text, text, text);
drop function if exists public.receiving_scan_exceptions(uuid);
drop function if exists public.receiving_scan_dismiss_exception(uuid, text);
drop function if exists private.receiving_scan_internal(uuid, uuid, text, uuid, integer, text);
drop function if exists private.receiving_scan_undo_internal(uuid);
drop function if exists private.receiving_scan_reset_internal(uuid);
drop function if exists private.receiving_scan_create_draft_internal(uuid, text, text, text);
drop function if exists private.receiving_scan_exceptions_internal(uuid);
drop function if exists private.receiving_scan_dismiss_exception_internal(uuid, text);
drop function if exists private.receiving_scan_state_internal(uuid);
drop function if exists private.receiving_scan_json(public.store_receiving_scans, boolean);
drop function if exists private.receiving_scan_counts(uuid);
drop function if exists private.receiving_line_remaining(uuid);
drop function if exists private.receiving_scan_product_json(uuid, uuid);
drop function if exists private.resolve_product_code(text, uuid);
drop function if exists private.close_linked_scan_exceptions();
drop function if exists private.receiving_scan_require_staff();
drop table if exists public.store_receiving_scans;
commit;
