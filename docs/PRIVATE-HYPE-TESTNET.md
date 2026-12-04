# Private HYPE lab

The dashboard Vault is independent of marketplace wallet sign-in and RFQ settlement. It defaults to read-only, never selects mainnet, and does not send money when the configuration is missing. The wallet and settlement path in the current marketplace remains unchanged.

## Tester rollout

- The dashboard and marketplace can ship before the public vault rehearsal. Invite testers to browse and publish HYPE quote requests and report UI or wallet-connection issues. Distinguish the Vault preview from enabled payments. Do not present HYPE offers or RFQ settlement as available.
- Wait for the project lead's go-ahead before starting on-chain rehearsal. If the public rehearsal passes, invite testers to the verified payment flow and collect wallet/network, device/browser, expected vs. observed result and public transaction hash where applicable. Never collect secrets, seed phrases, notes or payment codes.
- Plan on 7–9 days of testnet feedback before the mainnet decision. This is a target, not a date commitment. Open critical findings, missing private payment recovery or relay readiness, or missing deployment review block mainnet. This release does not turn it on.

## Deployment gate

- Use Elysium testnet (99801) and disposable funded wallets only. Do not use mainnet keys or assets.
- Deploy and review a Veylora-operated, guarded Gloam ShieldPoolPayments vault with native HYPE and explicit deposit caps. The stock Gloam testnet deployment script configures USDC only. Confirm final ceremony verifier contracts, guard ownership, disabled setup mode, fee, caps, deployed bytecode, and deployment block. A code hash pins the reviewed deployment; it is not a substitute for checking its verifier configuration.
- Operate a dedicated, funded testnet relay with restricted send permissions. The Gloam-format relay must report health with GET and accept only the exact pool's transfer/unshield calls for chain 99801. Reject unknown calls, impose request and gas caps, simulate writes, and serialize nonce use. Keep its signer in a server-side secret store. Never fall back to the sender's wallet for a private send. A separate withdrawal recovery path is required before accepting real funds.
- Set the VITE_HYPE_* fields in an isolated preview. They contain no private keys. Set the vault runtime code hash to Keccak-256 of verified bytecode. Keep the public build disabled until the following evidence exists.

## Rehearse or deploy the guarded vault

Use the Gloam source checkout pinned by `scripts/deploy-hype-test-vault.mjs`. The script compiles upstream contracts with pinned Solidity, verifies the three final circuit artifact hashes, and configures only native test HYPE. It uses a 0.1 HYPE maximum per deposit and a 10 HYPE vault cap; it does not set a withdrawal fee. It waits for receipts and verifies the guard, ownership, verifier addresses, caps and pool code before printing a public manifest.

- Local rehearsal: start Anvil on loopback port 4778 with chain ID 99801. Run `GLOAM_SOURCE_DIR=/path/to/gloam node scripts/deploy-hype-test-vault.mjs --local`. This uses the first local unlocked account, not a real key.
- Public testnet: supply a funded, test-only `HYPE_TESTNET_DEPLOYER_KEY` securely in the process environment, and use `--broadcast-testnet` instead of `--local`. It only targets the hardcoded Kinetiq testnet RPC and refuses any other chain. Never commit, paste into chat, or include a signer in the manifest. An optional `HYPE_GUARD_CONTROLLER` is offered control; the target must accept it before treating the handoff as complete.
- Relay: run one instance of `node scripts/hype-testnet-relay.mjs` behind HTTPS with `HYPE_VAULT_ADDRESS`, `HYPE_VAULT_CODE_HASH`, exact site/preview origins in `HYPE_RELAY_ORIGINS`, and a separately funded test-only `HYPE_RELAY_KEY`. Its endpoint path is `/rpc`. `--local` instead uses a separate unlocked account on local Anvil. Never scale this single-process relay across replicas: nonce serialization, short rate windows, and the submission cache are in memory. Review ambiguous broadcasts before restarting. An origin check is not client authentication; use network-level usage controls for a public testnet relay.

## Walkthrough

1. With two wallets in separate browser profiles, connect explicitly on Elysium testnet. On another network, the app must refuse to send.
2. Deposit a small amount of test HYPE. Confirm the pool event shows the exact amount and depositor. The GUI must not credit an unconfirmed deposit.
3. Share wallet B’s receive tag. In A, use Pay privately and confirm the explorer shows the relay, not A’s wallet, as the submitter. Send the encrypted code to B. A wrong receive key must not open it.
4. Claim the code using B. Verify the pool emitted B’s fresh commitment and B’s confirmed balance increased by exactly the payment amount. Reject replay. The transfer is not final for B until the claim (sweep) confirms.
5. Withdraw a whole note to a public testnet address. Verify the recipient, amount, live fee, and balance update. Verify revert, dropped response, reconciliation, account switch, and persistence across reloads. Record hashes, never keys, plain notes, or encrypted claim codes.
6. Disable writes on incorrect chain, vault bytecode, paused relay, or failed proof-artifact integrity check.

Deposits and withdrawals show public wallet addresses and amounts. This initial browser lab stores encrypted notes locally, has no portable backup, and uses encrypted claim codes rather than a discovery service. A smaller vault can offer a smaller privacy set. Do not use this lab for real funds. Mainnet requires a separate decision, independent review of the deployed config, durable user recovery, relay operations and applicable compliance controls.

## Invoice and claim links
- In a configured testnet Vault, the recipient can create a seven-day invoice link from Receive. The link includes the requested amount and receive tag, not an on-chain transaction. The payer sees the exact amount and tag before explicitly approving the payment. Check the tag out of band; a link is not proof of the sender's identity.
- After the vault verifies the relayed send, the payer can copy the claim link. The encrypted payment is only claimable from the receive key that matches the tag. Recipients should use the same wallet and browser profile that created the tag. Deposits and withdrawals remain public.
- Link payloads stay in the URL fragment and the dashboard removes that fragment before analytics initializes. Anyone holding an invoice link can still read its contents; don't put customer information in it. The draft uses the encrypted browser vault journal to prevent duplicate invoice payment from that same account/profile. It does not track cross-browser payment status, revoke requests or count a sent transfer as a completed claim.
- Run `node --test tests/hype-payment-links.test.mjs` on Node 24. Do not enable the product until a funded Elysium Testnet browser walkthrough verifies invoice → payment → claim → withdrawal with two independent profiles. Reject wrong-recipient, expired and wrong-vault links. No mainnet.
