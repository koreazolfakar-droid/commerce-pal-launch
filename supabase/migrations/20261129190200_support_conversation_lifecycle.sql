-- Chat-only moderation and conversation lifecycle; no change to shopping accounts.
create table private.support_conversation_state (
  customer_id uuid primary key references auth.users(id) on delete cascade,
  closure_id uuid,
  blocked_at timestamptz,
  blocked_by uuid references auth.users(id) on delete set null
);
create table private.support_conversation_closures (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  closed_at timestamptz not null default now(),
  closed_by text not null check (closed_by in ('customer','support')),
  rating smallint check (rating between 1 and 5),
  rated_at timestamptz
);
create index support_closures_customer_idx on private.support_conversation_closures(customer_id, closed_at desc);
alter table private.support_conversation_state enable row level security;
alter table private.support_conversation_closures enable row level security;
revoke all on private.support_conversation_state, private.support_conversation_closures from public, anon, authenticated;

-- Single lock namespace for lifecycle operations and all message inserts.
create function private.guard_support_conversation_write()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare state_row private.support_conversation_state%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.customer_id::text, 61030));
  select * into state_row from private.support_conversation_state where customer_id = new.customer_id;
  if state_row.blocked_at is not null then
    raise exception 'Support conversation blocked' using errcode = '42501';
  end if;
  if state_row.closure_id is not null then
    raise exception 'Support conversation closed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_support_conversation_write() from public, anon, authenticated;
create trigger guard_support_conversation_message before insert on public.store_support_messages
for each row execute function private.guard_support_conversation_write();

-- Existing optional media deployments also prevent new upload queues.
do $$
begin
  if to_regclass('private.store_support_media') is not null then
    execute 'create trigger guard_support_conversation_media before insert on private.store_support_media for each row execute function private.guard_support_conversation_write()';
  end if;
end;
$$;

create function private.support_conversation_lifecycle_impl(p_customer_id uuid, p_action text, p_closure_id uuid, p_rating integer)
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
  if p_action = 'rate' and not coalesce(owner_access, false) then
    raise exception 'Customer rating required' using errcode = '42501';
  end if;
  if p_action <> 'read' then
    perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text, 61030));
    if not exists (select 1 from public.store_support_messages where customer_id = p_customer_id and sender = 'customer') then
      raise exception 'Customer conversation not found' using errcode = '22023';
    end if;
    insert into private.support_conversation_state(customer_id) values (p_customer_id) on conflict do nothing;
    select * into state_row from private.support_conversation_state where customer_id = p_customer_id;
    if p_action = 'block' then
      update private.support_conversation_state set blocked_at = coalesce(blocked_at, now()), blocked_by = coalesce(blocked_by, actor) where customer_id = p_customer_id;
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
revoke all on function private.support_conversation_lifecycle_impl(uuid,text,uuid,integer) from public, anon, authenticated;
grant execute on function private.support_conversation_lifecycle_impl(uuid,text,uuid,integer) to authenticated;
create function public.support_conversation_lifecycle(p_customer_id uuid, p_action text default 'read', p_closure_id uuid default null, p_rating integer default null)
returns jsonb language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.support_conversation_lifecycle_impl(p_customer_id,p_action,p_closure_id,p_rating); $$;
revoke all on function public.support_conversation_lifecycle(uuid,text,uuid,integer) from public, anon;
grant execute on function public.support_conversation_lifecycle(uuid,text,uuid,integer) to authenticated;
