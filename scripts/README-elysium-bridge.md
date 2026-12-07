# Elysium Testnet bridge verification

The bridge page hands users off to the Kinetiq Testnet bridge. Veylora does not
sign, submit, or store wallet credentials. Only a public transaction hash is
remembered in browser session storage, to preserve it across an accidental
refresh. The hash is sent directly to the selected public RPCs over HTTPS.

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
  credit and is not labelled claimable. Kinetiq handles eligibility, proofs,
  and submission of the separate HyperEVM claim, which needs testnet gas.
- Before offering direct signing or claiming a private composable route, capture
  the current Kinetiq app route, an authorized 998 test transfer with a linked 99801
  receipt, and the recorded, spendable Veylora Vault note. Do not substitute a
  simulation, fake hash or a destination wallet balance for the vault evidence.

Run `node --test scripts/test-elysium-bridge-tracker.mjs` (Node 22.18+ with
TypeScript stripping) and `npm run build`. The automated test fixture uses
synthetic addresses, receipts and positive/negative RPC mocks. A genuine native
deposit tree and the Kinetiq handoff must still be checked on testnet.

Unconfirmed receipts are checked every 15 seconds for up to eight attempts (at least
105 seconds from the first to the eighth check). A missing receipt or temporary
RPC error cannot confirm failure. After the window pauses, **Check again**
starts a new read-only window for the same hash without re-submitting funds.
An initiated withdrawal can be checked again manually without starting another.
