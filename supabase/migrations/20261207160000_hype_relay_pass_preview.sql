-- Preview only. Separate issuance and redemption records. Neither contains a raw
-- wallet, account identifier, blinded request, pass signature, or HTTP metadata.
create table public.hype_relay_pass_issue (
  day date not null,
  account_bucket text not null check(account_bucket ~ '^[0-9a-f]{64}$'),
  issued integer not null check(issued between 1 and 4),
  primary key(day, account_bucket)
);
create table public.hype_relay_pass_spent (
  id text primary key check(id ~ '^[0-9a-f]{64}$')
);
alter table public.hype_relay_pass_issue enable row level security;
alter table public.hype_relay_pass_spent enable row level security;
revoke all on public.hype_relay_pass_issue, public.hype_relay_pass_spent from public, anon, authenticated;

create function public.hype_relay_pass_reserve(p_bucket text, p_count integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare utc_day date := (clock_timestamp() at time zone 'UTC')::date;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  if p_bucket is null or p_bucket !~ '^[0-9a-f]{64}$' or p_count is distinct from 4 then return false; end if;
  insert into public.hype_relay_pass_issue(day, account_bucket, issued)
    values(utc_day, p_bucket, p_count) on conflict do nothing;
  return found;
end;
$$;

-- Consume the pass in the SAME transaction as taking the existing signer lane.
-- A concurrent redemption of this ID blocks and then fails, including across
-- different relayer jobs. Busy/rate responses do not consume the credential.
create function public.hype_relay_pass_take(
  p_relayer text, p_pool text, p_nullifier text, p_digest text, p_pass text, p_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare job jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  if p_pass is null or p_pass !~ '^[0-9a-f]{64}$' then raise exception 'Invalid pass ID'; end if;
  insert into public.hype_relay_pass_spent(id) values(p_pass) on conflict do nothing;
  if not found then return jsonb_build_object('state','pass_spent'); end if;
  job := public.hype_relay_v1_take(p_relayer,p_pool,p_nullifier,p_digest,p_pass,p_id);
  if job->>'state' not in ('leased','replay') then
    delete from public.hype_relay_pass_spent where id=p_pass;
  end if;
  return job;
end;
$$;
revoke all on function public.hype_relay_pass_reserve(text,integer) from public, anon, authenticated;
revoke all on function public.hype_relay_pass_take(text,text,text,text,text,uuid) from public, anon, authenticated;
grant execute on function public.hype_relay_pass_reserve(text,integer) to service_role;
grant execute on function public.hype_relay_pass_take(text,text,text,text,text,uuid) to service_role;
