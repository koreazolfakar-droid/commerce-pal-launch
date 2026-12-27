-- Sealed chat operations are accepted only from the site's Worker, once per proof.
-- Until now a signed-in account could call them directly: a customer could add an unusable chat
-- key, and an admin's session could name an unknown master key or overwrite an older message.
-- The Worker now proves every call with HMAC-SHA256 over the action, the account, the time, a
-- one-time number and the exact content. Its proof key is derived one way from the service key
-- that only the Worker has, so it is independent of the master key and works when that is lost.
-- Design: docs/superpowers/specs/2026-12-26-support-chat-separate-key-design.md
set local lock_timeout = '5s';

do $check$
begin
  if to_regprocedure('private.support_sealed_send_impl(uuid,text,uuid,uuid,uuid,uuid,text,text)') is null
    or to_regprocedure('public.consume_edge_rate_limit(text,integer,integer)') is null
    or to_regprocedure('private.support_order_additions_impl(uuid,text,uuid,uuid,uuid,integer,numeric,numeric)') is null then
    raise exception 'Apply 20261226150000_support_chat_sealed.sql first';
  end if;
  if private.support_sealed_enabled() then
    raise exception 'Turn sealing off first: the site version in use needs the functions that this removes';
  end if;
end;
$check$;

-- ---------------------------------------------------------------- the only door

-- One-time numbers of accepted calls, kept longer than a proof is valid.
create table private.support_gateway_used (
  nonce uuid primary key,
  used_at timestamptz not null default now()
);
create index support_gateway_used_at_idx on private.support_gateway_used (used_at);
alter table private.support_gateway_used enable row level security;
revoke all on private.support_gateway_used from public, anon, authenticated, service_role;

-- Per account and minute. The count of a call that then fails is undone with it, so the Worker
-- also limits every address before it calls the database.
create function private.support_gateway_limit(p_kind text, p_limit integer) returns void
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if not (select l.allowed from public.consume_edge_rate_limit('support-chat:' || p_kind || ':' || auth.uid()::text,60,p_limit) l) then
    raise exception 'Too many support chat requests' using errcode = 'PT429';
  end if;
end;
$$;

-- Adds the first key, or a new one when the latest is older than 90 days or is the one that the
-- Worker cannot open (p_replaces). Earlier keys stay, so nothing that opens today is lost.
-- Returns the key to use, whoever added it.
drop function public.support_sealed_key_add(uuid,text,uuid,text,text);
drop function private.support_sealed_key_add_impl(uuid,text,uuid,text,text);
create function private.support_sealed_key_add_impl(p_customer_id uuid, p_sender text, p_id uuid, p_wrapped text, p_master_id text, p_replaces uuid) returns jsonb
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
  if latest.id is null or latest.created_at < now() - interval '90 days' or latest.id = p_replaces then
    insert into private.support_chat_keys(id,customer_id,version,wrapped,master_id)
    values (p_id,p_customer_id,coalesce(latest.version,0)+1,decode(p_wrapped,'base64'),p_master_id);
    return private.support_chat_key_json(p_id);
  end if;
  return private.support_chat_key_json(latest.id);
end;
$$;

-- p_masters: the master keys that the Worker has. A chat whose key it cannot open must not hold up
-- the messages of that chat.
drop function public.support_sealed_upkeep(uuid[]);
drop function private.support_sealed_upkeep_impl(uuid[]);
create function private.support_sealed_upkeep_impl(p_skip uuid[], p_masters text[]) returns jsonb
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
      from (select * from private.support_chat_keys where master_id is distinct from (select master_id from private.support_sealed_settings where singleton) and master_id = any(p_masters)
        and customer_id <> all(coalesce(p_skip,'{}')) limit 50) k),'[]'));
end;
$$;

-- `masters` tells the Worker whether it still has every master key that chat keys need.
create or replace function private.support_sealed_status_impl() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare settings private.support_sealed_settings%rowtype;
begin
  perform private.support_require_admin();
  select * into settings from private.support_sealed_settings where singleton;
  return jsonb_build_object('enabled',settings.enabled,'master_id',settings.master_id,'changed_at',settings.changed_at,
    'messages',(select count(*) from public.store_support_messages),
    'waiting',(select count(*) from public.store_support_messages where chat_key_id is null),
    'old_keys',(select count(*) from private.support_chat_keys where master_id is distinct from settings.master_id),
    'masters',coalesce((select jsonb_object_agg(k.master_id,k.n) from (select master_id,count(*) as n from private.support_chat_keys group by master_id) k),'{}'));
end;
$$;

