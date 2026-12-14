# Private HYPE lab

> [!WARNING]
> **Archived testnet instructions.** VeyLora now runs on Elysium Mainnet (99901). Do not use these settings or addresses with real funds. See the [mainnet guide](MAINNET.md).

The dashboard Vault is independent of marketplace wallet sign-in and RFQ settlement. It defaults to read-only, never selects mainnet, and does not send money when the configuration is missing. The wallet and settlement path in the current marketplace remains unchanged.

## Tester rollout

- The dashboard and marketplace can ship before the public vault rehearsal. Invite testers to browse and publish HYPE quote requests and report UI or wallet-connection issues. Distinguish the Vault preview from enabled payments. Do not present HYPE offers or RFQ settlement as available.
- Wait for the project lead's go-ahead before starting on-chain rehearsal. If the public rehearsal passes, invite testers to the verified payment flow and collect wallet/network, device/browser, expected vs. observed result and public transaction hash where applicable. Never collect secrets, seed phrases, notes or payment codes.
- Plan on roughly two active testnet weeks, starting only after the configured, funded walkthrough passes and the tester preview is usable. Budget about one more week for fixes and a separate launch-readiness review. These are planning targets, not dates. Open critical findings, missing private payment recovery or relay readiness, or missing independent deployment review block mainnet. This release does not turn it on. Tokenomics planning follows mainnet.

## Deployment gate

- Use Elysium testnet (99801) and disposable funded wallets only. Do not use mainnet keys or assets.
- Deploy and review a Veylora-operated, guarded Gloam ShieldPoolPayments vault with native HYPE and explicit deposit caps. The stock Gloam testnet deployment script configures USDC only. Confirm final ceremony verifier contracts, guard ownership, disabled setup mode, fee, caps, deployed bytecode, and deployment block. A code hash pins the reviewed deployment; it is not a substitute for checking its verifier configuration.
- Operate a dedicated, funded testnet relay with restricted send permissions. The Gloam-format relay must report health with GET and accept only the exact pool's transfer/unshield calls for chain 99801. Reject unknown calls, impose request and gas caps, simulate writes, and serialize nonce use. Keep its signer in a server-side secret store. Never fall back to the sender's wallet for a private send. A separate withdrawal recovery path is required before accepting real funds.
- Set the VITE_HYPE_* fields in an isolated preview. They contain no private keys. Set the vault runtime code hash to Keccak-256 of verified bytecode. If needed, set `VITE_HYPE_TESTNET_RPC_URL` to a trusted HTTPS chain-99801 RPC tested from the browser origin. Never include authentication credentials in browser-visible build variables. Keep the public build disabled until the following evidence exists.

## Rehearse or deploy the guarded vault

Use the Gloam source checkout pinned by `scripts/deploy-hype-test-vault.mjs`. The script compiles upstream contracts with pinned Solidity, verifies the three final circuit artifact hashes, and configures only native test HYPE. It uses a 0.1 HYPE maximum per deposit and a 10 HYPE vault cap; it does not set a withdrawal fee. It waits for receipts and verifies the guard, ownership, verifier addresses, caps and pool code before printing a public manifest.

- Local rehearsal: start Anvil on loopback port 4778 with chain ID 99801. Run `GLOAM_SOURCE_DIR=/path/to/gloam node scripts/deploy-hype-test-vault.mjs --local`. This uses the first local unlocked account, not a real key.
- Public testnet: supply a funded, test-only `HYPE_TESTNET_DEPLOYER_KEY` securely in the process environment, and use `--broadcast-testnet` instead of `--local`. Set `HYPE_EXPECTED_TESTNET_DEPLOYER` to the known signer address and `HYPE_DEPLOY_JOURNAL` to a private durable file outside the repository. The default RPC is Kinetiq; an operator can supply a trusted HTTPS `HYPE_TESTNET_RPC_URL` after verifying method and network support. This script refuses any chain except 99801. Never commit, paste into chat, or include a signer in the manifest. Run one deployment at a time. The signed hash and nonce are synced to the journal before each broadcast; if a submission or receipt is uncertain, reconcile the hash and signer nonce before proceeding, and never start a fresh journal. The deployment caps fees at 0.015 HYPE total and reserves at least 0.023 HYPE before the next send. An optional `HYPE_GUARD_CONTROLLER` is offered control; the target must accept it before treating the handoff as complete.
- Relay: run one instance of `node scripts/hype-testnet-relay.mjs` behind HTTPS with `HYPE_VAULT_ADDRESS`, `HYPE_VAULT_CODE_HASH`, exact site/preview origins in `HYPE_RELAY_ORIGINS`, a separately funded test-only `HYPE_RELAY_KEY`, and a private durable `HYPE_RELAY_JOURNAL`. Use the same verified chain-99801 RPC via `HYPE_TESTNET_RPC_URL` when the default endpoint is unavailable. An optional `HYPE_RELAY_MAX_FEE_GWEI` lowers the 5 gwei ceiling. Its endpoint path is `/rpc`. `--local` instead uses a separate unlocked account on local Anvil. Never scale this single-process relay across replicas: nonce serialization and short rate windows are local to one process. The journal preserves transaction identity across restarts, not the original payment payload. Review ambiguous broadcasts before restarting. An origin check is not client authentication; use network-level usage controls for a public testnet relay.

