alter table public.store_order_items
  add column warranty_snapshot jsonb,
  add column warranty_sale_date date,
  add column warranty_activation_date date,
  add column warranty_activated_by uuid references auth.users(id) on delete set null,
  add column warranty_activated_at timestamptz,
  add column warranty_expires_on date;

-- The existing receiving serial is the only unit record. This table records
-- successive reservations, verification, fulfillment and returns of that unit.
create table private.store_order_serial_assignments (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.store_order_items(id),
  serial_id uuid not null references public.store_receiving_serials(id),
  reserved_at timestamptz not null default now(),
  reserved_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  sold_at timestamptz,
  cancellation_return_at timestamptz,
  cancellation_return_by uuid references auth.users(id) on delete set null,
  released_at timestamptz,
  released_by uuid references auth.users(id) on delete set null,
  release_reason text check (release_reason in ('order_cancel', 'customer_return'))
);
create unique index store_order_serial_assignments_open_serial
  on private.store_order_serial_assignments(serial_id) where released_at is null;
create index store_order_serial_assignments_item
  on private.store_order_serial_assignments(order_item_id);
alter table private.store_order_serial_assignments enable row level security;
revoke all on private.store_order_serial_assignments from public, anon, authenticated;

create or replace function private.guard_receiving_device_identifiers()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  imei text;
begin
  new.imei1 := nullif(btrim(new.imei1), '');
  new.imei2 := nullif(btrim(new.imei2), '');
  new.serial_number := nullif(btrim(new.serial_number), '');
  if new.imei1 is not null and new.imei1 = new.imei2 then
    raise exception 'IMEI 1 and IMEI 2 must be different';
  end if;
  if char_length(new.serial_number) > 160 then raise exception 'serial number is too long'; end if;
  for imei in select unnest(array[new.imei1, new.imei2]) order by 1 loop
    if imei is null then continue; end if;
    if imei !~ '^[0-9]{15}$' then raise exception 'IMEI must contain 15 digits'; end if;
    perform pg_advisory_xact_lock(hashtextextended(imei, 71921));
    if exists (
      select 1 from public.store_receiving_serials as serial
      where serial.id <> new.id and (btrim(serial.imei1) = imei or btrim(serial.imei2) = imei)
    ) then
      raise exception 'IMEI already recorded in receiving';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.guard_receiving_device_identifiers() from public, anon, authenticated;
create trigger guard_receiving_device_identifiers
before insert or update of imei1, imei2, serial_number on public.store_receiving_serials
for each row execute function private.guard_receiving_device_identifiers();

