-- PRODUCTION RECORD ONLY (repository sync added 2026-12-25, finding CSC-02).
-- Production already ran this migration: supabase_migrations.schema_migrations version 20261129213455, name support_chat_key_rotation_v2.
-- DO NOT re-apply it to production by hand. It is NOT idempotent: it creates tables/functions and rotates the support chat key (v1 -> v2).
-- `supabase db push` skips it because the version is already recorded in production.
-- Everything after the marker line below is copied byte-for-byte from production's
-- schema_migrations.statements for this version (md5 878d121421865dc8d7cdaecc0eb9b914); do not edit it.
-- e2e/helpers/prepare-commerce-stack.mjs leaves it out of the CI stack, because
-- e2e/dashboard-commerce-acceptance.mjs installs the docs/ candidates itself to test the pre/post rollout states.
-- ===== production statement below =====
-- REVIEW CANDIDATE ONLY: do not execute in production until integration tests pass.
-- Existing OpenPGP AES-256 format remains unchanged; this is not E2EE.
begin;
set local lock_timeout = '5s';
lock table public.store_support_messages in access exclusive mode;
-- The media candidate still uses v1 without a version column. Do not silently
-- activate this migration on a database with that separate feature installed.
do $$
begin
  if to_regclass('private.store_support_media') is not null then
    raise exception 'Support media key-version migration required first';
  end if;
  perform private.store_support_key();
end;
$$;
create table private.store_support_key_state (
  singleton boolean primary key default true check (singleton),
  active_version integer not null check (active_version >= 1)
);
alter table private.store_support_key_state enable row level security;
revoke all on private.store_support_key_state from public, anon, authenticated, service_role;
insert into private.store_support_key_state(singleton,active_version) values (true,1);
alter table public.store_support_messages drop constraint store_support_messages_key_version_check;
alter table public.store_support_messages add constraint store_support_messages_key_version_check check (key_version >= 1);
-- Require every future writer to choose a version explicitly.
alter table public.store_support_messages alter column key_version drop default;

create function private.store_support_key(p_version integer)
returns text language plpgsql stable security invoker set search_path = pg_catalog, pg_temp
as $$
declare key_value text;
begin
  if p_version is null or p_version < 1 then raise exception 'Support encryption key unavailable'; end if;
  select decrypted_secret into strict key_value from vault.decrypted_secrets
    where name = 'space_call_support_chat_v' || p_version::text;
  if key_value is null or key_value !~ '^[0-9a-f]{64}$' then
    raise exception 'Support encryption key unavailable';
  end if;
  return key_value;
end;
$$;
revoke all on function private.store_support_key(integer) from public, anon, authenticated, service_role;
create function private.store_support_active_key_version()
returns integer language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select active_version from private.store_support_key_state where singleton; $$;
revoke all on function private.store_support_active_key_version() from public, anon, authenticated, service_role;

-- Operator-only. The key is never returned, and all old versions are retained.
create function private.rotate_store_support_key()
returns integer language plpgsql volatile security invoker set search_path = pg_catalog, pg_temp
as $$
declare next_version integer;
begin
  select active_version + 1 into strict next_version from private.store_support_key_state
    where singleton for update;
  perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'),
    'space_call_support_chat_v' || next_version::text, 'Support chat encryption key', null);
  update private.store_support_key_state set active_version = next_version where singleton;
  return next_version;
end;
$$;
revoke all on function private.rotate_store_support_key() from public, anon, authenticated, service_role;

create or replace function private.send_store_support_message_impl(p_customer_id uuid, p_sender text, p_body text)
returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare body_text text := btrim(p_body);
  active_version integer;
  encryption_key text;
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
  active_version := private.store_support_active_key_version();
  encryption_key := private.store_support_key(active_version);
  insert into public.store_support_messages(customer_id, sender, body_ciphertext, key_version)
  values (p_customer_id, p_sender, extensions.pgp_sym_encrypt(body_text, encryption_key, 'cipher-algo=aes256, compress-algo=0, disable-mdc=0'), active_version);
end;
$$;

