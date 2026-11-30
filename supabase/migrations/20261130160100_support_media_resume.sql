-- Add a resume RPC only where the opt-in scanner schema already exists.
-- New installations receive the same RPC from the candidate SQL.
do $migration$
begin
 if to_regclass('private.store_support_media') is not null and to_regprocedure('private.support_media_allowed(uuid,text)') is not null then
   execute $statement$-- Return only an opaque, unexpired pending/approved ID owned by the actual actor.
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
$body$;$statement$;
   execute $statement$revoke all on function private.resume_support_media(uuid,text) from public,anon,authenticated,service_role;$statement$;
   execute $statement$grant execute on function private.resume_support_media(uuid,text) to authenticated;$statement$;
   execute $statement$create or replace function public.resume_support_media(p_customer_id uuid,p_sender text) returns uuid
language sql stable security invoker set search_path=pg_catalog,pg_temp as $body$
 select private.resume_support_media(p_customer_id,p_sender);
$body$;$statement$;
   execute $statement$revoke all on function public.resume_support_media(uuid,text) from public,anon,authenticated,service_role;$statement$;
   execute $statement$grant execute on function public.resume_support_media(uuid,text) to authenticated;$statement$;
 end if;
end;
$migration$;
