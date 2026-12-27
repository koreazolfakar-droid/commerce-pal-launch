-- Rollback for Space Call Care attachment verification and quarantine:
--   20261220210000_care_attachment_verification.sql
--
-- Restores the Phase 3B functions word for word, then drops ONLY the objects
-- this migration created. CASCADE is never used. Run in one transaction.
-- Verification and scan results are lost; attachments and stored files stay.
-- WARNING: after this rollback, confirmed files are no longer quarantined:
-- a file shared with a customer becomes visible to that customer again.
-- Before running it, make every attachment internal or turn
-- customer_portal_enabled off.
-- To remove more of Care, run this file first, then the 3B, 3A and Phase 1
-- rollbacks. After running, delete version 20261220210000 from
-- supabase_migrations.schema_migrations.
-- Safe to run twice: every drop is IF EXISTS.

create or replace function private.care_can_read_attachment_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.repair_attachments a
    where a.storage_path = p_name
      and a.archived_at is null
      and private.care_can_use_internal_notes(a.repair_request_id)
  );
$$;

create or replace function private.care_prepare_attachment_impl(p_repair_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_error constant text := 'care_attachment_invalid';
  v_repair public.repair_requests%rowtype;
  v_id uuid := gen_random_uuid();
  v_kind text;
  v_visibility text;
  v_mime text;
  v_size integer;
  v_file_name text;
  v_caption text;
  v_row private.repair_attachments%rowtype;
begin
  if cardinality(private.care_capabilities()) = 0 then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  select * into v_repair from public.repair_requests r where r.id = p_repair_id for update;
  if not found or not private.can_access_repair(p_repair_id) then
    raise exception using errcode = 'P0002', message = 'care_repair_not_found';
  end if;
  if not private.care_can_use_internal_notes(p_repair_id) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  if v_repair.status in ('requested', 'cancelled') then
    raise exception using errcode = '22023', message = 'care_attachment_status_invalid';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = '22023', message = c_error, detail = 'payload';
  end if;
  v_kind := private.care_json_text(p_payload -> 'kind', 40, c_error, 'kind');
  if v_kind is null or v_kind not in ('intake', 'damage', 'diagnostic', 'progress', 'final', 'document') then
    raise exception using errcode = '22023', message = c_error, detail = 'kind';
  end if;
  v_visibility := coalesce(
    private.care_json_text(p_payload -> 'visibility', 20, c_error, 'visibility'),
    'internal'
  );
  if v_visibility not in ('internal', 'customer') then
    raise exception using errcode = '22023', message = c_error, detail = 'visibility';
  end if;
  v_mime := private.care_json_text(p_payload -> 'mime_type', 100, c_error, 'mime_type');
  if v_mime is null or not (v_mime = any (private.care_attachment_mime_types())) then
    raise exception using errcode = '22023', message = c_error, detail = 'mime_type';
  end if;
  v_size := private.care_json_int(p_payload -> 'size_bytes', c_error, 'size_bytes');
  if v_size is null or v_size < 1 or v_size > private.care_attachment_max_bytes(v_mime) then
    raise exception using errcode = '22023', message = c_error, detail = 'size_bytes';
  end if;
  v_file_name := private.care_json_text(p_payload -> 'file_name', 200, c_error, 'file_name');
  if v_file_name is null then
    raise exception using errcode = '22023', message = c_error, detail = 'file_name';
  end if;
  v_caption := private.care_json_text(p_payload -> 'caption', 500, c_error, 'caption');

  if (
    select count(*) from private.repair_attachments a
    where a.uploaded_by = auth.uid()
      and a.confirmed_at is null
      and a.archived_at is null
      and a.created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception using errcode = '54000', message = 'care_attachment_limit';
  end if;
  if (
    select count(*) from private.repair_attachments a
    where a.repair_request_id = p_repair_id
      and a.archived_at is null
      and (a.confirmed_at is not null or a.created_at > now() - interval '1 hour')
  ) >= 200 then
    raise exception using errcode = '54000', message = 'care_attachment_limit';
  end if;

  insert into private.repair_attachments (
    id, repair_request_id, kind, visibility, storage_path, mime_type,
    declared_size_bytes, file_name, caption, uploaded_by
  )
  values (
    v_id, p_repair_id, v_kind, v_visibility,
    'repairs/' || p_repair_id::text || '/' || v_id::text || '.' || private.care_attachment_extension(v_mime),
    v_mime, v_size, v_file_name, v_caption, auth.uid()
  )
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

create or replace function private.care_confirm_attachment_impl(p_attachment_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_error constant text := 'care_attachment_invalid';
  v_row private.repair_attachments%rowtype;
  v_metadata jsonb;
  v_size integer;
begin
  select * into v_row from private.repair_attachments a where a.id = p_attachment_id for update;
  if not found
    or v_row.uploaded_by is distinct from auth.uid()
    or v_row.archived_at is not null
    or not private.care_can_use_internal_notes(v_row.repair_request_id) then
    raise exception using errcode = 'P0002', message = 'care_attachment_not_found';
  end if;
  if v_row.confirmed_at is not null then
    return to_jsonb(v_row);
  end if;

  select o.metadata into v_metadata
  from storage.objects o
  where o.bucket_id = 'repair-private' and o.name = v_row.storage_path
  order by o.created_at desc
  limit 1;
  if not found then
    raise exception using errcode = '55000', message = 'care_attachment_not_uploaded';
  end if;
  if private.care_json_text(v_metadata -> 'mimetype', 255, c_error, 'mime_type')
    is distinct from v_row.mime_type then
    raise exception using errcode = '22023', message = c_error, detail = 'mime_type';
  end if;
  v_size := private.care_json_int(v_metadata -> 'size', c_error, 'size_bytes');
  if v_size is null or v_size < 1 or v_size > private.care_attachment_max_bytes(v_row.mime_type) then
    raise exception using errcode = '22023', message = c_error, detail = 'size_bytes';
  end if;

  update private.repair_attachments
  set confirmed_at = now(), size_bytes = v_size, version = version + 1
  where id = p_attachment_id
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

create or replace function private.care_set_attachment_visibility_impl(
  p_attachment_id uuid,
  p_visibility text,
  p_expected_version integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row private.repair_attachments%rowtype;
begin
  select * into v_row from private.repair_attachments a where a.id = p_attachment_id for update;
  if not found
    or v_row.archived_at is not null
    or not private.care_can_use_internal_notes(v_row.repair_request_id) then
    raise exception using errcode = 'P0002', message = 'care_attachment_not_found';
  end if;
  if not (private.care_capabilities() && array['care.admin', 'care.manage']::text[])
    and v_row.uploaded_by is distinct from auth.uid() then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  if v_row.confirmed_at is null then
    raise exception using errcode = '55000', message = 'care_attachment_not_uploaded';
  end if;
  if p_visibility is null or p_visibility not in ('internal', 'customer') then
    raise exception using errcode = '22023', message = 'care_attachment_invalid', detail = 'visibility';
  end if;
  if v_row.version is distinct from p_expected_version then
    raise exception using errcode = '40001', message = 'care_version_conflict';
  end if;
  update private.repair_attachments
  set visibility = p_visibility, version = version + 1
  where id = p_attachment_id
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

create or replace function public.care_customer_attachment_internal(
  p_user_id uuid,
  p_reference text,
  p_attachment_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.repair_settings%rowtype;
  v_result jsonb;
begin
  perform private.care_require_user(p_user_id);
  select * into v_settings from public.repair_settings where id;
  if not (v_settings.care_enabled and v_settings.customer_portal_enabled) then
    raise exception using errcode = '55000', message = 'care_disabled';
  end if;
  select jsonb_build_object('storage_path', a.storage_path, 'mime_type', a.mime_type)
  into v_result
  from public.repair_requests r
  join private.repair_attachments a on a.repair_request_id = r.id
  where replace(r.reference, '-', '') = private.care_normalize_token(p_reference)
    and r.customer_user_id = p_user_id
    and a.id = p_attachment_id
    and a.confirmed_at is not null
    and a.archived_at is null
    and a.visibility = 'customer';
  return v_result;
end;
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
    ), '[]'::jsonb),
    'attachments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'kind', f.kind, 'mime_type', f.mime_type,
        'caption', f.caption, 'created_at', f.created_at
      ) order by f.created_at, f.id)
      from private.repair_attachments f
      where f.repair_request_id = r.id
        and f.confirmed_at is not null
        and f.archived_at is null
        and f.visibility = 'customer'
    ), '[]'::jsonb)
  )
  from public.repair_requests r
  join public.repair_devices d on d.id = r.device_id
  where r.id = p_repair_id;
