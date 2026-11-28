-- Reconcile the live session guard on databases whose dashboard policies
-- were deployed before the rest of the checkout ownership migration.
create or replace function private.has_live_dashboard_session()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.sessions s
    where s.id = nullif((select auth.jwt() ->> 'session_id'), '')::uuid
      and s.user_id = (select auth.uid())
      and (s.not_after is null or s.not_after > now())
  );
$$;
revoke all on function private.has_live_dashboard_session() from public, anon, authenticated;

create or replace function private.has_dashboard_aal2()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    and (select private.has_live_dashboard_session());
$$;

create or replace function private.has_dashboard_passkey_stepup()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (select private.has_live_dashboard_session()) and exists (
    select 1
    from public.dashboard_passkey_session_assurance assurance
    where assurance.user_id = (select auth.uid())
      and assurance.session_id = nullif((select auth.jwt() ->> 'session_id'), '')::uuid
      and assurance.expires_at > now()
  );
$$;
