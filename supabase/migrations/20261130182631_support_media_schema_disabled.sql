-- PRODUCTION RECORD ONLY (repository sync added 2026-12-25, finding CSC-02).
-- Production already ran this migration: supabase_migrations.schema_migrations version 20261130182631, name support_media_schema_disabled.
-- DO NOT re-apply it to production by hand. It is NOT idempotent: it creates the (disabled) support media tables and functions.
-- `supabase db push` skips it because the version is already recorded in production.
-- Everything after the marker line below is copied byte-for-byte from production's
-- schema_migrations.statements for this version (md5 98c1b66cd7dee2301e4ccd5d254e2fb8); do not edit it.
-- e2e/helpers/prepare-commerce-stack.mjs leaves it out of the CI stack, because
-- e2e/dashboard-commerce-acceptance.mjs installs the docs/ candidates itself to test the pre/post rollout states.
-- ===== production statement below =====
-- Migration candidate; deliberately disabled until a trusted scanning worker exists.
-- Requires the versioned key rotation and Support V2 thread helpers first.
-- The existing thread writer supplies authorization, lifecycle, version and rate limits.
do $$ begin
  if to_regprocedure('private.store_support_key(integer)') is null
     or to_regprocedure('private.store_support_active_key_version()') is null
     or to_regprocedure('private.write_support_thread_message(uuid,text,text,uuid,uuid,uuid,uuid,uuid)') is null then
    raise exception 'Versioned support thread prerequisites missing';
  end if;
