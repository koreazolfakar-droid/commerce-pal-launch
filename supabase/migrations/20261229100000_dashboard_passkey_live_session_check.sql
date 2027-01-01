-- The passkey Edge Function uses service_role, so auth.uid()/auth.jwt() do not
-- represent the customer token there. Validate the token's session explicitly.
create or replace function public.dashboard_session_is_live(
  p_user_id uuid,
  p_session_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.sessions s
    where s.id = p_session_id
      and s.user_id = p_user_id
      and (s.not_after is null or s.not_after > now())
  );
$$;

revoke all on function public.dashboard_session_is_live(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.dashboard_session_is_live(uuid, uuid)
  to service_role;

comment on function public.dashboard_session_is_live(uuid, uuid) is
  'Server-only check that a user access token still maps to an active Supabase Auth session.';
