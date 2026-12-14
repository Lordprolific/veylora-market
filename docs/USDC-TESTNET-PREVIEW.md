# USDC testnet preview

> [!WARNING]
> **Archived testnet instructions.** VeyLora now runs on Elysium Mainnet (99901). Do not use these settings or addresses with real funds. See the [mainnet guide](MAINNET.md).

This is a separate preview, not a change to the existing HYPE Vault.
- The only allowed USDC is the six-decimal test token at `0x7d29d8047b905000459c0e80c34a26ceedcb47b2`, chain 99801. The current HYPE pool's USDC deposit limit is zero. Raising it in that pool requires the immutable 72-hour delay.
- A fresh USDC-only Vault uses limits of 1 test USDC per deposit and 25 in total at setup. It retains the same verifier checks and guard. Testnet HYPE still pays gas. Neither chain ID nor currency is inferred from a link.
- Configure a separate preview deployment with its own vault address, deployment block, code hash, relay, signing keys and allowlisted testers. Use the four opt-in settings in .env.example only in the isolated preview. The existing HYPE configuration remains default. Do not enable or promote to production. A preview with missing configuration does not take payments.
- Rehearse: run an isolated EVM with chain ID 99801 at 127.0.0.1:4778; run the deploy script with `--local --usdc` and the pinned upstream checkout; use the local manifest with `node scripts/rehearse-usdc-vault-local.mjs`. Synthetic USDC has no value and cannot be used on public testnet.
- Before enabling online: verify token, contract and controller; fund a disposable test signer from an approved testnet source; then verify deposits, invoice review and delivery across two signed-in wallets, encrypted claims and giveaways, withdrawals, refresh/duplicate recovery and a mobile wallet session. Do not use mainnet funds or apply the preview environment to the production alias.
- HYPE↔USDC swaps are a separate public wallet flow. Enable only after the exact testnet router and both directions have verified quotes and settlement. The read-only route below does not verify settlement.

A separate, read-only Swap panel can be enabled with `VITE_TESTNET_SWAP_QUOTE_PREVIEW=true`. It reads both directions through Dex Da Costa’s published Elysium Testnet router, with the router and pool bytecode pinned. Do not enable `VITE_TESTNET_SWAP_WRITE_PREVIEW` until the wallet and receipt checks have passed. The two features do not share balances, approvals or custody.

Keep both testers on the same stable branch preview host at `/vault/` for the entire rehearsal. Wallet journals and signed-in invoice handoff are origin-scoped. Do not switch to an immutable build URL mid-flow. On mobile, create an invoice for 0.125 test USDC, open on the signed-in payer wallet, confirm once, then verify the recipient receives 125,000 base units in their Vault. Reopen without a second payment and check the matching activity in both wallets.

The server intentionally rejects this USDC-only configuration in production. Do not promote the preview. A separately authorised release must preserve the live HYPE pool and legacy links while routing USDC to its own pool, and must verify both paths before any public traffic is switched.

For hosted verification, confirm both the browser and server settings point to the same isolated rehearsal project before turning on payment actions. Use a fresh wallet session to verify anonymous sign-in, confirm wallet linkage, and issue a relay pass. Marketplace records are intentionally out of scope in this preview.

After the invoice test, verify hosted shortening separately for both a recipient-bound payment and a giveaway. Copy the link, check that the URL has the expected `/claim/` or `/giveaway/` path and only a 43-character base64url fragment, and open it in a different browser on the same stable host. Confirm an exact Vault credit and rejection of a duplicate. A working long `#vault/` link is a fallback, not a pass. The preview hostname makes total length irrelevant; report the fragment length, never the claim key.
