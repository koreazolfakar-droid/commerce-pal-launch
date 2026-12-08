-- Guest support read/reply RPCs. Guest access is scoped to the independent session proof;
-- staff access uses the application's canonical step-up gate.
create or replace function public.get_guest_support_session(p_support_id text,p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,pg_temp
as $$
declare c private.guest_support_cases%rowtype; msgs jsonb;
begin
 if auth.uid() is not null or p_support_id !~ '^SC-[A-Z0-9]{10}$'
    or p_session_token is null or length(p_session_token)<40 then
   raise exception 'guest support access denied' using errcode='42501';
 end if;
 select * into c from private.guest_support_cases where support_id=p_support_id;
 if not found or c.session_expires_at<=now()
    or c.status<>'approved'
    or c.session_token_hash<>extensions.digest(p_session_token,'sha256') then
   raise exception 'guest support access denied' using errcode='42501';
 end if;
 -- Bound decryption and response size even if a case accumulated a long history.
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',m.id,'sender',m.sender,
   'body',extensions.pgp_sym_decrypt(m.body_ciphertext,private.guest_support_key()),
   'created_at',m.created_at
 ) order by m.created_at,m.id),'[]'::jsonb)
 into msgs
 from (select id,sender,body_ciphertext,created_at
       from private.guest_support_messages
       where case_id=c.id
       order by created_at desc,id desc
       limit 100) m;
 return jsonb_build_object('support_id',c.support_id,'status',c.status,
   'expires_at',c.session_expires_at,'messages',msgs);
end $$;
revoke all on function public.get_guest_support_session(text,text) from public,authenticated;
grant execute on function public.get_guest_support_session(text,text) to anon;

create or replace function public.list_guest_support_cases(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,pg_temp
as $$
declare result jsonb;
begin
 if auth.uid() is null or not private.is_dashboard_staff() then
   raise exception 'staff step-up required' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',q.id,'support_id',q.support_id,'status',q.status,
   'contact',extensions.pgp_sym_decrypt(q.contact_ciphertext,private.guest_support_key())::jsonb,
   'created_at',q.created_at,'approved_at',q.approved_at
 ) order by q.created_at desc),'[]'::jsonb)
 into result
 from (select * from private.guest_support_cases
       -- Include rejected/blocked/expired cases for staff audit and follow-up.
       order by created_at desc limit greatest(1,least(coalesce(p_limit,30),50))) q;
 return result;
end $$;
revoke all on function public.list_guest_support_cases(integer) from public,anon;
grant execute on function public.list_guest_support_cases(integer) to authenticated;

create or replace function public.reply_guest_support_case(p_case_id uuid,p_body text)
returns uuid
language plpgsql
security definer
set search_path=pg_catalog,pg_temp
as $$
declare message_id uuid; body_text text:=btrim(p_body);
begin
 if auth.uid() is null or not private.is_dashboard_staff()
    or body_text is null or char_length(body_text) not between 1 and 2000
    or octet_length(body_text)>8000 then
   raise exception 'staff step-up required or invalid message' using errcode='42501';
 end if;
 if not exists(select 1 from private.guest_support_cases
               where id=p_case_id and status='approved') then
   raise exception 'case unavailable' using errcode='P0002';
 end if;
 insert into private.guest_support_messages(case_id,sender,body_ciphertext)
 values(p_case_id,'support',extensions.pgp_sym_encrypt(body_text,private.guest_support_key(),'cipher-algo=aes256,compress-algo=0'))
 returning id into message_id;
 return message_id;
end $$;
revoke all on function public.reply_guest_support_case(uuid,text) from public,anon;
grant execute on function public.reply_guest_support_case(uuid,text) to authenticated;
