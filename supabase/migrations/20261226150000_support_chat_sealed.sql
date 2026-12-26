-- Support chat content sealed by the site's Worker with keys that this database cannot unwrap.
-- Sealing is off after this migration, and nothing changes until an admin turns it on.
-- Design: docs/superpowers/specs/2026-12-26-support-chat-separate-key-design.md
set local lock_timeout = '5s';

do $check$
begin
  if to_regprocedure('private.support_chat_hidden(uuid)') is null then
    raise exception 'Apply 20261226120000_support_block_deletes_chat.sql first';
  end if;
end;
$check$;

create table private.support_sealed_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  master_id text check (master_id ~ '^[0-9a-f]{16}$'),
  changed_at timestamptz,
  changed_by uuid,
  check (not enabled or master_id is not null)
);
insert into private.support_sealed_settings default values;

-- Chat keys, wrapped by the master key that only the Worker has.
create table private.support_chat_keys (
  id uuid primary key,
  customer_id uuid not null references auth.users(id) on delete cascade,
  version integer not null check (version > 0),
  wrapped bytea not null check (octet_length(wrapped) = 61),
  master_id text not null check (master_id ~ '^[0-9a-f]{16}$'),
  created_at timestamptz not null default now(),
  unique (customer_id, version)
);

create table private.support_access_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  customer_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('open','preview','search')),
  messages integer not null default 0,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index support_access_log_customer_idx on private.support_access_log (customer_id, last_at desc);

alter table private.support_sealed_settings enable row level security;
alter table private.support_chat_keys enable row level security;
alter table private.support_access_log enable row level security;
revoke all on private.support_sealed_settings, private.support_chat_keys, private.support_access_log
  from public, anon, authenticated, service_role;

alter table public.store_support_messages add column chat_key_id uuid references private.support_chat_keys(id) deferrable initially deferred;
alter table private.support_inbox_preferences add column note_key_id uuid references private.support_chat_keys(id) deferrable initially deferred;
create index store_support_messages_chat_key_idx on public.store_support_messages (chat_key_id) where chat_key_id is not null;

create function private.support_sealed_enabled() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp
as $$ select coalesce((select enabled from private.support_sealed_settings where singleton), false) $$;

-- Sealed values start with 0x01 and OpenPGP values with 0xc3. Readers return null for sealed
-- text: the page then asks the Worker for it.
create function private.support_message_text(p_value bytea, p_key text) returns text
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select case when get_byte(p_value,0) = 1 then null else extensions.pgp_sym_decrypt(p_value,p_key) end $$;

-- The deployed readers differ between installations (key versions), so change the one call in
-- the definition that is really there instead of overwriting it.
do $readers$
declare reader text; definition text; changed text;
begin
  foreach reader in array array[
    'private.read_store_support_messages_impl(uuid,integer)',
    'private.read_store_support_messages_v2_impl(uuid,integer)',
    'private.read_store_support_thread_impl(uuid,text,uuid)',
    'private.list_store_support_inbox_impl(integer)',
    'private.support_inbox_v2_impl(integer,text,text)',
    'private.support_inbox_blocked_impl(integer,text)',
    'private.support_inbox_action_impl(uuid,text,text)'
  ] loop
    definition := pg_get_functiondef(reader::regprocedure);
    changed := replace(definition,'extensions.pgp_sym_decrypt(','private.support_message_text(');
    if changed = definition then raise exception 'Unexpected definition of %', reader; end if;
    execute changed;
  end loop;

  -- The same inbox queries, also matching customers whose sealed messages contain the term.
  foreach reader in array array['private.support_inbox_v2_impl(integer,text,text)','private.support_inbox_blocked_impl(integer,text)'] loop
    definition := pg_get_functiondef(reader::regprocedure);
    changed := regexp_replace(definition,'private\.support_inbox_(v2|blocked)_impl\(([^)]*)\)','private.support_inbox_\1_sealed_impl(\2, p_matched uuid[])');
    changed := replace(changed,'(char_length(term)<2 or ',case when reader like '%blocked%'
      then '(char_length(term)<2 or s.customer_id = any(p_matched) or ' else '(char_length(term)<2 or l.customer_id = any(p_matched) or ' end);
    if changed !~ 'any\(p_matched\)' or changed !~ 'p_matched uuid\[\]' then raise exception 'Unexpected definition of %', reader; end if;
    execute changed;
  end loop;

  -- The database's own key rotation cannot open sealed messages, and must leave them alone.
  if to_regprocedure('private.rekey_store_support_messages(integer)') is not null then
    definition := pg_get_functiondef('private.rekey_store_support_messages(integer)'::regprocedure);
    changed := replace(definition,'where key_version < target_version','where key_version < target_version and chat_key_id is null');
    if changed = definition then raise exception 'Unexpected key rotation'; end if;
    execute changed;
  end if;
