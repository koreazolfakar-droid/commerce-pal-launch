-- DRAFT: promote with supabase migration new after isolated database verification.
-- Never apply this draft to production directly.
begin;
create table private.store_product_feedback (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.store_products(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('review','question')),
  rating smallint,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  state text not null default 'pending' check (state in ('pending','published','hidden')),
  reply text check (reply is null or char_length(btrim(reply)) between 1 and 2000),
  moderation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'review' and rating is not null and rating between 1 and 5) or (kind = 'question' and rating is null))
);
create unique index feedback_one_review on private.store_product_feedback(product_id,customer_id) where kind='review';
create index feedback_public_idx on private.store_product_feedback(product_id,kind,state,created_at desc,id);
create index feedback_customer_idx on private.store_product_feedback(customer_id,updated_at desc);
create index feedback_moderation_idx on private.store_product_feedback(state,updated_at desc);
alter table private.store_product_feedback enable row level security;
revoke all on private.store_product_feedback from public, anon, authenticated;

create table private.store_feedback_votes (
  feedback_id uuid not null references private.store_product_feedback(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  primary key(feedback_id,customer_id)
);
alter table private.store_feedback_votes enable row level security;
revoke all on private.store_feedback_votes from public,anon,authenticated;
create table private.store_feedback_reports (
  feedback_id uuid not null references private.store_product_feedback(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check(reason in ('spam','abuse','personal_information','other')),
  created_at timestamptz not null default now(),
  primary key(feedback_id,customer_id)
);
alter table private.store_feedback_reports enable row level security;
revoke all on private.store_feedback_reports from public,anon,authenticated;

-- Access to order data stays inside a narrowly scoped helper. Never accept a caller-supplied customer ID.
create function private.feedback_purchase_eligible(p_product_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
 and exists(select 1 from public.store_orders o join public.store_order_items i on i.order_id=o.id
 where o.customer_user_id=auth.uid() and i.product_id=p_product_id and i.quantity>0 and o.status in ('delivered','done'));
$$;
revoke all on function private.feedback_purchase_eligible(uuid) from public,anon,authenticated;

create function private.read_product_feedback_impl(p_product_id uuid,p_kind text,p_rating integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
 if p_kind is null or p_kind not in ('review','question') or (p_rating is not null and p_rating not between 1 and 5) then raise exception 'Invalid filter'; end if;
 if not exists(select 1 from public.store_products p where p.id=p_product_id and p.status='active') then raise exception 'Product unavailable'; end if;
 select jsonb_build_object(
 'count',(select count(*) from private.store_product_feedback f where f.product_id=p_product_id and f.kind='review' and f.state='published'),
 'average',(select round(avg(f.rating),2) from private.store_product_feedback f where f.product_id=p_product_id and f.kind='review' and f.state='published'),
 'histogram',(select jsonb_agg((select count(*) from private.store_product_feedback f where f.product_id=p_product_id and f.kind='review' and f.state='published' and f.rating=n) order by n) from generate_series(1,5) n),
 'eligible',private.feedback_purchase_eligible(p_product_id),
 'own',(select jsonb_build_object('rating',f.rating,'body',f.body,'state',f.state) from private.store_product_feedback f where f.product_id=p_product_id and f.kind='review' and f.customer_id=auth.uid()),
 'items',coalesce((select jsonb_agg(to_jsonb(page) order by page.created_at desc,page.id desc) from (
 select f.id,f.rating,f.body,f.reply,f.created_at,
 (select count(*) from private.store_feedback_votes v where v.feedback_id=f.id) as helpful,
 exists(select 1 from private.store_feedback_votes v where v.feedback_id=f.id and v.customer_id=auth.uid()) as voted
 from private.store_product_feedback f where f.product_id=p_product_id and f.kind=p_kind and f.state='published'
 and (p_rating is null or f.rating=p_rating)
 order by f.created_at desc,f.id desc limit 21 offset greatest(0,least(coalesce(p_offset,0),10000))
 ) page),'[]'::jsonb)) into result;
 return result;
end;
$$;
create function public.read_product_feedback(p_product_id uuid,p_kind text,p_rating integer default null,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.read_product_feedback_impl(p_product_id,p_kind,p_rating,p_offset); $$;
revoke all on function private.read_product_feedback_impl(uuid,text,integer,integer), public.read_product_feedback(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function private.read_product_feedback_impl(uuid,text,integer,integer), public.read_product_feedback(uuid,text,integer,integer) to anon,authenticated;

create function private.submit_product_feedback_impl(p_product_id uuid,p_kind text,p_rating integer,p_body text)
returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
 if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Sign in required' using errcode='42501'; end if;
 if p_kind is null or p_kind not in ('review','question') or p_body is null or char_length(btrim(p_body)) not between 1 and 2000 or octet_length(p_body)>8000
 or (p_kind='review' and (p_rating is null or p_rating not between 1 and 5)) or (p_kind='question' and p_rating is not null) then raise exception 'Invalid feedback'; end if;
 if not exists(select 1 from public.store_products p where p.id=p_product_id and p.status='active') then raise exception 'Product unavailable'; end if;
 if p_kind='review' and not private.feedback_purchase_eligible(p_product_id) then raise exception 'Delivered purchase required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,290611));
 if (select count(*) from private.store_product_feedback where customer_id=actor and updated_at>now()-interval '1 minute')>=3 then raise exception 'Please try again later'; end if;
 if p_kind='review' then
 insert into private.store_product_feedback(product_id,customer_id,kind,rating,body)
 values(p_product_id,actor,p_kind,p_rating,btrim(p_body))
 on conflict(product_id,customer_id) where kind='review' do update
 set rating=excluded.rating,body=excluded.body,state='pending',reply=null,moderation_reason=null,updated_at=now()
 where store_product_feedback.state <> 'hidden' and store_product_feedback.updated_at < now()-interval '1 minute';
 if not found then raise exception 'Review cannot be edited yet'; end if;
 else
 if (select count(*) from private.store_product_feedback where customer_id=actor and kind='question' and created_at>now()-interval '24 hours')>=10 then raise exception 'Daily question limit reached'; end if;
 insert into private.store_product_feedback(product_id,customer_id,kind,body) values(p_product_id,actor,p_kind,btrim(p_body));
 end if;
end;
$$;
create function public.submit_product_feedback(p_product_id uuid,p_kind text,p_rating integer,p_body text)
returns void language sql security invoker set search_path = ''
as $$ select private.submit_product_feedback_impl(p_product_id,p_kind,p_rating,p_body); $$;
revoke all on function private.submit_product_feedback_impl(uuid,text,integer,text),public.submit_product_feedback(uuid,text,integer,text) from public,anon,authenticated;
grant execute on function private.submit_product_feedback_impl(uuid,text,integer,text),public.submit_product_feedback(uuid,text,integer,text) to authenticated;

create function private.react_product_feedback_impl(p_id uuid,p_action text,p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Sign in required' using errcode='42501'; end if;
 if not exists(select 1 from private.store_product_feedback f join public.store_products p on p.id=f.product_id where f.id=p_id and f.state='published' and p.status='active' and f.customer_id<>actor) then raise exception 'Feedback unavailable'; end if;
 if p_action='vote' then insert into private.store_feedback_votes values(p_id,actor) on conflict do nothing;
 elsif p_action='unvote' then delete from private.store_feedback_votes where feedback_id=p_id and customer_id=actor;
 elsif p_action='report' and p_reason in ('spam','abuse','personal_information','other') then
 perform pg_advisory_xact_lock(hashtextextended(actor::text,290612));
 if (select count(*) from private.store_feedback_reports where customer_id=actor and created_at>now()-interval '24 hours')>=20 then raise exception 'Daily report limit reached'; end if;
 insert into private.store_feedback_reports(feedback_id,customer_id,reason) values(p_id,actor,p_reason) on conflict do nothing;
 else raise exception 'Invalid action'; end if;
end;
$$;
create function public.react_product_feedback(p_id uuid,p_action text,p_reason text default null)
returns void language sql security invoker set search_path = ''
as $$ select private.react_product_feedback_impl(p_id,p_action,p_reason); $$;
revoke all on function private.react_product_feedback_impl(uuid,text,text),public.react_product_feedback(uuid,text,text) from public,anon,authenticated;
grant execute on function private.react_product_feedback_impl(uuid,text,text),public.react_product_feedback(uuid,text,text) to authenticated;

create function private.list_product_feedback_admin_impl(p_state text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
 if not private.is_dashboard_staff() then raise exception 'Dashboard authentication required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(page) order by page.updated_at desc,page.id desc) from (
 select f.id,f.kind,f.rating,f.body,f.state,f.reply,f.moderation_reason,f.updated_at,p.title as product_title,
 (select count(*) from private.store_feedback_reports r where r.feedback_id=f.id) as reports
 from private.store_product_feedback f join public.store_products p on p.id=f.product_id
 where p_state is null or f.state=p_state order by f.updated_at desc,f.id desc limit 51 offset greatest(0,least(coalesce(p_offset,0),10000))
 ) page),'[]'::jsonb);
end;
$$;
create function public.list_product_feedback_admin(p_state text default null,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.list_product_feedback_admin_impl(p_state,p_offset); $$;
revoke all on function private.list_product_feedback_admin_impl(text,integer),public.list_product_feedback_admin(text,integer) from public,anon,authenticated;
grant execute on function private.list_product_feedback_admin_impl(text,integer),public.list_product_feedback_admin(text,integer) to authenticated;

create function private.moderate_product_feedback_impl(p_id uuid,p_state text,p_reply text,p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
 if not private.is_dashboard_staff() then raise exception 'Dashboard authentication required' using errcode='42501'; end if;
 if p_state is null or p_state not in ('published','hidden','pending') or char_length(coalesce(p_reply,''))>2000 or char_length(coalesce(p_reason,''))>500
 or (p_state='hidden' and nullif(btrim(p_reason),'') is null) then raise exception 'Invalid moderation'; end if;
 update private.store_product_feedback set state=p_state,reply=nullif(btrim(p_reply),''),moderation_reason=nullif(btrim(p_reason),''),updated_at=now() where id=p_id;
 if not found then raise exception 'Feedback unavailable'; end if;
end;
$$;
create function public.moderate_product_feedback(p_id uuid,p_state text,p_reply text default null,p_reason text default null)
returns void language sql security invoker set search_path = ''
as $$ select private.moderate_product_feedback_impl(p_id,p_state,p_reply,p_reason); $$;
revoke all on function private.moderate_product_feedback_impl(uuid,text,text,text),public.moderate_product_feedback(uuid,text,text,text) from public,anon,authenticated;
grant execute on function private.moderate_product_feedback_impl(uuid,text,text,text),public.moderate_product_feedback(uuid,text,text,text) to authenticated;
commit;
