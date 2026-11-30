-- Link new order actions to their authoritative encrypted messages atomically.
-- Never infer authorization or identity from user-controlled message text.
alter table private.support_order_additions
 add column request_message_id uuid unique references public.store_support_messages(id) on delete set null,
 add column decision_message_id uuid unique references public.store_support_messages(id) on delete set null;

create or replace function private.support_order_additions_impl(p_customer_id uuid, p_action text, p_id uuid, p_order_id uuid, p_variant_id uuid, p_quantity integer, p_expected_price numeric, p_expected_total numeric)
returns jsonb language plpgsql volatile security definer set search_path = pg_catalog, pg_temp
as $$
declare
 actor uuid := auth.uid();
 staff boolean := coalesce(private.is_dashboard_staff(),false);
 own boolean := actor = p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true';
 req private.support_order_additions%rowtype;
 ord public.store_orders%rowtype;
 catalog record;
 existing_count integer;
 existing_quantity integer;
 delta numeric(12,2);
 result_total numeric(12,2);
 linked_message uuid;
begin
 if actor is null or p_customer_id is null or not coalesce(staff or own,false) then
   raise exception 'Support access denied' using errcode='42501';
 end if;
 if p_action = 'orders' then
   if not coalesce(own,false) then raise exception 'Customer order access denied' using errcode='42501'; end if;
   return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from (select o.id as order_id,o.public_order_number,o.currency,o.total,o.created_at from public.store_orders o where o.customer_user_id=p_customer_id and o.status='new' and o.payment_status='unpaid' order by o.created_at desc,o.id desc limit 100) q),'[]'::jsonb);
 end if;
 if p_action = 'list' then
   return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from (
     select a.id,a.order_id,o.public_order_number,a.product_id,a.variant_id,a.title,a.variant_title,a.currency,a.unit_price,a.quantity,a.previous_total,a.status,a.new_total,a.created_at,a.request_message_id,a.decision_message_id
     from private.support_order_additions a join public.store_orders o on o.id=a.order_id and o.customer_user_id=a.customer_id
     where a.customer_id=p_customer_id order by (a.status='pending') desc,a.created_at desc limit 30
   ) q),'[]'::jsonb);
 end if;
 if p_action is null or p_action not in ('request','approve','reject') or p_id is null then raise exception 'Invalid addition action' using errcode='22023'; end if;
 if (p_action='request' and not coalesce(own,false)) or (p_action<>'request' and not staff) then
   raise exception 'Support action denied' using errcode='42501';
 end if;
 -- Match the existing chat send lock order: sender first, lifecycle second.
 perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text || ':' || case when p_action='request' then 'customer' else 'support' end,61029));
 perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text,61030));
 if exists(select 1 from private.support_conversation_state where customer_id=p_customer_id and (blocked_at is not null or closure_id is not null)) then
   raise exception 'Support conversation unavailable' using errcode='42501';
 end if;
 select * into req from private.support_order_additions where id=p_id and customer_id=p_customer_id for update;
 if p_action='request' and found then
   if req.order_id is distinct from p_order_id or req.variant_id is distinct from p_variant_id or req.quantity is distinct from p_quantity or req.unit_price is distinct from p_expected_price or req.previous_total is distinct from p_expected_total then raise exception 'Request identifier conflict'; end if;
   return jsonb_build_object('id',req.id,'status',req.status);
 elsif p_action<>'request' then
   if not found then raise exception 'Addition request not found' using errcode='42501'; end if;
   if req.status<>'pending' then return jsonb_build_object('id',req.id,'status',req.status,'new_total',req.new_total); end if;
   if p_action='reject' then
     update private.support_order_additions set status='rejected',decided_by=actor,decided_at=now() where id=req.id;
     linked_message := (private.write_support_thread_message(p_customer_id,'support','Add item request declined: ' || left(req.title,250),null,null,null,null,null)->>'id')::uuid;
      update private.support_order_additions set decision_message_id=linked_message where id=req.id;
     return jsonb_build_object('id',req.id,'status','rejected');
   end if;
   p_order_id:=req.order_id; p_variant_id:=req.variant_id; p_quantity:=req.quantity; p_expected_price:=req.unit_price;
 end if;
 if p_quantity is null or p_quantity not between 1 and 20 or p_expected_price is null or p_expected_price<0 then raise exception 'Invalid addition quantity or price' using errcode='22023'; end if;
 select * into ord from public.store_orders where id=p_order_id and customer_user_id=p_customer_id for update;
 if not found or ord.status<>'new' or ord.payment_status<>'unpaid' then raise exception 'Only new unpaid orders can be amended' using errcode='22023'; end if;
 if p_action='request' and ord.total is distinct from p_expected_total then raise exception 'Order total changed; refresh the quote' using errcode='22023'; end if;
 if p_action='approve' and (ord.version<>req.order_version or ord.total<>req.previous_total) then raise exception 'Order changed; request a new quote' using errcode='22023'; end if;
 select v.id,v.product_id,v.title as variant_title,v.sku,v.options,v.price,v.stock_quantity,v.track_inventory,p.title,p.currency
 into catalog from public.store_product_variants v join public.store_products p on p.id=v.product_id
 where v.id=p_variant_id and v.is_active and p.status='active' and (p.published_at is null or p.published_at<=now())
 for update of v;
 if not found or catalog.currency<>ord.currency or catalog.price is distinct from p_expected_price then raise exception 'Product unavailable or price changed; request a new quote' using errcode='22023'; end if;
 select count(*)::integer,coalesce(sum(quantity),0)::integer into existing_count,existing_quantity from public.store_order_items where order_id=ord.id and variant_id=p_variant_id;
 -- The existing confirmation/release engine operates by variant. Never create duplicate lines for one variant.
 if existing_count>1 or (existing_count=1 and exists(select 1 from public.store_order_items where order_id=ord.id and variant_id=p_variant_id and unit_price<>catalog.price)) then
   raise exception 'Existing variant requires manual order review' using errcode='22023';
 end if;
 if exists(select 1 from public.store_inventory_movements where reference_type='order' and reference_id=ord.id::text and movement_type='sale' and quantity_delta<0) then
   raise exception 'Order already has inventory reservations' using errcode='22023';
 end if;
 if catalog.track_inventory and catalog.stock_quantity<existing_quantity+p_quantity then raise exception 'Insufficient stock' using errcode='22023'; end if;
 delta:=catalog.price*p_quantity;
 result_total:=ord.subtotal+delta+ord.shipping_total-ord.discount_total;
 if ord.total is distinct from ord.subtotal+ord.shipping_total-ord.discount_total or result_total<0 then raise exception 'Order totals require manual review'; end if;
 if p_action='request' then
   if (select count(*) from private.support_order_additions where customer_id=p_customer_id and status='pending')>=10 then raise exception 'Too many pending additions'; end if;
   insert into private.support_order_additions(id,customer_id,order_id,product_id,variant_id,title,variant_title,currency,unit_price,quantity,order_version,previous_total)
   values(p_id,p_customer_id,ord.id,catalog.product_id,p_variant_id,catalog.title,catalog.variant_title,catalog.currency,catalog.price,p_quantity,ord.version,ord.total);
   linked_message := (private.write_support_thread_message(p_customer_id,'customer','Add item request · Order #' || ord.public_order_number || ' · Qty ' || p_quantity::text || ' · ' || catalog.currency || ' ' || delta::text,catalog.product_id,p_variant_id,null,null,null)->>'id')::uuid;
    update private.support_order_additions set request_message_id=linked_message where id=p_id;
   return jsonb_build_object('id',p_id,'status','pending');
 end if;
 if catalog.product_id is distinct from req.product_id then raise exception 'Product changed; request a new quote'; end if;
 if existing_count=1 then
   update public.store_order_items set quantity=quantity+p_quantity,line_total=unit_price*(quantity+p_quantity)
   where order_id=ord.id and variant_id=p_variant_id;
 else
   insert into public.store_order_items(order_id,product_id,variant_id,title,variant_title,sku,unit_price,quantity,line_total,options)
   values(ord.id,catalog.product_id,p_variant_id,catalog.title,catalog.variant_title,catalog.sku,catalog.price,p_quantity,delta,coalesce(catalog.options,'{}'::jsonb));
 end if;
 update public.store_orders set subtotal=subtotal+delta,total=result_total,version=version+1 where id=ord.id;
 insert into public.store_order_audit_log(order_id,action,from_state,to_state,actor_user_id,actor_kind,request_key)
 values(ord.id,'support_item_added',jsonb_build_object('subtotal',ord.subtotal,'total',ord.total,'version',ord.version),
 jsonb_build_object('subtotal',ord.subtotal+delta,'total',result_total,'version',ord.version+1,'variant_id',p_variant_id,'quantity',p_quantity,'addition_id',req.id),actor,'staff',req.id::text);
 update private.support_order_additions set status='approved',new_total=result_total,decided_by=actor,decided_at=now() where id=req.id;
 linked_message := (private.write_support_thread_message(p_customer_id,'support','Item added to order #' || ord.public_order_number || ' · New total: ' || ord.currency || ' ' || result_total::text,null,null,null,null,null)->>'id')::uuid;
  update private.support_order_additions set decision_message_id=linked_message where id=req.id;
 return jsonb_build_object('id',req.id,'status','approved','new_total',result_total);
