# Elysium Testnet bridge verification

> [!WARNING]
> **Archived testnet instructions.** VeyLora now runs on Elysium Mainnet (99901). Do not use these settings or addresses with real funds. See the [mainnet guide](../docs/MAINNET.md).

The bridge stays on VeyLora. Native deposit, withdrawal and claim calls are
prepared in the browser and approved by the user's wallet. Testnet chain
IDs, the connected account, the canonical contracts and gas are checked
before approvals. The site does not hold any wallet key. Public
transaction hashes are retained in browser session storage for tracking;
read-only checks use public testnet RPCs over HTTPS.

Supported verification: **native HYPE** in both testnet directions. Deposits
from HyperEVM Testnet 998 to Elysium Testnet 99801 require one canonical
Nitro native deposit per source transaction. Withdrawals require one
canonical native ArbSys message with empty calldata. This does not cover
ERC-20 transfers, swaps, other providers, batched messages, retryable
tickets or any mainnet route. A verified deposit arrives in the public
destination wallet, never immediately as an available private note. A separate
Veylora Vault deposit is needed; this tracker cannot certify that vault step.

- Rollup pairing is recorded in the Hypedexer-operated node configuration,
  [pinned at e24d657](https://github.com/Enigma-Validator/elysium-rpc-node/blob/e24d657da78ab5e3ed0a14697f13586265a56100/config/chainInfo.json).
- The typed child hash follows the Arbitrum SDK's
  [EthDepositMessage calculation](https://github.com/OffchainLabs/arbitrum-sdk/blob/cbb96c6f7f84d71bdef65d0fd9d3d7275a236711/packages/sdk/src/lib/message/ParentToChildMessage.ts#L764-L793).
- Source success, paired canonical Bridge/Inbox events, a matching payload hash,
  and a successful matching type 0x64 child receipt and transaction are all
  required for "wallet delivery confirmed". Outages remain unknown.
- In the reverse direction, check the Elysium receipt, the pinned HyperEVM
  Outbox's pairing with the canonical Bridge and active status, and the
  Outbox spent bit at the withdrawal position. An unspent message is not a
  credit and is not labelled claimable. VeyLora derives a proof against the confirmed canonical root and prepares a separate HyperEVM claim for wallet approval. The claim still needs HyperEVM Testnet gas; this version does not sponsor it or deduct fees from the payout.
- Verify the linked 998-to-99801 delivery and the exact Outbox claim independently. A wallet credit is never represented as a spendable Vault note; adding funds to the Vault is a separate wallet-approved action.

Run `node --test scripts/test-elysium-bridge-tracker.mjs scripts/test-elysium-bridge-wallet.mjs` (Node 22.18+ with
TypeScript stripping) and `npm run build`. The automated test fixture uses
synthetic addresses, receipts and positive/negative RPC mocks. A genuine native
deposit tree and the Kinetiq handoff must still be checked on testnet.

Unconfirmed receipts are checked every 15 seconds for up to eight attempts (at least
105 seconds from the first to the eighth check). A missing receipt or temporary
RPC error cannot confirm failure. After the window pauses, **Check again**
starts a new read-only window for the same hash without re-submitting funds.
An initiated withdrawal can be checked again manually without starting another.
