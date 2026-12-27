-- Rollback for Space Call Care Phase 3A:
--   20261220190000_care_phase3a_diagnostics_quality.sql
--
-- Restores the Phase 1 staff and owner repair views, then drops ONLY the
-- objects 3A created. CASCADE is never used. Run in one transaction.
-- WARNING: this deletes all diagnostics and quality checks. Take a backup first.
-- If Phase 3B was applied, run 20261220200000_care_phase3b.down.sql first.
-- To remove all of Care, run this file first, then
-- 20261219200000_care_phase1.down.sql.
-- After running, delete version 20261220190000 from
-- supabase_migrations.schema_migrations.
-- Safe to run twice: every drop is IF EXISTS.

-- The views go back to their Phase 1 bodies (kept identical by a static test).
create or replace function private.care_staff_repair_json(p_repair_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'repair', to_jsonb(r) - 'idempotency_hash',
    'device', to_jsonb(d) || jsonb_build_object('label', private.care_device_label(d.id)),
    'history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.created_at, h.id)
      from public.repair_status_history h where h.repair_request_id = r.id
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.assigned_at, a.id)
      from public.repair_assignments a where a.repair_request_id = r.id
    ), '[]'::jsonb),
    'internal_notes', case when private.care_can_use_internal_notes(r.id) then coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at, n.id)
      from private.repair_internal_notes n where n.repair_request_id = r.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'tracking', (
      select jsonb_build_object('active', true, 'issued_at', c.issued_at, 'expires_at', c.expires_at, 'last_used_at', c.last_used_at)
      from private.repair_tracking_credentials c
      where c.repair_request_id = r.id and c.revoked_at is null
    )
  )
  from public.repair_requests r
  join public.repair_devices d on d.id = r.device_id
  where r.id = p_repair_id;
$$;

create or replace function private.care_owner_repair_json(p_repair_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.care_public_repair_json(r.id) || jsonb_build_object(
    'problem_category', r.problem_category,
    'problem_description', r.problem_description,
    'symptoms', r.symptoms,
    'customer_note', r.customer_note,
    'accessories', r.accessories,
    'contact', jsonb_build_object(
      'name', r.contact_name, 'phone', r.contact_phone,
      'email', r.contact_email, 'preferred_channel', r.preferred_channel
    ),
    'device_identifiers', jsonb_build_object(
      'serial_number', d.serial_number, 'imei', d.imei, 'purchase_date', d.purchase_date
    )
  )
  from public.repair_requests r
  join public.repair_devices d on d.id = r.device_id
  where r.id = p_repair_id;
$$;

revoke all on function
  private.care_staff_repair_json(uuid),
  private.care_owner_repair_json(uuid)
from public, anon, authenticated, service_role;

drop trigger if exists repair_requests_quality_gate on public.repair_requests;

drop function if exists public.care_record_quality_check(uuid, jsonb);
drop function if exists public.care_save_diagnostic(uuid, jsonb, uuid, integer, boolean);
drop function if exists private.care_record_quality_check_impl(uuid, jsonb);
drop function if exists private.care_save_diagnostic_impl(uuid, uuid, jsonb, integer, boolean);
drop function if exists private.care_quality_gate();
drop function if exists private.care_checklist_template_version(uuid, text, uuid, text);
drop function if exists private.care_json_checklist(jsonb, text);
drop table if exists private.repair_quality_checks;
drop table if exists private.repair_diagnostics;
drop function if exists private.care_diagnostic_guard();