end;
$$;

-- Preserve older pending requests when an exact, unique transaction-time match exists.
-- Unmatched rows remain accessible through the explicit pending actions drawer.
do $backfill$
declare a record; candidate uuid; matches integer;
begin
 for a in select x.*,o.public_order_number from private.support_order_additions x
   join public.store_orders o on o.id=x.order_id and o.customer_user_id=x.customer_id
   where x.request_message_id is null
 loop
   begin
     if (select count(*) from private.support_order_additions x where x.customer_id=a.customer_id and x.created_at=a.created_at) <> 1 then
       continue;
     end if;
     select count(*), (array_agg(m.id))[1] into matches,candidate
     from public.store_support_messages m
     where m.customer_id=a.customer_id and m.sender='customer' and m.created_at=a.created_at
       and extensions.pgp_sym_decrypt(m.body_ciphertext,private.support_thread_key(m.key_version)) =
         'Add item request · Order #' || a.public_order_number || ' · Qty ' || a.quantity::text || ' · ' || a.currency || ' ' || (a.unit_price*a.quantity)::numeric(12,2)::text;
     if matches=1 and not exists(select 1 from private.support_order_additions x where x.request_message_id=candidate) then
       update private.support_order_additions set request_message_id=candidate where id=a.id;
     end if;
   exception when others then
     -- Do not guess a link or prevent rollout because a historical key is unavailable.
     continue;
   end;
 end loop;
