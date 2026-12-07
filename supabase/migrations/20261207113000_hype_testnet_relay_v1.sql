-- One Elysium Testnet signer per lane. Keep actor quotas detached from payment jobs.
-- These tables and functions must never be directly accessible to browser roles.
create table if not exists public.hype_relay_v1_lane (
  relayer text primary key check (relayer ~ '^0x[0-9a-f]{40}$'),
  pool text not null check (pool ~ '^0x[0-9a-f]{40}$'),
  active_job uuid
);

create table if not exists public.hype_relay_v1_job (
  id uuid primary key,
  relayer text not null references public.hype_relay_v1_lane(relayer),
  nullifier text not null check (nullifier ~ '^0x[0-9a-f]{64}$'),
  digest text not null check (digest ~ '^0x[0-9a-f]{64}$'),
  state text not null check (state in ('leased','prepared','confirmed','reverted','released')),
  until_at timestamptz not null,
  created_at timestamptz not null default now(),
  tx_hash text unique check (tx_hash is null or tx_hash ~ '^0x[0-9a-f]{64}$'),
  nonce bigint check (nonce is null or nonce >= 0),
  reserved_fee_wei bigint not null default 0 check (reserved_fee_wei >= 0),
  check ((state in ('prepared','confirmed','reverted')) = (tx_hash is not null and nonce is not null))
);
create index if not exists hype_relay_v1_job_nullifier
  on public.hype_relay_v1_job(relayer, nullifier, created_at desc);

