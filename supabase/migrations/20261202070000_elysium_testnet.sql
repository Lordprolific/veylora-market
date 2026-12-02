create table if not exists public.elysium_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  identity_address text not null unique check (identity_address ~ '^0x[0-9a-f]{40}$'),
  verified_at timestamptz not null default now()
);
alter table public.elysium_identities enable row level security;
revoke all on public.elysium_identities from public, anon, authenticated;
grant select on public.elysium_identities to authenticated;
grant select, insert, update, delete on public.elysium_identities to service_role;
drop policy if exists "users read own Elysium identity" on public.elysium_identities;
create policy "users read own Elysium identity" on public.elysium_identities
  for select to authenticated using (user_id = (select auth.uid()));

alter table public.bids add column if not exists private_recipient text;
alter table public.bids drop constraint if exists bids_private_recipient_check,
  add constraint bids_private_recipient_check check (private_recipient is null
    or private_recipient ~ '^cloak:[0-9a-fA-F]{128}$'
    or private_recipient ~ '^cloak:gloamr1[.][A-Za-z0-9_-]{122}$');

drop policy if exists "Elysium users create HYPE requests" on public.markets;
create policy "Elysium users create HYPE requests" on public.markets for insert to authenticated
  with check (owner_id = (select auth.uid()) and currency = 'HYPE' and status = 'open'
    and winner_bid_id is null and not is_demo
    and exists (select 1 from public.elysium_identities where user_id = (select auth.uid())));

drop policy if exists "enforce HYPE market identity" on public.markets;
create policy "enforce HYPE market identity" on public.markets as restrictive for insert to authenticated
  with check (currency <> 'HYPE' or (status = 'open' and winner_bid_id is null and not is_demo
    and exists (select 1 from public.elysium_identities where user_id = (select auth.uid()))));

drop policy if exists "Elysium suppliers submit HYPE offers" on public.bids;
create policy "Elysium suppliers submit HYPE offers" on public.bids for insert to authenticated
  with check (bidder_id = (select auth.uid()) and committed_at = now()
    and private_recipient ~ '^cloak:[0-9a-fA-F]{128}$' and settlement_address is null
    and exists (select 1 from public.elysium_identities where user_id = (select auth.uid()))
    and exists (select 1 from public.markets m where m.id = market_id and m.currency = 'HYPE'
      and m.status = 'open' and m.closes_at > now() and m.owner_id <> (select auth.uid())));

drop policy if exists "enforce HYPE bid identity" on public.bids;
create policy "enforce HYPE bid identity" on public.bids as restrictive for insert to authenticated
  with check (not exists (select 1 from public.markets where id = market_id and currency = 'HYPE')
    or (committed_at = now() and private_recipient is not null
      and private_recipient ~ '^cloak:[0-9a-fA-F]{128}$' and settlement_address is null
      and exists (select 1 from public.elysium_identities where user_id = (select auth.uid()))));

