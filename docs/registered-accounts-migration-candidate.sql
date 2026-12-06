-- Apply through the normal migration workflow after isolated database verification.
create or replace function private.dashboard_registered_accounts_impl(p_search text, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare result jsonb;
begin
  if auth.uid() is null or not private.is_dashboard_admin() then
    raise exception 'dashboard admin required' using errcode = '42501';
  end if;
  if p_offset is null or p_offset < 0 or length(coalesce(p_search,'')) > 100 then
    raise exception 'invalid pagination or search';
  end if;
  with matched as (
    select u.id, left(coalesce(nullif(p.full_name,''),u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name',''),200) as full_name,
      u.email::text as email, coalesce(nullif(p.phone,''),u.phone::text) as phone,
      u.created_at, u.last_sign_in_at, u.email_confirmed_at is not null as email_verified,
      coalesce(u.raw_app_meta_data->>'provider','unknown') as provider,
      coalesce(u.banned_until > now(),false) as blocked
    from auth.users u left join public.store_customer_profiles p on p.user_id = u.id
    where coalesce(u.is_anonymous,false) = false
      and (coalesce(p_search,'') = '' or strpos(lower(concat_ws(' ',u.id::text,u.email,u.phone,p.phone,p.full_name,u.raw_user_meta_data->>'name',u.raw_user_meta_data->>'full_name')),lower(p_search)) > 0)
  ), paged as (
    select * from matched order by created_at desc,id limit 25 offset p_offset
  ), enriched as (
    select paged.*, (select count(*) from public.store_orders o where o.customer_user_id = paged.id) as order_count from paged
  )
  select jsonb_build_object('total',(select count(*) from matched),'accounts',coalesce((select jsonb_agg(to_jsonb(enriched) order by created_at desc,id) from enriched),'[]'::jsonb)) into result;
  return result;
end;
$$;
revoke all on function private.dashboard_registered_accounts_impl(text,integer) from public, anon, authenticated;
grant execute on function private.dashboard_registered_accounts_impl(text,integer) to authenticated;
create or replace function public.dashboard_registered_accounts(p_search text default '',p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.dashboard_registered_accounts_impl(p_search,p_offset); $$;
revoke all on function public.dashboard_registered_accounts(text,integer) from public, anon, authenticated;
grant execute on function public.dashboard_registered_accounts(text,integer) to authenticated;
