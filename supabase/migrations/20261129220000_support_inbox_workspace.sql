-- Staff-only inbox organization and read tracking. The existing encrypted chat
-- RPCs, conversation lifecycle and customer-facing permissions remain unchanged.
create table private.support_inbox_preferences (
  customer_id uuid primary key references auth.users(id) on delete cascade,
  pinned boolean not null default false,
  archived boolean not null default false,
  category text not null default '' check (category in ('','product','order','delivery','complaint','warranty','vip')),
  note_ciphertext bytea check (note_ciphertext is null or octet_length(note_ciphertext) <= 9000),
  read_at timestamptz,
  read_id uuid,
  check ((read_at is null) = (read_id is null))
);
create index store_support_messages_recent_inbox_idx on public.store_support_messages(created_at desc,id desc);
alter table private.support_inbox_preferences enable row level security;
revoke all on private.support_inbox_preferences from public, anon, authenticated;

create function private.support_inbox_action_impl(p_customer_id uuid, p_action text, p_value text)
returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare pref private.support_inbox_preferences%rowtype;
target_message public.store_support_messages%rowtype;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.store_support_messages m where m.customer_id = p_customer_id) then
    raise exception 'Conversation unavailable' using errcode = '22023';
  end if;
  if p_action is null or p_action not in ('read','pin','archive','category','note','mark_read','mark_all_read','mark_unread') then
    raise exception 'Invalid inbox action' using errcode = '22023';
  end if;
  if p_action <> 'read' then
    insert into private.support_inbox_preferences(customer_id) values (p_customer_id) on conflict do nothing;
    perform 1 from private.support_inbox_preferences p where p.customer_id = p_customer_id for update;
    if p_action in ('pin','archive') then
      if p_value is null or p_value not in ('true','false') then raise exception 'Invalid flag' using errcode = '22023'; end if;
      if p_action = 'pin' then update private.support_inbox_preferences set pinned = p_value::boolean where customer_id = p_customer_id;
      else update private.support_inbox_preferences set archived = p_value::boolean where customer_id = p_customer_id; end if;
    elsif p_action = 'category' then
      if p_value is null or p_value not in ('','product','order','delivery','complaint','warranty','vip') then raise exception 'Invalid category' using errcode = '22023'; end if;
      update private.support_inbox_preferences set category = p_value where customer_id = p_customer_id;
    elsif p_action = 'note' then
      if p_value is null or char_length(p_value) > 1000 then raise exception 'Invalid note' using errcode = '22023'; end if;
      update private.support_inbox_preferences set note_ciphertext = case when btrim(p_value) = '' then null else extensions.pgp_sym_encrypt(p_value, private.store_support_key()) end where customer_id = p_customer_id;
    elsif p_action = 'mark_read' then
      select * into target_message from public.store_support_messages m where m.id = p_value::uuid and m.customer_id = p_customer_id and m.sender = 'customer';
      if not found then raise exception 'Invalid read marker' using errcode = '22023'; end if;
      update private.support_inbox_preferences p set read_at = target_message.created_at, read_id = target_message.id
      where p.customer_id = p_customer_id and (p.read_at is null or (p.read_at,p.read_id) < (target_message.created_at,target_message.id));
    elsif p_action = 'mark_all_read' then
      select * into target_message from public.store_support_messages m
      where m.customer_id = p_customer_id and m.sender = 'customer'
      order by m.created_at desc,m.id desc limit 1;
      if found then
        update private.support_inbox_preferences p set read_at = target_message.created_at, read_id = target_message.id
        where p.customer_id = p_customer_id and (p.read_at is null or (p.read_at,p.read_id) < (target_message.created_at,target_message.id));
      end if;
    else
      -- Mark just the latest incoming message unread; keep older ones read.
      select * into target_message from public.store_support_messages m where m.customer_id = p_customer_id and m.sender = 'customer' order by m.created_at desc,m.id desc offset 1 limit 1;
      update private.support_inbox_preferences set read_at = target_message.created_at, read_id = target_message.id where customer_id = p_customer_id;
    end if;
  end if;
  select * into pref from private.support_inbox_preferences p where p.customer_id = p_customer_id;
  return jsonb_build_object('pinned',coalesce(pref.pinned,false),'archived',coalesce(pref.archived,false),'category',coalesce(pref.category,''),'note',case when p_action not in ('read','note') or pref.note_ciphertext is null then '' else extensions.pgp_sym_decrypt(pref.note_ciphertext,private.store_support_key()) end);
end;
$$;
revoke all on function private.support_inbox_action_impl(uuid,text,text) from public,anon,authenticated;
grant execute on function private.support_inbox_action_impl(uuid,text,text) to authenticated;
create function public.support_inbox_action(p_customer_id uuid,p_action text,p_value text default null)
returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_inbox_action_impl(p_customer_id,p_action,p_value); $$;
revoke all on function public.support_inbox_action(uuid,text,text) from public,anon;
grant execute on function public.support_inbox_action(uuid,text,text) to authenticated;

