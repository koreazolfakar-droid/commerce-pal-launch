-- Rolls back 20261226150000_support_chat_sealed.sql, only while nothing has been sealed.
-- Once messages are sealed, this database cannot open them: to step back then, turn sealing
-- off in the dashboard and keep the migration and the site's gateway.
begin;
do $check$
begin
  if exists (select 1 from public.store_support_messages where chat_key_id is not null)
    or exists (select 1 from private.support_inbox_preferences where note_key_id is not null) then
    raise exception 'Sealed messages exist: turn sealing off instead of rolling back';
  end if;
end;
$check$;

create or replace function public.send_store_support_message(p_customer_id uuid, p_sender text, p_body text)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_message_impl(p_customer_id,p_sender,p_body); $$;
create or replace function public.send_store_support_product(p_customer_id uuid, p_sender text, p_body text, p_product_id uuid, p_variant_id uuid default null)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_product_impl(p_customer_id,p_sender,p_body,p_product_id,p_variant_id); $$;
create or replace function public.send_store_support_thread_message(
  p_customer_id uuid, p_sender text, p_body text, p_viewer_id uuid, p_request_id uuid,
  p_reply_to_id uuid default null, p_product_id uuid default null, p_variant_id uuid default null
) returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_thread_message_impl(p_customer_id,p_sender,p_body,p_viewer_id,p_request_id,p_reply_to_id,p_product_id,p_variant_id); $$;
create or replace function public.support_inbox_action(p_customer_id uuid, p_action text, p_value text default null)
returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_inbox_action_impl(p_customer_id,p_action,p_value); $$;

do $undo$
declare fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'support\_sealed\_%' or p.proname in ('support_inbox_v3','support_access_log')) loop
    execute format('drop function %s',fn);
  end loop;
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'private'::regnamespace
    and (p.proname like 'support\_sealed\_%' or p.proname in ('support_inbox_v2_sealed_impl','support_inbox_blocked_sealed_impl',
      'support_access_log_impl','support_chat_key_json','support_require_admin','refuse_readable_support_text')) loop
    execute format('drop function %s',fn);
  end loop;
  -- Put the original calls back into the functions that the migration changed.
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'private'::regnamespace and p.prokind = 'f'
    and p.proname <> 'support_message_text'
    and (p.prosrc like '%private.support_message_text(%' or p.prosrc like '%private.support_chat_keys%' or p.prosrc like '%and chat_key_id is null%') loop
    execute replace(replace(replace(pg_get_functiondef(fn),'private.support_message_text(','extensions.pgp_sym_decrypt('),
      E'\n  delete from private.support_chat_keys where customer_id = p_customer_id;',''),' and chat_key_id is null','');
  end loop;
end;
$undo$;
drop function private.support_message_text(bytea,text);

alter table public.store_support_messages drop column chat_key_id;
alter table private.support_inbox_preferences drop column note_key_id;
drop table private.support_access_log, private.support_chat_keys, private.support_sealed_settings;
notify pgrst, 'reload schema';
commit;
