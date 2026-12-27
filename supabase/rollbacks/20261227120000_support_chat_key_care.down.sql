-- Rolls back 20261227120000_support_chat_key_care.sql to the functions before it. Safe while sealing
-- is on: no chat key is touched, and the site version of that change works without it. The record of
-- attempts and changes is deleted.
begin;
drop trigger support_sealed_settings_note on private.support_sealed_settings;
create or replace function private.support_chat_key_json(p_id uuid) returns jsonb
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select jsonb_build_object('id',k.id,'wrapped',translate(encode(k.wrapped,'base64'),E'\n',''),'master_id',k.master_id,
  'old',k.created_at < now() - interval '90 days') from private.support_chat_keys k where k.id = p_id $$;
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
  if latest.id is null or latest.created_at < now() - interval '90 days' or latest.id = p_replaces then
    insert into private.support_chat_keys(id,customer_id,version,wrapped,master_id)
    values (p_id,p_customer_id,coalesce(latest.version,0)+1,decode(p_wrapped,'base64'),p_master_id);
    return private.support_chat_key_json(p_id);
  end if;
  return private.support_chat_key_json(latest.id);
end;
$$;
create or replace function private.support_sealed_upkeep_impl(p_skip uuid[], p_masters text[]) returns jsonb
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

drop function public.support_security_log(timestamptz), private.support_security_log_impl(timestamptz),
  private.support_security_note_foreign(uuid[],uuid[]), private.support_security_alerts(),
  private.support_security_alarming(private.support_security_events), private.support_security_note(text,text),
  private.support_sealed_settings_note(), private.support_chat_key_life();
drop table private.support_security_events, private.support_security_seen;
alter table private.support_sealed_settings drop column previous_id;
notify pgrst, 'reload schema';
commit;
