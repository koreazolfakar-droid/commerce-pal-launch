-- Staff-only guest message reader. This deliberately does not expose guest messages
-- through the registered-customer chat schema or any direct table grants.
create or replace function public.get_guest_support_case_messages(p_case_id uuid,p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,pg_temp
as $$
declare result jsonb; case_status text;
begin
 if auth.uid() is null or not private.is_dashboard_staff() then
   raise exception 'staff step-up required' using errcode='42501';
 end if;
 select status into case_status from private.guest_support_cases where id=p_case_id;
 if not found or case_status<>'approved' then
   raise exception 'case unavailable' using errcode='P0002';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',m.id,'sender',m.sender,
   'body',extensions.pgp_sym_decrypt(m.body_ciphertext,private.guest_support_key()),
   'created_at',m.created_at
 ) order by m.created_at,m.id),'[]'::jsonb)
 into result
 from (select id,sender,body_ciphertext,created_at
       from private.guest_support_messages
       where case_id=p_case_id
       order by created_at desc,id desc
       limit greatest(1,least(coalesce(p_limit,100),100))) m;
 return result;
end $$;
revoke all on function public.get_guest_support_case_messages(uuid,integer) from public,anon;
grant execute on function public.get_guest_support_case_messages(uuid,integer) to authenticated;
