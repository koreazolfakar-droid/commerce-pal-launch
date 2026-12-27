-- Space Call Care: attachment byte verification and malware-scan quarantine.
--
-- 1. A file is confirmed only after its stored bytes were read and matched to
--    the declared type (care-attachments Edge Function, service role). The
--    database keeps the verified size and SHA-256.
-- 2. Quarantine, fail-closed: every confirmed file starts with scan_status
--    'pending'. Only a 'clean' file can be shared with or downloaded by a
--    customer. No scanner is connected yet, so no file reaches a customer.
--    An 'infected' result archives the file and takes it away from staff too.
-- 3. Staff read a stored object only once it is confirmed (or, for the
--    uploader, their own unconfirmed upload).
--
-- Additive. Rollback: supabase/rollbacks/20261220210000_care_attachment_verification.down.sql

-- Files confirmed before this migration were never byte-checked. Refuse to
-- run rather than mark them verified.
do $$
begin
  if exists (select 1 from private.repair_attachments where confirmed_at is not null) then
    raise exception 'Confirmed Care attachments exist without byte verification; review them before applying this migration';
  end if;
end;
$$;

alter table private.repair_attachments
  add column verified_at timestamptz,
  add column verified_size_bytes integer
    check (verified_size_bytes is null or verified_size_bytes between 1 and 52428800),
  add column verified_sha256 text
    check (verified_sha256 is null or verified_sha256 ~ '^[0-9a-f]{64}$'),
  add column scan_status text not null default 'pending'
    check (scan_status in ('pending', 'clean', 'infected', 'failed')),
  add column scanned_at timestamptz,
  add column scan_engine text check (scan_engine is null or char_length(scan_engine) between 1 and 100),
  add column scan_signature text check (scan_signature is null or char_length(scan_signature) between 1 and 200),
  add constraint repair_attachments_verification_complete
    check ((verified_at is null) = (verified_size_bytes is null) and (verified_at is null) = (verified_sha256 is null)),
  add constraint repair_attachments_confirmed_after_verification
    check (confirmed_at is null or verified_at is not null),
  add constraint repair_attachments_scanned_after_confirmation
    check (scan_status = 'pending' or confirmed_at is not null),
  add constraint repair_attachments_scan_recorded
    check ((scan_status = 'pending') = (scanned_at is null));

-- Verification happens once; a scan result is final unless it failed.
create function private.care_attachment_verification_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.verified_at is not null and (
    new.verified_at is distinct from old.verified_at
    or new.verified_size_bytes is distinct from old.verified_size_bytes
    or new.verified_sha256 is distinct from old.verified_sha256
  ) then
    raise exception using errcode = '42501', message = 'care_attachment_immutable';
  end if;
  if old.scan_status in ('clean', 'infected') and (
    new.scan_status is distinct from old.scan_status
    or new.scanned_at is distinct from old.scanned_at
    or new.scan_engine is distinct from old.scan_engine
    or new.scan_signature is distinct from old.scan_signature
  ) then
    raise exception using errcode = '42501', message = 'care_attachment_immutable';
  end if;
  if new.scan_status = 'pending' and old.scan_status <> 'pending' then
    raise exception using errcode = '42501', message = 'care_attachment_immutable';
  end if;
  return new;
end;
$$;

create trigger repair_attachments_verification_guard
  before update on private.repair_attachments
  for each row execute function private.care_attachment_verification_guard();

-- ---------------------------------------------------------------------------
-- Verification (staff, through the care-attachments Edge Function)
-- ---------------------------------------------------------------------------

