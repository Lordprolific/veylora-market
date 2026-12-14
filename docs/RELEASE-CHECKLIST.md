# Mainnet release checklist

Use this for each release. Record the commit and results for that release separately. [Development setup](../README.md) · [Network and environment boundaries](README.md)

## Before merging

- [ ] From a clean checkout run `npm ci`, `npm run typecheck`, `node --experimental-strip-types --test tests/*.test.mjs` and `npm run build`. Investigate failed or skipped checks.
- [ ] Match the branch, Vercel environment and Supabase project to [Vite’s target checks](../vite.config.ts). Verify chain 99901, pool code, token addresses, decimal handling, relay configuration and live caps. Keep signing secrets out of browser bundles.
- [ ] Check database access policies, signed-out reads, failed sign-in, wallet changes, reconnect, explicit disconnect and profile isolation.
- [ ] Review public OTC request visibility, deadlines and direct links. Verify each enabled action independently of settlement.
- [ ] Check mobile and desktop layouts, keyboard navigation, zoom and reduced motion. Open the bell and launch panel at narrow widths.

## Payment regression checks

Use fixtures or controlled test environments. A preview URL may use real assets. Record any live checks separately from automated tests.

- [ ] Exercise HYPE and USDC independently. Test zero, precision, the app ceiling, amounts above it and a lower on-chain limit.
- [ ] Check deposit, withdrawal, invoice delivery and private payments with separate sender and recipient contexts. Confirm balances and receipts before marking a flow complete.
- [ ] Test open and protected giveaways, incorrect answers, wrong recipients, duplicate claims and interrupted transactions. Verify that only the confirmed link leaves the creator’s list and produces one alert. Check older links and refresh after creating a second link.
- [ ] Simulate an RPC outage and a lost relay response. Verify pending notes survive reload and recovery does not resubmit a transaction.
- [ ] Verify bridge source and destination states independently. Test expired swap quotes, wallet rejection and pending receipts.
- [ ] Inspect link previews and logs for leaked keys, answers or payment data. Use synthetic links only.

## After merging

- [ ] Match the deployed production commit to GitHub `main`. Check the live dashboard, both Vaults, link landing pages, marketplace, bridge and token page. Confirm the token link matches the [launch record](../token/verified-launch.json).
- [ ] Monitor errors and pending transactions. If rollback is needed, check journal and API compatibility with the previous build first. Preserve pending payment records and reconcile submitted hashes. Never ask users to clear Vault storage.