end;
$readers$;

create function public.support_inbox_v3(p_offset integer, p_filter text, p_search text, p_matched uuid[])
returns table(customer_id uuid,sender text,body text,created_at timestamptz,pinned boolean,archived boolean,category text,closed boolean,blocked boolean,unread_count bigint,product_inquiry boolean)
language plpgsql stable security invoker set search_path = pg_catalog, pg_temp
as $$
begin
  if coalesce(cardinality(p_matched),0) > 1000 then raise exception 'Too many matches' using errcode = '22023'; end if;
  if p_filter = 'blocked' then
    return query select * from private.support_inbox_blocked_sealed_impl(p_offset,p_search,coalesce(p_matched,'{}'));
  else
    return query select * from private.support_inbox_v2_sealed_impl(p_offset,p_filter,p_search,coalesce(p_matched,'{}'));
  end if;
end;
$$;

-- The deployed deletion, plus the chat's keys.
do $delete$
declare definition text := pg_get_functiondef('private.delete_support_conversation(uuid)'::regprocedure); changed text;
begin
  changed := replace(definition,'  delete from private.support_inbox_preferences where customer_id = p_customer_id;',
    E'  delete from private.support_inbox_preferences where customer_id = p_customer_id;\n  delete from private.support_chat_keys where customer_id = p_customer_id;');
  if changed = definition then raise exception 'Unexpected chat deletion'; end if;
  execute changed;
end;
$delete$;

-- Pages must not send readable text to the database once sealing is on.
create function private.refuse_readable_support_text() returns boolean
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if private.support_sealed_enabled() then raise exception 'Sealed support chat required' using errcode = '55000'; end if;
  return true;
end;
$$;

create or replace function public.send_store_support_message(p_customer_id uuid, p_sender text, p_body text)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_message_impl(p_customer_id,p_sender,p_body) where private.refuse_readable_support_text(); $$;
create or replace function public.send_store_support_product(p_customer_id uuid, p_sender text, p_body text, p_product_id uuid, p_variant_id uuid default null)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_product_impl(p_customer_id,p_sender,p_body,p_product_id,p_variant_id) where private.refuse_readable_support_text(); $$;
create or replace function public.send_store_support_thread_message(
  p_customer_id uuid, p_sender text, p_body text, p_viewer_id uuid, p_request_id uuid,
  p_reply_to_id uuid default null, p_product_id uuid default null, p_variant_id uuid default null
) returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_thread_message_impl(p_customer_id,p_sender,p_body,p_viewer_id,p_request_id,p_reply_to_id,p_product_id,p_variant_id) where private.refuse_readable_support_text(); $$;
create or replace function public.support_inbox_action(p_customer_id uuid, p_action text, p_value text default null)
returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_inbox_action_impl(p_customer_id,p_action,p_value) where p_action is distinct from 'note' or private.refuse_readable_support_text(); $$;

-- ---------------------------------------------------------------- used by the Worker, with the caller's token

