-- Keep the legacy RPCs and ciphertext format. Switch to the new thread only
-- after its client and database release checks pass.
set local lock_timeout = '5s';

create table private.support_thread_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
alter table private.support_thread_settings enable row level security;
revoke all on private.support_thread_settings from public, anon, authenticated, service_role;
insert into private.support_thread_settings default values;

alter table public.store_support_messages
  add column reply_to_message_id uuid references public.store_support_messages(id) on delete set null,
  add column author_id uuid,
  add column client_request_id uuid,
  add constraint support_message_request_has_author check (client_request_id is null or author_id is not null),
  add constraint support_message_cannot_reply_to_self check (reply_to_message_id is distinct from id);

create unique index store_support_messages_request_idx on public.store_support_messages
  (customer_id, sender, author_id, client_request_id) where client_request_id is not null;
create index store_support_messages_reply_idx on public.store_support_messages
  (reply_to_message_id) where reply_to_message_id is not null;

create function private.support_thread_enabled() returns boolean
language sql stable security invoker set search_path = pg_catalog, pg_temp as $$
  select coalesce((select enabled from private.support_thread_settings where singleton),false)
$$;

-- Production has versioned keys. Fresh installations may still be on v1.
-- Resolve the original Vault helpers without exposing keys to API roles.
create function private.support_thread_key(p_version integer) returns text
language plpgsql stable security invoker set search_path = pg_catalog, pg_temp as $$
begin
  if to_regprocedure('private.store_support_key(integer)') is not null then
    return private.store_support_key(p_version);
  end if;
  if p_version = 1 then return private.store_support_key(); end if;
  raise exception 'Support encryption key unavailable';
end;
$$;

create function private.write_support_thread_message(
  p_customer_id uuid, p_sender text, p_body text, p_product_id uuid, p_variant_id uuid,
  p_author_id uuid, p_request_id uuid, p_reply_to_id uuid
) returns jsonb language plpgsql volatile security invoker set search_path = pg_catalog, pg_temp as $$
declare
  body_text text := btrim(p_body);
  active_version integer := 1;
  encryption_key text;
  snapshot jsonb;
  message_id uuid;
  message_at timestamptz;
