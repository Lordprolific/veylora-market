-- Singleton state, usable only by the backend service role.
create table public.x_telegram_relay_state (
  id integer primary key check (id = 1),
  started_at timestamptz not null,
  after_id text check (after_id ~ '^[1-9][0-9]{0,19}$'),
  pending_id text check (pending_id ~ '^[1-9][0-9]{0,19}$'),
  lease_key uuid,
  lease_until timestamptz,
  last_telegram_id bigint check (last_telegram_id > 0)
);
alter table public.x_telegram_relay_state enable row level security;
revoke all on table public.x_telegram_relay_state from public, anon, authenticated, service_role;
grant select, update, insert on table public.x_telegram_relay_state to service_role;

create function public.lock_x_telegram_relay(p_key uuid)
returns setof public.x_telegram_relay_state
language sql set search_path = ''
as $$
  insert into public.x_telegram_relay_state (id, started_at, lease_key, lease_until)
  values (1, clock_timestamp(), p_key, clock_timestamp() + interval '3 minutes')
  on conflict (id) do update
  set lease_key = excluded.lease_key, lease_until = excluded.lease_until
  where x_telegram_relay_state.lease_until is null
    or x_telegram_relay_state.lease_until < clock_timestamp()
  returning *;
$$;
revoke all on function public.lock_x_telegram_relay(uuid) from public, anon, authenticated;
grant execute on function public.lock_x_telegram_relay(uuid) to service_role;