end $$;
create table private.store_support_media (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  sender text not null check(sender in ('customer','support')),
  mime text not null check(mime in ('image/jpeg','image/png','image/webp','application/pdf','audio/webm','audio/ogg','audio/mp4')),
  encrypted_bytes bytea not null,
  key_version integer not null check(key_version >= 1),
  size_bytes integer not null check(size_bytes between 1 and 5242880),
  state text not null default 'pending' check(state in ('pending','approved','rejected')),
  message_id uuid unique references public.store_support_messages(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.store_support_media enable row level security;
revoke all on private.store_support_media from public, anon, authenticated, service_role;
create index store_support_media_actor_time on private.store_support_media(actor_id,created_at desc);
create index store_support_media_customer_time on private.store_support_media(customer_id,created_at desc);
create table private.store_support_media_config (
  singleton boolean primary key default true check(singleton),
  scanner_ready boolean not null default false,
  scanner_heartbeat_at timestamptz
);
alter table private.store_support_media_config enable row level security;
revoke all on private.store_support_media_config from public, anon, authenticated, service_role;
insert into private.store_support_media_config(singleton) values(true);

create function private.support_media_allowed(p_customer_id uuid,p_sender text) returns boolean
language sql stable security invoker set search_path = pg_catalog, pg_temp as $$
select auth.uid() is not null and p_customer_id is not null and (
 (p_sender = 'customer' and auth.uid() = p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true')
 or (p_sender = 'support' and private.is_dashboard_staff())
); $$;
revoke all on function private.support_media_allowed(uuid,text) from public,anon,authenticated;

create function private.support_media_available() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true' and exists(select 1 from private.store_support_media_config where singleton and scanner_ready and scanner_heartbeat_at >= now() - interval '5 minutes');
$$;
revoke all on function private.support_media_available() from public,anon,authenticated;
grant execute on function private.support_media_available() to authenticated;
create function public.support_media_available() returns boolean language sql stable security invoker set search_path=pg_catalog,pg_temp as $$ select private.support_media_available(); $$;
revoke all on function public.support_media_available() from public,anon;
grant execute on function public.support_media_available() to authenticated;

create function private.queue_support_media(p_customer_id uuid,p_sender text,p_mime text,p_base64 text) returns uuid
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare raw bytea; signature text; item_id uuid; active_version integer;
begin
 if not coalesce(private.support_media_allowed(p_customer_id,p_sender),false) then raise exception 'support access denied' using errcode='42501'; end if;
 if not private.support_media_available() then raise exception 'media scanning unavailable' using errcode='55000'; end if;
 if p_sender='support' and not exists(select 1 from public.store_support_messages m where m.customer_id=p_customer_id and m.sender='customer') then raise exception 'conversation unavailable'; end if;
 if p_base64 is null or length(p_base64)>6990508 or p_mime is null then raise exception 'invalid attachment'; end if;
 raw:=decode(p_base64,'base64');
 if octet_length(raw) not between 12 and 5242880 then raise exception 'invalid attachment size'; end if;
 signature:=encode(substring(raw from 1 for 12),'hex');
 if not (case p_mime
 when 'image/jpeg' then signature like 'ffd8ff%'
 when 'image/png' then signature like '89504e470d0a1a0a%'
 when 'image/webp' then signature like '52494646________57454250'
 when 'application/pdf' then signature like '255044462d%'
 when 'audio/webm' then signature like '1a45dfa3%'
 when 'audio/ogg' then signature like '4f676753%'
 when 'audio/mp4' then substring(signature from 9 for 8)='66747970'
 else false end) then raise exception 'invalid attachment signature'; end if;
 -- Serialize quotas per actual actor and conversation. Only a trusted scanner can approve.
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,88271));
 perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text,88272));
 if (select count(*) from private.store_support_media m where m.actor_id=auth.uid() and m.created_at>=now()-interval '24 hours')>=10
 or (select count(*) from private.store_support_media m where m.customer_id=p_customer_id and m.created_at>=now()-interval '24 hours')>=20
 or (select count(*) from private.store_support_media m where m.actor_id=auth.uid() and m.state='pending' and m.created_at>=now()-interval '24 hours')>=3
 then raise exception 'attachment limit reached'; end if;
 active_version:=private.store_support_active_key_version();
 insert into private.store_support_media(customer_id,actor_id,sender,mime,encrypted_bytes,size_bytes,key_version)
 values(p_customer_id,auth.uid(),p_sender,p_mime,extensions.pgp_sym_encrypt_bytea(raw,private.store_support_key(active_version),'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),octet_length(raw),active_version)
 returning id into item_id;
 return item_id;
end; $$;
revoke all on function private.queue_support_media(uuid,text,text,text) from public,anon,authenticated;
grant execute on function private.queue_support_media(uuid,text,text,text) to authenticated;
create function public.queue_support_media(p_customer_id uuid,p_sender text,p_mime text,p_base64 text) returns uuid
language sql security invoker set search_path=pg_catalog,pg_temp as $$ select private.queue_support_media(p_customer_id,p_sender,p_mime,p_base64); $$;
revoke all on function public.queue_support_media(uuid,text,text,text) from public,anon;
grant execute on function public.queue_support_media(uuid,text,text,text) to authenticated;

-- No authenticated reader can access pending media. Scanner fetch and approval
-- MUST be implemented and audited separately before scanner_ready is enabled.
-- Approved messages use a generic label; never use untrusted client filenames/URLs.
create function private.read_support_media(p_customer_id uuid,p_sender text,p_message_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare result jsonb;
begin
 if not coalesce(private.support_media_allowed(p_customer_id,p_sender),false) then raise exception 'support access denied' using errcode='42501'; end if;
 select jsonb_build_object('mime',m.mime,'base64',encode(extensions.pgp_sym_decrypt_bytea(m.encrypted_bytes,private.store_support_key(m.key_version)),'base64')) into result
 from private.store_support_media m join public.store_support_messages s on s.id=m.message_id and s.customer_id=m.customer_id
 where m.customer_id=p_customer_id and m.message_id=p_message_id and m.state='approved';
 return result;
end; $$;
revoke all on function private.read_support_media(uuid,text,uuid) from public,anon,authenticated;
grant execute on function private.read_support_media(uuid,text,uuid) to authenticated;
create function public.read_support_media(p_customer_id uuid,p_sender text,p_message_id uuid) returns jsonb
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$ select private.read_support_media(p_customer_id,p_sender,p_message_id); $$;
revoke all on function public.read_support_media(uuid,text,uuid) from public,anon;
grant execute on function public.read_support_media(uuid,text,uuid) to authenticated;

-- Service-role-only scanner integration; never grant these entrypoints to browser roles.
-- The scanner must perform real malware scanning and content validation before approving.
create function private.scan_support_media_item(p_id uuid) returns jsonb
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select jsonb_build_object('mime',m.mime,'base64',encode(extensions.pgp_sym_decrypt_bytea(m.encrypted_bytes,private.store_support_key(m.key_version)),'base64'))
 from private.store_support_media m where m.id=p_id and m.state='pending' and m.created_at>=now()-interval '24 hours';
$$;
revoke all on function private.scan_support_media_item(uuid) from public,anon,authenticated,service_role;
grant execute on function private.scan_support_media_item(uuid) to service_role;
create function public.scan_support_media_item(p_id uuid) returns jsonb language sql stable security invoker set search_path=pg_catalog,pg_temp as $$ select private.scan_support_media_item(p_id); $$;
revoke all on function public.scan_support_media_item(uuid) from public,anon,authenticated,service_role;
grant execute on function public.scan_support_media_item(uuid) to service_role;
create function private.finish_support_media_scan(p_id uuid,p_clean boolean) returns void
language sql security definer set search_path=pg_catalog,pg_temp as $$
 update private.store_support_media set state=case when p_clean is true then 'approved' else 'rejected' end,
 encrypted_bytes=case when p_clean is true then encrypted_bytes else ''::bytea end
 where id=p_id and state='pending' and created_at>=now()-interval '24 hours';
$$;
revoke all on function private.finish_support_media_scan(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function private.finish_support_media_scan(uuid,boolean) to service_role;
create function public.finish_support_media_scan(p_id uuid,p_clean boolean) returns void language sql security invoker set search_path=pg_catalog,pg_temp as $$ select private.finish_support_media_scan(p_id,p_clean); $$;
revoke all on function public.finish_support_media_scan(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finish_support_media_scan(uuid,boolean) to service_role;

create function private.support_media_queue_status(p_customer_id uuid,p_sender text,p_id uuid) returns text
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select case when m.message_id is not null then 'sent' else m.state end
 from private.store_support_media m
 where private.support_media_allowed(p_customer_id,p_sender) and m.customer_id=p_customer_id
 and m.actor_id=auth.uid() and m.sender=p_sender and m.id=p_id;
$$;
revoke all on function private.support_media_queue_status(uuid,text,uuid) from public,anon,authenticated;
grant execute on function private.support_media_queue_status(uuid,text,uuid) to authenticated;
create function public.support_media_queue_status(p_customer_id uuid,p_sender text,p_id uuid) returns text language sql stable security invoker set search_path=pg_catalog,pg_temp as $$ select private.support_media_queue_status(p_customer_id,p_sender,p_id); $$;
revoke all on function public.support_media_queue_status(uuid,text,uuid) from public,anon;
grant execute on function public.support_media_queue_status(uuid,text,uuid) to authenticated;

-- Only the original authenticated uploader can publish approved media.
-- Share the advisory lock namespace and rate limits with existing message RPCs.
create function private.publish_support_media(p_customer_id uuid,p_sender text,p_id uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare item private.store_support_media%rowtype; message_uuid uuid; label text;
begin
 if not coalesce(private.support_media_allowed(p_customer_id,p_sender),false) then raise exception 'support access denied' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text || ':' || p_sender,61029));
 select * into item from private.store_support_media m where m.id=p_id and m.customer_id=p_customer_id and m.actor_id=auth.uid() and m.sender=p_sender for update;
 if item.id is null or item.state<>'approved' then raise exception 'attachment unavailable'; end if;
 if item.message_id is not null then return item.message_id; end if;
 if not private.support_media_available() then raise exception 'media unavailable' using errcode='55000'; end if;
 if item.created_at<now()-interval '24 hours' then raise exception 'attachment expired'; end if;
 label:=case when item.mime like 'image/%' then 'Image / صورة' when item.mime like 'audio/%' then 'Voice note / رسالة صوتية' else 'Document / مستند' end;
 -- No client-supplied request ID: the locked queue row is the idempotency boundary.
 message_uuid:=(private.write_support_thread_message(p_customer_id,p_sender,label,null,null,auth.uid(),null,null)->>'id')::uuid;
 update private.store_support_media set message_id=message_uuid where id=item.id;
 return message_uuid;
end; $$;
revoke all on function private.publish_support_media(uuid,text,uuid) from public,anon,authenticated;
grant execute on function private.publish_support_media(uuid,text,uuid) to authenticated;
create function public.publish_support_media(p_customer_id uuid,p_sender text,p_id uuid) returns uuid language sql security invoker set search_path=pg_catalog,pg_temp as $$ select private.publish_support_media(p_customer_id,p_sender,p_id); $$;
revoke all on function public.publish_support_media(uuid,text,uuid) from public,anon;
grant execute on function public.publish_support_media(uuid,text,uuid) to authenticated;

create function private.list_support_media_metadata(p_customer_id uuid,p_sender text,p_message_ids uuid[]) returns table(message_id uuid,mime text,size_bytes integer)
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select m.message_id,m.mime,m.size_bytes from private.store_support_media m
 where private.support_media_allowed(p_customer_id,p_sender) and m.customer_id=p_customer_id and m.state='approved'
 and cardinality(p_message_ids)<=50 and m.message_id=any(p_message_ids);
$$;
revoke all on function private.list_support_media_metadata(uuid,text,uuid[]) from public,anon,authenticated;
grant execute on function private.list_support_media_metadata(uuid,text,uuid[]) to authenticated;
create function public.list_support_media_metadata(p_customer_id uuid,p_sender text,p_message_ids uuid[]) returns table(message_id uuid,mime text,size_bytes integer)
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$ select * from private.list_support_media_metadata(p_customer_id,p_sender,p_message_ids); $$;
revoke all on function public.list_support_media_metadata(uuid,text,uuid[]) from public,anon;
grant execute on function public.list_support_media_metadata(uuid,text,uuid[]) to authenticated;

-- The scanner pulls a bounded batch of opaque identifiers, never customer PII.
create function private.list_pending_support_media() returns table(id uuid)
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select m.id from private.store_support_media m where m.state='pending' and m.created_at>=now()-interval '24 hours'
 order by m.created_at,m.id limit 10;
$$;
revoke all on function private.list_pending_support_media() from public,anon,authenticated,service_role;
grant execute on function private.list_pending_support_media() to service_role;
create function public.list_pending_support_media() returns table(id uuid) language sql stable security invoker set search_path=pg_catalog,pg_temp as $$ select * from private.list_pending_support_media(); $$;
revoke all on function public.list_pending_support_media() from public,anon,authenticated,service_role;
grant execute on function public.list_pending_support_media() to service_role;

-- Health is not an activation switch: the administrator must enable scanner_ready
-- after acceptance tests. A stopped or unhealthy worker closes upload capability.
create function private.support_media_scanner_heartbeat() returns void
language sql security definer set search_path=pg_catalog,pg_temp as $$
 update private.store_support_media_config set scanner_heartbeat_at=now() where singleton;
$$;
revoke all on function private.support_media_scanner_heartbeat() from public,anon,authenticated,service_role;
grant execute on function private.support_media_scanner_heartbeat() to service_role;
create function public.support_media_scanner_heartbeat() returns void language sql security invoker set search_path=pg_catalog,pg_temp as $$ select private.support_media_scanner_heartbeat(); $$;
revoke all on function public.support_media_scanner_heartbeat() from public,anon,authenticated,service_role;
grant execute on function public.support_media_scanner_heartbeat() to service_role;

create function private.prune_pending_support_media() returns void
language sql security definer set search_path=pg_catalog,pg_temp as $$
 delete from private.store_support_media where message_id is null and created_at<now()-interval '24 hours';
$$;
revoke all on function private.prune_pending_support_media() from public,anon,authenticated,service_role;
grant execute on function private.prune_pending_support_media() to service_role;
create function public.prune_pending_support_media() returns void language sql security invoker set search_path=pg_catalog,pg_temp as $$ select private.prune_pending_support_media(); $$;
revoke all on function public.prune_pending_support_media() from public,anon,authenticated,service_role;
grant execute on function public.prune_pending_support_media() to service_role;

-- If the conversation lifecycle migration was installed before media, attach the
-- same database guard to new queues. Publication is independently guarded by
-- the trigger on public.store_support_messages.
do $$
begin
  if to_regprocedure('private.guard_support_conversation_write()') is not null
    and not exists (select 1 from pg_trigger where tgrelid = 'private.store_support_media'::regclass and tgname = 'guard_support_conversation_media') then
    execute 'create trigger guard_support_conversation_media before insert on private.store_support_media for each row execute function private.guard_support_conversation_write()';
  end if;
end;
$$;

-- Return only an opaque, unexpired pending/approved ID owned by the actual actor.
-- Never expose queued bytes or other uploaders' queue entries.
create or replace function private.resume_support_media(p_customer_id uuid,p_sender text) returns uuid
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $body$
begin
 if not coalesce(private.support_media_allowed(p_customer_id,p_sender),false) then
   raise exception 'support access denied' using errcode='42501';
 end if;
 return (select m.id from private.store_support_media m
   where m.customer_id=p_customer_id and m.actor_id=auth.uid() and m.sender=p_sender
     and m.message_id is null and m.state in ('pending','approved') and m.created_at>=now()-interval '24 hours'
   order by m.created_at,m.id limit 1);
end;
$body$;
revoke all on function private.resume_support_media(uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.resume_support_media(uuid,text) to authenticated;
create or replace function public.resume_support_media(p_customer_id uuid,p_sender text) returns uuid
language sql stable security invoker set search_path=pg_catalog,pg_temp as $body$
 select private.resume_support_media(p_customer_id,p_sender);
$body$;
revoke all on function public.resume_support_media(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.resume_support_media(uuid,text) to authenticated;