begin
  if auth.uid() is null or p_customer_id is null or p_sender is null or p_sender not in ('customer','support')
    or (p_sender = 'customer' and (auth.uid() is distinct from p_customer_id or coalesce(auth.jwt()->>'is_anonymous','false') = 'true'))
    or (p_sender = 'support' and not private.is_dashboard_staff()) then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;

  -- Keep the existing rate-limit lock across legacy, product and V2 sends.
  perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text || ':' || p_sender, 61029));
  if p_request_id is not null then
    select m.id, m.created_at into message_id, message_at from public.store_support_messages m
    where m.customer_id = p_customer_id and m.sender = p_sender
      and m.author_id = p_author_id and m.client_request_id = p_request_id;
    if found then return jsonb_build_object('id',message_id,'created_at',message_at); end if;
  end if;
  if p_reply_to_id is not null and not exists (
    select 1 from public.store_support_messages m where m.id = p_reply_to_id and m.customer_id = p_customer_id
  ) then
    raise exception 'Reply target unavailable' using errcode = '22023';
  end if;

  if body_text is null or char_length(body_text) not between 1 and 2000
      or body_text !~ '[^[:space:]]' or octet_length(body_text) > 8000 then
    raise exception 'Invalid support message length' using errcode = '22023';
  end if;
  if p_sender = 'support' and not exists (
    select 1 from public.store_support_messages m where m.customer_id = p_customer_id and m.sender = 'customer'
  ) then
    raise exception 'customer conversation not found';
  end if;
  if (select count(*) from public.store_support_messages m
      where m.customer_id = p_customer_id and m.sender = p_sender
        and m.created_at >= now() - interval '1 minute') >= (case when p_sender = 'customer' then 8 else 30 end) then
    raise exception 'Too many messages. Please try again in a minute.';
  end if;
  if p_sender = 'customer' and (select count(*) from public.store_support_messages m
      where m.customer_id = p_customer_id and m.sender = 'customer'
        and m.created_at >= now() - interval '24 hours') >= 100 then
    raise exception 'Daily support message limit reached.';
  end if;

  if p_product_id is not null then
    -- All commerce fields continue to come from the published catalog.
    select jsonb_build_object(
      'product_id', p.id, 'variant_id', v.id, 'handle', p.handle,
      'title', left(p.title, 300), 'title_ar', left(p.title_ar, 300),
      'image', left(coalesce(v.image_url, (select i.url from public.store_product_images i
        where i.product_id = p.id order by i.is_primary desc, i.sort_order, i.id limit 1)), 2048),
      'price', coalesce(v.price, p.base_price),
      'compare_at', case when v.id is null then p.compare_at_price else v.compare_at_price end,
      'currency', p.currency, 'variant', left(v.title, 300),
      'options', coalesce(v.options, '{}'::jsonb),
      'available', case when v.id is not null then (not v.track_inventory or v.allow_backorder or v.stock_quantity > 0)
        else (not p.track_inventory or p.allow_backorder or p.stock_quantity > 0) end,
      'brand', left(b.name, 200), 'category', left(c.name, 200)
    ) into snapshot
    from public.store_products p
    left join lateral (
      select sv.* from public.store_product_variants sv
      where sv.product_id = p.id and sv.is_active and (p_variant_id is null or sv.id = p_variant_id)
      order by sv.sort_order, sv.id limit 1
    ) v on true
    left join public.cms_brands b on b.id = p.brand_id and b.is_visible
    left join public.store_categories c on c.id = p.category_id and c.is_active
    where p.id = p_product_id and p.status = 'active'
      and (p.published_at is null or p.published_at <= now())
      and (p_variant_id is null or v.id = p_variant_id);
    if snapshot is null then raise exception 'Product or variant unavailable' using errcode = '22023'; end if;
    if octet_length(snapshot::text) > 12000 then raise exception 'Product context too large' using errcode = '22023'; end if;
  elsif p_variant_id is not null then
    raise exception 'Product or variant unavailable' using errcode = '22023';
  end if;

  if to_regprocedure('private.store_support_active_key_version()') is not null then
    active_version := private.store_support_active_key_version();
  end if;
  encryption_key := private.support_thread_key(active_version);
  insert into public.store_support_messages (
    customer_id, sender, body_ciphertext, context_ciphertext, key_version, author_id, client_request_id, reply_to_message_id
  ) values (
    p_customer_id, p_sender,
    extensions.pgp_sym_encrypt(body_text, encryption_key, 'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),
    case when snapshot is not null then
      extensions.pgp_sym_encrypt(snapshot::text, encryption_key, 'cipher-algo=aes256, compress-algo=0, disable-mdc=0') end,
    active_version, p_author_id, p_request_id, p_reply_to_id
  ) returning id, created_at into message_id, message_at;
  return jsonb_build_object('id',message_id,'created_at',message_at);
end;
$$;

create or replace function private.send_store_support_message_impl(p_customer_id uuid, p_sender text, p_body text)
returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform private.write_support_thread_message(p_customer_id,p_sender,p_body,null,null,null,null,null);
end;
$$;

create or replace function private.send_store_support_product_impl(
  p_customer_id uuid, p_sender text, p_body text, p_product_id uuid, p_variant_id uuid
) returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
begin
  if p_product_id is null then raise exception 'Product or variant unavailable' using errcode = '22023'; end if;
  perform private.write_support_thread_message(p_customer_id,p_sender,p_body,p_product_id,p_variant_id,null,null,null);
end;
$$;

create function private.send_store_support_thread_message_impl(
  p_customer_id uuid, p_sender text, p_body text, p_viewer_id uuid, p_request_id uuid,
  p_reply_to_id uuid, p_product_id uuid, p_variant_id uuid
) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if auth.uid() is null or auth.uid() is distinct from p_viewer_id then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
  if not private.support_thread_enabled() then raise exception 'Support thread unavailable' using errcode = '55000'; end if;
  if p_request_id is null then raise exception 'Missing message request ID' using errcode = '22023'; end if;
  return private.write_support_thread_message(
    p_customer_id,p_sender,p_body,p_product_id,p_variant_id,p_viewer_id,p_request_id,p_reply_to_id
  );
end;
$$;

create table private.support_message_receipts (
  message_id uuid primary key references public.store_support_messages(id) on delete cascade,
  delivered_at timestamptz not null,
  read_at timestamptz
);
alter table private.support_message_receipts enable row level security;
revoke all on private.support_message_receipts from public, anon, authenticated, service_role;

create function private.read_store_support_thread_impl(p_customer_id uuid, p_direction text, p_anchor_id uuid)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  anchor_at timestamptz;
  message_ids uuid[];
  older_count integer;
  newer_count integer;
  result jsonb;
  first_id uuid;
  last_id uuid;
  first_at timestamptz;
  last_at timestamptz;
begin
  if auth.uid() is null or p_customer_id is null or not (
    (auth.uid() = p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true')
    or private.is_dashboard_staff()
  ) then raise exception 'support conversation access denied' using errcode = '42501'; end if;
  if not private.support_thread_enabled() then return null; end if;

  if p_direction is null or p_direction not in ('latest','older','newer','around')
    or (p_direction = 'latest') is distinct from (p_anchor_id is null) then
    raise exception 'Invalid support history cursor' using errcode = '22023';
  end if;
  if p_anchor_id is not null then
    select m.created_at into anchor_at from public.store_support_messages m
      where m.customer_id = p_customer_id and m.id = p_anchor_id;
    if not found then raise exception 'Support history cursor unavailable' using errcode = '22023'; end if;
  end if;
  if p_direction = 'latest' then
    message_ids := array(select m.id from public.store_support_messages m where m.customer_id = p_customer_id
      order by m.created_at desc, m.id desc limit 50);
  else
    older_count := case p_direction when 'older' then 50 when 'around' then 24 else 0 end;
    newer_count := case p_direction when 'newer' then 50 when 'around' then 25 else 0 end;
    message_ids := array(select m.id from public.store_support_messages m where m.customer_id = p_customer_id
        and (m.created_at,m.id) < (anchor_at,p_anchor_id) order by m.created_at desc, m.id desc limit older_count)
      || case when p_direction = 'around' then array[p_anchor_id] else array[]::uuid[] end
      || array(select m.id from public.store_support_messages m where m.customer_id = p_customer_id
        and (m.created_at,m.id) > (anchor_at,p_anchor_id) order by m.created_at, m.id limit newer_count);
  end if;

  -- Hydrate only the bounded window; quote content is derived at read time
  -- from an authorized original and is never duplicated in storage.
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,'customer_id',m.customer_id,'sender',m.sender,'created_at',m.created_at,
    'body',extensions.pgp_sym_decrypt(m.body_ciphertext,private.support_thread_key(m.key_version)),
    'product_context',case when m.context_ciphertext is not null then
      extensions.pgp_sym_decrypt(m.context_ciphertext,private.support_thread_key(m.key_version))::jsonb end,
    'delivered_at',receipt.delivered_at,'read_at',receipt.read_at,
    'client_request_id',case when m.author_id = auth.uid() then m.client_request_id end,
    'reply_to_message_id',m.reply_to_message_id,
    'reply_preview',case when original.id is not null then jsonb_build_object(
      'sender',original.sender,
      'body',left(btrim(regexp_replace(extensions.pgp_sym_decrypt(original.body_ciphertext,
        private.support_thread_key(original.key_version)), '[[:space:]]+', ' ', 'g')), 161),
      'product_title',product.context->>'title',
      'product_title_ar',product.context->>'title_ar'
    ) end
  ) order by m.created_at,m.id), '[]'::jsonb) into result
  from unnest(message_ids) chosen(id)
  join public.store_support_messages m on m.id = chosen.id and m.customer_id = p_customer_id
  left join private.support_message_receipts receipt on receipt.message_id = m.id
  left join public.store_support_messages original on original.id = m.reply_to_message_id and original.customer_id = p_customer_id
  left join lateral (
    select case when original.context_ciphertext is not null then
      extensions.pgp_sym_decrypt(original.context_ciphertext,private.support_thread_key(original.key_version))::jsonb end as context
  ) product on true;
  first_id := (result->0->>'id')::uuid;
  first_at := (result->0->>'created_at')::timestamptz;
  last_id := (result->-1->>'id')::uuid;
  last_at := (result->-1->>'created_at')::timestamptz;
  return jsonb_build_object(
    'messages',result,
    'media_available',to_regprocedure('public.list_support_media_metadata(uuid,text,uuid[])') is not null,
    'has_older',exists (select 1 from public.store_support_messages m where m.customer_id = p_customer_id
      and (m.created_at,m.id) < (coalesce(first_at,anchor_at),coalesce(first_id,p_anchor_id))),
    'has_newer',p_direction <> 'latest' and exists (select 1 from public.store_support_messages m
      where m.customer_id = p_customer_id and (m.created_at,m.id) > (coalesce(last_at,anchor_at),coalesce(last_id,p_anchor_id)))
  );
