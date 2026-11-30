-- Staff-owned reusable response templates; encrypted at rest, separate from customer messages.
create table private.support_quick_replies (
 id uuid primary key default gen_random_uuid(),
 staff_id uuid not null references auth.users(id) on delete cascade,
 locale text not null check(locale in ('ar','en')),
 body_ciphertext bytea not null,
 key_version integer not null check(key_version>=1),
 updated_at timestamptz not null default now()
);
alter table private.support_quick_replies enable row level security;
revoke all on private.support_quick_replies from public,anon,authenticated,service_role;
create index support_quick_replies_staff_idx on private.support_quick_replies(staff_id,locale,updated_at desc);
create function private.support_quick_replies_impl(p_action text,p_id uuid,p_locale text,p_body text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare actor uuid:=auth.uid(); body_text text:=btrim(p_body); active_version integer:=1; saved_id uuid;
begin
 if actor is null or not coalesce(private.is_dashboard_staff(),false) then raise exception 'Support staff access denied' using errcode='42501'; end if;
 if p_locale is null or p_locale not in ('ar','en') then raise exception 'Invalid locale' using errcode='22023'; end if;
 if p_action='list' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'body',extensions.pgp_sym_decrypt(r.body_ciphertext,private.support_thread_key(r.key_version))) order by r.updated_at desc,r.id)
     from private.support_quick_replies r where r.staff_id=actor and r.locale=p_locale),'[]'::jsonb);
 end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':quick-replies',61031));
 if p_action='delete' then
   delete from private.support_quick_replies r where r.id=p_id and r.staff_id=actor and r.locale=p_locale returning r.id into saved_id;
   if saved_id is null then raise exception 'Reply unavailable' using errcode='42501'; end if;
   return jsonb_build_object('id',saved_id);
 end if;
 if p_action is distinct from 'save' or body_text is null or char_length(body_text) not between 1 and 300 or octet_length(body_text)>1200 then
   raise exception 'Invalid reply' using errcode='22023';
 end if;
 if to_regprocedure('private.store_support_active_key_version()') is not null then active_version:=private.store_support_active_key_version(); end if;
 if p_id is null then
   if (select count(*) from private.support_quick_replies r where r.staff_id=actor)>=20 then raise exception 'Quick reply limit reached' using errcode='22023'; end if;
   insert into private.support_quick_replies(staff_id,locale,body_ciphertext,key_version)
     values(actor,p_locale,extensions.pgp_sym_encrypt(body_text,private.support_thread_key(active_version),'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),active_version) returning id into saved_id;
 else
   update private.support_quick_replies r set body_ciphertext=extensions.pgp_sym_encrypt(body_text,private.support_thread_key(active_version),'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),key_version=active_version,updated_at=now()
   where r.id=p_id and r.staff_id=actor and r.locale=p_locale returning r.id into saved_id;
   if saved_id is null then raise exception 'Reply unavailable' using errcode='42501'; end if;
 end if;
 return jsonb_build_object('id',saved_id);
end;
$$;
revoke all on function private.support_quick_replies_impl(text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function private.support_quick_replies_impl(text,uuid,text,text) to authenticated;
create function public.support_quick_replies(p_action text,p_id uuid default null,p_locale text default 'en',p_body text default null)
returns jsonb language sql volatile security invoker set search_path=pg_catalog,pg_temp
as $$ select private.support_quick_replies_impl(p_action,p_id,p_locale,p_body); $$;
revoke all on function public.support_quick_replies(text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.support_quick_replies(text,uuid,text,text) to authenticated;
