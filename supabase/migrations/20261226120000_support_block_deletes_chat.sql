-- Blocking a support chat permanently deletes it for the customer and for staff.
-- Orders, order additions and the account stay. This migration deletes nothing by itself.

-- Called only by the lifecycle function, which holds the lock that every message
-- and attachment insert takes, so nothing sent meanwhile can survive.
create function private.delete_support_conversation(p_customer_id uuid)
returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
begin
  -- Attachments still waiting for their scan have no message to cascade from.
  -- The table exists only where support media is installed.
  if to_regclass('private.store_support_media') is not null then
    delete from private.store_support_media where customer_id = p_customer_id;
  end if;
  delete from public.store_support_messages where customer_id = p_customer_id;
  delete from private.support_conversation_closures where customer_id = p_customer_id;
  delete from private.support_inbox_preferences where customer_id = p_customer_id;
  -- Deletes send no signal of their own: this makes open chats reload now.
  if private.support_thread_enabled() then
    insert into public.store_support_signals(customer_id,revision) values (p_customer_id,1)
    on conflict (customer_id) do update set revision = public.store_support_signals.revision + 1,
      customer_typing_until = null, support_typing_until = null,
      customer_read_at = null, customer_read_id = null, support_read_at = null, support_read_id = null;
  end if;
end;
$$;
revoke all on function private.delete_support_conversation(uuid) from public, anon, authenticated, service_role;

-- Unchanged except for 'block' (admin only, deletes) and blocked chats without messages.
create or replace function private.support_conversation_lifecycle_impl(p_customer_id uuid, p_action text, p_closure_id uuid, p_rating integer)
returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare
  actor uuid := auth.uid();
  staff boolean := coalesce(private.is_dashboard_staff(), false);
  owner_access boolean := actor = p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true';
  state_row private.support_conversation_state%rowtype;
  closure_row private.support_conversation_closures%rowtype;
  new_closure uuid;
begin
  if actor is null or p_customer_id is null or not coalesce(staff or owner_access, false) then
    raise exception 'Support conversation access denied' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('read','close','reopen','rate','block','unblock') then
    raise exception 'Invalid support action' using errcode = '22023';
  end if;
  if p_action in ('block','unblock') and not staff then
    raise exception 'Support staff required' using errcode = '42501';
  end if;
  -- Blocking destroys the conversation, so it takes more than an editor.
  if p_action = 'block' and not coalesce(private.is_dashboard_admin(), false) then
    raise exception 'Dashboard admin required' using errcode = '42501';
  end if;
  if p_action = 'rate' and not coalesce(owner_access, false) then
    raise exception 'Customer rating required' using errcode = '42501';
  end if;
  if p_action <> 'read' then
    perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text, 61030));
    if not exists (select 1 from public.store_support_messages where customer_id = p_customer_id and sender = 'customer')
      -- A blocked conversation has no messages left, but must stay manageable.
      and not exists (select 1 from private.support_conversation_state where customer_id = p_customer_id and blocked_at is not null) then
      raise exception 'Customer conversation not found' using errcode = '22023';
    end if;
    insert into private.support_conversation_state(customer_id) values (p_customer_id) on conflict do nothing;
    select * into state_row from private.support_conversation_state where customer_id = p_customer_id;
    if p_action = 'block' then
      update private.support_conversation_state set blocked_at = coalesce(blocked_at, now()), blocked_by = coalesce(blocked_by, actor), closure_id = null where customer_id = p_customer_id;
      perform private.delete_support_conversation(p_customer_id);
    elsif p_action = 'unblock' then
      update private.support_conversation_state set blocked_at = null, blocked_by = null where customer_id = p_customer_id;
    elsif state_row.blocked_at is not null then
      raise exception 'Support conversation blocked' using errcode = '42501';
    elsif p_action = 'close' and state_row.closure_id is null then
      insert into private.support_conversation_closures(customer_id, closed_by)
      values (p_customer_id, case when owner_access then 'customer' else 'support' end) returning id into new_closure;
      update private.support_conversation_state set closure_id = new_closure where customer_id = p_customer_id;
    elsif p_action in ('reopen','rate') then
      if state_row.closure_id is null or state_row.closure_id is distinct from p_closure_id then
        raise exception 'Conversation state changed' using errcode = '22023';
      end if;
      if p_action = 'reopen' then
        update private.support_conversation_state set closure_id = null where customer_id = p_customer_id;
      else
        if p_rating is null or p_rating not between 1 and 5 then
          raise exception 'Invalid support rating' using errcode = '22023';
        end if;
        update private.support_conversation_closures set rating = p_rating, rated_at = now()
        where id = p_closure_id and customer_id = p_customer_id and rating is null;
        if not found then raise exception 'Conversation already rated' using errcode = '22023'; end if;
      end if;
    end if;
  end if;
  select * into state_row from private.support_conversation_state where customer_id = p_customer_id;
  select * into closure_row from private.support_conversation_closures where id = state_row.closure_id and customer_id = p_customer_id;
  return jsonb_build_object('blocked', state_row.blocked_at is not null, 'closure_id', closure_row.id, 'closed_at', closure_row.closed_at, 'closed_by', closure_row.closed_by, 'rating', closure_row.rating);
end;
$$;

-- Unchanged except that a blocked customer without messages keeps a name in the dashboard.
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
    and (exists (select 1 from public.store_support_messages m where m.customer_id = u.id)
      or exists (select 1 from private.support_conversation_state s where s.customer_id = u.id and s.blocked_at is not null));
end;
$$;

-- The inbox is built from messages; blocked customers have none, so they get their own list.
create function private.support_inbox_blocked_impl(p_offset integer,p_search text)
returns table(customer_id uuid,sender text,body text,created_at timestamptz,pinned boolean,archived boolean,category text,closed boolean,blocked boolean,unread_count bigint,product_inquiry boolean)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare term text := lower(btrim(coalesce(p_search,'')));
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required' using errcode = '42501'; end if;
  if char_length(term)>100 then raise exception 'Invalid inbox filter' using errcode = '22023'; end if;
  return query
  select s.customer_id,'support'::text,''::text,s.blocked_at,false,false,''::text,false,true,0::bigint,false
  from private.support_conversation_state s
  where s.blocked_at is not null
    and (char_length(term)<2
      or exists(select 1 from auth.users u left join public.store_customer_profiles cp on cp.user_id=u.id where u.id=s.customer_id and strpos(lower(concat_ws(' ',cp.full_name,cp.phone,u.email,u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name')),term)>0)
      or exists(select 1 from public.store_orders o where o.customer_user_id=s.customer_id and strpos(lower(o.public_order_number),term)>0))
  order by s.blocked_at desc,s.customer_id
  limit 51 offset greatest(0,least(coalesce(p_offset,0),100000));
end;
$$;
revoke all on function private.support_inbox_blocked_impl(integer,text) from public,anon,authenticated,service_role;
grant execute on function private.support_inbox_blocked_impl(integer,text) to authenticated;

create or replace function public.support_inbox_v2(p_offset integer default 0,p_filter text default 'all',p_search text default '')
returns table(customer_id uuid,sender text,body text,created_at timestamptz,pinned boolean,archived boolean,category text,closed boolean,blocked boolean,unread_count bigint,product_inquiry boolean)
language plpgsql stable security invoker set search_path = pg_catalog, pg_temp
as $$
begin
  if p_filter = 'blocked' then
    return query select * from private.support_inbox_blocked_impl(p_offset,p_search);
  else
    return query select * from private.support_inbox_v2_impl(p_offset,p_filter,p_search);
  end if;
end;
$$;
