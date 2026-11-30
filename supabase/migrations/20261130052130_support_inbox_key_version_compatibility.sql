-- Preserve inbox reads/search on both pre-rotation and rotated installations.
-- If rotation is installed later, the rotation candidate installs the same definition.
do $inbox_patch$
begin
  if to_regprocedure('private.store_support_key(integer)') is not null and to_regprocedure('private.support_inbox_v2_impl(integer,text,text)') is not null then
    execute $definition$
create or replace function private.support_inbox_v2_impl(p_offset integer,p_filter text,p_search text)
returns table(customer_id uuid,sender text,body text,created_at timestamptz,pinned boolean,archived boolean,category text,closed boolean,blocked boolean,unread_count bigint,product_inquiry boolean)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare term text := lower(btrim(coalesce(p_search,'')));
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required' using errcode = '42501'; end if;
  if p_filter is null or p_filter not in ('all','needs_reply','unread','open','closed','archived','blocked','pinned','vip') or char_length(term)>100 then raise exception 'Invalid inbox filter' using errcode = '22023'; end if;
  return query
  with latest as (
    select distinct on (m.customer_id) m.customer_id,m.id,m.sender,m.body_ciphertext,m.created_at,m.context_ciphertext,m.key_version
    from public.store_support_messages m order by m.customer_id,m.created_at desc,m.id desc
  ), recent_search as materialized (
    select m.customer_id,m.body_ciphertext,m.context_ciphertext,m.key_version from public.store_support_messages m
    where char_length(term)>=2 order by m.created_at desc,m.id desc limit 1000
  ), matched as materialized (
    select distinct m.customer_id from recent_search m
    where strpos(lower(extensions.pgp_sym_decrypt(m.body_ciphertext,private.store_support_key(m.key_version))),term)>0
       or (m.context_ciphertext is not null and strpos(lower(extensions.pgp_sym_decrypt(m.context_ciphertext,private.store_support_key(m.key_version))),term)>0)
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
  select c.customer_id,c.sender,extensions.pgp_sym_decrypt(c.body_ciphertext,private.store_support_key(c.key_version)),c.created_at,c.pin_flag,c.archive_flag,c.tag,c.closed_flag,c.blocked_flag,
    (select count(*) from public.store_support_messages m where m.customer_id=c.customer_id and m.sender='customer' and (c.read_at is null or (m.created_at,m.id)>(c.read_at,c.read_id))),
    c.context_ciphertext is not null
  from candidates c order by c.pin_flag desc,c.created_at desc,c.id desc;
end;
$$;
$definition$;
  end if;
end;
$inbox_patch$;
