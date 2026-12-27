-- Space Call Care Phase 3A: diagnostics and quality checks.
-- Additive. Two private tables (no client grants), two staff RPCs, a quality
-- gate on quality_control -> ready_for_pickup enforced by a trigger, and the
-- staff and owner repair views extended with the new data. The two views are
-- the only replaced functions; the 3A rollback restores their Phase 1 bodies.
-- Design: docs/superpowers/specs/2026-12-20-care-phase3a-diagnostics-quality-design.md

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table private.repair_diagnostics (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete restrict,
  kind text not null default 'initial' check (kind in ('initial', 'additional', 'final_verification')),
  template_id uuid references public.repair_checklist_templates(id) on delete restrict,
  template_version integer check (template_version is null or template_version > 0),
  checklist jsonb not null default '[]'::jsonb
    check (jsonb_typeof(checklist) = 'array' and jsonb_array_length(checklist) <= 200),
  findings text not null check (char_length(btrim(findings)) between 1 and 4000),
  root_cause text check (root_cause is null or char_length(root_cause) <= 2000),
  recommended_action text check (recommended_action is null or char_length(recommended_action) <= 2000),
  labor_estimate_minutes integer
    check (labor_estimate_minutes is null or labor_estimate_minutes between 0 and 10000),
  customer_summary text check (customer_summary is null or char_length(customer_summary) <= 1000),
  customer_visible boolean not null default false,
  technician_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  version integer not null default 1 check (version > 0),
  check ((template_id is null) = (template_version is null)),
  check (not customer_visible or customer_summary is not null)
);
create index repair_diagnostics_repair_idx on private.repair_diagnostics (repair_request_id, created_at);
create index repair_diagnostics_template_idx on private.repair_diagnostics (template_id);
create index repair_diagnostics_technician_idx on private.repair_diagnostics (technician_user_id);

create table private.repair_quality_checks (
  id uuid primary key default gen_random_uuid(),
  repair_request_id uuid not null references public.repair_requests(id) on delete restrict,
  template_id uuid references public.repair_checklist_templates(id) on delete restrict,
  template_version integer check (template_version is null or template_version > 0),
  checklist jsonb not null default '[]'::jsonb
    check (jsonb_typeof(checklist) = 'array' and jsonb_array_length(checklist) <= 200),
  passed boolean not null,
  notes text check (notes is null or char_length(notes) <= 2000),
  checked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((template_id is null) = (template_version is null))
);
create index repair_quality_checks_repair_idx on private.repair_quality_checks (repair_request_id, created_at);
create index repair_quality_checks_template_idx on private.repair_quality_checks (template_id);
create index repair_quality_checks_checked_by_idx on private.repair_quality_checks (checked_by);

alter table private.repair_diagnostics enable row level security;
alter table private.repair_quality_checks enable row level security;
revoke all on table private.repair_diagnostics, private.repair_quality_checks
from public, anon, authenticated, service_role;

-- A submitted diagnostic is final; a correction is a new diagnostic.
create function private.care_diagnostic_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = '42501', message = 'care_append_only';
  end if;
  if old.submitted_at is not null then
    raise exception using errcode = '42501', message = 'care_diagnostic_locked';
  end if;
  return new;
end;
$$;
create trigger repair_diagnostics_guard
  before update or delete on private.repair_diagnostics
  for each row execute function private.care_diagnostic_guard();
create trigger repair_diagnostics_no_truncate
  before truncate on private.repair_diagnostics
  for each statement execute function private.care_forbid_mutation();
create trigger repair_diagnostics_touch_updated_at before update on private.repair_diagnostics
  for each row execute function private.store_touch_updated_at();

create trigger repair_quality_checks_append_only
  before update or delete on private.repair_quality_checks
  for each row execute function private.care_forbid_mutation();
create trigger repair_quality_checks_no_truncate
  before truncate on private.repair_quality_checks
  for each statement execute function private.care_forbid_mutation();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- A checklist: at most 200 items {key, label, result, note}, unique keys,