create function private.support_sealed_party(p_customer_id uuid, p_sender text) returns void
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or p_customer_id is null or not coalesce(
    (p_sender = 'customer' and auth.uid() = p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true')
    or (p_sender = 'support' and private.is_dashboard_staff()), false) then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
end;
$$;

create function private.support_chat_key_json(p_id uuid) returns jsonb
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('id',k.id,'wrapped',translate(encode(k.wrapped,'base64'),E'\n',''),'master_id',k.master_id,
  'old',k.created_at < now() - interval '90 days') from private.support_chat_keys k where k.id = p_id $$;

create function private.support_sealed_open_impl(p_message_ids uuid[], p_latest_for uuid[], p_purpose text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare
  staff boolean := coalesce(private.is_dashboard_staff(),false);
  ids uuid[]; result jsonb;
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false') = 'true' then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_message_ids),0) + coalesce(cardinality(p_latest_for),0) not between 1 and 200
    or p_purpose is null or p_purpose not in ('open','search') then
    raise exception 'Invalid sealed message request' using errcode = '22023';
  end if;
  ids := array(
    select m.id from public.store_support_messages m where m.id = any(p_message_ids)
    union
    select l.id from unnest(p_latest_for) c(id) cross join lateral (
      select m.id from public.store_support_messages m where m.customer_id = c.id order by m.created_at desc,m.id desc limit 1) l
  );
  -- Messages of others are left out, not reported.
  ids := array(select m.id from public.store_support_messages m where m.id = any(ids) and m.chat_key_id is not null
    and (staff or (m.customer_id = auth.uid() and not private.support_chat_hidden(m.customer_id))));
  if staff then
    with seen as (
      select m.customer_id, case when p_purpose = 'search' then 'search' when m.id = any(p_message_ids) then 'open' else 'preview' end as purpose, count(*)::integer as n
      from public.store_support_messages m where m.id = any(ids) group by 1,2
    ), extended as (
      update private.support_access_log a set last_at = now(), messages = a.messages + s.n from seen s
      where a.id = (select x.id from private.support_access_log x where x.actor_id = auth.uid() and x.customer_id = s.customer_id
        and x.purpose = s.purpose and x.last_at > now() - interval '30 minutes' order by x.last_at desc limit 1)
      returning a.customer_id, a.purpose
    )
    insert into private.support_access_log(actor_id,customer_id,purpose,messages)
    select auth.uid(),s.customer_id,s.purpose,s.n from seen s
    where not exists (select 1 from extended e where e.customer_id = s.customer_id and e.purpose = s.purpose);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'customer',m.customer_id,'sender',m.sender,'created_at',m.created_at,
      'ref',coalesce(m.client_request_id,m.id),'key',m.chat_key_id,
      'body',translate(encode(m.body_ciphertext,'base64'),E'\n',''),
      'context',case when m.context_ciphertext is not null then translate(encode(m.context_ciphertext,'base64'),E'\n','') end)),'[]')
    into result from public.store_support_messages m where m.id = any(ids);
  return jsonb_build_object('messages',result,'keys',coalesce((select jsonb_agg(private.support_chat_key_json(k.id)) from
    (select distinct m.chat_key_id as id from public.store_support_messages m where m.id = any(ids)) k),'[]'));
end;
$$;

