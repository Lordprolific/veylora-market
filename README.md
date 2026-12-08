# VeyLora Market

VeyLora is a privacy-first OTC and procurement desk on **Elysium Testnet (chain ID 99801)**. The project brings requests for quotes (RFQs), DAO procurement and private HYPE payments into one workflow, without treating a quote, an award or a submitted payment as confirmed settlement.

[Website](https://veyloramarket.xyz/) · [OTC Desk](https://veyloramarket.xyz/marketplace) · [Dashboard](https://veyloramarket.xyz/dashboard) · [Roadmap](https://veyloramarket.xyz/roadmap/) · [Tokenomics](https://veyloramarket.xyz/tokenomics/) · [Official X](https://x.com/veyloramarket)

## Planned launch schedule

Monday, 14 December 2026 (UTC):

| Milestone | Target time |
| --- | --- |
| Elysium mainnet, subject to readiness checks | 10:00 UTC |
| Token launch on Montra | 12:00 UTC |

Until mainnet availability is confirmed, use test HYPE only. See the [release checklist](docs/RELEASE-CHECKLIST.md) for the mainnet criteria.

## Testnet status

| Area | Status |
| --- | --- |
| OTC and DAO procurement | Browse and publish public test-HYPE requests for OTC deals, procurement and Web3 services. |
| Private RFQs | The sealed-quote walkthrough is available. Live supplier bids, awards and marketplace settlement are not enabled. |
| Private payments | The VeyLora-operated Vault, private HYPE payments, invoices and recipient-bound claim links are in development or preview. The payments implementation uses `@gloamtrade/sdk`. Do not send funds until the public testnet flow is enabled and verified. |
| Bridge | The bridge preview simulates routes. It does not use a bridge SDK or move funds. |

## Get started

1. Open the [OTC Desk](https://veyloramarket.xyz/marketplace) or [Dashboard](https://veyloramarket.xyz/dashboard).
2. Connect a compatible EVM wallet on Elysium Testnet. Use the wallet’s in-app browser on mobile if injection isn’t available in your usual browser. Sign-in uses a message and does not send HYPE.
3. Publish a test request with public details only. To report it, use the full browser address including `#request-…` and [Feedback & Support](https://veyloramarket.xyz/contact).

Use only test HYPE. Never share private keys, recovery phrases or payment claim links. Published request details are public; payments and settlement have separate privacy boundaries.

## Development

Use Node.js/npm, Supabase and a Vercel-compatible environment for server routes. See [testnet setup](docs/TESTNET-INTEGRATION.md), [wallet integration](docs/VEYLORA-WALLET-INTEGRATION.md), [Vault verification](docs/PRIVATE-HYPE-TESTNET.md) and the [release checklist](docs/RELEASE-CHECKLIST.md).

```sh
npm ci
npm run dev
npm run build
```
