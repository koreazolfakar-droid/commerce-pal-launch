-- Customer unread count for the storefront's chat entry points (2026-12-13).
--
-- Additive only: one read-only function pair, no table, column, policy or data change.
-- The storefront asks it once when a page opens and when the customer returns to the
-- tab, so a reply from the store team can show as a dot without opening the chat.
--
-- A support message counts as unread when it is newer than both the customer's read
-- cursor and the customer's own latest message: writing a message means the customer
-- has seen everything before it. Capped at 99 so the query stays bounded.
create function private.support_customer_unread()
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  viewer uuid := auth.uid();
  read_at timestamptz;
  read_id uuid;
  own_at timestamptz;
  own_id uuid;
  unread integer;
begin
  if viewer is null
    or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true'
    or not private.support_thread_enabled()
  then
    return 0;
  end if;

  select s.customer_read_at, s.customer_read_id
    into read_at, read_id
    from public.store_support_signals s
   where s.customer_id = viewer;

  select m.created_at, m.id
    into own_at, own_id
    from public.store_support_messages m
   where m.customer_id = viewer and m.sender = 'customer'
   order by m.created_at desc, m.id desc
   limit 1;

  if own_at is not null and (read_at is null or (own_at, own_id) > (read_at, read_id)) then
    read_at := own_at;
    read_id := own_id;
  end if;

  select count(*)::integer
    into unread
    from (
      select 1
        from public.store_support_messages m
       where m.customer_id = viewer
         and m.sender = 'support'
         and (read_at is null or (m.created_at, m.id) > (read_at, read_id))
       limit 99
    ) recent;

  return unread;
end;
$$;
revoke all on function private.support_customer_unread() from public, anon, authenticated;
grant execute on function private.support_customer_unread() to authenticated;

create function public.support_customer_unread()
returns integer
language sql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$ select private.support_customer_unread(); $$;
revoke all on function public.support_customer_unread() from public, anon;
grant execute on function public.support_customer_unread() to authenticated;
