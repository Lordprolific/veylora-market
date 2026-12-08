-- Elysium Testnet blind passes: no UTC-day cutoff. Keep the existing
-- single signer lane, confirmed-receipt reconciliation, and replay protection.
-- The account-linked legacy RPC is unchanged.
create function public.hype_relay_pass_take_on_demand(
  p_relayer text, p_pool text, p_nullifier text, p_digest text, p_pass text, p_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare lane public.hype_relay_v1_lane;
declare active public.hype_relay_v1_job;
declare prior public.hype_relay_v1_job;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  if p_pass is null or p_pass !~ '^[0-9a-f]{64}$' then raise exception 'Invalid pass ID'; end if;
  insert into public.hype_relay_pass_spent(id) values(p_pass) on conflict do nothing;
  if not found then return jsonb_build_object('state','pass_spent'); end if;
  insert into public.hype_relay_v1_lane(relayer,pool) values(p_relayer,p_pool) on conflict do nothing;
  select * into lane from public.hype_relay_v1_lane where relayer=p_relayer for update;
  if lane.pool <> p_pool then delete from public.hype_relay_pass_spent where id=p_pass; return jsonb_build_object('state','paused'); end if;
  select * into prior from public.hype_relay_v1_job
    where relayer=p_relayer and nullifier=p_nullifier and state in ('prepared','confirmed')
    order by created_at desc limit 1;
  if found then
    if prior.digest <> p_digest then delete from public.hype_relay_pass_spent where id=p_pass; return jsonb_build_object('state','conflict'); end if;
    return jsonb_build_object('state','replay','hash',prior.tx_hash);
  end if;
  if lane.active_job is not null then
    select * into strict active from public.hype_relay_v1_job where id=lane.active_job;
    if active.state='prepared' then delete from public.hype_relay_pass_spent where id=p_pass; return jsonb_build_object('state','paused'); end if;
    if active.state<>'leased' or active.until_at > clock_timestamp() then delete from public.hype_relay_pass_spent where id=p_pass; return jsonb_build_object('state','busy'); end if;
    update public.hype_relay_v1_job set state='released' where id=active.id;
    update public.hype_relay_v1_lane set active_job=null where relayer=p_relayer;
  end if;
  insert into public.hype_relay_v1_job(id,relayer,nullifier,digest,state,until_at)
    values(p_id,p_relayer,p_nullifier,p_digest,'leased',clock_timestamp()+interval '50 seconds');
  update public.hype_relay_v1_lane set active_job=p_id where relayer=p_relayer;
  return jsonb_build_object('state','leased');
end;
$$;
revoke all on function public.hype_relay_pass_take_on_demand(text,text,text,text,text,uuid) from public, anon, authenticated;
grant execute on function public.hype_relay_pass_take_on_demand(text,text,text,text,text,uuid) to service_role;
