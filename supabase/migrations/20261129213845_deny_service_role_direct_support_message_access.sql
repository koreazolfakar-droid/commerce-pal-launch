-- PRODUCTION RECORD ONLY (repository sync added 2026-12-25, finding CSC-02).
-- Production already ran this migration: supabase_migrations.schema_migrations version 20261129213845, name deny_service_role_direct_support_message_access.
-- DO NOT re-apply it to production by hand. It only revokes table privileges and checks them, but it still must not be re-run by hand.
-- `supabase db push` skips it because the version is already recorded in production.
-- Everything after the marker line below is copied byte-for-byte from production's
-- schema_migrations.statements for this version (md5 6700230393820fcaf9a3d217c47d5754); do not edit it.
-- e2e/helpers/prepare-commerce-stack.mjs leaves it out of the CI stack, because
-- e2e/dashboard-commerce-acceptance.mjs installs the docs/ candidates itself to test the pre/post rollout states.
-- ===== production statement below =====
begin;
set local lock_timeout = '5s';
revoke all privileges on table public.store_support_messages from public, anon, authenticated, service_role;
do $$
begin
  if exists(select 1 from pg_roles r where r.rolname in ('anon','authenticated','service_role') and has_table_privilege(r.rolname,'public.store_support_messages','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) then raise exception 'Direct support message access remains'; end if;
  if not (select relrowsecurity from pg_class where oid='public.store_support_messages'::regclass) then raise exception 'Support message RLS disabled'; end if;
  if exists (select 1 from public.store_support_messages m where extensions.pgp_sym_decrypt(m.body_ciphertext,private.store_support_key(m.key_version)) is null or (m.context_ciphertext is not null and extensions.pgp_sym_decrypt(m.context_ciphertext,private.store_support_key(m.key_version))::jsonb is null)) then raise exception 'Support message integrity check failed'; end if;
  if not has_function_privilege('authenticated','public.read_store_support_messages_v2(uuid,integer)','EXECUTE') or not has_function_privilege('authenticated','public.send_store_support_message(uuid,text,text)','EXECUTE') then raise exception 'Support RPC missing'; end if;
end;
$$;
commit;