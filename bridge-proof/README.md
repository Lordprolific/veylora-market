# Recipient-private bridge experiment

This is a standalone offline proof check. No source approval, transfer, receipt or refund is implemented. The shipped wallet bridge stays public.

The recipient generates an Elysium native HYPE note. A second proof engine checks its public commitment, amount and native asset. The lab sizes a proposed HyperEVM Inbox retryable ticket calling the Vault directly. It deliberately discards the spend secret, uses zero placeholders for fees and refunds, and returns no usable transaction. **Never fund lab commitments.** The ticket selector, network limits, fee budget and destination acceptance have not been verified on this route.

The sender, funding amount, timing, pools and transfer linkage remain observable. The commitment does not identify a recipient wallet. A valid proof alone cannot tell a sender whether a payment request came from the intended recipient. This does not provide sender anonymity, amount privacy or unlinkability across networks.

## Reproduce

Use Node 24 and npm dependencies from the repository root. Set VEY_PROOF_DIR to a directory containing the pinned SDK files pq/pq_prover.wasm, pq/shield.pqc and shield.wasm from the SDK artifact origin. The proof module checks the SHA-256 pins before loading the files.

```sh
export VEY_PROOF_DIR=/path/to/circuits
node --experimental-strip-types --test tests/*.test.mjs
node bridge-proof/build.mjs "$VEY_PROOF_DIR" /tmp/bridge-lab.html
```

Open the HTML file in a WebAssembly-capable browser. The page blocks network connections. No extensions, keys or accounts are necessary.

## Before any transfer implementation

1. Verify the deployed Inbox, pool bytecode, allowed calldata, destination proof verification cost and available capacity with forked execution on both networks. Compare with actual chain limits.
2. Save the note in the recipient's encrypted journal before releasing a request. Require recovery testing, authenticated request delivery and one-use protection against replay, substitution and public commitment front-running.
3. Bind the source receipt, retryable creation and redemption, pool event and credit to the same request. Test cancellation, timeout, cap exhaustion, reorgs, unexpected refund address aliasing and failed redemption. Never silently switch to a public wallet payout.
4. Independently review contracts and client code before any funded rollout. The reverse route needs its own privacy design.

## Separate RPC experiments · 15 December 2026

Outside the offline HTML, a disposable 0.01 HYPE proof was tested with read-only RPC calls and a synthetic sender balance override. The Elysium pool runtime hash matched the app pin. The Vault accepted shieldBound via eth_call (gas estimate 5651526). Increasing both the amount argument and call value by one wei without regenerating the proof reverted. HyperEVM Inbox createRetryableTicket returned a ticket number in a separate eth_call with illustrative fee parameters. No transaction was submitted and no ticket exists from the simulation.

The source accepting a message does not validate the destination proof. These tests do not simulate the sequencer, real funding, cross-chain redemption, finality or recovery. No transferable balance is created.

## Hosted demo

The public bridge links to a separate sandboxed document at /bridge-proof/. The build embeds the SDK-pinned proof artifacts from circuits/ (gzip copies of the files above) after checking their SHA-256 hashes. Production forbids network calls and same-origin storage access in the demo. Generate proofs locally only. The demo is separate from the mainnet flow below.

## Bridge to Vault on mainnet

[Bridge to Vault](https://veyloramarket.xyz/private-bridge/#vault) supports native HYPE from HyperEVM to Elysium. The public transfer and Vault deposit require separate wallet approvals. If the deposit fails, check both receipts and the Elysium wallet balance before retrying. Do not bridge twice.

1. In **Receive HYPE privately**, the recipient connects their Elysium wallet, enters the exact amount and creates a request. Keep the same wallet, browser and site data. The request file cannot restore access to funds.
2. Share the file privately with one sender. Confirm the 24-character code over a separate trusted channel. It checks file integrity. Anyone with the file can derive the code, so verify the other person independently.
3. The sender bridges HYPE to their own Elysium wallet, reserving extra HYPE for gas. After both receipts verify, choose **Recipient Vault**, load the file, enter the code and check the amount before approval. **My Vault** deposits to the sender instead.
4. The recipient refreshes the HYPE Vault in the original browser. Only confirmed, unspent notes count toward the balance.

The sender address, transfer amounts, timing and deposit commitment are public. The deposit omits the recipient wallet address. Anyone with the file can link it to the deposit. The app accepts requests for 24 hours. This does not revoke the proof on-chain. Never send a replacement without checking whether the original was funded.

The offline lab discards the spending secret. Never use lab proofs for real funds.
