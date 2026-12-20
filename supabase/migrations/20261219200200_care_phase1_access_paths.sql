-- Space Call Care, Phase 1 (3/3): customer and public access paths.
--
-- These functions are the ONLY way customers and anonymous visitors reach
-- repair data. They are SECURITY DEFINER, executable by service_role only, and
-- meant to be called from Edge Functions that have already verified the user
-- JWT (customer paths) or applied Turnstile + rate limits (public paths).
-- Every response is an explicit allowlist: no internal notes, reasons,
-- technician identities, costs, serial numbers (public) or contact details.
-- All of them refuse to work while the corresponding setting is disabled.
-- Rollback: supabase/rollbacks/20261219200000_care_phase1.down.sql

-- p_user_id must come from a JWT the calling Edge Function has verified
-- (auth.getUser), never from the request body: these functions trust it.
-- This check only refuses ids that no longer belong to a usable account.
create function private.care_require_user(p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or not exists (
    select 1 from auth.users u
    where u.id = p_user_id
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception using errcode = '42501', message = 'care_authentication_required';
  end if;
end;
$$;

create function private.care_customer_timeline(p_repair_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'status', h.to_status, 'message', h.customer_message, 'at', h.created_at
  ) order by h.created_at, h.id), '[]'::jsonb)
  from public.repair_status_history h
  where h.repair_request_id = p_repair_id and h.customer_visible;
$$;

-- Public (credential holder) view: nothing that identifies the customer.
create function private.care_public_repair_json(p_repair_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reference', r.reference,
    'status', r.status,
    'service_mode', r.service_mode,
    'device', private.care_device_label(r.device_id),
    'created_at', r.created_at,
    'received_at', r.received_at,
    'expected_completion_at', r.expected_completion_at,
    'completed_at', r.completed_at,
    'delivered_at', r.delivered_at,
    'timeline', private.care_customer_timeline(r.id)
  )
  from public.repair_requests r
  where r.id = p_repair_id;
$$;

-- Owner view: adds the owner's own device identifiers, problem and contact.
create function private.care_owner_repair_json(p_repair_id uuid)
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

-- ---------------------------------------------------------------------------
-- Public tracking: reference + separate secret. Uniform null on any failure.
-- Failed attempts are throttled per reference inside the database as a second
-- line of defence behind the Edge Function's per-IP limit.
-- ---------------------------------------------------------------------------

create function public.care_public_track_internal(p_reference text, p_secret text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_settings public.repair_settings%rowtype;
  v_key text := 'care-track-ref:' || left(private.care_normalize_token(p_reference), 40);
  v_failures integer;
  v_repair_id uuid;
begin
  select * into v_settings from public.repair_settings where id;
  if not (v_settings.care_enabled and v_settings.public_tracking_enabled) then
    return null;
  end if;
  select l.count into v_failures from public.edge_rate_limits l
  where l.key = v_key and l.window_start > now() - interval '15 minutes';
  if coalesce(v_failures, 0) >= 10 then
    return null;
  end if;
  v_repair_id := private.care_verify_tracking(p_reference, p_secret);
  if v_repair_id is null then
    perform public.consume_edge_rate_limit(v_key, 900, 10);
    return null;
  end if;
  return private.care_public_repair_json(v_repair_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Guest submission (no account). Status 'requested'; staff must receive it.
-- ---------------------------------------------------------------------------

create function public.care_public_submit_internal(p_payload jsonb, p_idempotency_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_settings public.repair_settings%rowtype;
begin
  select * into v_settings from public.repair_settings where id;
  if not (v_settings.care_enabled and v_settings.guest_submissions_enabled) then
    raise exception using errcode = '55000', message = 'care_disabled';
  end if;
  if p_payload ? 'device' and (p_payload -> 'device') ? 'device_id' then
    raise exception using errcode = '42501', message = 'care_device_not_allowed';
  end if;
  return private.care_create_repair('customer_portal', 'guest', null, p_payload, p_idempotency_key);
end;
$$;

-- Active taxonomy for the portal wizard (no staff-only data).
create function public.care_public_catalog_internal()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (s.care_enabled and (s.guest_submissions_enabled or s.customer_portal_enabled)) then null
  else jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'parent_id', c.parent_id, 'slug', c.slug, 'name_en', c.name_en, 'name_ar', c.name_ar
      ) order by c.sort_order, c.name_en)
      from public.repair_device_categories c where c.is_active), '[]'::jsonb),
    'types', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'category_id', t.category_id, 'slug', t.slug, 'name_en', t.name_en, 'name_ar', t.name_ar,
        'imei_policy', t.imei_policy, 'serial_policy', t.serial_policy
      ) order by t.sort_order, t.name_en)
      from public.repair_device_types t where t.is_active), '[]'::jsonb),
    'brands', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'slug', b.slug, 'name', b.name) order by b.name)
      from public.repair_device_brands b where b.is_active), '[]'::jsonb),
    'models', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'brand_id', m.brand_id, 'device_type_id', m.device_type_id, 'name', m.name
      ) order by m.name)
      from public.repair_device_models m where m.is_active), '[]'::jsonb),
    'fields', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'category_id', f.category_id, 'device_type_id', f.device_type_id, 'key', f.key,
        'label_en', f.label_en, 'label_ar', f.label_ar, 'data_type', f.data_type, 'options', f.options,
        'is_required', f.is_required, 'min_value', f.min_value, 'max_value', f.max_value,
        'max_length', f.max_length, 'sort_order', f.sort_order
      ) order by f.sort_order, f.key)
      from public.repair_field_definitions f where f.is_active), '[]'::jsonb),
    'pickup_enabled', s.pickup_enabled,
    'terms_version', s.terms_version
  ) end
  from public.repair_settings s
  where s.id;