create table if not exists public.hype_relay_v1_quota (
  day date not null,
  actor text not null check (actor = 'global' or actor ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 0 check (attempts >= 0),
  reserved_fee_wei bigint not null default 0 check (reserved_fee_wei >= 0),
  primary key(day,actor)
);
alter table public.hype_relay_v1_lane enable row level security;
alter table public.hype_relay_v1_job enable row level security;
alter table public.hype_relay_v1_quota enable row level security;
revoke all on public.hype_relay_v1_lane, public.hype_relay_v1_job, public.hype_relay_v1_quota
  from public, anon, authenticated;

create or replace function public.hype_relay_v1_status(p_relayer text,p_pool text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare lane public.hype_relay_v1_lane;
declare job public.hype_relay_v1_job;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  select * into lane from public.hype_relay_v1_lane where relayer=p_relayer;
  if not found then return jsonb_build_object('state','ready'); end if;
  if lane.pool <> p_pool then return jsonb_build_object('state','paused'); end if;
  select * into job from public.hype_relay_v1_job where id=lane.active_job;
  if not found or (job.state='leased' and job.until_at <= clock_timestamp()) then
    return jsonb_build_object('state','ready');
  end if;
  return jsonb_build_object('state',job.state,'hash',job.tx_hash,'nonce',job.nonce);
end;
$$;

create or replace function public.hype_relay_v1_take(
  p_relayer text,p_pool text,p_nullifier text,p_digest text,p_actor text,p_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare lane public.hype_relay_v1_lane;
declare active public.hype_relay_v1_job;
declare prior public.hype_relay_v1_job;
declare utc_day date := (clock_timestamp() at time zone 'UTC')::date;
declare global_attempts integer;
declare actor_attempts integer;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  if p_actor is null or p_actor !~ '^[0-9a-f]{64}$' then raise exception 'Invalid quota actor'; end if;
  insert into public.hype_relay_v1_lane(relayer,pool) values(p_relayer,p_pool) on conflict do nothing;
  select * into lane from public.hype_relay_v1_lane where relayer=p_relayer for update;
  if lane.pool <> p_pool then return jsonb_build_object('state','paused'); end if;
  select * into prior from public.hype_relay_v1_job
    where relayer=p_relayer and nullifier=p_nullifier and state in ('prepared','confirmed')
    order by created_at desc limit 1;
  if found then
    if prior.digest <> p_digest then return jsonb_build_object('state','conflict'); end if;
    return jsonb_build_object('state','replay','hash',prior.tx_hash);
  end if;
  if lane.active_job is not null then
    select * into strict active from public.hype_relay_v1_job where id=lane.active_job;
    if active.state='prepared' then return jsonb_build_object('state','paused'); end if;
    if active.state<>'leased' or active.until_at > clock_timestamp() then return jsonb_build_object('state','busy'); end if;
    update public.hype_relay_v1_job set state='released' where id=active.id;
    update public.hype_relay_v1_lane set active_job=null where relayer=p_relayer;
  end if;
  -- Lock the UTC global count BEFORE the actor count; all callers use the same order.
  insert into public.hype_relay_v1_quota(day,actor) values(utc_day,'global') on conflict do nothing;
  select attempts into global_attempts from public.hype_relay_v1_quota where day=utc_day and actor='global' for update;
  if global_attempts >= 80 then return jsonb_build_object('state','rate'); end if;
  insert into public.hype_relay_v1_quota(day,actor) values(utc_day,p_actor) on conflict do nothing;
  select attempts into actor_attempts from public.hype_relay_v1_quota where day=utc_day and actor=p_actor for update;
  if actor_attempts >= 12 then return jsonb_build_object('state','rate'); end if;
  update public.hype_relay_v1_quota set attempts=attempts+1 where day=utc_day and actor in ('global',p_actor);
  insert into public.hype_relay_v1_job(id,relayer,nullifier,digest,state,until_at)
    values(p_id,p_relayer,p_nullifier,p_digest,'leased',clock_timestamp()+interval '50 seconds');
  update public.hype_relay_v1_lane set active_job=p_id where relayer=p_relayer;
  return jsonb_build_object('state','leased');
end;
$$;

create or replace function public.hype_relay_v1_prepare(
  p_relayer text,p_id uuid,p_hash text,p_nonce bigint,p_fee_wei bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
declare lane public.hype_relay_v1_lane;
declare job public.hype_relay_v1_job;
declare utc_day date := (clock_timestamp() at time zone 'UTC')::date;
declare spent bigint;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  if p_fee_wei is null or p_fee_wei <= 0 or p_fee_wei > 500000000000000 then return false; end if;
  select * into lane from public.hype_relay_v1_lane where relayer=p_relayer for update;
  if not found or lane.active_job is distinct from p_id then return false; end if;
  select * into job from public.hype_relay_v1_job where id=p_id;
  if not found or job.state<>'leased' or job.until_at <= clock_timestamp() then return false; end if;
  insert into public.hype_relay_v1_quota(day,actor) values(utc_day,'global') on conflict do nothing;
  select reserved_fee_wei into spent from public.hype_relay_v1_quota where day=utc_day and actor='global' for update;
  -- Conservative gross fee cap: reserve maximum at signing; no automatic refund.
  if spent + p_fee_wei > 1500000000000000 then return false; end if;
  update public.hype_relay_v1_quota set reserved_fee_wei=spent+p_fee_wei where day=utc_day and actor='global';
  update public.hype_relay_v1_job set state='prepared',tx_hash=p_hash,nonce=p_nonce,reserved_fee_wei=p_fee_wei where id=p_id;
  return true;
end;
$$;

create or replace function public.hype_relay_v1_release(p_relayer text,p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare lane public.hype_relay_v1_lane;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  select * into lane from public.hype_relay_v1_lane where relayer=p_relayer for update;
  if not found or lane.active_job is distinct from p_id then return false; end if;
  update public.hype_relay_v1_job set state='released' where id=p_id and state='leased';
  if not found then return false; end if;
  update public.hype_relay_v1_lane set active_job=null where relayer=p_relayer;
  return true;
end;
$$;

create or replace function public.hype_relay_v1_finish(p_relayer text,p_hash text,p_success boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare lane public.hype_relay_v1_lane;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  if p_success is null then return false; end if;
  select * into lane from public.hype_relay_v1_lane where relayer=p_relayer for update;
  if not found or lane.active_job is null then return false; end if;
  update public.hype_relay_v1_job set state=case when p_success then 'confirmed' else 'reverted' end
    where id=lane.active_job and tx_hash=p_hash and state='prepared';
  if not found then return false; end if;
  update public.hype_relay_v1_lane set active_job=null where relayer=p_relayer;
  return true;
end;
$$;

revoke all on function
 public.hype_relay_v1_status(text,text),
 public.hype_relay_v1_take(text,text,text,text,text,uuid),
 public.hype_relay_v1_prepare(text,uuid,text,bigint,bigint),
 public.hype_relay_v1_release(text,uuid),
 public.hype_relay_v1_finish(text,text,boolean)
 from public, anon, authenticated;
grant execute on function
 public.hype_relay_v1_status(text,text),
 public.hype_relay_v1_take(text,text,text,text,text,uuid),
 public.hype_relay_v1_prepare(text,uuid,text,bigint,bigint),
 public.hype_relay_v1_release(text,uuid),
 public.hype_relay_v1_finish(text,text,boolean)
 to service_role;
