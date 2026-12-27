-- Support chat keys and their safety record.
-- 1. A chat gets a new key after 30 days instead of 90.
-- 2. The master key can be replaced by adding a second one: the database remembers the one before.
-- 3. Attempts to read other chats, and every change to protection, are recorded and shown to admins.
-- Only adds and replaces functions, so the site version before this change keeps working, also
-- while sealing is on. Runbook: docs/support-chat-separate-key-runbook.md
set local lock_timeout = '5s';

do $check$
begin
  if to_regprocedure('private.support_gateway_run(text,jsonb)') is null then
    raise exception 'Apply 20261226190000_support_chat_gateway_proof.sql first';
  end if;
end;
$check$;

-- ---------------------------------------------------------------- the age of a chat key

create function private.support_chat_key_life() returns interval language sql immutable set search_path = pg_catalog, pg_temp
as $$ select interval '30 days' $$;

create or replace function private.support_chat_key_json(p_id uuid) returns jsonb
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('id',k.id,'wrapped',translate(encode(k.wrapped,'base64'),E'\n',''),'master_id',k.master_id,
  'old',k.created_at < now() - private.support_chat_key_life()) from private.support_chat_keys k where k.id = p_id $$;

create or replace function private.support_sealed_key_add_impl(p_customer_id uuid, p_sender text, p_id uuid, p_wrapped text, p_master_id text, p_replaces uuid) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare latest private.support_chat_keys%rowtype;
begin
  perform private.support_sealed_party(p_customer_id,p_sender);
  if not private.support_sealed_enabled() or p_master_id is distinct from (select master_id from private.support_sealed_settings where singleton) then
    raise exception 'Support chat master key mismatch' using errcode = '55000';
  end if;
  if p_sender = 'support' and not exists (select 1 from public.store_support_messages where customer_id = p_customer_id) then
    raise exception 'customer conversation not found' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text,61030));
  select * into latest from private.support_chat_keys where customer_id = p_customer_id order by version desc limit 1;
  if latest.id is null or latest.created_at < now() - private.support_chat_key_life() or latest.id = p_replaces then
    insert into private.support_chat_keys(id,customer_id,version,wrapped,master_id)
    values (p_id,p_customer_id,coalesce(latest.version,0)+1,decode(p_wrapped,'base64'),p_master_id);
    return private.support_chat_key_json(p_id);
  end if;
  return private.support_chat_key_json(latest.id);
end;
$$;

-- ---------------------------------------------------------------- the safety record

-- Never holds message text, keys or tokens. No reference to auth.users: the record of an attempt
-- must outlive the account that made it.
create table private.support_security_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('turned_on','turned_off','master_changed','other_chat','refused')),
  actor_id uuid,
  detail text check (char_length(detail) <= 40),
  attempts integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index support_security_events_last_idx on private.support_security_events (last_at desc);
create index support_security_events_actor_idx on private.support_security_events (actor_id, kind, first_at desc);
-- What each admin has already seen.
create table private.support_security_seen (
  admin_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null
);
alter table private.support_security_events enable row level security;
alter table private.support_security_seen enable row level security;
revoke all on private.support_security_events, private.support_security_seen from public, anon, authenticated, service_role;

-- Attempts of one account within a day are one line with a count. Dashboard accounts are left out:
-- an admin's page asks before the second sign-in step, and is refused until then.
create function private.support_security_note(p_kind text, p_detail text default null) returns void
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if p_kind in ('other_chat','refused') then
    if exists (select 1 from public.user_roles r where r.user_id = auth.uid()) then return; end if;
    update private.support_security_events e set attempts = e.attempts + 1, last_at = now()
      where e.id = (select x.id from private.support_security_events x where x.actor_id = auth.uid() and x.kind = p_kind
        and x.first_at > now() - interval '1 day' order by x.first_at desc limit 1);
    if found then return; end if;
  end if;
  insert into private.support_security_events(kind,actor_id,detail) values (p_kind,auth.uid(),left(p_detail,40));
end;
$$;

-- One attempt can be an old tab after changing accounts; three in a day are worth a look.
create function private.support_security_alarming(p_event private.support_security_events) returns boolean
language sql stable set search_path = pg_catalog, pg_temp
as $$ select p_event.kind in ('turned_off','master_changed') or (p_event.kind in ('other_chat','refused') and p_event.attempts >= 3) $$;

create function private.support_security_alerts() returns integer
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select count(*)::integer from private.support_security_events e where private.support_security_alarming(e)
  and e.last_at > coalesce((select s.seen_at from private.support_security_seen s where s.admin_id = auth.uid()),'-infinity') $$;