$$;

-- ---------------------------------------------------------------------------
-- Authenticated customer paths (p_user_id comes from a verified JWT).
-- Ownership is customer_user_id only: never phone, email or CRM matching.
-- ---------------------------------------------------------------------------

create function public.care_customer_submit_internal(p_user_id uuid, p_payload jsonb, p_idempotency_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_settings public.repair_settings%rowtype;
begin
  perform private.care_require_user(p_user_id);
  select * into v_settings from public.repair_settings where id;
  if not (v_settings.care_enabled and v_settings.customer_portal_enabled) then
    raise exception using errcode = '55000', message = 'care_disabled';
  end if;
  return private.care_create_repair('customer_portal', 'customer', p_user_id, p_payload, p_idempotency_key);
end;
$$;

create function public.care_customer_repairs_internal(
  p_user_id uuid,
  p_filter text default 'all',
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.repair_settings%rowtype;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_filter text := coalesce(p_filter, 'all');
begin
  perform private.care_require_user(p_user_id);
  select * into v_settings from public.repair_settings where id;
  if not (v_settings.care_enabled and v_settings.customer_portal_enabled) then
    raise exception using errcode = '55000', message = 'care_disabled';
  end if;
  if v_filter not in ('all', 'active', 'awaiting_approval', 'ready_for_pickup', 'completed') then
    raise exception using errcode = '22023', message = 'care_filter_invalid';
  end if;

  return jsonb_build_object(
    'summary', (
      select jsonb_build_object(
        'total', count(*),
        'active', count(*) filter (where r.status not in ('delivered', 'cancelled', 'ready_for_pickup')),
        'awaiting_approval', count(*) filter (where r.status = 'awaiting_approval'),
        'ready_for_pickup', count(*) filter (where r.status = 'ready_for_pickup'),
        'completed', count(*) filter (where r.status = 'delivered')
      )
      from public.repair_requests r where r.customer_user_id = p_user_id
    ),
    'rows', coalesce((
      select jsonb_agg(item order by created_at desc, id)
      from (
        select r.id, r.created_at,
          jsonb_build_object(
            'reference', r.reference, 'status', r.status,
            'device', private.care_device_label(r.device_id),
            'created_at', r.created_at, 'updated_at', r.updated_at,
            'expected_completion_at', r.expected_completion_at
          ) as item
        from public.repair_requests r
        where r.customer_user_id = p_user_id
          and (
            v_filter = 'all'
            or (v_filter = 'active' and r.status not in ('delivered', 'cancelled', 'ready_for_pickup'))
            or (v_filter = 'awaiting_approval' and r.status = 'awaiting_approval')
            or (v_filter = 'ready_for_pickup' and r.status = 'ready_for_pickup')
            or (v_filter = 'completed' and r.status = 'delivered')
          )
        order by r.created_at desc, r.id
        offset v_offset limit v_limit
      ) page
    ), '[]'::jsonb)
  );
end;
$$;

create function public.care_customer_repair_internal(p_user_id uuid, p_reference text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.repair_settings%rowtype;
  v_repair_id uuid;
begin
  perform private.care_require_user(p_user_id);
  select * into v_settings from public.repair_settings where id;
  if not (v_settings.care_enabled and v_settings.customer_portal_enabled) then
    raise exception using errcode = '55000', message = 'care_disabled';
  end if;
  select r.id into v_repair_id
  from public.repair_requests r
  where replace(r.reference, '-', '') = private.care_normalize_token(p_reference)
    and r.customer_user_id = p_user_id;
  if v_repair_id is null then
    return null;
  end if;
  return private.care_owner_repair_json(v_repair_id);
end;
$$;

-- Account linking: the signed-in customer proves possession of the tracking
-- secret issued for the repair. Never matched by phone/email. Already-claimed
-- repairs cannot be taken over. Uniform null on failure.
create function public.care_claim_repair_internal(p_user_id uuid, p_reference text, p_secret text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_settings public.repair_settings%rowtype;
  v_key text := 'care-claim-user:' || coalesce(p_user_id::text, 'none');
  v_failures integer;
  v_repair public.repair_requests%rowtype;
  v_repair_id uuid;
begin
  perform private.care_require_user(p_user_id);
  select * into v_settings from public.repair_settings where id;
  if not (v_settings.care_enabled and v_settings.customer_portal_enabled) then
    raise exception using errcode = '55000', message = 'care_disabled';
  end if;
  select l.count into v_failures from public.edge_rate_limits l
  where l.key = v_key and l.window_start > now() - interval '1 hour';
  if coalesce(v_failures, 0) >= 10 then
    return null;
  end if;

  v_repair_id := private.care_verify_tracking(p_reference, p_secret);
  if v_repair_id is not null then
    select * into v_repair from public.repair_requests r where r.id = v_repair_id for update;
  end if;
  if v_repair_id is null or (v_repair.customer_user_id is not null and v_repair.customer_user_id <> p_user_id) then
    perform public.consume_edge_rate_limit(v_key, 3600, 10);
    return null;
  end if;
  if v_repair.customer_user_id = p_user_id then
    return jsonb_build_object('reference', v_repair.reference, 'claimed', false, 'already_owned', true);
  end if;

  update public.repair_requests
     set customer_user_id = p_user_id, version = version + 1
   where id = v_repair.id;
  update public.repair_devices
     set owner_user_id = p_user_id
   where id = v_repair.device_id and owner_user_id is null;
  insert into public.repair_status_history
    (repair_request_id, from_status, to_status, actor_user_id, actor_kind, reason, customer_visible)
  values (v_repair.id, v_repair.status, v_repair.status, p_user_id, 'customer', 'account_linked', false);

  return jsonb_build_object('reference', v_repair.reference, 'claimed', true, 'already_owned', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only (Edge Functions). Never anon/authenticated.
-- ---------------------------------------------------------------------------

revoke all on function
  private.care_require_user(uuid),
  private.care_customer_timeline(uuid),
  private.care_public_repair_json(uuid),
  private.care_owner_repair_json(uuid),
  public.care_public_track_internal(text, text),
  public.care_public_submit_internal(jsonb, text),
  public.care_public_catalog_internal(),
  public.care_customer_submit_internal(uuid, jsonb, text),
  public.care_customer_repairs_internal(uuid, text, integer, integer),
  public.care_customer_repair_internal(uuid, text),
  public.care_claim_repair_internal(uuid, text, text)
from public, anon, authenticated, service_role;

grant execute on function
  public.care_public_track_internal(text, text),
  public.care_public_submit_internal(jsonb, text),
  public.care_public_catalog_internal(),
  public.care_customer_submit_internal(uuid, jsonb, text),
  public.care_customer_repairs_internal(uuid, text, integer, integer),
  public.care_customer_repair_internal(uuid, text),
  public.care_claim_repair_internal(uuid, text, text)
to service_role;
