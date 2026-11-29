-- Migration candidate; deliberately disabled until a trusted scanning worker exists.
-- The existing send RPC supplies the conversation authorization and message rate limits.
create table private.store_support_media (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  sender text not null check(sender in ('customer','support')),
  mime text not null check(mime in ('image/jpeg','image/png','image/webp','application/pdf','audio/webm','audio/ogg','audio/mp4')),
  encrypted_bytes bytea not null,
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
  scanner_ready boolean not null default false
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
select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true' and exists(select 1 from private.store_support_media_config where singleton and scanner_ready);
$$;
revoke all on function private.support_media_available() from public,anon,authenticated;
grant execute on function private.support_media_available() to authenticated;
create function public.support_media_available() returns boolean language sql stable security invoker set search_path=pg_catalog,pg_temp as $$ select private.support_media_available(); $$;
revoke all on function public.support_media_available() from public,anon;
grant execute on function public.support_media_available() to authenticated;

create function private.queue_support_media(p_customer_id uuid,p_sender text,p_mime text,p_base64 text) returns uuid
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare raw bytea; signature text; item_id uuid;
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
 or (select count(*) from private.store_support_media m where m.actor_id=auth.uid() and m.state='pending')>=3
 then raise exception 'attachment limit reached'; end if;
 insert into private.store_support_media(customer_id,actor_id,sender,mime,encrypted_bytes,size_bytes)
 values(p_customer_id,auth.uid(),p_sender,p_mime,extensions.pgp_sym_encrypt_bytea(raw,private.store_support_key(),'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),octet_length(raw))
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
 select jsonb_build_object('mime',m.mime,'base64',encode(extensions.pgp_sym_decrypt_bytea(m.encrypted_bytes,private.store_support_key()),'base64')) into result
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
