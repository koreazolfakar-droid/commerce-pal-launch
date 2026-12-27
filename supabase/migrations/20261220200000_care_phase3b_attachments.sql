-- Space Call Care Phase 3B: attachments and photos.
-- Additive. One private table (no client grants), a private storage bucket
-- with SELECT and INSERT policies only (no overwrite, no delete), four staff
-- RPCs, a service-role-only customer download path, and the staff and owner
-- repair views extended with attachments. The two views are the only replaced
-- functions; the 3B rollback restores their Phase 3A bodies.
-- Design: docs/superpowers/specs/2026-12-20-care-phase3b-attachments-design.md

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function private.care_attachment_mime_types()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
    'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf'
  ]::text[];
$$;

-- Images and PDF up to 15 MB, video up to 50 MB (the bucket limit).
create function private.care_attachment_max_bytes(p_mime_type text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_mime_type like 'video/%' then 52428800 else 15728640 end;
$$;

create function private.care_attachment_extension(p_mime_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_mime_type
    when 'image/jpeg' then 'jpg'
    when 'image/png' then 'png'
    when 'image/webp' then 'webp'
    when 'image/heic' then 'heic'
    when 'image/heif' then 'heif'
    when 'video/mp4' then 'mp4'
    when 'video/webm' then 'webm'
    when 'video/quicktime' then 'mov'
    when 'application/pdf' then 'pdf'
  end;
$$;

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table private.repair_attachments (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete restrict,
  kind text not null
    check (kind in ('intake', 'damage', 'diagnostic', 'progress', 'final', 'document')),
  visibility text not null default 'internal' check (visibility in ('internal', 'customer')),
  storage_path text not null unique check (char_length(storage_path) <= 200),
  mime_type text not null check (mime_type = any (private.care_attachment_mime_types())),
  declared_size_bytes integer not null check (declared_size_bytes between 1 and 52428800),
  size_bytes integer check (size_bytes is null or size_bytes between 1 and 52428800),
  file_name text not null check (char_length(file_name) between 1 and 200),
  caption text check (caption is null or char_length(caption) <= 500),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  archived_at timestamptz,
  archived_by uuid references auth.users(id) on delete set null,
  archive_reason text check (archive_reason is null or char_length(archive_reason) between 1 and 500),
  version integer not null default 1 check (version > 0),
  check ((confirmed_at is null) = (size_bytes is null)),
  check ((archived_at is null) = (archive_reason is null))
);
create index repair_attachments_repair_idx on private.repair_attachments (repair_request_id, created_at);
create index repair_attachments_uploader_idx on private.repair_attachments (uploaded_by, created_at);
create index repair_attachments_archived_by_idx on private.repair_attachments (archived_by);

alter table private.repair_attachments enable row level security;
revoke all on table private.repair_attachments from public, anon, authenticated, service_role;

-- Identity, place and type never change. Confirmation and archiving happen
-- once; only visibility changes on a live attachment. Never deleted.
create function private.care_attachment_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = '42501', message = 'care_append_only';
  end if;
  if new.id is distinct from old.id
    or new.repair_request_id is distinct from old.repair_request_id
    or new.kind is distinct from old.kind
    or new.storage_path is distinct from old.storage_path
    or new.mime_type is distinct from old.mime_type
    or new.declared_size_bytes is distinct from old.declared_size_bytes
    or new.file_name is distinct from old.file_name
    or new.caption is distinct from old.caption
    or new.uploaded_by is distinct from old.uploaded_by
    or new.created_at is distinct from old.created_at
    or (old.confirmed_at is not null and (
      new.confirmed_at is distinct from old.confirmed_at
      or new.size_bytes is distinct from old.size_bytes
    ))
    or (old.archived_at is not null and (
      new.archived_at is distinct from old.archived_at
      or new.archived_by is distinct from old.archived_by
      or new.archive_reason is distinct from old.archive_reason
      or new.visibility is distinct from old.visibility
    )) then
    raise exception using errcode = '42501', message = 'care_attachment_immutable';
  end if;
  return new;
end;
$$;
create trigger repair_attachments_guard
  before update or delete on private.repair_attachments
  for each row execute function private.care_attachment_guard();
create trigger repair_attachments_no_truncate
  before truncate on private.repair_attachments
  for each statement execute function private.care_forbid_mutation();

-- ---------------------------------------------------------------------------
-- Bucket and storage policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'repair-private',
  'repair-private',
  false,
  52428800,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
    'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf'
  ]::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Read: the object belongs to a live attachment of a repair the caller works
-- on (internal-notes rule). Pending reservations count, so the uploader's
-- insert ... returning works.
create function private.care_can_read_attachment_object(p_name text)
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

-- Write: only the exact name reserved by this caller within the last hour,
-- not yet confirmed or archived, while they still work on the repair, and
-- only once.
create function private.care_can_upload_attachment_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.repair_attachments a
    where a.storage_path = p_name
      and a.uploaded_by = (select auth.uid())
      and a.confirmed_at is null
      and a.archived_at is null
      and a.created_at > now() - interval '1 hour'
      and private.care_can_use_internal_notes(a.repair_request_id)
  )
  and not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'repair-private' and o.name = p_name
  );
$$;

create policy care_repair_files_staff_read
on storage.objects for select to authenticated
using (bucket_id = 'repair-private' and private.care_can_read_attachment_object(name));

create policy care_repair_files_staff_insert
on storage.objects for insert to authenticated
with check (bucket_id = 'repair-private' and private.care_can_upload_attachment_object(name));

