-- Testnet only. Rows contain no sender, recipient, amount, plaintext or
-- fragment key. Only a service role may read by the random derived locator.
create table public.hype_testnet_claim_links (
  pool text not null check (pool ~ '^0x[0-9a-f]{40}$'),
  id text not null check (id ~ '^[0-9a-f]{64}$'),
  box text not null check (length(box) between 64 and 8100 and box ~ '^[A-Za-z0-9_-]+$'),
  primary key(pool,id)
);
alter table public.hype_testnet_claim_links enable row level security;
revoke all on public.hype_testnet_claim_links from public, anon, authenticated, service_role;
grant select on public.hype_testnet_claim_links to service_role;

create function public.hype_testnet_claim_link_store(p_pool text,p_id text,p_box text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare current_box text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'service_role required'; end if;
  if p_pool is null or p_pool !~ '^0x[0-9a-f]{40}$'
     or p_id is null or p_id !~ '^[0-9a-f]{64}$'
     or p_box is null or length(p_box) not between 64 and 8100 or p_box !~ '^[A-Za-z0-9_-]+$' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(99801,441);
  select box into current_box from public.hype_testnet_claim_links where pool=p_pool and id=p_id;
  if found then return current_box = p_box; end if;
  -- Bound anonymous storage. Never expire existing links or overwrite a row.
  if (select count(*) from public.hype_testnet_claim_links) >= 10000 then return false; end if;
  insert into public.hype_testnet_claim_links(pool,id,box) values(p_pool,p_id,p_box);
  return true;
end;
$$;
revoke all on function public.hype_testnet_claim_link_store(text,text,text) from public, anon, authenticated;
grant execute on function public.hype_testnet_claim_link_store(text,text,text) to service_role;