create function private.support_sealed_key_impl(p_customer_id uuid, p_sender text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.support_sealed_party(p_customer_id,p_sender);
  return jsonb_build_object('enabled',private.support_sealed_enabled(),
    'master_id',(select master_id from private.support_sealed_settings where singleton),
    'key',(select private.support_chat_key_json(k.id) from private.support_chat_keys k where k.customer_id = p_customer_id order by k.version desc limit 1));
end;
$$;

-- Adds the first key, or replaces one older than 90 days. Returns the key to use, whoever added it.
create function private.support_sealed_key_add_impl(p_customer_id uuid, p_sender text, p_id uuid, p_wrapped text, p_master_id text) returns jsonb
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
  if latest.id is null or latest.created_at < now() - interval '90 days' then
    insert into private.support_chat_keys(id,customer_id,version,wrapped,master_id)
    values (p_id,p_customer_id,coalesce(latest.version,0)+1,decode(p_wrapped,'base64'),p_master_id);
    return private.support_chat_key_json(p_id);
  end if;
  return private.support_chat_key_json(latest.id);
end;
$$;

-- The published catalog's own data for a product message; the Worker seals it.
create function private.support_sealed_product_impl(p_product_id uuid, p_variant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'support conversation access denied' using errcode = '42501'; end if;
  select jsonb_build_object(
    'product_id', p.id, 'variant_id', v.id, 'handle', p.handle, 'title', left(p.title, 300), 'title_ar', left(p.title_ar, 300),
    'image', left(coalesce(v.image_url, (select i.url from public.store_product_images i
      where i.product_id = p.id order by i.is_primary desc, i.sort_order, i.id limit 1)), 2048),
    'price', coalesce(v.price, p.base_price),
    'compare_at', case when v.id is null then p.compare_at_price else v.compare_at_price end,
    'currency', p.currency, 'variant', left(v.title, 300), 'options', coalesce(v.options, '{}'::jsonb),
    'available', case when v.id is not null then (not v.track_inventory or v.allow_backorder or v.stock_quantity > 0)
      else (not p.track_inventory or p.allow_backorder or p.stock_quantity > 0) end,
    'brand', left(b.name, 200), 'category', left(c.name, 200)) into snapshot
  from public.store_products p
  left join lateral (
    select sv.* from public.store_product_variants sv
    where sv.product_id = p.id and sv.is_active and (p_variant_id is null or sv.id = p_variant_id)
    order by sv.sort_order, sv.id limit 1
  ) v on true
  left join public.cms_brands b on b.id = p.brand_id and b.is_visible
  left join public.store_categories c on c.id = p.category_id and c.is_active
  where p.id = p_product_id and p.status = 'active' and (p.published_at is null or p.published_at <= now())
    and (p_variant_id is null or v.id = p_variant_id);
  if snapshot is null then raise exception 'Product or variant unavailable' using errcode = '22023'; end if;
  if octet_length(snapshot::text) > 12000 then raise exception 'Product context too large' using errcode = '22023'; end if;
  return snapshot;
end;
$$;

create function private.support_sealed_send_impl(p_customer_id uuid, p_sender text, p_viewer_id uuid, p_request_id uuid,
  p_reply_to_id uuid, p_key_id uuid, p_body text, p_context text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare body_value bytea := decode(p_body,'base64'); context_value bytea := decode(p_context,'base64'); saved jsonb;
begin
  perform private.support_sealed_party(p_customer_id,p_sender);
  if auth.uid() is distinct from p_viewer_id then raise exception 'support conversation access denied' using errcode = '42501'; end if;
  if not private.support_sealed_enabled() then raise exception 'Sealed support chat is off' using errcode = '55000'; end if;
  if p_request_id is null then raise exception 'Missing message request ID' using errcode = '22023'; end if;
  if body_value is null or octet_length(body_value) not between 30 and 8029 or get_byte(body_value,0) <> 1
    or (context_value is not null and (octet_length(context_value) not between 30 and 12029 or get_byte(context_value,0) <> 1))
    or not exists (select 1 from private.support_chat_keys where id = p_key_id and customer_id = p_customer_id) then
    raise exception 'Invalid sealed message' using errcode = '22023';
  end if;
  -- The writer's own lock: a repeated request returns the first message and never replaces it.
  perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text || ':' || p_sender, 61029));
  select jsonb_build_object('id',m.id,'created_at',m.created_at) into saved from public.store_support_messages m
    where m.customer_id = p_customer_id and m.sender = p_sender and m.author_id = p_viewer_id and m.client_request_id = p_request_id;
  if found then return saved; end if;
  -- Every existing rule (limits, closed, blocked, reply target) stays in the one writer. Its
  -- placeholder is replaced before anyone else can see the row.
  saved := private.write_support_thread_message(p_customer_id,p_sender,'-',null,null,p_viewer_id,p_request_id,p_reply_to_id);
  update public.store_support_messages set body_ciphertext = body_value, context_ciphertext = context_value, chat_key_id = p_key_id
    where id = (saved->>'id')::uuid;
  return saved;
end;
$$;

create function private.support_sealed_note_impl(p_customer_id uuid, p_write boolean, p_note text, p_key_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare pref private.support_inbox_preferences%rowtype; note_value bytea := decode(nullif(p_note,''),'base64');
begin
  perform private.support_sealed_party(p_customer_id,'support');
  if p_write then
    if not private.support_sealed_enabled() then raise exception 'Sealed support chat is off' using errcode = '55000'; end if;
    if note_value is not null and (octet_length(note_value) not between 30 and 4029 or get_byte(note_value,0) <> 1
      or not exists (select 1 from private.support_chat_keys where id = p_key_id and customer_id = p_customer_id)) then
      raise exception 'Invalid note' using errcode = '22023';
    end if;
    perform private.support_inbox_action_impl(p_customer_id,'note','');
    update private.support_inbox_preferences set note_ciphertext = note_value, note_key_id = case when note_value is not null then p_key_id end
      where customer_id = p_customer_id;
  end if;
  select * into pref from private.support_inbox_preferences where customer_id = p_customer_id;
  if pref.note_key_id is null then return null; end if;
  return jsonb_build_object('note',translate(encode(pref.note_ciphertext,'base64'),E'\n',''),'key',private.support_chat_key_json(pref.note_key_id));
end;
$$;

create function private.support_sealed_search_ids_impl() returns table(id uuid, customer_id uuid)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required' using errcode = '42501'; end if;
  return query select m.id,m.customer_id from public.store_support_messages m where m.chat_key_id is not null
    order by m.created_at desc,m.id desc limit 1000;
end;
$$;

-- ---------------------------------------------------------------- admin

create function private.support_require_admin() returns void
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$ begin if auth.uid() is null or not coalesce(private.is_dashboard_admin(),false) then raise exception 'Dashboard admin required' using errcode = '42501'; end if; end; $$;

create function private.support_sealed_status_impl() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare settings private.support_sealed_settings%rowtype;
begin
  perform private.support_require_admin();
  select * into settings from private.support_sealed_settings where singleton;
  return jsonb_build_object('enabled',settings.enabled,'master_id',settings.master_id,'changed_at',settings.changed_at,
    'messages',(select count(*) from public.store_support_messages),
    'waiting',(select count(*) from public.store_support_messages where chat_key_id is null),
    'old_keys',(select count(*) from private.support_chat_keys where master_id is distinct from settings.master_id));
end;
$$;

create function private.support_sealed_enable_impl(p_enabled boolean, p_master_id text) returns void
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.support_require_admin();
  if p_enabled and (p_master_id is null or p_master_id !~ '^[0-9a-f]{16}$') then raise exception 'Invalid master key fingerprint' using errcode = '22023'; end if;
  -- A reader restored from an older file would fail on the first sealed message.
  if p_enabled and exists (select 1 from unnest(array['read_store_support_messages_impl','read_store_support_messages_v2_impl',
      'read_store_support_thread_impl','list_store_support_inbox_impl','support_inbox_v2_impl','support_inbox_blocked_impl','support_inbox_action_impl']) reader(name)
    where not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname = reader.name
      and p.prosrc like '%private.support_message_text(%' and p.prosrc not like '%extensions.pgp_sym_decrypt(%')) then
    raise exception 'Support chat readers are outdated' using errcode = '55000';
  end if;
  update private.support_sealed_settings set enabled = p_enabled, master_id = case when p_enabled then p_master_id else master_id end,
    changed_at = now(), changed_by = auth.uid() where singleton;
end;
$$;

-- Old messages in readable form, for sealing, and keys still wrapped by an earlier master key.
-- p_skip: customers whose key did not open earlier in this run, so they cannot hold up the rest.
create function private.support_sealed_upkeep_impl(p_skip uuid[]) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.support_require_admin();
  if not private.support_sealed_enabled() then return jsonb_build_object('messages','[]'::jsonb,'keys','[]'::jsonb); end if;
  return jsonb_build_object(
    'messages',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'customer',m.customer_id,'sender',m.sender,'ref',coalesce(m.client_request_id,m.id),
        'body',private.support_message_text(m.body_ciphertext,private.support_thread_key(m.key_version)),
        'context',case when m.context_ciphertext is not null then private.support_message_text(m.context_ciphertext,private.support_thread_key(m.key_version)) end))
      from (select * from public.store_support_messages where chat_key_id is null and customer_id <> all(coalesce(p_skip,'{}')) order by customer_id,created_at limit 20) m),'[]'),
    'keys',coalesce((select jsonb_agg(private.support_chat_key_json(k.id) || jsonb_build_object('customer',k.customer_id))
      from (select * from private.support_chat_keys where master_id is distinct from (select master_id from private.support_sealed_settings where singleton) and customer_id <> all(coalesce(p_skip,'{}')) limit 50) k),'[]'));