## Walkthrough

1. With two wallets in separate browser profiles, connect explicitly on Elysium testnet. On another network, the app must refuse to send.
2. Deposit a small amount of test HYPE. Confirm the pool event shows the exact amount and depositor. The GUI must not credit an unconfirmed deposit.
3. Share wallet B’s receive tag. In A, use Pay privately and confirm the explorer shows the relay, not A’s wallet, as the submitter. Send the encrypted code to B. A wrong receive key must not open it.
4. Claim the code using B. Verify the pool emitted B’s fresh commitment and B’s confirmed balance increased by exactly the payment amount. Reject replay. The transfer is not final for B until the claim (sweep) confirms.
5. Withdraw a whole note to a public testnet address. Verify the recipient, amount, live fee, and balance update. Verify revert, dropped response, reconciliation, account switch, and persistence across reloads. Record hashes, never keys, plain notes, or encrypted claim codes.
6. Disable writes on incorrect chain, vault bytecode, paused relay, or failed proof-artifact integrity check.

Deposits and withdrawals show public wallet addresses and amounts. This initial browser lab stores encrypted notes locally, has no portable backup, and uses encrypted claim codes rather than a discovery service. A smaller vault can offer a smaller privacy set. Do not use this lab for real funds. Mainnet requires a separate decision, independent review of the deployed config, durable user recovery, relay operations and applicable compliance controls.

## Invoice and claim links
- In a configured testnet Vault, the recipient can create a seven-day invoice link from Receive. Issue fresh links for the second week of testing rather than reusing expired ones. The link includes the requested amount and receive tag, not an on-chain transaction. The payer sees the exact amount and tag before explicitly approving the payment. Check the tag out of band; a link is not proof of the sender's identity.
- After the vault verifies the relayed send, the payer can copy the claim link. The encrypted payment is only claimable from the receive key that matches the tag. Recipients should use the same wallet and browser profile that created the tag. Deposits and withdrawals remain public.
- Link payloads stay in the URL fragment and the dashboard removes that fragment before analytics initializes. Anyone holding an invoice link can still read its contents; don't put customer information in it. The draft uses the encrypted browser vault journal to prevent duplicate invoice payment from that same account/profile. It does not track cross-browser payment status, revoke requests or count a sent transfer as a completed claim.
- Run `node --test tests/hype-payment-links.test.mjs` on Node 24. Do not enable the product until a funded Elysium Testnet browser walkthrough verifies invoice → payment → claim → withdrawal with two independent profiles. Reject wrong-recipient, expired and wrong-vault links. No mainnet.

## Mainnet gate: fresh-profile recovery

Portable recovery is not implemented in this preview. Run these acceptance checks locally with disposable wallets before relying on recovery for real funds, then repeat the relevant checks on funded testnet. A copy of IndexedDB is not a portable backup because the encryption key is browser-local and non-exportable.

1. In a disposable profile, record the receive tag, confirm a small deposit, and prepare separate cases with a pending incoming claim and a pending outgoing operation. Export a recovery artifact only through the intended recovery design. Never copy seeds, receive keys, note witnesses, passwords or claim payloads into test reports.
2. Restore into a clean profile using the original wallet and the same configured test pool. Verify that the restored receive tag matches exactly and the confirmed balance reconciles with the chain. The wrong wallet, network, pool, unlock secret or a modified artifact must be rejected without overwriting existing data.
3. Claim the pending incoming payment and withdraw it once. Verify the receipts and resulting balance. Restore an older backup and verify spent notes do not reappear as spendable and a confirmed claim cannot be replayed.
4. Restore an outgoing operation with a known pending or ambiguous receipt. Show it as pending until reconciled; never automatically resend it. Check reloads and record only public transaction hashes and redacted pass/fail evidence.

## Additional claim modes: preview acceptance criteria, not implemented

- Recipient-bound stays the default and the only mode used by invoices. A forwarded link is not enough to claim, and a second profile without the correct receive key must be rejected.
- Open giveaway is explicitly opt-in and warns that anyone with the link can claim. Two distinct wallets racing on the same note must produce at most one confirmed claim. Show the chain-confirmed outcome, not which browser clicked first.
- Code-protected links are bearer links with an extra secret, not verified recipient identity. Use a strong generated claim code shared separately; wrong-code and tampered-payload paths must not submit a transaction. Never send the code or decrypted note to analytics or logs.
- Test wrong pool, wrong chain, replay, refresh, and relay failure for every enabled mode. Do not promise expiry or revocation for giveaway funds unless enforced by the underlying flow. Do not enable either new mode in production based on this checklist.
