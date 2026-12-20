create table public.mainnet_preview_delivery(
 id integer generated always as identity primary key,
 asset text not null check (asset in ('HYPE','USDC','VEYLORA')),
 tx_hash text not null check(tx_hash ~ '^0x[0-9a-f]{64}$'),
 ticket text not null check(length(ticket) between 1550 and 6008 and ticket ~ '^gloam2t\.[A-Za-z0-9_-]+$'),
 digest text generated always as (md5(ticket)) stored,
 unique(asset,tx_hash,digest)
);
create table public.mainnet_preview_wallets(user_id uuid primary key references auth.users(id) on delete cascade, identity_address text not null check(identity_address ~ '^0x[0-9a-f]{40}$'),verified_at timestamptz not null);
create table public.mainnet_preview_markets(
 id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id),title text not null check(length(title) between 1 and 180), description text not null check(length(description)<=8000),quantity text not null check(length(quantity)<=180),category text not null check(category in('otc','dao-procurement','web3-services')),closes_at timestamptz not null,currency text not null check(currency='HYPE'),status text not null check(status='open'),is_demo boolean not null check(not is_demo),tie_break_rule text not null check(tie_break_rule='earliest_valid_bid'),created_at timestamptz default now(),winner_bid_id uuid);
create table public.mainnet_preview_bids(id uuid primary key default gen_random_uuid(),market_id uuid references public.mainnet_preview_markets(id),bidder_id uuid references auth.users(id),amount numeric,committed_at timestamptz default now());
create table public.mainnet_preview_feedback(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),category text,message text check(length(message)<=5000));
alter table public.mainnet_preview_wallets enable row level security;
revoke all on public.mainnet_preview_wallets from public,anon,authenticated;
grant select,insert on public.mainnet_preview_wallets to service_role;
alter table public.mainnet_preview_delivery enable row level security;
revoke all on public.mainnet_preview_delivery from public,anon,authenticated;
grant select,insert on public.mainnet_preview_delivery to service_role;
alter table public.mainnet_preview_markets enable row level security;
revoke all on public.mainnet_preview_markets from public,anon,authenticated;
grant select,insert on public.mainnet_preview_markets to service_role;
alter table public.mainnet_preview_bids enable row level security;
revoke all on public.mainnet_preview_bids from public,anon,authenticated;
grant select,insert on public.mainnet_preview_bids to service_role;
alter table public.mainnet_preview_feedback enable row level security;
revoke all on public.mainnet_preview_feedback from public,anon,authenticated;
grant select,insert on public.mainnet_preview_feedback to service_role;
grant usage on sequence public.mainnet_preview_delivery_id_seq to service_role;
grant select on public.mainnet_preview_wallets,public.mainnet_preview_bids to authenticated;
grant select on public.mainnet_preview_markets to anon,authenticated;
grant insert(owner_id,title,description,quantity,category,closes_at,currency,status,is_demo,tie_break_rule) on public.mainnet_preview_markets to authenticated;
grant insert(user_id,category,message) on public.mainnet_preview_feedback to authenticated;
create policy own_wallet on public.mainnet_preview_wallets for select to authenticated using(user_id=auth.uid());
create policy own_bids on public.mainnet_preview_bids for select to authenticated using(bidder_id=auth.uid());
create policy public_board on public.mainnet_preview_markets for select to anon,authenticated using(true);
create policy publish_verified on public.mainnet_preview_markets for insert to authenticated with check(owner_id=auth.uid() and closes_at>now() and exists(select 1 from public.mainnet_preview_wallets where user_id=auth.uid()));
create policy own_feedback on public.mainnet_preview_feedback for insert to authenticated with check(user_id=auth.uid());