-- result pass | fail | not_applicable. Returns the normalised list.
create function private.care_json_checklist(p_value jsonb, p_error text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
  v_out jsonb := '[]'::jsonb;
  v_keys text[] := '{}';
  v_key text;
  v_label text;
  v_result text;
  v_note text;
begin
  if p_value is null or p_value = 'null'::jsonb then
    return '[]'::jsonb;
  end if;
  if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > 200 then
    raise exception using errcode = '22023', message = p_error, detail = 'checklist';
  end if;
  for v_item in select e.value from jsonb_array_elements(p_value) as e(value) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception using errcode = '22023', message = p_error, detail = 'checklist';
    end if;
    v_key := private.care_json_text(v_item -> 'key', 100, p_error, 'checklist');
    v_label := private.care_json_text(v_item -> 'label', 200, p_error, 'checklist');
    v_result := private.care_json_text(v_item -> 'result', 20, p_error, 'checklist');
    v_note := private.care_json_text(v_item -> 'note', 1000, p_error, 'checklist');
    if v_key is null or v_label is null or v_key = any (v_keys)
      or v_result is null or v_result not in ('pass', 'fail', 'not_applicable') then
      raise exception using errcode = '22023', message = p_error, detail = 'checklist';
    end if;
    v_keys := v_keys || v_key;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'key', v_key, 'label', v_label, 'result', v_result, 'note', v_note
    ));
  end loop;
  return v_out;
end;
$$;

-- Version of an active template of this kind that applies to the repair's
-- device (global, its category or its device type); refuses anything else.
create function private.care_checklist_template_version(
  p_template_id uuid,
  p_kind text,
  p_repair_id uuid,
  p_error text
)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_version integer;
begin
  if p_template_id is null then
    return null;
  end if;
  select t.version into v_version
  from public.repair_checklist_templates t
  join public.repair_requests r on r.id = p_repair_id
  join public.repair_devices d on d.id = r.device_id
  where t.id = p_template_id
    and t.kind = p_kind
    and t.is_active
    and (
      t.device_type_id = d.device_type_id
      or t.category_id = d.category_id
      or (t.device_type_id is null and t.category_id is null)
    );
  if v_version is null then
    raise exception using errcode = '22023', message = p_error, detail = 'template_id';
  end if;
  return v_version;
end;
$$;

-- ---------------------------------------------------------------------------
-- Diagnostics
-- ---------------------------------------------------------------------------

