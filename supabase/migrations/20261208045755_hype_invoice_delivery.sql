-- Only the testnet relay can write ciphertext. Reads go through a shared feed,
-- never a wallet, account, receive tag or invoice ID lookup.
create table public.hype_testnet_invoice_delivery (
  id integer generated always as identity primary key,
  pool text not null check (pool ~ '^0x[0-9a-f]{40}$'),
  tx_hash text not null check (tx_hash ~ '^0x[0-9a-f]{64}$'),
  ticket text not null check (length(ticket) between 80 and 2200 and ticket ~ '^gloam2t\.[A-Za-z0-9_.-]+$'),
  unique (pool, tx_hash)
);
create index hype_testnet_invoice_delivery_feed on public.hype_testnet_invoice_delivery (pool, id);
alter table public.hype_testnet_invoice_delivery enable row level security;
revoke all privileges on public.hype_testnet_invoice_delivery from public, anon, authenticated;
revoke all privileges on sequence public.hype_testnet_invoice_delivery_id_seq from public, anon, authenticated;
grant select, insert on public.hype_testnet_invoice_delivery to service_role;
grant usage on sequence public.hype_testnet_invoice_delivery_id_seq to service_role;
