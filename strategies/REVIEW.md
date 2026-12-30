# VeyLora Strategies internal review, 30 December 2026

**Release decision — hold deposits.** Scope covers Basket, BasketFactory, Preview, the wallet client and the monitor. This is an internal source review with integration tests. It does not attest to the security of external markets, wallets, RPCs, or the wider application.

| Finding | Change and evidence |
| --- | --- |
| High · A single deployment would give the deployer control over the only basket. | A factory creates independent baskets with the caller as permanent owner. No operator withdrawal or upgrade path. Two callers tested locally. |
| High · A fully utilised lending market or a failed token transfer could prevent useful withdrawals. | Added partial credit withdrawal directly to the owner, independent liquidity removal and per-token claims. Simulated 100 USDC partial withdrawal and recovery of the other positions. No promise of immediate credit liquidity. |
| High · Entry accepted pool-relative prices without owner output floors. | Enforce new shares, kHYPE balance growth and minted units separately. Client applies 0.5% tolerance to supplied output quotes, rejects quotes over 60 seconds old and expires entry after 120 seconds. Impossible LP floor rolled back funding and all earlier positions. A trustworthy quote source still needs to be wired to the wallet. |
| Medium · Unrestricted timing of a due rebalance. | Only the owner or designated keeper may execute. Six runs maximum during seven days with a one-day cooldown. Pause and withdrawals permanently disable automation. The original seventh run could never fit. |
| Medium · Execution accounting and confirmation. | Check actual input and output balances, LP principal collection, nonzero targets after rounding and final drift. Verify wallet atomic status, on-chain policy event, deployed code, owner and weights. |
| Medium · Keeper configuration. | Check operator, chain, runtime, gas and polling bounds. Halt on write ambiguity. Operational recovery and monitoring still needed. |

## Wallet pilot update

The dashboard uses a two-transaction exact USDC approval and deposit after basket creation. The production transaction is quoted with a read-only call to the actual owner basket. A second preflight checks the floored transaction. Revocation is available if entry is cancelled. The older atomic helper is separate. Deposits default to off. The preview setup page can sign a real factory deployment. The simulator stays local.

Run the client tests with Node 24 and the locked dependencies. Start separate isolated Anvil instances on 127.0.0.1 with chain ID 999, one-second blocks, base fee zero and gas price 1000000000. Use port 8560 for tests/basket-local.mjs and 8561 for tests/basket-wallet-local.mjs. The wallet test uses unlocked local accounts and disposable mock token and lending code. It covers a rejected request, wrong account, approval and revocation, entry, six day advances, unauthorised rebalances and exit. Run tests/basket-live.mjs separately for read-only HyperEVM calls with temporary balances and price failure fixtures. No live signature is covered by those tests.

See [the pilot guide](worker/README.md) for the price controls and keeper setup. The staking accountant is checked against Kinetiq's registry and on-chain manager. Its conversion does not provide an independent update timestamp. Six hours is a conservative operating cutoff chosen for this pilot and must be reviewed against observed market conditions.

## Remaining release checks

* Verify an actual wallet signature, final transaction receipts, reload recovery, owner withdrawal and pause with a controlled pilot. Verify the deployed code and creation event. Never deploy Preview.
* Test the managed wallet policy and hosted worker with a capped balance. Verify keeper recovery on interruption, operator rotation, alerting, gas controls and policy expiry. Wider adoption needs enrolment beyond the single allowlisted pilot.
* NAV excludes uncollected fees and approximates full-range principal. Full unwind can be costly. Confirm behaviour under liquidity stress before public use.
* USDC or other token restrictions, market illiquidity, donations that exceed the 10,000 USDC ceiling, and oracle observation failures can interrupt execution. Cash reserves stay in the wallet. On-chain positions are public.
