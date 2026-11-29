-- Additive, staff-only lookup; order ownership is never inferred from a phone number.
create or replace function private.support_customer_profiles_impl(p_customer_ids uuid[])
returns table(customer_id uuid, full_name text, phone text, email text, phone_verified boolean, google_account boolean, avatar_url text, order_count bigint, account_created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_customer_ids), 0) > 50 then
    raise exception 'Too many customer profiles';
  end if;
  return query select u.id,
    left(coalesce(nullif(btrim(p.full_name),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),nullif(btrim(u.raw_user_meta_data->>'name'),''),''),200),
    left(coalesce(p.phone,''),64),
    coalesce(u.email::text,''),
    coalesce(u.phone_confirmed_at is not null and nullif(regexp_replace(p.phone,'[^0-9]','','g'),'') = nullif(regexp_replace(u.phone,'[^0-9]','','g'),''),false),
    g.provider is not null,
    case when g.picture ~ '^https://lh[0-9]+[.]googleusercontent[.]com/[A-Za-z0-9_./=-]+$' and length(g.picture) <= 1024 then g.picture else '' end,
    (select count(*) from public.store_orders o where o.customer_user_id = u.id),
    u.created_at
  from auth.users u
  left join public.store_customer_profiles p on p.user_id = u.id
  left join lateral (
    select i.provider, coalesce(i.identity_data->>'picture',i.identity_data->>'avatar_url') as picture
    from auth.identities i where i.user_id = u.id and i.provider = 'google'
    order by i.created_at desc limit 1
  ) g on true
  where u.id = any(p_customer_ids)
    and exists (select 1 from public.store_support_messages m where m.customer_id = u.id);
end;
$$;
revoke all on function private.support_customer_profiles_impl(uuid[]) from public, anon, authenticated;
grant execute on function private.support_customer_profiles_impl(uuid[]) to authenticated;
create or replace function public.support_customer_profiles(p_customer_ids uuid[])
returns table(customer_id uuid, full_name text, phone text, email text, phone_verified boolean, google_account boolean, avatar_url text, order_count bigint, account_created_at timestamptz)
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select * from private.support_customer_profiles_impl(p_customer_ids); $$;
revoke all on function public.support_customer_profiles(uuid[]) from public, anon;
grant execute on function public.support_customer_profiles(uuid[]) to authenticated;
