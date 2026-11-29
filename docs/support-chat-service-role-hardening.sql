-- Production access restriction; existing authenticated RPCs are unchanged.
-- This is a reviewed rollout record and is deliberately not an auto migration.
begin;
set local lock_timeout = '5s';
revoke all privileges on table public.store_support_messages from public, anon, authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles r where r.rolname in ('anon','authenticated','service_role')
    and has_table_privilege(r.rolname,'public.store_support_messages','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) then
    raise exception 'Direct support message access remains';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.store_support_messages'::regclass) then
    raise exception 'Support message RLS disabled';
  end if;
  if not has_function_privilege('authenticated','public.read_store_support_messages_v2(uuid,integer)','EXECUTE')
     or not has_function_privilege('authenticated','public.send_store_support_message(uuid,text,text)','EXECUTE') then
    raise exception 'Support RPC missing';
  end if;
end;
$$;
commit;