create function private.care_save_diagnostic_impl(
  p_repair_id uuid,
  p_diagnostic_id uuid,
  p_payload jsonb,
  p_expected_version integer,
  p_submit boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_error constant text := 'care_diagnostic_invalid';
  v_caps text[] := private.care_capabilities();
  v_repair public.repair_requests%rowtype;
  v_existing private.repair_diagnostics%rowtype;
  v_row private.repair_diagnostics%rowtype;
  v_is_manager boolean;
  v_kind text;
  v_template_id uuid;
  v_template_version integer;
  v_checklist jsonb;
  v_findings text;
  v_root_cause text;
  v_action text;
  v_labor integer;
  v_summary text;
  v_visible boolean;
begin
  if cardinality(v_caps) = 0 then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  select * into v_repair from public.repair_requests r where r.id = p_repair_id for update;
  if not found or not private.can_access_repair(p_repair_id) then
    raise exception using errcode = 'P0002', message = 'care_repair_not_found';
  end if;
  v_is_manager := v_caps && array['care.admin', 'care.manage']::text[];
  if not v_is_manager and not (
    'care.technician' = any (v_caps)
    and exists (
      select 1 from public.repair_assignments a
      where a.repair_request_id = p_repair_id and a.status = 'active' and a.assignee_user_id = auth.uid()
    )
  ) then
    raise exception using errcode = '42501', message = 'care_permission_denied';
  end if;
  if v_repair.status not in (
    'received', 'inspection', 'awaiting_approval', 'waiting_parts', 'in_repair', 'quality_control', 'on_hold'
  ) then
    raise exception using errcode = '22023', message = 'care_diagnostic_status_invalid';
  end if;

  if p_diagnostic_id is not null then
    select * into v_existing from private.repair_diagnostics x
    where x.id = p_diagnostic_id and x.repair_request_id = p_repair_id
    for update;
    if not found then
      raise exception using errcode = 'P0002', message = 'care_diagnostic_not_found';
    end if;
    if v_existing.submitted_at is not null then
      raise exception using errcode = '42501', message = 'care_diagnostic_locked';
    end if;
    if not v_is_manager and v_existing.technician_user_id is distinct from auth.uid() then
      raise exception using errcode = '42501', message = 'care_permission_denied';
    end if;
    if v_existing.version is distinct from p_expected_version then
      raise exception using errcode = '40001', message = 'care_version_conflict';
    end if;
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = '22023', message = c_error, detail = 'payload';
  end if;
  v_kind := coalesce(private.care_json_text(p_payload -> 'kind', 40, c_error, 'kind'), 'initial');
  if v_kind not in ('initial', 'additional', 'final_verification') then
    raise exception using errcode = '22023', message = c_error, detail = 'kind';
  end if;
  v_findings := private.care_json_text(p_payload -> 'findings', 4000, c_error, 'findings');
  if v_findings is null then
    raise exception using errcode = '22023', message = c_error, detail = 'findings';
  end if;
  v_root_cause := private.care_json_text(p_payload -> 'root_cause', 2000, c_error, 'root_cause');
  v_action := private.care_json_text(p_payload -> 'recommended_action', 2000, c_error, 'recommended_action');
  v_labor := private.care_json_int(p_payload -> 'labor_estimate_minutes', c_error, 'labor_estimate_minutes');
  if v_labor is not null and v_labor not between 0 and 10000 then
    raise exception using errcode = '22023', message = c_error, detail = 'labor_estimate_minutes';
  end if;
  v_summary := private.care_json_text(p_payload -> 'customer_summary', 1000, c_error, 'customer_summary');
  v_visible := coalesce(private.care_json_bool(p_payload -> 'customer_visible', c_error, 'customer_visible'), false);
  if v_visible and v_summary is null then
    raise exception using errcode = '22023', message = c_error, detail = 'customer_summary';
  end if;
  v_checklist := private.care_json_checklist(p_payload -> 'checklist', c_error);
  v_template_id := private.care_json_uuid(p_payload -> 'template_id', c_error, 'template_id');
  v_template_version := private.care_checklist_template_version(v_template_id, 'diagnostic', p_repair_id, c_error);

  if p_diagnostic_id is null then
    insert into private.repair_diagnostics (
      repair_request_id, kind, template_id, template_version, checklist, findings, root_cause,
      recommended_action, labor_estimate_minutes, customer_summary, customer_visible,
      technician_user_id, submitted_at
    ) values (
      p_repair_id, v_kind, v_template_id, v_template_version, v_checklist, v_findings, v_root_cause,
      v_action, v_labor, v_summary, v_visible,
      auth.uid(), case when coalesce(p_submit, false) then now() end
    )
    returning * into v_row;
  else
    update private.repair_diagnostics set
      kind = v_kind,
      template_id = v_template_id,
      template_version = v_template_version,
      checklist = v_checklist,
      findings = v_findings,
      root_cause = v_root_cause,
      recommended_action = v_action,
      labor_estimate_minutes = v_labor,
      customer_summary = v_summary,
      customer_visible = v_visible,
      submitted_at = case when coalesce(p_submit, false) then now() end,
      version = version + 1
    where id = p_diagnostic_id
    returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;

create function public.care_save_diagnostic(
  p_repair_id uuid,
  p_payload jsonb,
  p_diagnostic_id uuid default null,
  p_expected_version integer default null,
  p_submit boolean default false
)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select private.care_save_diagnostic_impl(p_repair_id, p_diagnostic_id, p_payload, p_expected_version, p_submit);
$$;

-- ---------------------------------------------------------------------------
-- Quality checks
-- ---------------------------------------------------------------------------

create function private.care_record_quality_check_impl(p_repair_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_error constant text := 'care_quality_check_invalid';
  v_repair public.repair_requests%rowtype;
  v_row private.repair_quality_checks%rowtype;
  v_passed boolean;
  v_notes text;
  v_checklist jsonb;
  v_template_id uuid;
  v_template_version integer;
begin
  perform private.care_require(array['care.admin', 'care.manage']);
  select * into v_repair from public.repair_requests r where r.id = p_repair_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'care_repair_not_found';
  end if;
  if v_repair.status <> 'quality_control' then
    raise exception using errcode = '22023', message = 'care_quality_check_status_invalid';
  end if;
  if exists (
    select 1 from public.repair_assignments a
    where a.repair_request_id = p_repair_id and a.status = 'active' and a.assignee_user_id = auth.uid()
  ) then
    raise exception using errcode = '42501', message = 'care_quality_check_self_review';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = '22023', message = c_error, detail = 'payload';
  end if;
  v_passed := private.care_json_bool(p_payload -> 'passed', c_error, 'passed');
  if v_passed is null then
    raise exception using errcode = '22023', message = c_error, detail = 'passed';
  end if;
  v_notes := private.care_json_text(p_payload -> 'notes', 2000, c_error, 'notes');
  v_checklist := private.care_json_checklist(p_payload -> 'checklist', c_error);
  if v_passed and jsonb_path_exists(v_checklist, '$[*] ? (@.result == "fail")') then
    raise exception using errcode = '22023', message = c_error, detail = 'passed';
  end if;
  v_template_id := private.care_json_uuid(p_payload -> 'template_id', c_error, 'template_id');
  v_template_version := private.care_checklist_template_version(v_template_id, 'quality_control', p_repair_id, c_error);

  insert into private.repair_quality_checks
    (repair_request_id, template_id, template_version, checklist, passed, notes, checked_by)
  values (p_repair_id, v_template_id, v_template_version, v_checklist, v_passed, v_notes, auth.uid())
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

create function public.care_record_quality_check(p_repair_id uuid, p_payload jsonb)
returns jsonb
language sql
volatile
set search_path = ''
as $$ select private.care_record_quality_check_impl(p_repair_id, p_payload); $$;

-- Leaving quality control for pickup needs a passed check recorded since the
-- repair last entered quality control, and the latest such check must pass.
-- A trigger, so every path that changes the status is covered.
create function private.care_quality_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'quality_control' and new.status = 'ready_for_pickup' and not coalesce((
    select q.passed
    from private.repair_quality_checks q
    where q.repair_request_id = new.id
      and q.created_at >= (
        select max(h.created_at) from public.repair_status_history h
        where h.repair_request_id = new.id and h.to_status = 'quality_control'
      )
    order by q.created_at desc, q.id desc
    limit 1
  ), false) then
    raise exception using errcode = '22023', message = 'care_quality_check_required';
  end if;
  return new;
end;
$$;
create trigger repair_requests_quality_gate
  before update of status on public.repair_requests
  for each row execute function private.care_quality_gate();

-- ---------------------------------------------------------------------------
-- Views of a repair (replaced; Phase 1 bodies are restored by the rollback)
-- ---------------------------------------------------------------------------

-- Staff view: adds diagnostics, quality checks and the applicable templates
-- for the people who use internal notes; finance and reports get empty lists.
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

-- Owner view: adds the submitted, customer-visible summaries (kind, summary,
-- date only). The public tracking view is unchanged.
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

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke all on function
  private.care_diagnostic_guard(),
  private.care_json_checklist(jsonb, text),
  private.care_checklist_template_version(uuid, text, uuid, text),
  private.care_save_diagnostic_impl(uuid, uuid, jsonb, integer, boolean),
  private.care_record_quality_check_impl(uuid, jsonb),
  private.care_quality_gate()
from public, anon, authenticated, service_role;

-- create or replace keeps the Phase 1 privileges; restate them for clarity.
revoke all on function
  private.care_staff_repair_json(uuid),
  private.care_owner_repair_json(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  private.care_save_diagnostic_impl(uuid, uuid, jsonb, integer, boolean),
  private.care_record_quality_check_impl(uuid, jsonb)
to authenticated;

revoke all on function
  public.care_save_diagnostic(uuid, jsonb, uuid, integer, boolean),
  public.care_record_quality_check(uuid, jsonb)
from public, anon, authenticated, service_role;

grant execute on function
  public.care_save_diagnostic(uuid, jsonb, uuid, integer, boolean),
  public.care_record_quality_check(uuid, jsonb)
to authenticated;
