-- Additive rollout: apply before deploying the new chat clients.
-- Old text RPCs and rows remain unchanged; product snapshots are encrypted separately.
alter table public.store_support_messages add column context_ciphertext bytea
  check (context_ciphertext is null or octet_length(context_ciphertext) between 1 and 13000);

create or replace function private.send_store_support_product_impl(p_customer_id uuid, p_sender text, p_body text, p_product_id uuid, p_variant_id uuid)
returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare body_text text := btrim(p_body);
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
  insert into public.store_support_messages(customer_id, sender, body_ciphertext, context_ciphertext)
  values (p_customer_id, p_sender,
    extensions.pgp_sym_encrypt(body_text, private.store_support_key(), 'cipher-algo=aes256, compress-algo=0, disable-mdc=0'),
    extensions.pgp_sym_encrypt(snapshot::text, private.store_support_key(), 'cipher-algo=aes256, compress-algo=0, disable-mdc=0'));
end;
$$;

revoke all on function private.send_store_support_product_impl(uuid,text,text,uuid,uuid) from public, anon, authenticated;
grant execute on function private.send_store_support_product_impl(uuid,text,text,uuid,uuid) to authenticated;

create function private.read_store_support_messages_v2_impl(p_customer_id uuid, p_offset integer)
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
      extensions.pgp_sym_decrypt(m.context_ciphertext, private.store_support_key())::jsonb else null end
  from private.read_store_support_messages_impl(p_customer_id, p_offset) r
  join public.store_support_messages m on m.id = r.id and m.customer_id = p_customer_id
  order by r.created_at desc, r.id desc;
end;
$$;
revoke all on function private.read_store_support_messages_v2_impl(uuid,integer) from public, anon, authenticated;
grant execute on function private.read_store_support_messages_v2_impl(uuid,integer) to authenticated;

create function public.send_store_support_product(p_customer_id uuid, p_sender text, p_body text, p_product_id uuid, p_variant_id uuid default null)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_product_impl(p_customer_id, p_sender, p_body, p_product_id, p_variant_id); $$;
create function public.read_store_support_messages_v2(p_customer_id uuid, p_offset integer default 0)
returns table(id uuid, customer_id uuid, sender text, body text, created_at timestamptz, product_context jsonb)
language sql stable security invoker set search_path = pg_catalog, pg_temp
as $$ select * from private.read_store_support_messages_v2_impl(p_customer_id, p_offset); $$;
revoke all on function public.send_store_support_product(uuid,text,text,uuid,uuid) from public, anon;
revoke all on function public.read_store_support_messages_v2(uuid,integer) from public, anon;
grant execute on function public.send_store_support_product(uuid,text,text,uuid,uuid) to authenticated;
grant execute on function public.read_store_support_messages_v2(uuid,integer) to authenticated;

-- Share a minimal order-status message only with the account owning that order.
create function private.send_store_support_order_status_impl(p_customer_id uuid, p_order_number text, p_ar boolean)
returns void language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare order_state text; translated text;
begin
  if auth.uid() is null or p_customer_id is null or not private.is_dashboard_staff() then
    raise exception 'support staff required' using errcode = '42501';
  end if;
  if p_order_number is null or p_order_number !~ '^[0-9]{5}-[0-9]{5}$' then
    raise exception 'Order unavailable' using errcode = '22023';
  end if;
  select o.status into order_state from public.store_orders o
    where o.customer_user_id = p_customer_id and o.public_order_number = p_order_number;
  if order_state is null then raise exception 'Order unavailable' using errcode = '22023'; end if;
  translated := case order_state
    when 'new' then case when p_ar then 'جديد' else 'New' end
    when 'pending' then case when p_ar then 'قيد الانتظار' else 'Pending' end
    when 'confirmed' then case when p_ar then 'مؤكد' else 'Confirmed' end
    when 'processing' then case when p_ar then 'قيد التجهيز' else 'Processing' end
    when 'ready' then case when p_ar then 'جاهز' else 'Ready' end
    when 'shipped' then case when p_ar then 'تم الشحن' else 'Shipped' end
    when 'delivered' then case when p_ar then 'تم التسليم' else 'Delivered' end
    when 'cancelled' then case when p_ar then 'ملغى' else 'Cancelled' end
    else order_state end;
  perform private.send_store_support_message_impl(p_customer_id, 'support',
    (case when p_ar then 'حالة الطلب ' else 'Order status ' end) || p_order_number || ': ' || translated);
end;
$$;
revoke all on function private.send_store_support_order_status_impl(uuid,text,boolean) from public, anon, authenticated;
grant execute on function private.send_store_support_order_status_impl(uuid,text,boolean) to authenticated;
create function public.send_store_support_order_status(p_customer_id uuid, p_order_number text, p_ar boolean default false)
returns void language sql volatile security invoker set search_path = pg_catalog, pg_temp
as $$ select private.send_store_support_order_status_impl(p_customer_id, p_order_number, p_ar); $$;
revoke all on function public.send_store_support_order_status(uuid,text,boolean) from public, anon;
grant execute on function public.send_store_support_order_status(uuid,text,boolean) to authenticated;
