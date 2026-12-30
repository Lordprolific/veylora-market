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

## Reproduction

Run from the project root after installing locked dependencies.

1. Run `node --experimental-strip-types --test tests/strategies.test.mjs tests/basket-client.test.mjs` for 15 tests including mocked wallet and keeper behaviour.
2. Start a fresh isolated `anvil --chain-id 999 --block-time 1 --host 127.0.0.1 --port 8560` and run `node tests/basket-local.mjs`. Verifies deployment and ownership, then 13 rejection cases.
3. Run `node tests/basket-live.mjs` with curl installed for six public HyperEVM eth_call simulations and four additional feed rejection scenarios. Uses injected balances and code. The preview advances the cooldown synthetically. No persistent state, signing or gas payment.

## Open release risks

* The preview is simulation only. Deploy only BasketFactory, verify runtime and creation logs, and publish the verified address. Never deploy Preview. The compiled client accepts an injected signing wallet and explicit deployment gas budget.
* Wire authenticated position discovery, fresh per-leg quotes, wallet creation and atomic approval plus entry, pending transaction recovery, pause, individual asset claims and withdrawal controls. Test with a supported real wallet. Never infer custody from a URL.
* Configure a separate gas payer and persistent scheduler. Verify actual cooldown, blocked transactions, expiry, downtime, operator rotation by closing and reopening, and restart handling with a capped canary before public use.
* Spot and 15-minute TWAP checks now also require agreement within 1% of external references. HYPE uses the HyperCore oracle (perp index 159), kHYPE and USDC use the market’s RedStone feeds. Reject kHYPE older than one hour, USDC older than 24 hours, or USDC outside 0.995–1.005 USD. These are initial engineering limits. The precompile does not return a separate update timestamp. Validate feed liveness and these limits before funding. NAV excludes uncollected fees and approximates full-range principal. Full unwind can be costly. Review fee accounting and liquidity stress before releasing automated trading.
* USDC or other token restrictions, market illiquidity, donations that exceed the 10,000 USDC ceiling, and oracle observation failures can interrupt execution. Cash reserves stay in the wallet. On-chain positions are public.
