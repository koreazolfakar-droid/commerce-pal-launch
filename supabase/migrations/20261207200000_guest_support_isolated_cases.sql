-- Guest support is deliberately isolated from auth.users and the registered customer chat.
create extension if not exists pgcrypto with schema extensions;
create table if not exists private.guest_support_cases (
  id uuid primary key default gen_random_uuid(),
  support_id text not null unique,
  session_token_hash bytea not null,
  session_expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','blocked','expired')),
  contact_ciphertext bytea not null,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  moderated_by uuid references auth.users(id),
  moderated_at timestamptz,
  linked_user_id uuid references auth.users(id),
  linked_at timestamptz,
  constraint guest_case_link_requires_approved check (linked_user_id is null or (status='approved' and linked_at is not null))
);
create index if not exists guest_support_pending_idx on private.guest_support_cases(created_at desc) where status='pending';
create table if not exists private.guest_support_messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references private.guest_support_cases(id) on delete cascade,
  sender text not null check (sender in ('guest','support')),
  body_ciphertext bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists guest_support_messages_case_idx on private.guest_support_messages(case_id,created_at,id);
alter table private.guest_support_cases enable row level security;
alter table private.guest_support_messages enable row level security;
revoke all on private.guest_support_cases, private.guest_support_messages from public, anon, authenticated;

do $$ begin
 if not exists(select 1 from vault.secrets where name='space_call_guest_support_v1') then
   perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'space_call_guest_support_v1','Guest support isolated message encryption key v1',null);
 end if;
end $$;

create or replace function private.guest_support_key() returns text
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare k text;
begin
 select decrypted_secret into strict k from vault.decrypted_secrets where name='space_call_guest_support_v1';
 if length(k)<>64 then raise exception 'Guest support key unavailable'; end if;
 return k;
end $$;
revoke all on function private.guest_support_key() from public,anon,authenticated;

create or replace function public.create_guest_support_case(p_support_id text,p_token_hash text,p_expires_at timestamptz,p_contact jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare new_id uuid;
begin
 if auth.role() <> 'service_role' or p_support_id !~ '^SC-[A-Z0-9]{10}$'
   or p_token_hash !~ '^[a-f0-9]{64}$' or p_expires_at not between now()+interval '1 hour' and now()+interval '25 hours'
   or jsonb_typeof(p_contact)<>'object' or octet_length(p_contact::text)>2048 then
   raise exception 'invalid guest intake' using errcode='42501';
 end if;
 insert into private.guest_support_cases(support_id,session_token_hash,session_expires_at,contact_ciphertext)
 values(p_support_id,decode(p_token_hash,'hex'),p_expires_at,
   extensions.pgp_sym_encrypt(p_contact::text,private.guest_support_key(),'cipher-algo=aes256,compress-algo=0'))
 returning id into new_id;
 return new_id;
end $$;
revoke all on function public.create_guest_support_case(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.create_guest_support_case(text,text,timestamptz,jsonb) to service_role;

create or replace function public.moderate_guest_support_case(p_case_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); new_status text;
begin
 -- private.is_dashboard_staff() is the canonical staff step-up gate. It
 -- accepts enforced TOTP AAL2 and the project's session-bound passkey step-up.
 -- A second raw JWT AAL check here would incorrectly reject valid passkey sessions.
 if actor is null or not private.is_dashboard_staff()
   or p_action not in ('approve','reject','block') then
   raise exception 'staff step-up required' using errcode='42501';
 end if;
 new_status:=case p_action when 'approve' then 'approved' when 'reject' then 'rejected' else 'blocked' end;
 update private.guest_support_cases set status=new_status,
   approved_at=case when new_status='approved' then now() else null end,
   moderated_by=actor,moderated_at=now()
 where id=p_case_id and status in ('pending','approved');
 if not found then raise exception 'case unavailable or immutable' using errcode='P0002'; end if;
 return jsonb_build_object('case_id',p_case_id,'status',new_status);
end $$;
revoke all on function public.moderate_guest_support_case(uuid,text) from public,anon;
grant execute on function public.moderate_guest_support_case(uuid,text) to authenticated;

create or replace function public.send_guest_support_message(p_support_id text,p_session_token text,p_body text)
returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c private.guest_support_cases%rowtype; message_id uuid; body_text text:=btrim(p_body);
begin
 if auth.uid() is not null or p_support_id !~ '^SC-[A-Z0-9]{10}$'
   or p_session_token is null or length(p_session_token)<40
   or body_text is null or char_length(body_text) not between 1 and 2000
   or octet_length(body_text)>8000 then
   raise exception 'guest support access denied' using errcode='42501';
 end if;
 select * into c from private.guest_support_cases where support_id=p_support_id for update;
 if not found or c.status<>'approved' or c.session_expires_at<=now()
   or c.session_token_hash<>extensions.digest(p_session_token,'sha256') then
   raise exception 'guest support access denied' using errcode='42501';
 end if;
 if (select count(*) from private.guest_support_messages where case_id=c.id and sender='guest' and created_at>now()-interval '1 minute')>=5 then
   raise exception 'rate limit exceeded' using errcode='42900';
 end if;
 insert into private.guest_support_messages(case_id,sender,body_ciphertext)
 values(c.id,'guest',extensions.pgp_sym_encrypt(body_text,private.guest_support_key(),'cipher-algo=aes256,compress-algo=0'))
 returning id into message_id;
 return message_id;
end $$;
revoke all on function public.send_guest_support_message(text,text,text) from public,anon,authenticated;
grant execute on function public.send_guest_support_message(text,text,text) to anon;

-- No guest read RPC, order access, profile access, or account-claim RPC is granted here.
