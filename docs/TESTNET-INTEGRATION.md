# Elysium Testnet integration

> [!WARNING]
> **Archived testnet instructions.** VeyLora now runs on Elysium Mainnet (99901). Do not use these settings or addresses with real funds. See the [mainnet guide](MAINNET.md).

Current network: **Elysium Testnet (99801)**. Use the [official site](https://veyloramarket.xyz/), [OTC Desk](https://veyloramarket.xyz/marketplace) and [dashboard](https://veyloramarket.xyz/dashboard). Do not use mainnet assets or credentials.

## Application setup

- Use the repository’s current Supabase schema and migrations. Enable anonymous sign-ins for wallet-first sessions and verify row-level access before release.
- Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the frontend. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only for server routes. Never expose a service-role key in the browser.
- Use `npm ci`, `npm run dev`, and `npm run build`. The wallet sign-in API requires a deployment or a local environment that serves the Vercel routes; a static Vite preview alone does not provide those routes.

## Verification

Confirm the [wallet sign-in](VEYLORA-WALLET-INTEGRATION.md), then publish a clearly labelled test request and open the full `#request-…` link signed out. Check that the expected title and public terms match. This checks publication only, not supplier bids, awards or settlement.

Private HYPE payments use a separate Vault and relay. Keep writes disabled in standard builds. Follow the [Vault verification runbook](PRIVATE-HYPE-TESTNET.md) before enabling anything beyond preview. Cross-chain bridge routes in the preview are simulated.