-- No UPDATE and no DELETE policy: no upsert, no overwrite, no removal.

-- ---------------------------------------------------------------------------
-- Staff RPCs
-- ---------------------------------------------------------------------------

-- Reserves an upload: validates the file description and returns the row
-- with the server-chosen storage_path.
create function private.care_prepare_attachment_impl(p_repair_id uuid, p_payload jsonb)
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

create function public.care_prepare_attachment(p_repair_id uuid, p_payload jsonb)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select private.care_prepare_attachment_impl(p_repair_id, p_payload);
$$;

-- The uploader confirms once the object is in storage. The stored object's
-- own type and size are checked, not the client's description.
create function private.care_confirm_attachment_impl(p_attachment_id uuid)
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

create function public.care_confirm_attachment(p_attachment_id uuid)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select private.care_confirm_attachment_impl(p_attachment_id);
$$;

-- Share with the customer or take it back: a manager, or the uploader.
create function private.care_set_attachment_visibility_impl(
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

create function public.care_set_attachment_visibility(
  p_attachment_id uuid,
  p_visibility text,
  p_expected_version integer
)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select private.care_set_attachment_visibility_impl(p_attachment_id, p_visibility, p_expected_version);
$$;

-- Archive hides the file from every client and keeps the object: managers
-- only, with a reason.
create function private.care_archive_attachment_impl(
  p_attachment_id uuid,
  p_reason text,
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
  v_reason text := nullif(btrim(p_reason), '');
begin
  select * into v_row from private.repair_attachments a where a.id = p_attachment_id for update;
  if not found
    or v_row.archived_at is not null
    or not private.care_can_use_internal_notes(v_row.repair_request_id) then
    raise exception using errcode = 'P0002', message = 'care_attachment_not_found';
  end if;
  if not (private.care_capabilities() && array['care.admin', 'care.manage']::text[]) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  if v_reason is null or char_length(v_reason) > 500 then
    raise exception using errcode = '22023', message = 'care_attachment_invalid', detail = 'reason';
  end if;
  if v_row.version is distinct from p_expected_version then
    raise exception using errcode = '40001', message = 'care_version_conflict';
  end if;
  update private.repair_attachments
  set archived_at = now(), archived_by = auth.uid(), archive_reason = v_reason, version = version + 1
  where id = p_attachment_id
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

create function public.care_archive_attachment(
  p_attachment_id uuid,
  p_reason text,
  p_expected_version integer
)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select private.care_archive_attachment_impl(p_attachment_id, p_reason, p_expected_version);
$$;

-- ---------------------------------------------------------------------------
-- Customer download path (service role only; called by care-customer, which
-- signs the returned path for a few minutes). Uniform null on failure.
-- ---------------------------------------------------------------------------

create function public.care_customer_attachment_internal(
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

-- ---------------------------------------------------------------------------
-- Views of a repair (replaced; Phase 3A bodies are restored by the rollback)
-- ---------------------------------------------------------------------------

-- Staff view: adds confirmed, live attachments for the people who use
-- internal notes; finance and reports get an empty list.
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
    'attachments', case when private.care_can_use_internal_notes(r.id) then coalesce((
      select jsonb_agg(to_jsonb(f) order by f.created_at, f.id)
      from private.repair_attachments f
      where f.repair_request_id = r.id and f.confirmed_at is not null and f.archived_at is null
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

-- Owner view: adds the files shared with the customer (id, kind, type,
-- caption, date; never the path, file name or uploader).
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

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke all on function
  private.care_attachment_mime_types(),
  private.care_attachment_max_bytes(text),
  private.care_attachment_extension(text),
  private.care_attachment_guard(),
  private.care_can_read_attachment_object(text),
  private.care_can_upload_attachment_object(text),
  private.care_prepare_attachment_impl(uuid, jsonb),
  private.care_confirm_attachment_impl(uuid),
  private.care_set_attachment_visibility_impl(uuid, text, integer),
  private.care_archive_attachment_impl(uuid, text, integer)
from public, anon, authenticated, service_role;

-- The storage policies run as the caller, so they need these two.
grant execute on function
  private.care_can_read_attachment_object(text),
  private.care_can_upload_attachment_object(text),
  private.care_prepare_attachment_impl(uuid, jsonb),
  private.care_confirm_attachment_impl(uuid),
  private.care_set_attachment_visibility_impl(uuid, text, integer),
  private.care_archive_attachment_impl(uuid, text, integer)
to authenticated;

revoke all on function
  public.care_prepare_attachment(uuid, jsonb),
  public.care_confirm_attachment(uuid),
  public.care_set_attachment_visibility(uuid, text, integer),
  public.care_archive_attachment(uuid, text, integer)
from public, anon, authenticated, service_role;

grant execute on function
  public.care_prepare_attachment(uuid, jsonb),
  public.care_confirm_attachment(uuid),
  public.care_set_attachment_visibility(uuid, text, integer),
  public.care_archive_attachment(uuid, text, integer)
to authenticated;

revoke all on function public.care_customer_attachment_internal(uuid, text, uuid)
from public, anon, authenticated, service_role;
grant execute on function public.care_customer_attachment_internal(uuid, text, uuid) to service_role;

-- create or replace keeps the earlier privileges; restate them for clarity.
revoke all on function
  private.care_staff_repair_json(uuid),
  private.care_owner_repair_json(uuid)
from public, anon, authenticated, service_role;
