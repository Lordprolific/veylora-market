# Hosted relay verification (Elysium Testnet only)

> [!WARNING]
> **Archived testnet instructions.** VeyLora now runs on Elysium Mainnet (99901). Do not use these settings or addresses with real funds. See the [mainnet guide](MAINNET.md).

Keep both the browser Vault flag and server relay flag off for ordinary previews.
A protected release-check preview must point to an isolated database and only
accept the linked addresses of the dedicated test wallets. No shared production
database migration, production credentials, or production alias change is part of
this preview test.

Server-only Vercel sensitive variables:

- `HYPE_RELAY_WRAPPING_SECRET`: independent random 32-byte hex secret. Never use a
  Supabase credential or commit it to source.
- `HYPE_TESTNET_RELAY_ENVELOPE`: generated offline using the dedicated testnet
  relay signer and the independent secret. Bind the envelope to chain 99801,
  the exact Vault, and the expected signer. Never log either value.
- `HYPE_RELAY_PREVIEW_WALLETS`: dedicated linked test-wallet addresses, separated
  by commas. Outside Vercel production the allowlist fails closed by default.

Pin the Vault deployment block, runtime code hash, pool address and expected
relay address. When enabling the protected rehearsal, set the front-end relay
URL to the same-origin route `/api/hype-relay`; never put credentials in a
`VITE_` variable. The relay authenticates the linked account, so the campaign
must not promise privacy from the relay operator.

Verify: anonymous refusal, unknown preview-wallet refusal, two-wallet invoice and
claim, wrong-recipient rejection, spendable balance after restart, confirmed
public withdrawal, and interrupted receipt recovery with no repeat broadcast.
Test bridge delivery separately through native HyperEVM Testnet 998 to Elysium
Testnet 99801, then confirm the separate spendable Vault deposit.