create or replace function private.send_store_support_product_impl(p_customer_id uuid, p_sender text, p_body text, p_product_id uuid, p_variant_id uuid)
returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare body_text text := btrim(p_body);
  active_version integer;
  encryption_key text;
  snapshot jsonb;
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
  -- Reconstruct all persisted fields from the published catalog, never from client JSON.
  select jsonb_build_object(
    'product_id', p.id, 'variant_id', v.id, 'handle', p.handle,
    'title', left(p.title, 300), 'title_ar', left(p.title_ar, 300),
    'image', left(coalesce(v.image_url, (select i.url from public.store_product_images i where i.product_id = p.id order by i.is_primary desc, i.sort_order, i.id limit 1)), 2048),
    'price', coalesce(v.price, p.base_price), 'compare_at', case when v.id is null then p.compare_at_price else v.compare_at_price end,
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
  active_version := private.store_support_active_key_version();
  encryption_key := private.store_support_key(active_version);
  insert into public.store_support_messages(customer_id, sender, body_ciphertext, context_ciphertext, key_version)
  values (p_customer_id, p_sender,
    extensions.pgp_sym_encrypt(body_text, encryption_key, 'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),
    extensions.pgp_sym_encrypt(snapshot::text, encryption_key, 'cipher-algo=aes256, compress-algo=0, disable-mdc=0'), active_version);
end;
$$;

create or replace function private.read_store_support_messages_impl(p_customer_id uuid, p_offset integer)
returns table(id uuid, customer_id uuid, sender text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or p_customer_id is null or not (
    (auth.uid() = p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true')
    or private.is_dashboard_staff()
  ) then
    raise exception 'support conversation access denied' using errcode = '42501';
  end if;
  return query select m.id, m.customer_id, m.sender,
    extensions.pgp_sym_decrypt(m.body_ciphertext, private.store_support_key(m.key_version)), m.created_at
    from (
      select s.id, s.customer_id, s.sender, s.body_ciphertext, s.key_version, s.created_at
      from public.store_support_messages s where s.customer_id = p_customer_id
      order by s.created_at desc, s.id desc
      limit 50 offset greatest(0, least(coalesce(p_offset, 0), 100000))
    ) m order by m.created_at desc, m.id desc;
end;
$$;

create or replace function private.list_store_support_inbox_impl(p_offset integer)
returns table(customer_id uuid, sender text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then
    raise exception 'dashboard staff required' using errcode = '42501';
  end if;
  return query select latest.customer_id, latest.sender,
    extensions.pgp_sym_decrypt(latest.body_ciphertext, private.store_support_key(latest.key_version)), latest.created_at
    from (
      select last_message.* from (
        select distinct on (m.customer_id) m.customer_id, m.sender, m.body_ciphertext, m.key_version, m.created_at, m.id
        from public.store_support_messages m
        order by m.customer_id, m.created_at desc, m.id desc
      ) last_message
      order by last_message.created_at desc, last_message.id desc
      limit 51 offset greatest(0, least(coalesce(p_offset, 0), 100000))
    ) latest order by latest.created_at desc, latest.id desc;
end;
$$;

create or replace function private.read_store_support_messages_v2_impl(p_customer_id uuid, p_offset integer)
returns table(id uuid, customer_id uuid, sender text, body text, created_at timestamptz, product_context jsonb)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or p_customer_id is null or not (
    (auth.uid() = p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true')
    or private.is_dashboard_staff()
  ) then raise exception 'support conversation access denied' using errcode = '42501'; end if;
  return query select r.id, r.customer_id, r.sender, r.body, r.created_at,
    case when m.context_ciphertext is not null then
      extensions.pgp_sym_decrypt(m.context_ciphertext, private.store_support_key(m.key_version))::jsonb else null end
  from private.read_store_support_messages_impl(p_customer_id, p_offset) r
  join public.store_support_messages m on m.id = r.id and m.customer_id = p_customer_id
  order by r.created_at desc, r.id desc;
end;
$$;

-- Preserve existing API ACLs and signatures. Do not publish keys through RPCs.
-- The original no-argument helper remains v1 for recovery/legacy diagnostics.
revoke all on function private.store_support_key() from public, anon, authenticated, service_role;

-- Operator-only bounded migration of legacy messages. Each row's two ciphertexts
-- and version are replaced atomically. A corrupt row aborts the entire batch.
-- No plaintext is returned. Old keys must NOT be deleted while backups need them.
create function private.rekey_store_support_messages(p_limit integer)
returns integer language plpgsql volatile security invoker set search_path = pg_catalog, pg_temp
as $$
declare target_version integer; target_key text; changed integer;
begin
  if p_limit is null or p_limit not between 1 and 500 then raise exception 'Invalid batch size'; end if;
  select active_version into strict target_version from private.store_support_key_state where singleton for share;
  target_key := private.store_support_key(target_version);
  with batch as (
    select id from public.store_support_messages
    where key_version < target_version
    order by created_at, id limit p_limit for update skip locked
  )
  update public.store_support_messages m set
    body_ciphertext = extensions.pgp_sym_encrypt(
      extensions.pgp_sym_decrypt(m.body_ciphertext, private.store_support_key(m.key_version)),
      target_key, 'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),
    context_ciphertext = case when m.context_ciphertext is null then null else
      extensions.pgp_sym_encrypt(
        extensions.pgp_sym_decrypt(m.context_ciphertext, private.store_support_key(m.key_version)),
        target_key, 'cipher-algo=aes256, compress-algo=0, disable-mdc=0') end,
    key_version = target_version
  from batch where m.id = batch.id;
  get diagnostics changed = row_count;
  return changed;
end;
$$;
revoke all on function private.rekey_store_support_messages(integer) from public, anon, authenticated, service_role;
-- First rotation creates v2 and switches future writes; existing v1 rows still read.
do $$ begin perform private.rotate_store_support_key(); end; $$;

-- Production activation: verify the new key and all legacy ciphertexts
-- before committing. No user content or secret is returned.
do $$
declare v integer; sample text := 'space-call-key-rotation-self-test'; k text;
begin
  v := private.store_support_active_key_version();
  if v is distinct from 2 then raise exception 'Unexpected active key version'; end if;
  k := private.store_support_key(v);
  if k = private.store_support_key(1) then raise exception 'Key separation failed'; end if;
  if extensions.pgp_sym_decrypt(extensions.pgp_sym_encrypt(sample,k,'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),k) is distinct from sample then
    raise exception 'New key round-trip failed';
  end if;
  if exists (select 1 from public.store_support_messages m where extensions.pgp_sym_decrypt(m.body_ciphertext,private.store_support_key(m.key_version)) is null or (m.context_ciphertext is not null and extensions.pgp_sym_decrypt(m.context_ciphertext,private.store_support_key(m.key_version))::jsonb is null)) then
    raise exception 'Legacy ciphertext validation failed';
  end if;
  if exists (select 1 from pg_roles r cross join (values ('private.store_support_key(integer)'),('private.store_support_key()'),('private.store_support_active_key_version()'),('private.rotate_store_support_key()'),('private.rekey_store_support_messages(integer)')) f(signature) where r.rolname in ('anon','authenticated','service_role') and has_function_privilege(r.rolname,f.signature,'EXECUTE')) then
    raise exception 'Unexpected key-management privilege';
  end if;
end;
$$;
commit;
