-- Blind testnet lane: keep the per-transaction ceiling and confirmed balance floor,
-- without the legacy daily fee reservation. Shared job/receipt state is unchanged.
create function public.hype_relay_pass_prepare_on_demand(
  p_relayer text,p_id uuid,p_hash text,p_nonce bigint,p_fee_wei bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
declare lane public.hype_relay_v1_lane;
declare job public.hype_relay_v1_job;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  if p_fee_wei is null or p_fee_wei <= 0 or p_fee_wei > 500000000000000 then return false; end if;
  select * into lane from public.hype_relay_v1_lane where relayer=p_relayer for update;
  if not found or lane.active_job is distinct from p_id then return false; end if;
  select * into job from public.hype_relay_v1_job where id=p_id;
  if not found or job.state<>'leased' or job.until_at <= clock_timestamp() then return false; end if;
  update public.hype_relay_v1_job set state='prepared',tx_hash=p_hash,nonce=p_nonce,reserved_fee_wei=p_fee_wei where id=p_id;
  return true;
end;
$$;

revoke all on function public.hype_relay_pass_prepare_on_demand(text,uuid,text,bigint,bigint) from public, anon, authenticated;
grant execute on function public.hype_relay_pass_prepare_on_demand(text,uuid,text,bigint,bigint) to service_role;