end;
$backfill$;

-- Bounded message lookup also works for older pages and archive search.
create function private.support_order_additions_for_messages_impl(p_customer_id uuid,p_message_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
begin
 if auth.uid() is null or p_customer_id is null or not (
   coalesce(private.is_dashboard_staff(),false) or
   (auth.uid()=p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true')
 ) then raise exception 'Support access denied' using errcode='42501'; end if;
 if p_message_ids is null or cardinality(p_message_ids)>500 then
   raise exception 'Invalid message list' using errcode='22023';
 end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (
   select a.id,a.order_id,o.public_order_number,a.product_id,a.variant_id,a.title,a.variant_title,
   a.currency,a.unit_price,a.quantity,a.previous_total,a.status,a.new_total,a.created_at,
   a.request_message_id,a.decision_message_id
   from private.support_order_additions a join public.store_orders o on o.id=a.order_id and o.customer_user_id=a.customer_id
   where a.customer_id=p_customer_id and (a.request_message_id=any(p_message_ids) or a.decision_message_id=any(p_message_ids))
 ) q),'[]'::jsonb);
end;
$$;
revoke all on function private.support_order_additions_for_messages_impl(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.support_order_additions_for_messages_impl(uuid,uuid[]) to authenticated;
create function public.support_order_additions_for_messages(p_customer_id uuid,p_message_ids uuid[])
returns jsonb language sql stable security invoker set search_path=pg_catalog,pg_temp
as $$ select private.support_order_additions_for_messages_impl(p_customer_id,p_message_ids); $$;
revoke all on function public.support_order_additions_for_messages(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.support_order_additions_for_messages(uuid,uuid[]) to authenticated;

-- Order-specific history is independent of the latest 30 conversation requests.
create index support_order_additions_order_idx on private.support_order_additions(customer_id,order_id,created_at desc);
create function private.support_order_additions_for_orders_impl(p_customer_id uuid,p_order_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
begin
 if auth.uid() is null or p_customer_id is null or not (
   coalesce(private.is_dashboard_staff(),false) or
   (auth.uid()=p_customer_id and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true')
 ) then raise exception 'Support access denied' using errcode='42501'; end if;
 if p_order_ids is null or cardinality(p_order_ids)>50 then
   raise exception 'Invalid order list' using errcode='22023';
 end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from (
   select a.id,a.order_id,o.public_order_number,a.product_id,a.variant_id,a.title,a.variant_title,
   a.currency,a.unit_price,a.quantity,a.previous_total,a.status,a.new_total,a.created_at,
   a.request_message_id,a.decision_message_id
   from private.support_order_additions a join public.store_orders o on o.id=a.order_id and o.customer_user_id=a.customer_id
   where a.customer_id=p_customer_id and a.order_id=any(p_order_ids) and a.status='approved'
 ) q),'[]'::jsonb);
end;
$$;
revoke all on function private.support_order_additions_for_orders_impl(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.support_order_additions_for_orders_impl(uuid,uuid[]) to authenticated;
create function public.support_order_additions_for_orders(p_customer_id uuid,p_order_ids uuid[])
returns jsonb language sql stable security invoker set search_path=pg_catalog,pg_temp
as $$ select private.support_order_additions_for_orders_impl(p_customer_id,p_order_ids); $$;
revoke all on function public.support_order_additions_for_orders(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.support_order_additions_for_orders(uuid,uuid[]) to authenticated;