create or replace function public.publish_elysium_market_slot(
  p_slot_start timestamptz,
  p_owner_id uuid,
  p_title text,
  p_description text,
  p_quantity text,
  p_closes_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_market_id uuid;
  v_claimed_slot timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role required';
  end if;
  if p_slot_start is null or p_owner_id is null or p_closes_at <= now() then
    raise exception 'Invalid publishing parameters';
  end if;
  insert into public.market_publisher_slots(slot_start)
  values (p_slot_start)
  on conflict (slot_start) do nothing
  returning slot_start into v_claimed_slot;
  if v_claimed_slot is null then
    select market_id into v_market_id from public.market_publisher_slots where slot_start = p_slot_start;
    return v_market_id;
  end if;
  insert into public.markets(owner_id,title,description,quantity,currency,category,closes_at,status,is_demo)
  values(p_owner_id,p_title,p_description,p_quantity,'HYPE','otc',p_closes_at,'open',false)
  returning id into v_market_id;
  update public.market_publisher_slots set market_id=v_market_id where slot_start=p_slot_start;
  return v_market_id;
end;
$$;
revoke all on function public.publish_elysium_market_slot(timestamptz,uuid,text,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.publish_elysium_market_slot(timestamptz,uuid,text,text,text,timestamptz) to service_role;

-- Legacy Zcash receipts keep their original format.
alter table public.settlements drop constraint if exists txid_format,
  add constraint txid_format check (txid is null or
    (network = 'elysium-testnet' and txid ~ '^0x[0-9a-f]{64}$') or
    (network <> 'elysium-testnet' and txid ~ '^[0-9a-fA-F]{64}$'));

create unique index if not exists settlements_elysium_txid_once on public.settlements(txid)
  where network = 'elysium-testnet' and status = 'confirmed';

create or replace function public.record_elysium_settlement(
  p_market_id uuid, p_bid_id uuid, p_user_id uuid, p_action text,
  p_txid text, p_commitment text, p_confirmations integer
) returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  m public.markets%rowtype;
  b public.bids%rowtype;
  s public.settlements%rowtype;
begin
  select * into strict m from public.markets where id = p_market_id and currency = 'HYPE' for update;
  select * into strict b from public.bids where id = m.winner_bid_id and market_id = m.id;
  if b.id is distinct from p_bid_id or b.private_recipient is null or b.private_recipient !~ '^cloak:[0-9a-fA-F]{128}$' then
    raise exception 'Award changed';
  end if;
  if p_action = 'verify' then
    if b.bidder_id is distinct from p_user_id then raise exception 'Only the winning bidder can verify'; end if;
  elsif p_action in ('submit', 'complete') then
    if m.owner_id is distinct from p_user_id then raise exception 'Only the request owner can submit or complete'; end if;
  else
    raise exception 'Unsupported settlement action';
  end if;

  select * into s from public.settlements where market_id = m.id;
  if s.id is not null and s.network <> 'elysium-testnet' then raise exception 'Incompatible settlement'; end if;
  if p_action = 'complete' then
    if m.status = 'completed' then return 'completed'; end if;
    if m.status <> 'settlement_confirmed' or s.status is distinct from 'confirmed' then
      raise exception 'Verified payment is required';
    end if;
    update public.markets set status = 'completed' where id = m.id;
    return 'completed';
  end if;

  if m.status in ('settlement_confirmed', 'completed') then return m.status::text; end if;
  if m.status not in ('awarded', 'settlement_submitted') or p_txid is null
      or p_txid !~ '^0x[0-9a-f]{64}$' or coalesce(p_confirmations, 0) < 3 then
    raise exception 'Confirmed on-chain transaction is required';
  end if;

  if p_action = 'submit' then
    insert into public.settlements(market_id, network, txid, status, submitted_at)
    values (m.id, 'elysium-testnet', p_txid, 'submitted', now())
    on conflict (market_id) do update set txid = excluded.txid, status = excluded.status,
      submitted_at = excluded.submitted_at;
    update public.markets set status = 'settlement_submitted' where id = m.id;
    return 'settlement_submitted';
  end if;

  if m.status <> 'settlement_submitted' or s.txid is distinct from p_txid or not coalesce(p_commitment ~ '^[0-9]{1,78}$', false) then
    raise exception 'Payment evidence changed';
  end if;
  update public.settlements set status = 'confirmed', confirmed_at = now(),
    evidence = jsonb_build_object('verifier', 'cloak-hype-note', 'commitment', p_commitment, 'confirmations', p_confirmations)
    where id = s.id;
  update public.markets set status = 'settlement_confirmed' where id = m.id;
  return 'settlement_confirmed';
end;
$$;

revoke all on function public.record_elysium_settlement(uuid,uuid,uuid,text,text,text,integer) from public, anon, authenticated;
grant execute on function public.record_elysium_settlement(uuid,uuid,uuid,text,text,text,integer) to service_role;
