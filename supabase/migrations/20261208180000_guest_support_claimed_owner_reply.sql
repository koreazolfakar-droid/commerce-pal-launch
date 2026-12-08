create or replace function public.send_my_claimed_guest_support_message(p_support_id text,p_body text)
returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare c private.guest_support_cases%rowtype; message_id uuid; body_text text:=btrim(p_body);
begin
 if auth.uid() is null or auth.role()<>'authenticated'
   or p_support_id !~ '^SC-[A-Z0-9]{10}$'
   or body_text is null or char_length(body_text) not between 1 and 2000
   or octet_length(body_text)>8000 then
   raise exception 'claimed guest support access denied' using errcode='42501';
 end if;
 select * into c from private.guest_support_cases
 where support_id=p_support_id and linked_user_id=auth.uid()
 for update;
 if not found or c.status<>'approved' then
   raise exception 'claimed case unavailable' using errcode='42501';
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
revoke all on function public.send_my_claimed_guest_support_message(text,text) from public,anon;
grant execute on function public.send_my_claimed_guest_support_message(text,text) to authenticated;