end;
$$;

create function public.read_store_support_thread(p_customer_id uuid, p_direction text default 'latest', p_anchor_id uuid default null)
returns jsonb language sql stable security invoker set search_path = pg_catalog, pg_temp as $$
  select private.read_store_support_thread_impl(p_customer_id,p_direction,p_anchor_id);
$$;
create function public.send_store_support_thread_message(
  p_customer_id uuid, p_sender text, p_body text, p_viewer_id uuid, p_request_id uuid,
  p_reply_to_id uuid default null, p_product_id uuid default null, p_variant_id uuid default null
) returns jsonb language sql security invoker set search_path = pg_catalog, pg_temp as $$
  select private.send_store_support_thread_message_impl(
    p_customer_id,p_sender,p_body,p_viewer_id,p_request_id,p_reply_to_id,p_product_id,p_variant_id
  );
$$;

revoke all on function private.support_thread_enabled(), private.support_thread_key(integer),
  private.write_support_thread_message(uuid,text,text,uuid,uuid,uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
revoke all on function private.read_store_support_thread_impl(uuid,text,uuid),
  private.send_store_support_thread_message_impl(uuid,text,text,uuid,uuid,uuid,uuid,uuid),
  public.read_store_support_thread(uuid,text,uuid),
  public.send_store_support_thread_message(uuid,text,text,uuid,uuid,uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.read_store_support_thread_impl(uuid,text,uuid),
  private.send_store_support_thread_message_impl(uuid,text,text,uuid,uuid,uuid,uuid,uuid),
  public.read_store_support_thread(uuid,text,uuid),
  public.send_store_support_thread_message(uuid,text,text,uuid,uuid,uuid,uuid,uuid) to authenticated;

-- The publication contains no body, ciphertext, keys, profile fields or draft text.
-- DELETE replication uses an opaque primary key; customer_id is not replica identity.
create table public.store_support_signals (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid unique not null references auth.users(id) on delete cascade,
  revision bigint not null default 0,
  customer_typing_until timestamptz,
  support_typing_until timestamptz,
  customer_read_at timestamptz,
  customer_read_id uuid,
  support_read_at timestamptz,
  support_read_id uuid
);
alter table public.store_support_signals enable row level security;
revoke all on public.store_support_signals from public, anon, authenticated, service_role;
grant select on public.store_support_signals to authenticated;
create policy support_signals_read on public.store_support_signals for select to authenticated using (
  ((select auth.uid()) = customer_id and coalesce((select auth.jwt())->>'is_anonymous','false') <> 'true')
  or (select private.is_dashboard_staff())
);

create function private.support_notify_thread_change() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if private.support_thread_enabled() then
    insert into public.store_support_signals(customer_id,revision) values(new.customer_id,1)
    on conflict(customer_id) do update set revision = public.store_support_signals.revision + 1;
  end if;
  return new;
end;
$$;
revoke all on function private.support_notify_thread_change() from public, anon, authenticated, service_role;
create trigger support_notify_thread_change after insert on public.store_support_messages
for each row execute function private.support_notify_thread_change();

create function private.update_support_signal(p_customer_id uuid, p_sender text, p_read_id uuid, p_typing boolean)
returns void language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare target_at timestamptz;
begin
  if auth.uid() is null or p_customer_id is null or p_sender is null or p_sender not in ('customer','support')
    or (p_sender = 'customer' and (auth.uid() is distinct from p_customer_id or coalesce(auth.jwt()->>'is_anonymous','false') = 'true'))
    or (p_sender = 'support' and not private.is_dashboard_staff())
  then raise exception 'support conversation access denied' using errcode = '42501'; end if;
  if not private.support_thread_enabled() or not exists (select 1 from public.store_support_messages m where m.customer_id = p_customer_id and m.sender = 'customer') then return; end if;
  if p_read_id is not null then
    select m.created_at into target_at from public.store_support_messages m where m.id = p_read_id and m.customer_id = p_customer_id and m.sender <> p_sender;
    if target_at is null then raise exception 'invalid read cursor' using errcode = '22023'; end if;
  end if;
  insert into public.store_support_signals(customer_id) values(p_customer_id) on conflict do nothing;
  if p_sender = 'customer' then
    update public.store_support_signals s set
      customer_typing_until = case when p_typing is null then s.customer_typing_until when p_typing then now() + interval '5 seconds' else null end,
      customer_read_at = case when target_at is not null and (s.customer_read_at is null or (target_at,p_read_id) > (s.customer_read_at,s.customer_read_id)) then target_at else s.customer_read_at end,
      customer_read_id = case when target_at is not null and (s.customer_read_at is null or (target_at,p_read_id) > (s.customer_read_at,s.customer_read_id)) then p_read_id else s.customer_read_id end
    where s.customer_id = p_customer_id and (
      (p_typing is true and (s.customer_typing_until is null or s.customer_typing_until <= now() + interval '2 seconds'))
      or (p_typing is false and s.customer_typing_until is not null)
      or (target_at is not null and (s.customer_read_at is null or (target_at,p_read_id) > (s.customer_read_at,s.customer_read_id))));
  else
    update public.store_support_signals s set
      support_typing_until = case when p_typing is null then s.support_typing_until when p_typing then now() + interval '5 seconds' else null end,
      support_read_at = case when target_at is not null and (s.support_read_at is null or (target_at,p_read_id) > (s.support_read_at,s.support_read_id)) then target_at else s.support_read_at end,
      support_read_id = case when target_at is not null and (s.support_read_at is null or (target_at,p_read_id) > (s.support_read_at,s.support_read_id)) then p_read_id else s.support_read_id end
    where s.customer_id = p_customer_id and (
      (p_typing is true and (s.support_typing_until is null or s.support_typing_until <= now() + interval '2 seconds'))
      or (p_typing is false and s.support_typing_until is not null)
      or (target_at is not null and (s.support_read_at is null or (target_at,p_read_id) > (s.support_read_at,s.support_read_id))));
  end if;
end; $$;
revoke all on function private.update_support_signal(uuid,text,uuid,boolean) from public, anon, authenticated;
grant execute on function private.update_support_signal(uuid,text,uuid,boolean) to authenticated;
create function public.update_support_signal(p_customer_id uuid,p_sender text,p_read_id uuid default null,p_typing boolean default null)
returns void language sql security invoker set search_path = pg_catalog, pg_temp
as $$ select private.update_support_signal(p_customer_id,p_sender,p_read_id,p_typing); $$;
revoke all on function public.update_support_signal(uuid,text,uuid,boolean) from public, anon;
grant execute on function public.update_support_signal(uuid,text,uuid,boolean) to authenticated;


do $$
begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.store_support_signals;
  end if;
end;
$$;

-- Acknowledge concrete message IDs, so fetching the newest page cannot mark
-- earlier unseen/unfetched messages as either read or delivered.
create function private.ack_support_messages_impl(
  p_customer_id uuid,p_sender text,p_message_ids uuid[],p_read boolean
) returns void language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  message_count integer;
  receipt_at timestamptz := clock_timestamp();
begin
  if auth.uid() is null or p_customer_id is null or p_sender is null or p_sender not in ('customer','support')
    or (p_sender = 'customer' and (auth.uid() is distinct from p_customer_id or coalesce(auth.jwt()->>'is_anonymous','false') = 'true'))
    or (p_sender = 'support' and not private.is_dashboard_staff())
  then raise exception 'support conversation access denied' using errcode = '42501'; end if;
  if not private.support_thread_enabled() then return; end if;
  if p_read is null or p_message_ids is null or cardinality(p_message_ids) not between 1 and 50
    or array_ndims(p_message_ids) <> 1 then
    raise exception 'Invalid support receipts' using errcode = '22023';
  end if;
  select count(*) into message_count from public.store_support_messages m
    where m.id = any(p_message_ids) and m.customer_id = p_customer_id and m.sender <> p_sender;
  if message_count <> cardinality(p_message_ids) then
    raise exception 'Invalid support receipts' using errcode = '22023';
  end if;

  insert into private.support_message_receipts as existing(message_id,delivered_at,read_at)
    select id,receipt_at,case when p_read then receipt_at end from unnest(p_message_ids) ids(id) order by id
  on conflict(message_id) do update set read_at = excluded.read_at
    where p_read and existing.read_at is null;
  if found then
    insert into public.store_support_signals(customer_id,revision) values(p_customer_id,1)
    on conflict(customer_id) do update set revision = public.store_support_signals.revision + 1;
  end if;
end;
$$;

create function public.ack_support_messages(p_customer_id uuid,p_sender text,p_message_ids uuid[],p_read boolean)
returns void language sql security invoker set search_path = pg_catalog, pg_temp as $$
  select private.ack_support_messages_impl(p_customer_id,p_sender,p_message_ids,p_read);
$$;
revoke all on function private.ack_support_messages_impl(uuid,text,uuid[],boolean),
  public.ack_support_messages(uuid,text,uuid[],boolean) from public, anon, authenticated, service_role;
grant execute on function private.ack_support_messages_impl(uuid,text,uuid[],boolean),
  public.ack_support_messages(uuid,text,uuid[],boolean) to authenticated;
