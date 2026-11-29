-- Native private customer support, with no anonymous table access.
create table public.store_support_messages (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  sender text not null check (sender in ('customer', 'support')),
  body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]' and octet_length(body) <= 8000),
  created_at timestamptz not null default now()
);
create index store_support_messages_conversation_idx on public.store_support_messages(customer_id, created_at desc, id desc);
create index store_support_messages_rate_idx on public.store_support_messages(customer_id, sender, created_at desc);
alter table public.store_support_messages enable row level security;
revoke all on table public.store_support_messages from public, anon, authenticated;
grant select on table public.store_support_messages to authenticated;
grant insert (customer_id, sender, body) on table public.store_support_messages to authenticated;

create policy store_support_messages_read on public.store_support_messages
for select to authenticated using (
  ((select auth.uid()) = customer_id and coalesce((select auth.jwt())->>'is_anonymous', 'false') <> 'true')
  or (select private.is_dashboard_staff())
);
create policy store_support_messages_insert on public.store_support_messages
for insert to authenticated with check (
  (sender = 'customer' and (select auth.uid()) = customer_id and coalesce((select auth.jwt())->>'is_anonymous', 'false') <> 'true')
  or (sender = 'support' and (select private.is_dashboard_staff()))
);

-- Invoker retains RLS. Serialize sends to the same conversation and role.
-- Only the database assigns timestamps; customers cannot circumvent rate limits
-- by supplying a timestamp or editing/deleting earlier messages.
create or replace function private.guard_store_support_message()
returns trigger language plpgsql security invoker set search_path = pg_catalog, pg_temp
as $$
begin
  if new.sender = 'customer' and (auth.uid() is distinct from new.customer_id or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true') then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
  if new.sender = 'support' and not private.is_dashboard_staff() then
    raise exception 'support staff required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.customer_id::text || ':' || new.sender, 61029));
  if new.sender = 'support' and not exists (
    select 1 from public.store_support_messages m where m.customer_id = new.customer_id and m.sender = 'customer'
  ) then
    raise exception 'customer conversation not found';
  end if;
  if (select count(*) from public.store_support_messages m
      where m.customer_id = new.customer_id and m.sender = new.sender
        and m.created_at >= now() - interval '1 minute') >= (case when new.sender = 'customer' then 8 else 30 end) then
    raise exception 'Too many messages. Please try again in a minute.';
  end if;
  if new.sender = 'customer' and (select count(*) from public.store_support_messages m
      where m.customer_id = new.customer_id and m.sender = 'customer'
        and m.created_at >= now() - interval '24 hours') >= 100 then
    raise exception 'Daily support message limit reached.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_store_support_message() from public, anon, authenticated;
create trigger guard_store_support_message before insert on public.store_support_messages
for each row execute function private.guard_store_support_message();

create or replace function public.list_store_support_inbox(p_offset integer default 0)
returns table(customer_id uuid, sender text, body text, created_at timestamptz)
language plpgsql stable security invoker set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  return query select latest.customer_id, latest.sender, latest.body, latest.created_at
    from (
      select distinct on (m.customer_id) m.customer_id, m.sender, m.body, m.created_at, m.id
      from public.store_support_messages m
      order by m.customer_id, m.created_at desc, m.id desc
    ) latest
    order by latest.created_at desc, latest.id desc
    limit 51 offset greatest(0, least(coalesce(p_offset, 0), 100000));
end;
$$;
revoke all on function public.list_store_support_inbox(integer) from public, anon;
grant execute on function public.list_store_support_inbox(integer) to authenticated;