end;
$$;

create function private.support_sealed_upkeep_save_impl(p_messages jsonb, p_keys jsonb) returns integer
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare item jsonb; saved integer := 0; changed integer;
begin
  perform private.support_require_admin();
  if not private.support_sealed_enabled() then raise exception 'Sealed support chat is off' using errcode = '55000'; end if;
  for item in select * from jsonb_array_elements(coalesce(p_messages,'[]')) loop
    -- Only a message that is still unsealed, with a key of the same customer.
    update public.store_support_messages m set body_ciphertext = decode(item->>'body','base64'),
        context_ciphertext = decode(item->>'context','base64'), chat_key_id = k.id
      from private.support_chat_keys k
      where m.id = (item->>'id')::uuid and m.chat_key_id is null and k.id = (item->>'key')::uuid and k.customer_id = m.customer_id
        and get_byte(decode(item->>'body','base64'),0) = 1 and (m.context_ciphertext is null) = ((item->>'context') is null);
    get diagnostics changed = row_count; saved := saved + changed;
  end loop;
  for item in select * from jsonb_array_elements(coalesce(p_keys,'[]')) loop
    update private.support_chat_keys k set wrapped = decode(item->>'wrapped','base64'), master_id = s.master_id
      from private.support_sealed_settings s where k.id = (item->>'id')::uuid and k.master_id = item->>'from' and item->>'to' = s.master_id;
    get diagnostics changed = row_count; saved := saved + changed;
  end loop;
  return saved;