create or replace function private.check_serial_variant_stock(p_variant_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  variant record;
  units integer;
begin
  select v.track_inventory, v.allow_backorder, v.stock_quantity
  into variant
  from public.store_product_variants as v join public.store_products as p on p.id = v.product_id
  where v.id = p_variant_id and p.serial_tracking;
  if not found then return; end if;
  select count(*)::integer into units
  from public.store_receiving_serials as serial
  join public.store_receiving_items as receiving_item on receiving_item.id = serial.receiving_item_id
  join public.store_purchase_order_items as po_item on po_item.id = receiving_item.purchase_order_item_id
  where po_item.variant_id = p_variant_id and serial.inventory_status = 'in_stock';
  if not variant.track_inventory or variant.allow_backorder or variant.stock_quantity <> units then
    raise exception 'serialized stock must match received devices and cannot be backordered';
  end if;
end;
$$;
revoke all on function private.check_serial_variant_stock(uuid) from public, anon, authenticated;

create or replace function private.guard_serial_stock_changes()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  variant_id uuid;
begin
  if tg_table_name = 'store_products' then
    if old.serial_tracking and not new.serial_tracking then
      if exists (
        select 1 from public.store_product_variants as variant
        where variant.product_id = new.id and variant.stock_quantity > 0
      ) or exists (
        select 1 from private.store_order_serial_assignments as assignment
        join public.store_order_items as item on item.id = assignment.order_item_id
        where item.product_id = new.id and assignment.released_at is null
      ) then raise exception 'serial tracking cannot be disabled with stock or an assigned unit'; end if;
    elsif not old.serial_tracking and new.serial_tracking then
      for variant_id in select id from public.store_product_variants where product_id = new.id loop
        perform private.check_serial_variant_stock(variant_id);
      end loop;
    end if;
  elsif tg_table_name = 'store_receiving_serials' then
    select po_item.variant_id into variant_id
    from public.store_receiving_items as receiving_item
    join public.store_purchase_order_items as po_item on po_item.id = receiving_item.purchase_order_item_id
    where receiving_item.id = case when tg_op = 'DELETE' then old.receiving_item_id else new.receiving_item_id end;
    if tg_op = 'UPDATE' and new.inventory_status = 'voided' and old.inventory_status = 'sold' then
      raise exception 'receiving cannot be voided while one of its devices is assigned to an order';
    end if;
    if variant_id is not null then perform private.check_serial_variant_stock(variant_id); end if;
  else
    perform private.check_serial_variant_stock(new.id);
  end if;
  return null;
end;
$$;
revoke all on function private.guard_serial_stock_changes() from public, anon, authenticated;
create constraint trigger guard_product_serial_tracking
after update of serial_tracking on public.store_products deferrable initially deferred
for each row when (old.serial_tracking is distinct from new.serial_tracking)
execute function private.guard_serial_stock_changes();
create constraint trigger guard_variant_serial_stock
after insert or update of stock_quantity, track_inventory, allow_backorder on public.store_product_variants
deferrable initially deferred for each row execute function private.guard_serial_stock_changes();
create constraint trigger guard_receiving_serial_stock
after insert or delete or update of inventory_status on public.store_receiving_serials
deferrable initially deferred for each row execute function private.guard_serial_stock_changes();

create or replace function private.require_complete_serial_receiving()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if exists (
    select 1
    from public.store_receiving_items as item
    join public.store_purchase_order_items as po_item on po_item.id = item.purchase_order_item_id
    join public.store_products as product on product.id = po_item.product_id
    where item.receiving_id = new.id and product.serial_tracking and (
      po_item.variant_id is null or item.received_quantity <> (
        select count(*) from public.store_receiving_serials as serial
        where serial.receiving_item_id = item.id and serial.condition = 'usable'
      ) or item.damaged_quantity <> (
        select count(*) from public.store_receiving_serials as serial
        where serial.receiving_item_id = item.id and serial.condition = 'damaged'
      )
    )
  ) then
    raise exception 'enter a unique serial number or IMEI for each received device before approval';
  end if;
  return new;
end;
$$;
revoke all on function private.require_complete_serial_receiving() from public, anon, authenticated;
create trigger require_complete_serial_receiving
before update of status on public.store_receivings
for each row when (new.status = 'approved' and old.status is distinct from new.status)
execute function private.require_complete_serial_receiving();

create or replace function private.store_warranty_expiry(policy jsonb, starts_on date)
returns date
language sql
immutable strict
set search_path = pg_catalog, pg_temp
as $$
  select case policy->>'unit'
    when 'days' then starts_on + (policy->>'duration')::integer
    when 'months' then (starts_on + make_interval(months => (policy->>'duration')::integer))::date
    when 'years' then (starts_on + make_interval(years => (policy->>'duration')::integer))::date
  end
$$;
revoke all on function private.store_warranty_expiry(jsonb,date) from public, anon, authenticated;

create or replace function private.apply_order_serial_and_warranty_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  item record;
  unit_id uuid;
  remaining integer;
  sale_date date := (now() at time zone 'Asia/Beirut')::date;
begin
  if new.status = 'confirmed' and old.status = 'new' then
    for item in
      select line.id, line.variant_id, line.quantity, product.serial_tracking,
        coalesce(variant.catalog_details->'warranty', product.catalog_details->'warranty') as warranty
      from public.store_order_items as line
      left join public.store_products as product on product.id = line.product_id
      left join public.store_product_variants as variant on variant.id = line.variant_id
      where line.order_id = new.id order by line.variant_id, line.id
    loop
      if item.warranty->>'type' <> 'none' then
        update public.store_order_items set warranty_snapshot = item.warranty where id = item.id;
      end if;
      if item.serial_tracking is not true then continue; end if;
      remaining := item.quantity;
      for unit_id in
        select serial.id from public.store_receiving_serials as serial
        join public.store_receiving_items as receiving_item on receiving_item.id = serial.receiving_item_id
        join public.store_purchase_order_items as po_item on po_item.id = receiving_item.purchase_order_item_id
        where po_item.variant_id = item.variant_id and serial.inventory_status = 'in_stock'
        order by serial.created_at, serial.id limit item.quantity for update of serial
      loop
        insert into private.store_order_serial_assignments(order_item_id, serial_id, reserved_by)
        values (item.id, unit_id, auth.uid());
        update public.store_receiving_serials set inventory_status = 'sold' where id = unit_id;
        remaining := remaining - 1;
      end loop;
      if remaining <> 0 then raise exception 'insufficient serialized devices to confirm order'; end if;
    end loop;
  elsif new.status in ('out_for_delivery', 'delivered') then
    if exists (
      select 1 from private.store_order_serial_assignments as assignment
      join public.store_order_items as line on line.id = assignment.order_item_id
      where line.order_id = new.id and assignment.released_at is null and assignment.verified_at is null
    ) then raise exception 'verify the assigned serials before shipping'; end if;
    if new.status = 'delivered' then
      update private.store_order_serial_assignments as assignment set sold_at = now()
      from public.store_order_items as line where line.order_id = new.id and line.id = assignment.order_item_id
      and assignment.released_at is null;
      update public.store_order_items set warranty_sale_date = sale_date,
        warranty_expires_on = case when warranty_snapshot->>'start' = 'sale'
          then private.store_warranty_expiry(warranty_snapshot, sale_date) end
      where order_id = new.id and warranty_snapshot is not null;
    end if;
  elsif new.status = 'cancelled' then
    if old.status = 'out_for_delivery' and exists (
      select 1 from private.store_order_serial_assignments as assignment
      join public.store_order_items as line on line.id = assignment.order_item_id
      where line.order_id = new.id and assignment.released_at is null and assignment.cancellation_return_at is null
    ) then raise exception 'confirm returned devices before cancelling an order already out for delivery'; end if;
    for unit_id in
      update private.store_order_serial_assignments as assignment
      set released_at = now(), released_by = auth.uid(), release_reason = 'order_cancel'
      from public.store_order_items as line
      where assignment.order_item_id = line.id and line.order_id = new.id and assignment.released_at is null
      returning assignment.serial_id
    loop
      update public.store_receiving_serials set inventory_status = 'in_stock' where id = unit_id;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function private.apply_order_serial_and_warranty_lifecycle() from public, anon, authenticated;
create trigger apply_order_serial_and_warranty_lifecycle
after update of status on public.store_orders
for each row when (old.status is distinct from new.status)
execute function private.apply_order_serial_and_warranty_lifecycle();

create or replace function private.get_dashboard_order_serial_assignments_internal(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', assignment.id, 'lineId', item.id, 'serialNumber', serial.serial_number,
      'imei1', serial.imei1, 'imei2', serial.imei2, 'verifiedAt', assignment.verified_at,
      'soldAt', assignment.sold_at, 'releasedAt', assignment.released_at, 'releaseReason', assignment.release_reason,
      'cancellationReturnAt', assignment.cancellation_return_at
    ) order by assignment.reserved_at, assignment.id)
    from private.store_order_serial_assignments as assignment
    join public.store_order_items as item on item.id = assignment.order_item_id
    join public.store_receiving_serials as serial on serial.id = assignment.serial_id
    where item.order_id = p_order_id
  ), '[]'::jsonb);
