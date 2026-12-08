-- Claim only the isolated guest-support conversation after two independent proofs:
-- (1) possession of the 256-bit guest session secret, and
-- (2) a currently authenticated Supabase account with a server-confirmed email
-- matching the encrypted contact email supplied for that guest case.
-- Orders and saved addresses are intentionally NOT claimed here: they have no
-- cryptographic per-record guest ownership proof in the current schema.
create or replace function public.claim_guest_support_case(
  p_support_id text,
  p_session_token text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_confirmed_at timestamptz;
  v_case private.guest_support_cases%rowtype;
  v_contact jsonb;
begin
  if v_user_id is null or auth.role() <> 'authenticated'
     or p_support_id !~ '^SC-[A-Z0-9]{10}$'
     or p_session_token is null
     or length(p_session_token) < 40
     or length(p_session_token) > 128 then
    raise exception 'guest claim denied' using errcode = '42501';
  end if;

  select lower(u.email::text), u.email_confirmed_at
    into v_user_email, v_confirmed_at
  from auth.users u
  where u.id = v_user_id;

  if not found or v_confirmed_at is null or v_user_email is null then
    raise exception 'verified account email required' using errcode = '42501';
  end if;

  select *
    into v_case
  from private.guest_support_cases c
  where c.support_id = p_support_id
  for update;

  if not found
     or v_case.status <> 'approved'
     or v_case.session_expires_at <= now()
     or v_case.session_token_hash <> extensions.digest(p_session_token, 'sha256') then
    raise exception 'guest claim denied' using errcode = '42501';
  end if;

  v_contact := extensions.pgp_sym_decrypt(
    v_case.contact_ciphertext,
    private.guest_support_key()
  )::jsonb;

  if lower(coalesce(v_contact ->> 'email', '')) <> v_user_email then
    raise exception 'verified email does not match guest contact' using errcode = '42501';
  end if;

  if v_case.linked_user_id is not null then
    if v_case.linked_user_id = v_user_id then
      return jsonb_build_object('claimed', true, 'already_linked', true);
    end if;
    raise exception 'guest case already linked to another account' using errcode = '23505';
  end if;

  update private.guest_support_cases
  set linked_user_id = v_user_id,
      linked_at = now()
  where id = v_case.id
    and linked_user_id is null;

  if not found then
    raise exception 'guest case claim conflict' using errcode = '40001';
  end if;

  -- Message rows remain in the isolated guest schema and are reachable only
  -- through future owner-scoped RPCs; no registered-chat rows are copied.
  return jsonb_build_object('claimed', true, 'already_linked', false);
end;
$$;

revoke all on function public.claim_guest_support_case(text, text) from public, anon;
grant execute on function public.claim_guest_support_case(text, text) to authenticated;

comment on function public.claim_guest_support_case(text, text) is
  'Atomically links one approved guest support case after session-secret possession and auth.users.email_confirmed_at plus exact verified-email match. Does not claim orders, addresses or profile fields.';