-- The text of an order status message, written here because the status comes from the order.
create function private.support_order_status_text(p_customer_id uuid, p_order_number text, p_ar boolean) returns text
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare order_state text; translated text;
begin
  if auth.uid() is null or p_customer_id is null or not private.is_dashboard_staff() then
    raise exception 'support staff required' using errcode = '42501';
  end if;
  if p_order_number is null or p_order_number !~ '^[0-9]{5}-[0-9]{5}$' then
    raise exception 'Order unavailable' using errcode = '22023';
  end if;
  select o.status into order_state from public.store_orders o
    where o.customer_user_id = p_customer_id and o.public_order_number = p_order_number;
  if order_state is null then raise exception 'Order unavailable' using errcode = '22023'; end if;
  translated := case order_state
    when 'new' then case when p_ar then 'جديد' else 'New' end
    when 'pending' then case when p_ar then 'قيد الانتظار' else 'Pending' end
    when 'confirmed' then case when p_ar then 'مؤكد' else 'Confirmed' end
    when 'processing' then case when p_ar then 'قيد التجهيز' else 'Processing' end
    when 'ready' then case when p_ar then 'جاهز' else 'Ready' end
    when 'shipped' then case when p_ar then 'تم الشحن' else 'Shipped' end
    when 'delivered' then case when p_ar then 'تم التسليم' else 'Delivered' end
    when 'cancelled' then case when p_ar then 'ملغى' else 'Cancelled' end
    else order_state end;
  return (case when p_ar then 'حالة الطلب ' else 'Order status ' end) || p_order_number || ': ' || translated;
end;
$$;

create or replace function private.send_store_support_order_status_impl(p_customer_id uuid, p_order_number text, p_ar boolean) returns void
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.send_store_support_message_impl(p_customer_id,'support',private.support_order_status_text(p_customer_id,p_order_number,p_ar));
end;
$$;

-- Once sealing is on, these two are also refused outside the Worker.
create or replace function public.send_store_support_order_status(p_customer_id uuid, p_order_number text, p_ar boolean default false)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_order_status_impl(p_customer_id,p_order_number,p_ar) where private.refuse_readable_support_text(); $$;
create or replace function public.support_order_additions(p_customer_id uuid, p_action text default 'list', p_id uuid default null, p_order_id uuid default null,
  p_variant_id uuid default null, p_quantity integer default null, p_expected_price numeric default null, p_expected_total numeric default null)
returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_order_additions_impl(p_customer_id,p_action,p_id,p_order_id,p_variant_id,p_quantity,p_expected_price,p_expected_total)
  where p_action in ('list','orders') or private.refuse_readable_support_text(); $$;

-- The order change and its message stay one transaction, as before. While sealing is on, the
-- message that the database wrote about it is handed to the Worker, which seals it at once.
create function private.support_gateway_addition(p_customer_id uuid, p_action text, p_id uuid, p_order_id uuid,
  p_variant_id uuid, p_quantity integer, p_price numeric, p_total numeric) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare result jsonb; notice jsonb;
begin
  if p_action is null or p_action not in ('request','approve','reject') then raise exception 'Invalid addition action' using errcode = '22023'; end if;
  result := private.support_order_additions_impl(p_customer_id,p_action,p_id,p_order_id,p_variant_id,p_quantity,p_price,p_total);
  if private.support_sealed_enabled() then
    select jsonb_build_object('id',m.id,'customer',m.customer_id,'sender',m.sender,'ref',coalesce(m.client_request_id,m.id),
        'body',private.support_message_text(m.body_ciphertext,private.support_thread_key(m.key_version)),
        'context',case when m.context_ciphertext is not null then private.support_message_text(m.context_ciphertext,private.support_thread_key(m.key_version)) end)
      into notice
    from private.support_order_additions a
    join public.store_support_messages m on m.id = case when p_action = 'request' then a.request_message_id else a.decision_message_id end
    where a.id = p_id and a.customer_id = p_customer_id and m.chat_key_id is null;
  end if;
  return jsonb_build_object('result',result,'notice',notice);
end;
$$;

-- Only a message that is still unsealed, on the caller's own side, with a key of the same chat.
create function private.support_gateway_notice_save(p_customer_id uuid, p_sender text, p_message jsonb) returns boolean
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  perform private.support_sealed_party(p_customer_id,p_sender);
  if not private.support_sealed_enabled() then return false; end if;
  update public.store_support_messages m set body_ciphertext = decode(p_message->>'body','base64'),
      context_ciphertext = decode(p_message->>'context','base64'), chat_key_id = k.id
    from private.support_chat_keys k
    where m.id = (p_message->>'id')::uuid and m.customer_id = p_customer_id and m.sender = p_sender and m.chat_key_id is null
      and k.id = (p_message->>'key')::uuid and k.customer_id = m.customer_id
      and get_byte(decode(p_message->>'body','base64'),0) = 1 and (m.context_ciphertext is null) = ((p_message->>'context') is null);
  return found;
