-- Keep account and session authorization on the server.
-- The only exposed result is a boolean; ordinary roles may not call it.
create function public.verify_veylora_owner_factor(
  expected_owner uuid,
  expected_factor uuid,
  claimed_session uuid
) returns boolean
language sql stable security definer
set search_path = ''
as $fn$
  select exists (
    select 1
    from auth.sessions s
    join auth.mfa_factors f on f.id = s.factor_id and f.user_id = s.user_id
    join auth.users owner_user on owner_user.id = s.user_id
    where s.id = claimed_session
      and s.user_id = expected_owner
      and f.id = expected_factor
      and s.aal = 'aal2'
      and (s.not_after is null or s.not_after > now())
      and f.status = 'verified'
      and f.factor_type = 'totp'
      and owner_user.email_confirmed_at is not null
      and not coalesce(owner_user.is_anonymous, false)
  )
$fn$;
revoke all on function public.verify_veylora_owner_factor(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.verify_veylora_owner_factor(uuid,uuid,uuid) to service_role;