$$;

revoke all on function
  private.care_can_read_attachment_object(text),
  private.care_prepare_attachment_impl(uuid, jsonb),
  private.care_confirm_attachment_impl(uuid),
  private.care_set_attachment_visibility_impl(uuid, text, integer),
  private.care_owner_repair_json(uuid)
from public, anon, authenticated, service_role;
grant execute on function
  private.care_can_read_attachment_object(text),
  private.care_prepare_attachment_impl(uuid, jsonb),
  private.care_confirm_attachment_impl(uuid),
  private.care_set_attachment_visibility_impl(uuid, text, integer)
to authenticated;
revoke all on function public.care_customer_attachment_internal(uuid, text, uuid)
from public, anon, authenticated, service_role;
grant execute on function public.care_customer_attachment_internal(uuid, text, uuid) to service_role;

drop function if exists public.care_record_attachment_scan(uuid, text, text, text);
drop function if exists public.care_attachments_awaiting_scan(integer);
drop function if exists public.care_reject_attachment_upload(uuid, text);
drop function if exists public.care_record_attachment_verification(uuid, integer, text);
drop function if exists public.care_attachment_upload_target(uuid);
drop function if exists private.care_attachment_upload_target_impl(uuid);

drop trigger if exists repair_attachments_verification_guard on private.repair_attachments;
drop function if exists private.care_attachment_verification_guard();

alter table private.repair_attachments
  drop constraint if exists repair_attachments_scan_recorded,
  drop constraint if exists repair_attachments_scanned_after_confirmation,
  drop constraint if exists repair_attachments_confirmed_after_verification,
  drop constraint if exists repair_attachments_verification_complete,
  drop column if exists scan_signature,
  drop column if exists scan_engine,
  drop column if exists scanned_at,
  drop column if exists scan_status,
  drop column if exists verified_sha256,
  drop column if exists verified_size_bytes,
  drop column if exists verified_at;
