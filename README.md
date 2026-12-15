# VeyLora Market

VeyLora brings private HYPE and USDC payments, an OTC request board and DAO procurement into one workspace on **Elysium Mainnet (chain ID 99901)**.

[Website](https://veyloramarket.xyz/) · [Dashboard](https://veyloramarket.xyz/dashboard) · [Marketplace](https://veyloramarket.xyz/marketplace) · [Documentation](docs/README.md) · [Support](https://veyloramarket.xyz/contact)

> [!IMPORTANT]
> Mainnet uses real assets. Keep the browser profile and site data you used to create your Vault. Clearing them can permanently remove access to private funds. Reconnecting a wallet alone cannot restore private notes.

## Start here

1. Open the dashboard and connect a [compatible EVM wallet](docs/VEYLORA-WALLET-INTEGRATION.md). Check the domain, account and network before signing.
2. Choose the [HYPE Vault](https://veyloramarket.xyz/vault) or [USDC Vault](https://veyloramarket.xyz/usdc/vault). A public wallet balance and a private Vault balance are separate.
3. To receive privately, share your receive tag. To pay, check the asset, amount and recipient. To give away funds, choose who can claim before sharing the link.

| Feature | What you can do |
| --- | --- |
| Private payments | Deposit, send, receive, request payment by invoice and withdraw in HYPE or USDC. Deposits and withdrawals are public. |
| Claim links | Send to a specific recipient or create a single-use giveaway with an optional answer. Confirmed claims leave the creator’s open list and appear in the notification bell. |
| [Bridge](https://veyloramarket.xyz/private-bridge/) and [Swap](https://veyloramarket.xyz/private-bridge/#swap) | Use the native HyperEVM bridge, [route from 17 networks](https://veyloramarket.xyz/multichain/) into Elysium through LI.FI, or review a HYPE/USDC swap quote. These are public wallet operations. |
| [Bridge to Vault](https://veyloramarket.xyz/private-bridge/#vault) | Bridge native HYPE to your own Elysium wallet, verify both receipts, then approve a separate deposit to My Vault or Recipient Vault. The sender and amounts remain public. Recipient Vault uses a one-use proof instead of the recipient’s wallet address. [Instructions and privacy limits](bridge-proof/README.md#bridge-to-vault-on-mainnet). |
| OTC and procurement | Browse or publish HYPE requests for OTC deals, DAO purchases and Web3 services. Published requests are public. Keep confidential terms off the board. A request or award does not settle a trade. |
| Workspace | Customise your name, avatar and theme. Return to the same wallet and browser to resume your profile. |

## Mainnet launch · 14 December 2026

VeyLora and **$VeyLora** are live. The [token page](https://veyloramarket.xyz/token/) links to the Montra market. Verify the address against the [launch record](token/verified-launch.json) before interacting with a token.

[Roadmap](https://veyloramarket.xyz/roadmap/) · [Tokenomics](https://veyloramarket.xyz/tokenomics/) · [Official X](https://x.com/veyloramarket)

Recent changes include a higher USDC amount limit, recovery checks for interrupted claims, creator notifications and aligned mobile dashboard controls. See the [mainnet guide](docs/MAINNET.md) for limits, older links and troubleshooting.

## Development

Use Node.js 24 and npm. The frontend uses React, TypeScript and Vite. Supabase and Vercel server routes handle account and payment services.

```sh
npm ci
npm run dev
```

Run the checks from the repository root.

```sh
npm run typecheck
node --experimental-strip-types --test tests/*.test.mjs
npm run build
```

Local Vite serves the frontend. Full wallet sign-in and relay flows need the server routes and an authorised environment. Read the [developer notes](docs/README.md) and [release checklist](docs/RELEASE-CHECKLIST.md) before deploying.
