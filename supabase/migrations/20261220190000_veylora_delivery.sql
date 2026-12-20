-- Only the allowed asset labels change. All existing journals, grants and RLS remain intact.
alter table public.mainnet_preview_delivery
  drop constraint mainnet_preview_delivery_asset_check,
  add constraint mainnet_preview_delivery_asset_check check (asset in ('HYPE','USDC','VEYLORA'));
