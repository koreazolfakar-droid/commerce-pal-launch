-- Rollback for Space Call Care Phase 1 migrations:
--   20261219200000_care_phase1_foundation.sql
--   20261219200100_care_phase1_repairs.sql
--   20261219200200_care_phase1_access_paths.sql
--
-- Drops ONLY objects created by those migrations, in reverse dependency order.
-- No existing Space Call object is touched. Run in one transaction.
-- WARNING: this deletes all Care data. Take a backup first if Care was used.
-- After running, delete the three versions from supabase_migrations.schema_migrations.
-- Safe to run twice: every statement is IF EXISTS.
-- If Phase 3A was applied, run 20261220190000_care_phase3a.down.sql first.

-- Policies first: some reference other Care tables (repair_devices -> repair_requests),
-- which would otherwise block DROP TABLE without CASCADE. CASCADE is never used.
do $$
declare
  v record;
begin
  for v in
    select * from (values
      ('repair_assignments_care_read', 'repair_assignments'),
      ('repair_checklist_templates_care_read', 'repair_checklist_templates'),
      ('repair_device_brands_care_read', 'repair_device_brands'),
      ('repair_device_categories_care_read', 'repair_device_categories'),
      ('repair_device_models_care_read', 'repair_device_models'),
      ('repair_device_types_care_read', 'repair_device_types'),
      ('repair_devices_care_read', 'repair_devices'),
      ('repair_field_definitions_care_read', 'repair_field_definitions'),
      ('repair_requests_care_read', 'repair_requests'),
      ('repair_settings_care_read', 'repair_settings'),
      ('repair_staff_care_read', 'repair_staff'),
      ('repair_status_history_care_read', 'repair_status_history'),
      ('repair_status_transitions_care_read', 'repair_status_transitions')
    ) as p(policy_name, table_name)
  loop
    if to_regclass('public.' || v.table_name) is not null then
      execute format('drop policy if exists %I on public.%I', v.policy_name, v.table_name);
    end if;
  end loop;
end
$$;

-- 3/3 access paths
drop function if exists public.care_claim_repair_internal(uuid, text, text);
drop function if exists public.care_customer_repair_internal(uuid, text);
drop function if exists public.care_customer_repairs_internal(uuid, text, integer, integer);
drop function if exists public.care_customer_submit_internal(uuid, jsonb, text);
drop function if exists public.care_public_catalog_internal();
drop function if exists public.care_public_submit_internal(jsonb, text);
drop function if exists public.care_public_track_internal(text, text);
drop function if exists private.care_owner_repair_json(uuid);
drop function if exists private.care_public_repair_json(uuid);
drop function if exists private.care_customer_timeline(uuid);
drop function if exists private.care_require_user(uuid);
-- Rate-limit buckets: the database's (tracking lock, claim throttle) and the
-- care-public gateway's (per IP).
delete from public.edge_rate_limits
where key like 'care-track-ref:%' or key like 'care-claim-user:%' or key like 'care-public:%';

-- 2/3 repairs
drop function if exists public.care_device_fields(uuid, uuid);
drop function if exists public.care_revoke_tracking_credential(uuid, text);
drop function if exists public.care_rotate_tracking_credential(uuid, text);
drop function if exists public.care_add_internal_note(uuid, text);
drop function if exists public.care_assign_technician(uuid, uuid, integer, text);
drop function if exists public.care_transition_status(uuid, text, integer, text, text, text);
drop function if exists public.care_list_repairs(jsonb, integer, integer);
drop function if exists public.care_get_repair(uuid);
drop function if exists public.care_create_repair_request(jsonb, text);
drop function if exists private.care_device_fields_impl(uuid, uuid);
drop function if exists private.care_revoke_tracking_credential_impl(uuid, text);
drop function if exists private.care_rotate_tracking_credential_impl(uuid, text);
drop function if exists private.care_add_internal_note_impl(uuid, text);
drop function if exists private.care_assign_technician_impl(uuid, uuid, integer, text);
drop function if exists private.care_transition_status_impl(uuid, text, integer, text, text, text);
drop function if exists private.care_list_repairs_impl(jsonb, integer, integer);
drop function if exists private.care_get_repair_impl(uuid);
drop function if exists private.care_create_repair_request_impl(jsonb, text);
drop function if exists private.care_staff_repair_json(uuid);
drop function if exists private.care_create_repair(text, text, uuid, jsonb, text);
drop function if exists private.care_device_label(uuid);
drop function if exists private.care_register_device(jsonb, uuid, uuid, boolean);
drop function if exists private.care_verify_tracking(text, text);
drop function if exists private.care_issue_tracking_credential(uuid, text);
drop function if exists private.care_hash_secret(text);
drop function if exists private.care_normalize_token(text);
drop function if exists private.care_new_reference();
drop function if exists private.care_random_base32(integer);
drop table if exists private.repair_tracking_credentials;
drop table if exists private.repair_internal_notes;
drop table if exists public.repair_assignments;
drop table if exists public.repair_status_history;
drop table if exists public.repair_status_transitions;
drop table if exists public.repair_requests;
drop table if exists public.repair_devices;
drop function if exists private.care_can_use_internal_notes(uuid);
drop function if exists private.can_access_repair(uuid);
drop function if exists private.care_sees_all_repairs();
drop function if exists private.care_forbid_mutation();
drop function if exists private.care_statuses();

-- 1/3 foundation
drop function if exists public.care_save_catalog_entry(text, uuid, jsonb);
drop function if exists public.care_update_settings(jsonb, integer);
drop function if exists public.care_save_staff(uuid, text, text[], boolean);
drop function if exists public.care_my_access();
drop function if exists private.care_save_catalog_entry_impl(text, uuid, jsonb);
drop function if exists private.care_update_settings_impl(jsonb, integer);
drop function if exists private.care_save_staff_impl(uuid, text, text[], boolean);
drop function if exists private.care_my_access_impl();
drop function if exists private.care_validate_attributes(uuid, uuid, jsonb, jsonb);
drop function if exists private.care_effective_field_definitions(uuid, uuid);
drop function if exists private.care_json_timestamptz(jsonb, text, text);
drop function if exists private.care_json_date(jsonb, text, text);
drop function if exists private.care_json_text(jsonb, integer, text, text);
drop function if exists private.care_json_int(jsonb, text, text);
drop function if exists private.care_json_numeric(jsonb, text, text);
drop function if exists private.care_json_bool(jsonb, text, text);
drop function if exists private.care_json_uuid(jsonb, text, text);
drop table if exists public.repair_checklist_templates;
drop table if exists public.repair_field_definitions;
drop table if exists public.repair_device_models;
drop table if exists public.repair_device_brands;
drop table if exists public.repair_device_types;
drop table if exists public.repair_device_categories;
drop function if exists private.care_guard_category_cycle();
drop table if exists public.repair_settings;
drop table if exists public.repair_staff;
drop function if exists private.care_require(text[]);
drop function if exists private.care_is_staff();
drop function if exists private.has_care_capability(text);
drop function if exists private.care_capabilities();
drop function if exists private.care_all_capabilities();