end;
$$;

-- Every operation keeps its own access check: a proof says that the Worker asks, not that the
-- account may.
create function private.support_gateway_run(p_action text, p jsonb) returns jsonb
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
  else
    raise exception 'Unknown support chat action' using errcode = '22023';
  end case;
end;
$$;

-- 28000 tells the Worker that its proof was not accepted; nothing has happened then.
create function private.support_gateway_impl(p_action text, p_payload text, p_at bigint, p_nonce uuid, p_mac text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare proof_key text; expected bytea;
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false') = 'true' then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
  select decrypted_secret into proof_key from vault.decrypted_secrets where name = 'space_call_support_gateway';
  if proof_key is null or p_action is null or p_payload is null or p_at is null or p_nonce is null or p_mac is null or p_mac !~ '^[0-9a-f]{64}$'
    or abs(extract(epoch from clock_timestamp()) - p_at) > 120 then
    raise exception 'Support chat proof refused' using errcode = '28000';
  end if;
  expected := extensions.hmac(convert_to(concat_ws(E'\n','space-call-chat|gateway|v1',p_action,auth.uid()::text,p_at::text,p_nonce::text,p_payload),'UTF8'),
    decode(proof_key,'hex'),'sha256');
  -- Digests are compared, so the time taken says nothing about the expected value.
  if extensions.digest(expected,'sha256') is distinct from extensions.digest(decode(p_mac,'hex'),'sha256') then
    raise exception 'Support chat proof refused' using errcode = '28000';
  end if;
  insert into private.support_gateway_used(nonce) values (p_nonce) on conflict do nothing;
  if not found then raise exception 'Support chat proof refused' using errcode = '28000'; end if;
  delete from private.support_gateway_used u where u.nonce in (
    select o.nonce from private.support_gateway_used o where o.used_at < now() - interval '10 minutes' order by o.used_at limit 100 for update skip locked);
  return private.support_gateway_run(p_action,p_payload::jsonb);
end;
$$;

create function public.support_gateway(p_action text, p_payload text, p_at bigint, p_nonce uuid, p_mac text) returns jsonb
language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_gateway_impl(p_action,p_payload,p_at,p_nonce,p_mac) $$;

-- The Worker registers its derived key itself, with the service key. There is one key: a new
-- service key ends every proof made with the old one.
create function public.support_gateway_register(p_key text) returns void
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare saved record;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then raise exception 'Invalid support chat proof key' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('space_call_support_gateway',61031));
  select id,decrypted_secret into saved from vault.decrypted_secrets where name = 'space_call_support_gateway';
  if saved.id is null then
    perform vault.create_secret(p_key,'space_call_support_gateway','Proves that support chat calls come from the site''s Worker',null);
  elsif saved.decrypted_secret is distinct from p_key then
    perform vault.update_secret(saved.id,p_key);
  end if;
end;
$$;

-- ---------------------------------------------------------------- closing the other doors

drop function public.support_sealed_mode();
drop function public.support_sealed_open(uuid[],uuid[],text);
drop function public.support_sealed_key(uuid,text);
drop function public.support_sealed_product(uuid,uuid);
drop function public.support_sealed_send(uuid,text,uuid,uuid,uuid,uuid,text,text);
drop function public.support_sealed_note(uuid,boolean,text,uuid);
drop function public.support_sealed_status();
drop function public.support_sealed_enable(boolean,text);
drop function public.support_sealed_upkeep_save(jsonb,jsonb);

do $grants$
declare fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)
    and (p.proname like 'support\_gateway%' or p.proname = 'support_order_status_text'
      or p.proname in ('support_sealed_open_impl','support_sealed_key_impl','support_sealed_key_add_impl','support_sealed_product_impl','support_sealed_send_impl',
        'support_sealed_note_impl','support_sealed_status_impl','support_sealed_enable_impl','support_sealed_upkeep_impl','support_sealed_upkeep_save_impl')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role',fn);
  end loop;
end;
$grants$;
grant execute on function public.support_gateway(text,text,bigint,uuid,text) to authenticated;
grant execute on function private.support_gateway_impl(text,text,bigint,uuid,text) to authenticated;
grant execute on function public.support_gateway_register(text) to service_role;

notify pgrst, 'reload schema';