-- Asking for messages of another account is answered with nothing, so it would leave no trace.
create function private.support_security_note_foreign(p_messages uuid[], p_latest_for uuid[]) returns void
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if coalesce(cardinality(p_messages),0) + coalesce(cardinality(p_latest_for),0) > 200 then return; end if;
  if exists (select 1 from unnest(p_latest_for) c(id) where c.id is distinct from auth.uid())
    or exists (select 1 from public.store_support_messages m where m.id = any(p_messages) and m.customer_id is distinct from auth.uid()) then
    perform private.support_security_note('other_chat');
  end if;
end;
$$;

-- Also catches a change made directly in the database: that one has no account.
alter table private.support_sealed_settings add column previous_id text check (previous_id ~ '^[0-9a-f]{16}$');
create function private.support_sealed_settings_note() returns trigger
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if new.master_id is distinct from old.master_id and old.master_id is not null then
    new.previous_id := old.master_id;
    perform private.support_security_note('master_changed',new.master_id);
  end if;
  if new.enabled is distinct from old.enabled then
    perform private.support_security_note(case when new.enabled then 'turned_on' else 'turned_off' end,new.master_id);
  end if;
  return new;
end;
$$;
create trigger support_sealed_settings_note before update on private.support_sealed_settings
  for each row execute function private.support_sealed_settings_note();

insert into private.support_security_events(kind,actor_id,detail,first_at,last_at)
  select 'turned_on',changed_by,master_id,changed_at,changed_at from private.support_sealed_settings where enabled and changed_at is not null;

-- p_seen: the newest line that the admin has looked at.
create function private.support_security_log_impl(p_seen timestamptz) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.support_require_admin();
  if p_seen is not null then
    insert into private.support_security_seen(admin_id,seen_at) values (auth.uid(),least(p_seen,now()))
      on conflict (admin_id) do update set seen_at = greatest(support_security_seen.seen_at,excluded.seen_at);
  end if;
  return jsonb_build_object('alerts',private.support_security_alerts(),
    'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'who',coalesce(nullif(u.email,''),u.phone,''),'account',e.actor_id is not null,
        'attempts',e.attempts,'at',e.last_at,
        'alert',private.support_security_alarming(e) and e.last_at > coalesce((select s.seen_at from private.support_security_seen s where s.admin_id = auth.uid()),'-infinity')) order by e.last_at desc,e.id desc)
      from (select * from private.support_security_events order by last_at desc,id desc limit 30) e left join auth.users u on u.id = e.actor_id),'[]'),
    'renewals',coalesce((select jsonb_agg(jsonb_build_object('id',k.id,'chat',coalesce(nullif(p.full_name,''),nullif(u.email,''),u.phone,''),'version',k.version,'at',k.created_at) order by k.created_at desc)
      from (select * from private.support_chat_keys where version > 1 order by created_at desc limit 20) k
      left join auth.users u on u.id = k.customer_id left join public.store_customer_profiles p on p.user_id = k.customer_id),'[]'));
end;
$$;
create function public.support_security_log(p_seen timestamptz default null) returns jsonb
language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_security_log_impl(p_seen) $$;

-- ---------------------------------------------------------------- what the Worker asks

create or replace function private.support_sealed_status_impl() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare settings private.support_sealed_settings%rowtype;
begin
  perform private.support_require_admin();
  select * into settings from private.support_sealed_settings where singleton;
  return jsonb_build_object('enabled',settings.enabled,'master_id',settings.master_id,'previous_id',settings.previous_id,'changed_at',settings.changed_at,
    'messages',(select count(*) from public.store_support_messages),
    'waiting',(select count(*) from public.store_support_messages where chat_key_id is null),
    'old_keys',(select count(*) from private.support_chat_keys where master_id is distinct from settings.master_id),
    'alerts',private.support_security_alerts(),
    'masters',coalesce((select jsonb_object_agg(k.master_id,k.n) from (select master_id,count(*) as n from private.support_chat_keys group by master_id) k),'{}'));
end;
$$;