create function private.support_inbox_v2_impl(p_offset integer,p_filter text,p_search text)
returns table(customer_id uuid,sender text,body text,created_at timestamptz,pinned boolean,archived boolean,category text,closed boolean,blocked boolean,unread_count bigint,product_inquiry boolean)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare key_value text;
term text := lower(btrim(coalesce(p_search,'')));
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required' using errcode = '42501'; end if;
  if p_filter is null or p_filter not in ('all','needs_reply','unread','open','closed','archived','blocked','pinned','vip') or char_length(term)>100 then raise exception 'Invalid inbox filter' using errcode = '22023'; end if;
  key_value := private.store_support_key();
  return query
  with latest as (
    select distinct on (m.customer_id) m.customer_id,m.id,m.sender,m.body_ciphertext,m.created_at,m.context_ciphertext
    from public.store_support_messages m order by m.customer_id,m.created_at desc,m.id desc
  ), recent_search as materialized (
    select m.customer_id,m.body_ciphertext,m.context_ciphertext from public.store_support_messages m
    where char_length(term)>=2 order by m.created_at desc,m.id desc limit 1000
  ), matched as materialized (
    select distinct m.customer_id from recent_search m
    where strpos(lower(extensions.pgp_sym_decrypt(m.body_ciphertext,key_value)),term)>0
       or (m.context_ciphertext is not null and strpos(lower(extensions.pgp_sym_decrypt(m.context_ciphertext,key_value)),term)>0)
  ), candidates as (
    select l.*,coalesce(p.pinned,false) as pin_flag,coalesce(p.archived,false) as archive_flag,coalesce(p.category,'') as tag,
      s.closure_id is not null as closed_flag,s.blocked_at is not null as blocked_flag,p.read_at,p.read_id
    from latest l left join private.support_inbox_preferences p on p.customer_id=l.customer_id
      left join private.support_conversation_state s on s.customer_id=l.customer_id
    where (case when p_filter='archived' then coalesce(p.archived,false) else not coalesce(p.archived,false) end)
      and (case p_filter when 'needs_reply' then l.sender='customer' and s.closure_id is null and s.blocked_at is null
        when 'unread' then exists(select 1 from public.store_support_messages m where m.customer_id=l.customer_id and m.sender='customer' and (p.read_at is null or (m.created_at,m.id)>(p.read_at,p.read_id)))
        when 'open' then s.closure_id is null and s.blocked_at is null when 'closed' then s.closure_id is not null
        when 'blocked' then s.blocked_at is not null when 'pinned' then coalesce(p.pinned,false) when 'vip' then p.category='vip' else true end)
      and (char_length(term)<2 or exists(select 1 from matched x where x.customer_id=l.customer_id)
        or strpos(lower(coalesce(p.category,'')),term)>0
        or exists(select 1 from auth.users u left join public.store_customer_profiles cp on cp.user_id=u.id where u.id=l.customer_id and strpos(lower(concat_ws(' ',cp.full_name,cp.phone,u.email,u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name')),term)>0)
        or exists(select 1 from public.store_orders o where o.customer_user_id=l.customer_id and strpos(lower(o.public_order_number),term)>0))
    order by coalesce(p.pinned,false) desc,l.created_at desc,l.id desc
    limit 51 offset greatest(0,least(coalesce(p_offset,0),100000))
  )
  select c.customer_id,c.sender,extensions.pgp_sym_decrypt(c.body_ciphertext,key_value),c.created_at,c.pin_flag,c.archive_flag,c.tag,c.closed_flag,c.blocked_flag,
    (select count(*) from public.store_support_messages m where m.customer_id=c.customer_id and m.sender='customer' and (c.read_at is null or (m.created_at,m.id)>(c.read_at,c.read_id))),
    c.context_ciphertext is not null
  from candidates c order by c.pin_flag desc,c.created_at desc,c.id desc;
end;
$$;
revoke all on function private.support_inbox_v2_impl(integer,text,text) from public,anon,authenticated;
grant execute on function private.support_inbox_v2_impl(integer,text,text) to authenticated;
create function public.support_inbox_v2(p_offset integer default 0,p_filter text default 'all',p_search text default '')
returns table(customer_id uuid,sender text,body text,created_at timestamptz,pinned boolean,archived boolean,category text,closed boolean,blocked boolean,unread_count bigint,product_inquiry boolean)
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select * from private.support_inbox_v2_impl(p_offset,p_filter,p_search); $$;
revoke all on function public.support_inbox_v2(integer,text,text) from public,anon;
grant execute on function public.support_inbox_v2(integer,text,text) to authenticated;

create function private.support_inbox_unread_impl()
returns bigint language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required' using errcode = '42501'; end if;
  return (select count(*) from public.store_support_messages m left join private.support_inbox_preferences p on p.customer_id=m.customer_id
    where m.sender='customer' and not coalesce(p.archived,false) and (p.read_at is null or (m.created_at,m.id)>(p.read_at,p.read_id)));
end;
$$;
revoke all on function private.support_inbox_unread_impl() from public,anon,authenticated;
grant execute on function private.support_inbox_unread_impl() to authenticated;
create function public.support_inbox_unread()
returns bigint language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_inbox_unread_impl(); $$;
revoke all on function public.support_inbox_unread() from public,anon;
grant execute on function public.support_inbox_unread() to authenticated;
