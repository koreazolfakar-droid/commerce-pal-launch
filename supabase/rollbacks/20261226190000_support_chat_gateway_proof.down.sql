-- Rolls back 20261226190000_support_chat_gateway_proof.sql to the functions of 20261226150000.
-- Only while sealing is off, and together with the site version before it: the newer site sends
-- every message through the function that this removes.
begin;
do $check$
begin
  if private.support_sealed_enabled() then raise exception 'Turn sealing off before rolling back'; end if;
end;
$check$;

drop function public.support_gateway(text,text,bigint,uuid,text), public.support_gateway_register(text),
  private.support_gateway_impl(text,text,bigint,uuid,text), private.support_gateway_run(text,jsonb),
  private.support_gateway_notice_save(uuid,text,jsonb), private.support_gateway_limit(text,integer),
  private.support_gateway_addition(uuid,text,uuid,uuid,uuid,integer,numeric,numeric),
  private.support_sealed_key_add_impl(uuid,text,uuid,text,text,uuid), private.support_sealed_upkeep_impl(uuid[],text[]);
drop table private.support_gateway_used;
delete from vault.secrets where name = 'space_call_support_gateway';

create or replace function public.send_store_support_order_status(p_customer_id uuid, p_order_number text, p_ar boolean default false)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_order_status_impl(p_customer_id, p_order_number, p_ar); $$;
create or replace function public.support_order_additions(p_customer_id uuid, p_action text default 'list', p_id uuid default null, p_order_id uuid default null,
  p_variant_id uuid default null, p_quantity integer default null, p_expected_price numeric default null, p_expected_total numeric default null)
returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_order_additions_impl(p_customer_id,p_action,p_id,p_order_id,p_variant_id,p_quantity,p_expected_price,p_expected_total); $$;
create or replace function private.send_store_support_order_status_impl(p_customer_id uuid, p_order_number text, p_ar boolean)
returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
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
  perform private.send_store_support_message_impl(p_customer_id, 'support',
    (case when p_ar then 'حالة الطلب ' else 'Order status ' end) || p_order_number || ': ' || translated);
end;
$$;
drop function private.support_order_status_text(uuid,text,boolean);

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
    'old_keys',(select count(*) from private.support_chat_keys where master_id is distinct from settings.master_id));
end;
$$;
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
create function public.support_sealed_status() returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_status_impl() $$;
create function public.support_sealed_enable(p_enabled boolean, p_master_id text) returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_enable_impl(p_enabled,p_master_id) $$;
create function public.support_sealed_upkeep(p_skip uuid[]) returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_upkeep_impl(p_skip) $$;
create function public.support_sealed_upkeep_save(p_messages jsonb, p_keys jsonb) returns integer language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_sealed_upkeep_save_impl(p_messages,p_keys) $$;

do $grants$
declare fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)
    and p.proname like 'support\_sealed\_%' and p.proname <> 'support_sealed_party' loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role',fn);
    execute format('grant execute on function %s to authenticated',fn);
  end loop;
end;
$grants$;
notify pgrst, 'reload schema';
commit;
