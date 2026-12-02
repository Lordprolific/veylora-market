-- Trusted Veylora server routes need the table privileges even when the role bypasses RLS.
grant select on public.markets, public.bids, public.settlements to service_role;
grant update (status, winner_bid_id) on public.markets to service_role;
grant insert, update on public.settlements to service_role;