end;
$$;

create or replace function private.process_dashboard_order_serial_internal(p_order_id uuid, p_assignment_id uuid, p_identifier text, p_return boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  current_order public.store_orders%rowtype;
  unit record;
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  select * into current_order from public.store_orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  select assignment.serial_id, assignment.sold_at, item.product_id, item.variant_id,
    serial.serial_number, serial.imei1, serial.imei2 into unit
  from private.store_order_serial_assignments as assignment
  join public.store_order_items as item on item.id = assignment.order_item_id
  join public.store_receiving_serials as serial on serial.id = assignment.serial_id
  where assignment.id = p_assignment_id and item.order_id = p_order_id and assignment.released_at is null;
  if not found or char_length(coalesce(btrim(p_identifier), '')) not between 1 and 160
     or (lower(btrim(p_identifier)) not in (
       lower(coalesce(unit.serial_number, '')), coalesce(unit.imei1, ''), coalesce(unit.imei2, '')
     )) then raise exception 'identifier does not match an assigned device'; end if;
  if p_return then
    if current_order.status = 'out_for_delivery' then
      update private.store_order_serial_assignments
      set cancellation_return_at = now(), cancellation_return_by = auth.uid()
      where id = p_assignment_id and cancellation_return_at is null;
      return;
    end if;
    if current_order.status not in ('delivered', 'done') or unit.sold_at is null
       or current_order.payment_status not in ('refunded', 'partially_refunded') then
      raise exception 'a delivered, refunded device is required to record a return';
    end if;
    update public.store_product_variants set stock_quantity = stock_quantity + 1 where id = unit.variant_id;
    if not found then raise exception 'returned variant is unavailable'; end if;
    update public.store_receiving_serials set inventory_status = 'in_stock' where id = unit.serial_id;
    insert into public.store_inventory_movements (
      product_id,variant_id,movement_type,quantity_delta,reference_type,reference_id,note,created_by
    ) values (
      unit.product_id,unit.variant_id,'return',1,'order',p_order_id::text,'Verified serialized customer return',auth.uid()
    );
    update private.store_order_serial_assignments set released_at = now(), released_by = auth.uid(),
      release_reason = 'customer_return' where id = p_assignment_id;
  else
    if current_order.status not in ('confirmed', 'processing', 'ready') then raise exception 'order is not awaiting device verification'; end if;
    update private.store_order_serial_assignments set verified_at = now(), verified_by = auth.uid()
    where id = p_assignment_id and verified_at is null;
  end if;
end;
$$;

create or replace function private.activate_store_order_warranty_internal(p_order_id uuid, p_line_id uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null or not private.is_dashboard_staff() then raise exception 'dashboard staff required'; end if;
  perform 1 from public.store_orders where id = p_order_id and status in ('delivered', 'done') for update;
  if not found then raise exception 'warranty requires a delivered order'; end if;
  update public.store_order_items set warranty_activation_date = p_date,
    warranty_activated_by = auth.uid(), warranty_activated_at = now(),
    warranty_expires_on = private.store_warranty_expiry(warranty_snapshot, p_date)
  where id = p_line_id and order_id = p_order_id and warranty_snapshot->>'start' = 'activation'
    and warranty_activation_date is null and p_date between warranty_sale_date and (now() at time zone 'Asia/Beirut')::date;
  if not found then raise exception 'warranty cannot be activated on this date'; end if;
end;
$$;

revoke all on function private.get_dashboard_order_serial_assignments_internal(uuid) from public, anon, authenticated;
grant execute on function private.get_dashboard_order_serial_assignments_internal(uuid) to authenticated;
create or replace function public.get_dashboard_order_serial_assignments(p_order_id uuid)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select private.get_dashboard_order_serial_assignments_internal(p_order_id)
$$;
revoke all on function public.get_dashboard_order_serial_assignments(uuid) from public, anon;
grant execute on function public.get_dashboard_order_serial_assignments(uuid) to authenticated;

revoke all on function private.process_dashboard_order_serial_internal(uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function private.process_dashboard_order_serial_internal(uuid,uuid,text,boolean) to authenticated;
create or replace function public.process_dashboard_order_serial(p_order_id uuid, p_assignment_id uuid, p_identifier text, p_return boolean)
returns void
language sql
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select private.process_dashboard_order_serial_internal(p_order_id,p_assignment_id,p_identifier,p_return)
$$;
revoke all on function public.process_dashboard_order_serial(uuid,uuid,text,boolean) from public, anon;
grant execute on function public.process_dashboard_order_serial(uuid,uuid,text,boolean) to authenticated;

revoke all on function private.activate_store_order_warranty_internal(uuid,uuid,date) from public, anon, authenticated;
grant execute on function private.activate_store_order_warranty_internal(uuid,uuid,date) to authenticated;
create or replace function public.activate_store_order_warranty(p_order_id uuid, p_line_id uuid, p_date date)
returns void
language sql
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select private.activate_store_order_warranty_internal(p_order_id,p_line_id,p_date)
$$;
revoke all on function public.activate_store_order_warranty(uuid,uuid,date) from public, anon;
grant execute on function public.activate_store_order_warranty(uuid,uuid,date) to authenticated;
