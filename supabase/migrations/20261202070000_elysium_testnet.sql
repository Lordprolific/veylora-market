drop policy if exists "wallet-verified users create markets" on public.markets;
drop policy if exists "wallet-verified bidders submit own bid" on public.bids;
alter table public.wallet_identities drop constraint if exists wallet_identities_network_check,
  add constraint wallet_identities_network_check check (network in ('testnet','mainnet','elysium-testnet'));
alter table public.bids drop constraint if exists bids_settlement_address_check,
  drop constraint if exists bids_settlement_address_testnet_format,
  add constraint bids_settlement_address_testnet_format check (settlement_address is null
    or settlement_address ~ '^(tm|t2)[a-km-zA-HJ-NP-Z1-9]{25,40}$'
    or settlement_address ~ '^0x[0-9a-fA-F]{40}$');
alter table public.markets alter column currency set default 'HYPE';

drop policy if exists "verified wallet users create markets" on public.markets;
create policy "verified wallet users create markets"
  on public.markets for insert to authenticated
  with check (
    (select auth.uid()) = owner_id and currency = 'HYPE'
    and exists (
      select 1 from public.wallet_identities wi
      where wi.user_id = (select auth.uid())
        and wi.network = 'elysium-testnet'
    )
  );

drop policy if exists "verified wallet bidder submits own bid" on public.bids;
create policy "verified wallet bidder submits own bid"
  on public.bids for insert to authenticated
  with check (
    (select auth.uid()) = bidder_id and settlement_address ~ '^0x[0-9a-fA-F]{40}$'
    and exists (
      select 1 from public.wallet_identities wi
      where wi.user_id = (select auth.uid())
        and wi.network = 'elysium-testnet'
    )
    and exists (
      select 1 from public.markets m
      where m.id = market_id
        and m.status = 'open' and m.currency = 'HYPE'
        and m.closes_at > now()
        and m.owner_id <> (select auth.uid())
    )
  );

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
