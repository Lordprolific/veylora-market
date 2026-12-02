# Veylora Market

Veylora is an experimental deal desk for OTC and token requests, DAO procurement, and Web3 services on **Elysium Testnet (99801)**. The [live dashboard](https://veylora-market.vercel.app/dashboard) connects to the [HYPE marketplace](https://veylora-market.vercel.app/marketplace).

## What works now

- Connect an injected EVM wallet on the dashboard. The picker discovers EIP-6963 wallets and supports compatible legacy injection, including OKX. On mobile, open the site inside a compatible wallet's in-app browser. This release does not provide WalletConnect QR pairing.
- Sign a short-lived, single-use, same-origin message to link the wallet to the current Veylora account. Signing does not send HYPE or approve any transaction.
- Browse and publish test HYPE requests. Samples are labeled and are not live trades. Live offers, awards and marketplace settlement are not enabled.
- Preview the private HYPE Vault. Deposits, payments, claims and withdrawals stay disabled until the public testnet flow is verified. See [Private HYPE testnet](docs/PRIVATE-HYPE-TESTNET.md).

## Development

Use Node.js/npm, Supabase and a Vercel-compatible environment for the server routes. Review and apply the schema and migrations in order, and enable Supabase anonymous sign-ins for wallet-first sessions. Set public client variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only in the server environment. Never expose the service key in a browser bundle.

```sh
npm ci
npm run dev
npm run build
```

Verify wallet connection, network changes, signed sign-in and explicit RFQ creation in a preview before release. The testnet-only Vault uses separate configuration; leave it disabled for standard builds.

## Limits

Do not use real funds or include sensitive details in public requests. Wallet sign-in is not a payment and does not hide public requests, wallet-link metadata, or network activity. Browser-local anonymous sessions do not support cross-device account recovery. Mainnet requires a separate release decision, operational readiness and independent review.
