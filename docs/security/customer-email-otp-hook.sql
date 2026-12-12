-- Apply in staging first; enable as Before User Created hook in Auth settings.
-- Strict allowlist for new email-provider accounts only; other providers unchanged.
create or replace function public.spacecall_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  email_address text := lower(trim(coalesce(event->'user'->>'email', '')));
  provider text := event->'user'->'app_metadata'->>'provider';
begin
  if provider = 'email' then
    if email_address !~ '^[^[:space:]@]+@(icloud[.]com|me[.]com|mac[.]com|gmail[.]com|outlook[.]com|hotmail[.]com|live[.]com|yahoo[.]com)$' then
      return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Use a supported permanent email provider.'));
    end if;
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function public.spacecall_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.spacecall_before_user_created(jsonb) to supabase_auth_admin;
