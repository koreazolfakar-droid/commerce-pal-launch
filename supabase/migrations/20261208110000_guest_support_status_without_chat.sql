-- Allow a guest to learn the moderation outcome without granting pre-approval chat access.
-- The independent session secret remains mandatory for every status lookup.
create or replace function public.get_guest_support_session(p_support_id text,p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,pg_temp
as $$
declare c private.guest_support_cases%rowtype; msgs jsonb := '[]'::jsonb; visible_status text;
begin
 if auth.uid() is not null or p_support_id !~ '^SC-[A-Z0-9]{10}$'
    or p_session_token is null or length(p_session_token)<40 then
   raise exception 'guest support access denied' using errcode='42501';
 end if;
 select * into c from private.guest_support_cases where support_id=p_support_id;
 if not found
    or c.session_token_hash<>extensions.digest(p_session_token,'sha256') then
   raise exception 'guest support access denied' using errcode='42501';
 end if;

 visible_status := case
   when c.session_expires_at<=now() then 'expired'
   else c.status
 end;

 -- Status is visible to the holder of the independent session proof.
 -- Message bodies are decrypted only after explicit staff approval.
 if visible_status='approved' then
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
 end if;

 return jsonb_build_object('support_id',c.support_id,'status',visible_status,
   'expires_at',c.session_expires_at,'messages',msgs);
end $$;
revoke all on function public.get_guest_support_session(text,text) from public,authenticated;
grant execute on function public.get_guest_support_session(text,text) to anon;
