-- Rollback for Space Call Care Phase 3B:
--   20261220200000_care_phase3b_attachments.sql
--
-- Restores the Phase 3A staff and owner repair views, then drops ONLY the
-- objects 3B created. CASCADE is never used. Run in one transaction.
-- WARNING: this deletes every attachment record. Stored files are NOT
-- deleted: download what you need first. While files remain, the
-- repair-private bucket stays, private and with no client policy, so no
-- client can read or write it; it is removed only when it is empty.
-- If 20261220210000_care_attachment_verification.sql was applied, run
-- 20261220210000_care_attachment_verification.down.sql before this file.
-- To remove more of Care, run this file first, then
-- 20261220190000_care_phase3a.down.sql, then 20261219200000_care_phase1.down.sql.
-- After running, delete version 20261220200000 from
-- supabase_migrations.schema_migrations.
-- Safe to run twice: every drop is IF EXISTS.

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
    'diagnostics', case when private.care_can_use_internal_notes(r.id) then coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at, x.id)
      from private.repair_diagnostics x where x.repair_request_id = r.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'quality_checks', case when private.care_can_use_internal_notes(r.id) then coalesce((
      select jsonb_agg(to_jsonb(q) order by q.created_at, q.id)
      from private.repair_quality_checks q where q.repair_request_id = r.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'templates', case when private.care_can_use_internal_notes(r.id) then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'kind', t.kind, 'name_en', t.name_en, 'name_ar', t.name_ar,
        'items', t.items, 'version', t.version
      ) order by t.kind, t.name_en, t.id)
      from public.repair_checklist_templates t
      where t.is_active
        and t.kind in ('diagnostic', 'quality_control')
        and (
          t.device_type_id = d.device_type_id
          or t.category_id = d.category_id
          or (t.device_type_id is null and t.category_id is null)
        )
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
    ),
    'findings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', x.kind, 'summary', x.customer_summary, 'submitted_at', x.submitted_at
      ) order by x.submitted_at desc, x.id)
      from private.repair_diagnostics x
      where x.repair_request_id = r.id
        and x.submitted_at is not null
        and x.customer_visible
        and x.customer_summary is not null
    ), '[]'::jsonb)
  )
  from public.repair_requests r
  join public.repair_devices d on d.id = r.device_id
  where r.id = p_repair_id;
$$;

revoke all on function
  private.care_staff_repair_json(uuid),
  private.care_owner_repair_json(uuid)
from public, anon, authenticated, service_role;

drop policy if exists care_repair_files_staff_read on storage.objects;
drop policy if exists care_repair_files_staff_insert on storage.objects;

do $$
begin
  if not exists (select 1 from storage.objects where bucket_id = 'repair-private') then
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.buckets where id = 'repair-private';
  end if;
end;
$$;

drop function if exists public.care_customer_attachment_internal(uuid, text, uuid);
drop function if exists public.care_prepare_attachment(uuid, jsonb);
drop function if exists public.care_confirm_attachment(uuid);
drop function if exists public.care_set_attachment_visibility(uuid, text, integer);
drop function if exists public.care_archive_attachment(uuid, text, integer);
drop function if exists private.care_prepare_attachment_impl(uuid, jsonb);
drop function if exists private.care_confirm_attachment_impl(uuid);
drop function if exists private.care_set_attachment_visibility_impl(uuid, text, integer);
drop function if exists private.care_archive_attachment_impl(uuid, text, integer);
drop function if exists private.care_can_read_attachment_object(text);
drop function if exists private.care_can_upload_attachment_object(text);

drop table if exists private.repair_attachments;
drop function if exists private.care_attachment_guard();
drop function if exists private.care_attachment_extension(text);
drop function if exists private.care_attachment_max_bytes(text);
drop function if exists private.care_attachment_mime_types();
