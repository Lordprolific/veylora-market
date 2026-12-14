# VeyLora documentation

## Using mainnet

- [Vault, payments and claim links](MAINNET.md) covers the two assets, visibility of transactions, creator alerts and recovery.
- [Wallet connection and sign-in](VEYLORA-WALLET-INTEGRATION.md) explains what reconnecting restores.
- [Release checklist](RELEASE-CHECKLIST.md) covers testing, deployment and rollback.
- [Project overview and development commands](../README.md) lists the live product surfaces.

## Developer notes

The live network is **Elysium Mainnet, 99901**. Several historical filenames and database tables still contain “testnet” or “preview”. Check the actual chain configuration and deployment target before using a wallet.

| Area | Start with |
| --- | --- |
| Build targets and routing | [Vite configuration](../vite.config.ts), [Vercel rewrites](../vercel.json) |
| Marketplace and account | [Request board](../src/OtcDesk.tsx), [wallet authentication](../src/lib/elysium-market-auth.ts) |
| Network and amounts | [Vault configuration](../src/lib/hype-vault-config.ts), [asset registry](../src/lib/vault-payment-assets.ts), [RPC handling](../src/lib/public-rpc.ts) |
| Private payments | [Vault operations](../src/lib/hype-vault.ts), [browser storage](../src/lib/hype-vault-storage.ts), [relay](../api/hype-relay.ts) |
| Claim lifecycle | [Link encryption](../src/lib/claim-share.ts), [status](../src/lib/claim-status.ts), [recovery](../src/lib/claim-recovery.ts), [notifications](../src/PaymentNotifications.tsx) |
| Public transfers | [Bridge tracker](../src/lib/elysium-bridge-tracker.ts), [swap](../src/lib/elysium-test-swap.ts) |
| Token launch | [Launch data](../token/verified-launch.json), [record validation](../token/release-state.mjs) |

### Environment boundaries

- Use an isolated development project for Supabase. Only public client configuration such as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` belongs in Vite variables. Keep service credentials and signing keys on the server.
- The example environment file includes historical lab settings. Do not copy those settings into production. A local frontend build does not provision API routes, databases or relays.
- Vercel builds check the environment, Git branch and Supabase project together. Production uses `main`. The configured preview branch is `dot/usdc-dual-vault-candidate`. Preview can still interact with mainnet. Never assume funds are simulated.
- The Vault uses the SDK version pinned in [package.json](../package.json). Review the lockfile, supported assets, pool configuration and claim compatibility together when upgrading.

## Historical material

These documents preserve earlier experiments. Their addresses, flags and deployment steps are unsuitable for mainnet.

- [Testnet integration](TESTNET-INTEGRATION.md) and [bridge verification](../scripts/README-elysium-bridge.md)
- [Private HYPE lab](PRIVATE-HYPE-TESTNET.md) and [USDC preview](USDC-TESTNET-PREVIEW.md)
- [Hosted relay](ELYSIUM-HOSTED-RELAY.md) and [relay pass pilot](HYPE-RELAY-PASS-PREVIEW.md)
- [Testnet claim links](TESTNET-CLAIM-LINKS.md) and [invoice delivery](vault-invoice-delivery.md)
