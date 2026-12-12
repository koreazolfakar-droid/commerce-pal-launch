-- Staff-only reader for the isolated guest-support inbox.
-- The dashboard calls this RPC; never grant direct table access to staff clients.
create or replace function public.get_guest_support_case_messages(
  p_case_id uuid,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  result jsonb;
begin
  if auth.uid() is null or auth.role() <> 'authenticated'
     or not private.is_dashboard_staff() then
    raise exception 'staff step-up required' using errcode = '42501';
  end if;

  if p_case_id is null then
    raise exception 'case unavailable' using errcode = 'P0002';
  end if;

  -- Pending, rejected and blocked cases never expose message bodies.
  if not exists (
    select 1
    from private.guest_support_cases c
    where c.id = p_case_id
      and c.status = 'approved'
  ) then
    raise exception 'case unavailable' using errcode = 'P0002';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'sender', q.sender,
        'body', extensions.pgp_sym_decrypt(
          q.body_ciphertext,
          private.guest_support_key()
        ),
        'created_at', q.created_at
      )
      order by q.created_at, q.id
    ),
    '[]'::jsonb
  )
  into result
  from (
    select m.id, m.sender, m.body_ciphertext, m.created_at
    from private.guest_support_messages m
    where m.case_id = p_case_id
    order by m.created_at desc, m.id desc
    limit greatest(1, least(coalesce(p_limit, 100), 100))
  ) q;

  return result;
end;
$$;

revoke all on function public.get_guest_support_case_messages(uuid, integer)
  from public, anon;
grant execute on function public.get_guest_support_case_messages(uuid, integer)
  to authenticated;

comment on function public.get_guest_support_case_messages(uuid, integer) is
  'Returns at most 100 decrypted messages for an approved isolated guest case; requires the canonical dashboard staff MFA/step-up gate.';
