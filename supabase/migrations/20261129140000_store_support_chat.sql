-- Customer support messages are encrypted before persistence. No plaintext column.
create schema if not exists vault;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists supabase_vault with schema vault;
-- Generate one environment-specific key; never commit or return its value.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'space_call_support_chat_v1') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'space_call_support_chat_v1', 'Support chat encryption key v1', null);
  end if;
end;
$$;

create table public.store_support_messages (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  sender text not null check (sender in ('customer', 'support')),
  body_ciphertext bytea not null check (octet_length(body_ciphertext) between 1 and 9000),
  key_version integer not null default 1 check (key_version = 1),
  created_at timestamptz not null default now()
);
create index store_support_messages_conversation_idx on public.store_support_messages(customer_id, created_at desc, id desc);
create index store_support_messages_rate_idx on public.store_support_messages(customer_id, sender, created_at desc);
alter table public.store_support_messages enable row level security;
revoke all on table public.store_support_messages from public, anon, authenticated;
grant select on table public.store_support_messages to service_role;
create policy store_support_messages_read on public.store_support_messages
for select to authenticated using (
  ((select auth.uid()) = customer_id and coalesce((select auth.jwt())->>'is_anonymous', 'false') <> 'true')
  or (select private.is_dashboard_staff())
);

-- Only these narrowly scoped private routines can access the Vault key.
-- The helper is never granted to API roles. No key or plaintext is logged.
create or replace function private.store_support_key()
returns text language plpgsql stable security invoker set search_path = pg_catalog, pg_temp
as $$
declare key_value text;
begin
  select decrypted_secret into strict key_value from vault.decrypted_secrets where name = 'space_call_support_chat_v1';
  if key_value is null or length(key_value) <> 64 then raise exception 'Support encryption key unavailable'; end if;
  return key_value;
end;
$$;
revoke all on function private.store_support_key() from public, anon, authenticated;

-- SECURITY DEFINER is necessary solely to read the private Vault secret and
-- write the non-client-writable table. Authorization is enforced inside each
-- private routine before touching messages or keys; the public RPCs are invokers.
create or replace function private.send_store_support_message_impl(p_customer_id uuid, p_sender text, p_body text)
returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare body_text text := btrim(p_body);
begin
  if auth.uid() is null or p_customer_id is null or p_sender is null or p_sender not in ('customer','support') then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
  if p_sender = 'customer' and (auth.uid() is distinct from p_customer_id or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true') then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
  if p_sender = 'support' and not private.is_dashboard_staff() then
    raise exception 'support staff required' using errcode = '42501';
  end if;
  if body_text is null or char_length(body_text) not between 1 and 2000 or body_text !~ '[^[:space:]]' or octet_length(body_text) > 8000 then
    raise exception 'Invalid support message length';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text || ':' || p_sender, 61029));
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
  insert into public.store_support_messages(customer_id, sender, body_ciphertext)
  values (p_customer_id, p_sender, extensions.pgp_sym_encrypt(body_text, private.store_support_key(), 'cipher-algo=aes256, compress-algo=0, disable-mdc=0'));
end;
$$;
revoke all on function private.send_store_support_message_impl(uuid,text,text) from public, anon, authenticated;
grant execute on function private.send_store_support_message_impl(uuid,text,text) to authenticated;

create or replace function private.read_store_support_messages_impl(p_customer_id uuid, p_offset integer)
returns table(id uuid, customer_id uuid, sender text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare key_value text;
begin
  if auth.uid() is null or p_customer_id is null or not (
    (auth.uid() = p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true')
    or private.is_dashboard_staff()
  ) then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
  key_value := private.store_support_key();
  return query select m.id, m.customer_id, m.sender,
    extensions.pgp_sym_decrypt(m.body_ciphertext, key_value), m.created_at
    from (
      select s.id, s.customer_id, s.sender, s.body_ciphertext, s.created_at
      from public.store_support_messages s where s.customer_id = p_customer_id
      order by s.created_at desc, s.id desc
      limit 50 offset greatest(0, least(coalesce(p_offset, 0), 100000))
    ) m order by m.created_at desc, m.id desc;
end;
$$;
revoke all on function private.read_store_support_messages_impl(uuid,integer) from public, anon, authenticated;
grant execute on function private.read_store_support_messages_impl(uuid,integer) to authenticated;

create or replace function private.list_store_support_inbox_impl(p_offset integer)
returns table(customer_id uuid, sender text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
declare key_value text;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  key_value := private.store_support_key();
  return query select latest.customer_id, latest.sender,
    extensions.pgp_sym_decrypt(latest.body_ciphertext, key_value), latest.created_at
    from (
      select last_message.* from (
        select distinct on (m.customer_id) m.customer_id, m.sender, m.body_ciphertext, m.created_at, m.id
        from public.store_support_messages m
        order by m.customer_id, m.created_at desc, m.id desc
      ) last_message
      order by last_message.created_at desc, last_message.id desc
      limit 51 offset greatest(0, least(coalesce(p_offset, 0), 100000))
    ) latest order by latest.created_at desc, latest.id desc;
end;
$$;
revoke all on function private.list_store_support_inbox_impl(integer) from public, anon, authenticated;
grant execute on function private.list_store_support_inbox_impl(integer) to authenticated;

create or replace function public.send_store_support_message(p_customer_id uuid, p_sender text, p_body text)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_message_impl(p_customer_id, p_sender, p_body); $$;
create or replace function public.read_store_support_messages(p_customer_id uuid, p_offset integer default 0)
returns table(id uuid, customer_id uuid, sender text, body text, created_at timestamptz)
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select * from private.read_store_support_messages_impl(p_customer_id, p_offset); $$;
create or replace function public.list_store_support_inbox(p_offset integer default 0)
returns table(customer_id uuid, sender text, body text, created_at timestamptz)
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select * from private.list_store_support_inbox_impl(p_offset); $$;
revoke all on function public.send_store_support_message(uuid,text,text) from public, anon;
revoke all on function public.read_store_support_messages(uuid,integer) from public, anon;
revoke all on function public.list_store_support_inbox(integer) from public, anon;
grant execute on function public.send_store_support_message(uuid,text,text) to authenticated;
grant execute on function public.read_store_support_messages(uuid,integer) to authenticated;
grant execute on function public.list_store_support_inbox(integer) to authenticated;