-- What the caller may verify: their own unconfirmed, live reservation on a
-- repair they still work on. Run with the caller's token, so auth.uid() and
-- capabilities are the caller's.
create function private.care_attachment_upload_target_impl(p_attachment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row private.repair_attachments%rowtype;
begin
  select * into v_row from private.repair_attachments a where a.id = p_attachment_id;
  if not found
    or v_row.uploaded_by is distinct from auth.uid()
    or v_row.archived_at is not null
    or v_row.confirmed_at is not null
    or not private.care_can_use_internal_notes(v_row.repair_request_id) then
    raise exception using errcode = 'P0002', message = 'care_attachment_not_found';
  end if;
  return jsonb_build_object(
    'id', v_row.id,
    'storage_path', v_row.storage_path,
    'mime_type', v_row.mime_type,
    'declared_size_bytes', v_row.declared_size_bytes,
    'verified', v_row.verified_at is not null
  );
end;
$$;

create function public.care_attachment_upload_target(p_attachment_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select private.care_attachment_upload_target_impl(p_attachment_id);
$$;

-- Service role only: records that the stored bytes matched the declared type.
-- The stored object's metadata must agree with the size that was read.
create function public.care_record_attachment_verification(
  p_attachment_id uuid,
  p_size_bytes integer,
  p_sha256 text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row private.repair_attachments%rowtype;
  v_metadata jsonb;
begin
  select * into v_row from private.repair_attachments a where a.id = p_attachment_id for update;
  if not found or v_row.archived_at is not null or v_row.confirmed_at is not null then
    raise exception using errcode = 'P0002', message = 'care_attachment_not_found';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
    or p_size_bytes is null or p_size_bytes < 1
    or p_size_bytes > private.care_attachment_max_bytes(v_row.mime_type) then
    raise exception using errcode = '22023', message = 'care_attachment_invalid', detail = 'verification';
  end if;
  if v_row.verified_at is not null then
    if v_row.verified_size_bytes = p_size_bytes and v_row.verified_sha256 = p_sha256 then
      return to_jsonb(v_row);
    end if;
    raise exception using errcode = '42501', message = 'care_attachment_immutable';
  end if;
  select o.metadata into v_metadata
  from storage.objects o
  where o.bucket_id = 'repair-private' and o.name = v_row.storage_path;
  if not found then
    raise exception using errcode = '55000', message = 'care_attachment_not_uploaded';
  end if;
  if (v_metadata ->> 'size') is distinct from p_size_bytes::text
    or (v_metadata ->> 'mimetype') is distinct from v_row.mime_type then
    raise exception using errcode = '22023', message = 'care_attachment_invalid', detail = 'verification';
  end if;
  update private.repair_attachments
  set verified_at = now(), verified_size_bytes = p_size_bytes, verified_sha256 = p_sha256
  where id = p_attachment_id
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

-- Service role only: closes a reservation whose bytes failed the check. The
-- Edge Function removes the stored object after this.
create function public.care_reject_attachment_upload(p_attachment_id uuid, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row private.repair_attachments%rowtype;
begin
  if p_reason is null or p_reason not in (
    'signature_mismatch', 'truncated', 'too_large', 'empty', 'unsupported_type', 'active_content', 'size_mismatch'
  ) then
    raise exception using errcode = '22023', message = 'care_attachment_invalid', detail = 'reason';
  end if;
  select * into v_row from private.repair_attachments a where a.id = p_attachment_id for update;
  if not found or v_row.archived_at is not null or v_row.confirmed_at is not null then
    raise exception using errcode = 'P0002', message = 'care_attachment_not_found';
  end if;
  update private.repair_attachments
  set archived_at = now(), archive_reason = 'Upload refused: ' || p_reason, version = version + 1
  where id = p_attachment_id
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------------
-- Malware scan results (service role only; for a scanner to be connected)
-- ---------------------------------------------------------------------------

create function public.care_attachments_awaiting_scan(p_limit integer default 20)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id, 'storage_path', x.storage_path, 'mime_type', x.mime_type,
    'size_bytes', x.size_bytes, 'verified_sha256', x.verified_sha256, 'scan_status', x.scan_status
  ) order by x.confirmed_at, x.id), '[]'::jsonb)
  from (
    select a.* from private.repair_attachments a
    where a.confirmed_at is not null
      and a.archived_at is null
      and a.scan_status in ('pending', 'failed')
    order by a.confirmed_at, a.id
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
  ) x;
$$;

create function public.care_record_attachment_scan(
  p_attachment_id uuid,
  p_result text,
  p_engine text,
  p_signature text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row private.repair_attachments%rowtype;
  v_engine text := nullif(btrim(p_engine), '');
  v_signature text := nullif(btrim(p_signature), '');
begin
  if p_result is null or p_result not in ('clean', 'infected', 'failed') then
    raise exception using errcode = '22023', message = 'care_attachment_invalid', detail = 'result';
  end if;
  if v_engine is null or char_length(v_engine) > 100 then
    raise exception using errcode = '22023', message = 'care_attachment_invalid', detail = 'engine';
  end if;
  if char_length(v_signature) > 200 or (p_result = 'infected') <> (v_signature is not null) then
    raise exception using errcode = '22023', message = 'care_attachment_invalid', detail = 'signature';
  end if;
  select * into v_row from private.repair_attachments a where a.id = p_attachment_id for update;
  if not found or v_row.confirmed_at is null or v_row.archived_at is not null
    or v_row.scan_status not in ('pending', 'failed') then
    raise exception using errcode = 'P0002', message = 'care_attachment_not_found';
  end if;
  if p_result = 'infected' then
    update private.repair_attachments
    set scan_status = 'infected', scanned_at = now(), scan_engine = v_engine, scan_signature = v_signature,
        visibility = 'internal', archived_at = now(),
        archive_reason = 'Malware found by ' || v_engine, version = version + 1
    where id = p_attachment_id
    returning * into v_row;
  else
    update private.repair_attachments
    set scan_status = p_result, scanned_at = now(), scan_engine = v_engine, version = version + 1
    where id = p_attachment_id
    returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------------
-- Replaced 3B functions (the rollback restores the 3B bodies word for word)
-- ---------------------------------------------------------------------------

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
      and (a.confirmed_at is not null or a.uploaded_by = (select auth.uid()))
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
  -- Quarantine: a new file has not been scanned, so it cannot start shared.
  if v_visibility = 'customer' then
    raise exception using errcode = '55000', message = 'care_attachment_not_scanned';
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
  -- The stored bytes must have been read and matched to the declared type
  -- (care-attachments Edge Function), for this exact size.
  if v_row.verified_at is null or v_row.verified_size_bytes is distinct from v_size then
    raise exception using errcode = '55000', message = 'care_attachment_not_verified';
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
  -- Quarantine: only a file with a clean malware scan may reach a customer.
  if p_visibility = 'customer' and v_row.scan_status <> 'clean' then
    raise exception using errcode = '55000', message = 'care_attachment_not_scanned';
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
    and a.visibility = 'customer'
    and a.scan_status = 'clean';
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
        and f.scan_status = 'clean'
    ), '[]'::jsonb)
  )
  from public.repair_requests r
  join public.repair_devices d on d.id = r.device_id
  where r.id = p_repair_id;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke all on function
  private.care_attachment_verification_guard(),
  private.care_attachment_upload_target_impl(uuid)
from public, anon, authenticated, service_role;
grant execute on function private.care_attachment_upload_target_impl(uuid) to authenticated;

revoke all on function public.care_attachment_upload_target(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.care_attachment_upload_target(uuid) to authenticated;

revoke all on function
  public.care_record_attachment_verification(uuid, integer, text),
  public.care_reject_attachment_upload(uuid, text),
  public.care_attachments_awaiting_scan(integer),
  public.care_record_attachment_scan(uuid, text, text, text)
from public, anon, authenticated, service_role;
grant execute on function
  public.care_record_attachment_verification(uuid, integer, text),
  public.care_reject_attachment_upload(uuid, text),
  public.care_attachments_awaiting_scan(integer),
  public.care_record_attachment_scan(uuid, text, text, text)
to service_role;

-- create or replace keeps the earlier privileges; restate them for clarity.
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
