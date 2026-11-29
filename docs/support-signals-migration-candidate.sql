-- Migration candidate. Generate a migration with Supabase CLI and test on isolated DB before deployment.
-- No message content or keys appear in the realtime table.
create table public.store_support_signals (
  customer_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0,
  customer_typing_until timestamptz,
  support_typing_until timestamptz,
  customer_read_at timestamptz,
  customer_read_id uuid,
  support_read_at timestamptz,
  support_read_id uuid
);
alter table public.store_support_signals enable row level security;
revoke all on table public.store_support_signals from public, anon, authenticated;
grant select on table public.store_support_signals to authenticated;
create policy support_signals_read on public.store_support_signals for select to authenticated using (
  ((select auth.uid()) = customer_id and coalesce((select auth.jwt())->>'is_anonymous','false') <> 'true')
  or (select private.is_dashboard_staff())
);

create function private.support_signal_message_insert() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  insert into public.store_support_signals(customer_id, revision) values(new.customer_id, 1)
  on conflict(customer_id) do update set revision = public.store_support_signals.revision + 1;
  return new;
end; $$;
revoke all on function private.support_signal_message_insert() from public, anon, authenticated;
create trigger support_signal_after_message after insert on public.store_support_messages
for each row execute function private.support_signal_message_insert();

create function private.update_support_signal(p_customer_id uuid, p_sender text, p_read_id uuid, p_typing boolean)
returns void language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare target_at timestamptz;
begin
  if auth.uid() is null or p_customer_id is null or p_sender is null or p_sender not in ('customer','support')
    or (p_sender = 'customer' and (auth.uid() is distinct from p_customer_id or coalesce(auth.jwt()->>'is_anonymous','false') = 'true'))
    or (p_sender = 'support' and not private.is_dashboard_staff())
  then raise exception 'support conversation access denied' using errcode = '42501'; end if;
  if not exists (select 1 from public.store_support_messages m where m.customer_id = p_customer_id and m.sender = 'customer') then return; end if;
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

-- Only opt-in metadata table, never the encrypted messages table.
do $$ begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') and
    not exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'store_support_signals') then
    alter publication supabase_realtime add table public.store_support_signals;
  end if;
end $$;
