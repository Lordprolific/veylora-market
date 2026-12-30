# VeyLora Strategies pilot

Use the same Git revision for the factory, app and worker. The pilot supports one explicitly approved basket per dedicated keeper. Do not offer unrestricted public automation with this configuration.

## Verified deployment on HyperEVM 999

Both contracts are already deployed. Do not repeat deployment or send funds to either address.

- [Pricing module](https://hyperevmscan.io/tx/0x228efb24f2e301a4bb13932524e0df6868fa94c47c0873cda03b2dac85eee9cc) at `0x591ab0a90fa7b83b03af72718df61f91d39a0db2`
- [Factory](https://hyperevmscan.io/tx/0x969db0ca983f1ed2043409388c349d04dfde8bfaf44a700cc340e92abb7de5e0) at `0x4ea211F44F525F25890fb620f081F773f1F7f27E`, block 55281435

Both deployed runtimes matched the compiled build and the factory pricing getter returned the expected module. A read-only create simulation succeeded. This does not validate funded deposits or a hosted keeper. Keep deposits disabled on public previews.

## Original deployment procedure for reference

1. Use your OKX EVM account on HyperEVM mainnet, chain 999. Keep the seed and signing key in the wallet. Gas is paid in native HYPE. Never fund the factory address.
2. On the verified Vercel preview open /factory.html. Choose OKX, then Connect and estimate. Compare both base creation code hashes with your local build. The factory transaction also appends the verified pricing address as its constructor argument. Run the following from a clean checkout with Node 24.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --input-type=module -e "import {compileBaskets} from './strategies/compile.mjs'; import {keccak256} from 'viem'; const {pricing,factory}=compileBaskets(); for(const artifact of [pricing,factory]) console.log(keccak256(artifact.bytecode))"
```

3. Use two zero-value contract creations on standard blocks. First deploy BasketPricing. Keep its transaction hash and select Check transaction. After confirmation and runtime verification the page enables the factory step. Use the same account and repeat for BasketFactory. Its constructor checks the exact pricing runtime hash. Neither step needs token approvals. Review both final fees in OKX. The setup screen budgets a maximum of 0.001 HYPE combined before signing. The wallet controls final fees. If interrupted, check activity first, then paste the latest hash into the same build. Never resend an unresolved transaction.
4. Set BASKET_FACTORY_ADDRESS to the verified address on the preview only. Leave BASKET_DEPOSITS_ENABLED unset until the pilot. The client rejects unknown bytecode. Keep the same compiler and contract source for withdrawals. Migrations require preserving the previous registry and exit client.

## Keeper

1. Create a dedicated Privy app. Create two separate key quorums in Wallet infrastructure → Authorization keys. Keep the owner private key offline. Use the second key only for the worker. Store secrets in a server secret manager. Never use VITE_ names or commit secrets.
2. Create a default-deny Ethereum policy. Initially deny signing or restrict the destination to a non-spendable placeholder. Before enabling the worker, allow only eth_signTransaction on chain 999 to the verified pilot basket with zero value and exact data 0x7d7c2a1c for rebalance(). Enforce gas limits at the signer too. Do not permit arbitrary messages, approvals, transfers, export or changing policy. Keep policy administration separate. Check that the provider rejects a different destination and calldata before funding.
3. Use a persistent Node 24 worker with a private, writable state directory. Run npm ci at repository root as above, then npm ci --prefix strategies/worker --ignore-scripts. Configure PRIVY_APP_ID, PRIVY_APP_SECRET, KEEPER_OWNER_ID, KEEPER_SIGNER_ID, KEEPER_POLICY_ID and a stable random UUID as KEEPER_CREATION_ID. Run node strategies/worker/keeper.mjs create once. Retain the same creation ID on any retry. Check the wallet in Privy. Set PRIVY_WALLET_ID and BASKET_KEEPER_ADDRESS from the response.
4. Set BASKET_KEEPER_ADDRESS on the preview and enable BASKET_DEPOSITS_ENABLED=true only on an access-controlled pilot deployment. Verify access protection first. Connect a pilot wallet with HyperEVM USDC and HYPE, create an empty basket, then record the basket address and zero-based registry index. Restrict the Privy policy to that exact basket before authorising it. Verify the worker address on the wallet transaction. Approve only the exact pilot amount, then deposit with automation explicitly selected. Revoke any unused approval if entry fails. Positions are public.
5. Configure the worker with BASKET_FACTORY_ADDRESS, BASKET_OWNER_ADDRESS, BASKET_ADDRESS, BASKET_INDEX, MAX_GAS_PRICE_WEI, MAX_FEE_HYPE and PENDING_FILE (absolute path on persistent storage). Use owner-approved positive fee ceilings. Run node strategies/worker/keeper.mjs check to verify registry, bytecode, owner and operator. Fund the keeper only with a capped HYPE gas balance after the policy checks. Keep the owner key offline. Inject PRIVY_AUTHORIZATION_KEY for the restricted signer only.
6. Run node strategies/worker/keeper.mjs run as one supervised instance. It checks every minute, stops on failure, pause or expiry, and submits only eligible rebalances. Alert on process exit, stale prices, low balance, pending file age and RPC errors. Never auto-delete the marker. If a transaction is ambiguous, stop the worker and reconcile the pending hash, receipt, account nonce and on-chain policy before manually clearing it. Do not run two instances.
7. Verify live receipt, targets, cooldown, handling of a restart, withdrawal, claims and pause. Review costs and price behaviour under stress. A dedicated pilot worker does not cover future users. Implement registry-based enrolment, fee budgets, nonce coordination, policy updates and monitoring before wider rollout.

## Pricing

Kinetiq's factory-independent accounting conversion is checked against its manager and a pinned accountant. The HyperSwap market must pass its 15-minute TWAP check. A RedStone kHYPE price up to one hour old must agree with the protocol and market within 1%. Between one and six hours, the old USD value is ignored and the maximum pool deviation from the protocol conversion narrows to 0.5%. Beyond six hours or on an invalid feed response, new kHYPE exposure and rebalances stop. These are proposed application limits, not a published feed service guarantee. The accounting rate is a redemption reference, not a guaranteed exit price. Owner exits do not require the price feed.