end;
$$;

create function private.support_access_log_impl(p_customer_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.support_require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('who',coalesce(u.email,''),'purpose',a.purpose,'messages',a.messages,'first_at',a.first_at,'last_at',a.last_at) order by a.last_at desc)
    from (select * from private.support_access_log where customer_id = p_customer_id order by last_at desc limit 20) a left join auth.users u on u.id = a.actor_id),'[]');
end;
$$;

-- ---------------------------------------------------------------- public entry points

create function public.support_sealed_mode() returns boolean language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_enabled() $$;
create function public.support_sealed_open(p_message_ids uuid[], p_latest_for uuid[], p_purpose text) returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_open_impl(p_message_ids,p_latest_for,p_purpose) $$;
create function public.support_sealed_key(p_customer_id uuid, p_sender text) returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_key_impl(p_customer_id,p_sender) $$;
create function public.support_sealed_key_add(p_customer_id uuid, p_sender text, p_id uuid, p_wrapped text, p_master_id text) returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_key_add_impl(p_customer_id,p_sender,p_id,p_wrapped,p_master_id) $$;
create function public.support_sealed_product(p_product_id uuid, p_variant_id uuid) returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_product_impl(p_product_id,p_variant_id) $$;
create function public.support_sealed_send(p_customer_id uuid, p_sender text, p_viewer_id uuid, p_request_id uuid, p_reply_to_id uuid, p_key_id uuid, p_body text, p_context text) returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_send_impl(p_customer_id,p_sender,p_viewer_id,p_request_id,p_reply_to_id,p_key_id,p_body,p_context) $$;
create function public.support_sealed_note(p_customer_id uuid, p_write boolean, p_note text, p_key_id uuid) returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_note_impl(p_customer_id,p_write,p_note,p_key_id) $$;
create function public.support_sealed_search_ids() returns table(id uuid, customer_id uuid) language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select * from private.support_sealed_search_ids_impl() $$;
create function public.support_sealed_status() returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_status_impl() $$;
create function public.support_sealed_enable(p_enabled boolean, p_master_id text) returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_enable_impl(p_enabled,p_master_id) $$;
create function public.support_sealed_upkeep(p_skip uuid[]) returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_upkeep_impl(p_skip) $$;
create function public.support_sealed_upkeep_save(p_messages jsonb, p_keys jsonb) returns integer language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_upkeep_save_impl(p_messages,p_keys) $$;
create function public.support_access_log(p_customer_id uuid) returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_access_log_impl(p_customer_id) $$;

-- Signed-in callers reach the public functions and the checked private ones behind them; the
-- helpers without their own access check stay internal.
do $grants$
declare fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)
    and (p.proname like 'support\_sealed\_%' or p.proname in ('support_inbox_v3','support_inbox_v2_sealed_impl','support_inbox_blocked_sealed_impl','support_access_log',
      'support_access_log_impl','support_message_text','support_chat_key_json','support_require_admin','refuse_readable_support_text')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role',fn);
    if fn::text !~ '^private\.support_(message_text|chat_key_json|require_admin|sealed_party)\(' then
      execute format('grant execute on function %s to authenticated',fn);
    end if;
  end loop;
end;
$grants$;
