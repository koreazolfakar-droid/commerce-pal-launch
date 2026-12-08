-- After a case is claimed, the former guest credential is no longer a
-- valid access path. The authenticated owner receives a separate, owner-scoped
-- reader for the same isolated message rows; registered chat remains untouched.

create or replace function public.get_guest_support_session(p_support_id text,p_session_token text)
returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp
as $$
declare c private.guest_support_cases%rowtype; msgs jsonb := '[]'::jsonb; visible_status text;
begin
 if auth.uid() is not null or p_support_id !~ '^SC-[A-Z0-9]{10}$'
    or p_session_token is null or length(p_session_token)<40 then
   raise exception 'guest support access denied' using errcode='42501';
 end if;
 select * into c from private.guest_support_cases where support_id=p_support_id;
 if not found or c.linked_user_id is not null
    or c.session_token_hash<>extensions.digest(p_session_token,'sha256') then
   raise exception 'guest support access denied' using errcode='42501';
 end if;
 visible_status:=case when c.session_expires_at<=now() then 'expired' else c.status end;
 if visible_status='approved' then
   select coalesce(jsonb_agg(jsonb_build_object(
     'id',m.id,'sender',m.sender,
     'body',extensions.pgp_sym_decrypt(m.body_ciphertext,private.guest_support_key()),
     'created_at',m.created_at
   ) order by m.created_at,m.id),'[]'::jsonb)
   into msgs
   from (select id,sender,body_ciphertext,created_at from private.guest_support_messages
         where case_id=c.id order by created_at desc,id desc limit 100) m;
 end if;
 return jsonb_build_object('support_id',c.support_id,'status',visible_status,
   'expires_at',c.session_expires_at,'messages',msgs);
end;
$$;
revoke all on function public.get_guest_support_session(text,text) from public,authenticated;
grant execute on function public.get_guest_support_session(text,text) to anon;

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
 if not found or c.linked_user_id is not null or c.status<>'approved'
   or c.session_expires_at<=now()
   or c.session_token_hash<>extensions.digest(p_session_token,'sha256') then
   raise exception 'guest support access denied' using errcode='42501';
 end if;
 if (select count(*) from private.guest_support_messages
     where case_id=c.id and sender='guest' and created_at>now()-interval '1 minute')>=5 then
   raise exception 'rate limit exceeded' using errcode='42900';
 end if;
 insert into private.guest_support_messages(case_id,sender,body_ciphertext)
 values(c.id,'guest',extensions.pgp_sym_encrypt(body_text,private.guest_support_key(),'cipher-algo=aes256,compress-algo=0'))
 returning id into message_id;
 return message_id;
end;
$$;
revoke all on function public.send_guest_support_message(text,text,text) from public,authenticated;
grant execute on function public.send_guest_support_message(text,text,text) to anon;

create or replace function public.get_my_claimed_guest_support_case(p_support_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c private.guest_support_cases%rowtype; msgs jsonb;
begin
 if auth.uid() is null or auth.role()<>'authenticated'
   or p_support_id !~ '^SC-[A-Z0-9]{10}$' then
   raise exception 'authenticated owner required' using errcode='42501';
 end if;
 select * into c from private.guest_support_cases
 where support_id=p_support_id and linked_user_id=auth.uid()
 for share;
 if not found or c.status<>'approved' then
   raise exception 'claimed case unavailable' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',m.id,'sender',m.sender,
   'body',extensions.pgp_sym_decrypt(m.body_ciphertext,private.guest_support_key()),
   'created_at',m.created_at
 ) order by m.created_at,m.id),'[]'::jsonb)
 into msgs
 from (select id,sender,body_ciphertext,created_at from private.guest_support_messages
       where case_id=c.id order by created_at desc,id desc limit 100) m;
 return jsonb_build_object('support_id',c.support_id,'status',c.status,'messages',msgs);
end;
$$;
revoke all on function public.get_my_claimed_guest_support_case(text) from public,anon;
grant execute on function public.get_my_claimed_guest_support_case(text) to authenticated;
