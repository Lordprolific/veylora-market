# Private HYPE lab

The dashboard Vault is independent of marketplace wallet sign-in and RFQ settlement. It defaults to read-only, never selects mainnet, and does not send money when the configuration is missing. The wallet and settlement path in the current marketplace remains unchanged.

## Deployment gate

- Use Elysium testnet (99801) and disposable funded wallets only. Do not use mainnet keys or assets.
- Deploy and review a Veylora-operated, guarded Gloam ShieldPoolPayments vault with native HYPE and explicit deposit caps. The stock Gloam testnet deployment script configures USDC only. Confirm final ceremony verifier contracts, guard ownership, disabled setup mode, fee, caps, deployed bytecode, and deployment block. A code hash pins the reviewed deployment; it is not a substitute for checking its verifier configuration.
- Operate a dedicated, funded testnet relay with restricted send permissions. The Gloam-format relay must report health with GET and accept only the exact pool's transfer/unshield calls for chain 99801. Reject unknown calls, impose request and gas caps, simulate writes, and serialize nonce use. Keep its signer in a server-side secret store. Never fall back to the sender's wallet for a private send. A separate withdrawal recovery path is required before accepting real funds.
- Set the VITE_HYPE_* fields in an isolated preview. They contain no private keys. Set the vault runtime code hash to Keccak-256 of verified bytecode. Keep the public build disabled until the following evidence exists.

## Walkthrough

1. With two wallets in separate browser profiles, connect explicitly on Elysium testnet. On another network, the app must refuse to send.
2. Deposit a small amount of test HYPE. Confirm the pool event shows the exact amount and depositor. The GUI must not credit an unconfirmed deposit.
3. Share wallet B’s receive tag. In A, use Pay privately and confirm the explorer shows the relay, not A’s wallet, as the submitter. Send the encrypted code to B. A wrong receive key must not open it.
4. Claim the code using B. Verify the pool emitted B’s fresh commitment and B’s confirmed balance increased by exactly the payment amount. Reject replay. The transfer is not final for B until the claim (sweep) confirms.
5. Withdraw a whole note to a public testnet address. Verify the recipient, amount, live fee, and balance update. Verify revert, dropped response, reconciliation, account switch, and persistence across reloads. Record hashes, never keys, plain notes, or encrypted claim codes.
6. Disable writes on incorrect chain, vault bytecode, paused relay, or failed proof-artifact integrity check.

Deposits and withdrawals show public wallet addresses and amounts. This initial browser lab stores encrypted notes locally, has no portable backup, and uses encrypted claim codes rather than a discovery service. A smaller vault can offer a smaller privacy set. Do not use this lab for real funds. Mainnet requires a separate decision, independent review of the deployed config, durable user recovery, relay operations and applicable compliance controls.