-- `master`: the confirmed master key. The Worker can hold a newer one that is not confirmed yet.
create or replace function private.support_sealed_upkeep_impl(p_skip uuid[], p_masters text[]) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.support_require_admin();
  if not private.support_sealed_enabled() then return jsonb_build_object('messages','[]'::jsonb,'keys','[]'::jsonb); end if;
  return jsonb_build_object(
    'master',(select master_id from private.support_sealed_settings where singleton),
    'messages',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'customer',m.customer_id,'sender',m.sender,'ref',coalesce(m.client_request_id,m.id),
        'body',private.support_message_text(m.body_ciphertext,private.support_thread_key(m.key_version)),
        'context',case when m.context_ciphertext is not null then private.support_message_text(m.context_ciphertext,private.support_thread_key(m.key_version)) end))
      from (select * from public.store_support_messages where chat_key_id is null and customer_id <> all(coalesce(p_skip,'{}')) order by customer_id,created_at limit 20) m),'[]'),
    'keys',coalesce((select jsonb_agg(private.support_chat_key_json(k.id) || jsonb_build_object('customer',k.customer_id))
      from (select * from private.support_chat_keys where master_id is distinct from (select master_id from private.support_sealed_settings where singleton) and master_id = any(p_masters)
        and customer_id <> all(coalesce(p_skip,'{}')) limit 50) k),'[]'));
end;
$$;

-- As before, with two additions: attempts on other chats, and refusals.
create or replace function private.support_gateway_run(p_action text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  case p_action
  when 'key' then
    -- Every message, note and order notice starts here.
    if coalesce((p->>'upkeep')::boolean,false) then
      perform private.support_require_admin();
      perform private.support_gateway_limit('upkeep-key',3000);
    else
      perform private.support_gateway_limit('write',60);
    end if;
    return private.support_sealed_key_impl((p->>'customer')::uuid,p->>'sender');
  when 'key_add' then
    return private.support_sealed_key_add_impl((p->>'customer')::uuid,p->>'sender',(p->>'id')::uuid,p->>'wrapped',p->>'master_id',(p->>'replaces')::uuid);
  when 'product' then
    return private.support_sealed_product_impl((p->>'product')::uuid,(p->>'variant')::uuid);
  when 'send' then
    return private.support_sealed_send_impl((p->>'customer')::uuid,p->>'sender',(p->>'viewer')::uuid,(p->>'request')::uuid,
      (p->>'reply')::uuid,(p->>'key')::uuid,p->>'body',p->>'context');
  when 'open' then
    perform private.support_gateway_limit('open',120);
    perform private.support_security_note_foreign(array(select jsonb_array_elements_text(p->'messages'))::uuid[],
      array(select jsonb_array_elements_text(p->'latest'))::uuid[]);
    return private.support_sealed_open_impl(array(select jsonb_array_elements_text(p->'messages'))::uuid[],
      array(select jsonb_array_elements_text(p->'latest'))::uuid[],p->>'purpose');
  when 'note_read' then
    perform private.support_gateway_limit('open',120);
    return private.support_sealed_note_impl((p->>'customer')::uuid,false,null,null);
  when 'note_write' then
    return private.support_sealed_note_impl((p->>'customer')::uuid,true,p->>'note',(p->>'key')::uuid);
  when 'order_text' then
    return to_jsonb(private.support_order_status_text((p->>'customer')::uuid,p->>'number',coalesce((p->>'ar')::boolean,false)));
  when 'addition' then
    return private.support_gateway_addition((p->>'customer')::uuid,p->>'operation',(p->>'id')::uuid,(p->>'order')::uuid,
      (p->>'variant')::uuid,(p->>'quantity')::integer,(p->>'price')::numeric,(p->>'total')::numeric);
  when 'notice_save' then
    return to_jsonb(private.support_gateway_notice_save((p->>'customer')::uuid,p->>'sender',p->'message'));
  when 'status' then
    perform private.support_gateway_limit('admin',60);
    return private.support_sealed_status_impl();
  when 'enable' then
    perform private.support_sealed_enable_impl((p->>'enabled')::boolean,p->>'master_id');
    return 'true'::jsonb;
  when 'upkeep' then
    perform private.support_gateway_limit('upkeep',300);
    return private.support_sealed_upkeep_impl(array(select jsonb_array_elements_text(p->'skip'))::uuid[],
      array(select jsonb_array_elements_text(p->'masters')));
  when 'upkeep_save' then
    return to_jsonb(private.support_sealed_upkeep_save_impl(p->'messages',p->'keys'));
  when 'refused' then
    -- The Worker reports a refusal afterwards, because the refused call itself leaves nothing.
    perform private.support_gateway_limit('refused',30);
    perform private.support_security_note('refused',p->>'action');
    return 'true'::jsonb;
  else
    raise exception 'Unknown support chat action' using errcode = '22023';
  end case;
end;
$$;

do $grants$
declare fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)
    and (p.proname like 'support\_security\_%' or p.proname in ('support_chat_key_life','support_sealed_settings_note')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role',fn);
  end loop;
end;
$grants$;
grant execute on function public.support_security_log(timestamptz), private.support_security_log_impl(timestamptz) to authenticated;

notify pgrst, 'reload schema';
