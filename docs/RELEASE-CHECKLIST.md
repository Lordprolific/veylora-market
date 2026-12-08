# VeyLora release checklist

## Website and marketplace

- [ ] Run `npm ci` and `npm run build` from a clean checkout.
- [ ] Check the homepage, dashboard, marketplace and direct request links on desktop and mobile. Check keyboard navigation and reduced motion.
- [ ] Verify correct-chain wallet sign-in, wrong-network rejection, disconnect and account changes.
- [ ] Publish a test HYPE request and retrieve it in a signed-out browser. Check empty, failed, duplicate and expired states.
- [ ] Keep sample quotes separate from live requests. Do not claim live bidding, award or settlement until independently verified with distinct participants.
- [ ] Review row-level access and confirm server credentials are absent from the browser bundle.

## Private payments

- [ ] Follow the [Private HYPE testnet runbook](PRIVATE-HYPE-TESTNET.md). Verify chain, deployed Vault configuration, caps, relay and public receipts.
- [ ] Rehearse deposit, payment, claim and withdrawal with separate wallets; reject incorrect recipients and duplicate claims. Verify recovery and reconciliation before using real funds.
- [ ] Verify invoice request and paid states separately wherever invoices are enabled. A request or submitted transaction is not a confirmed payment.
- [ ] Keep payment writes disabled until the intended public testnet flow passes. A simulated bridge route is not a verified bridge.

## Mainnet

**Target:** Monday, 14 December 2026 at 10:00 UTC, subject to the checks below. The separate Montra token launch is planned for 12:00 UTC that day. The token launch does not enable real-funds features.

- [ ] Review contract, wallet, Vault, relay and data isolation from testnet. Verify the final limits, gas estimates, operations, incident response and rollback plan.
- [ ] Require a separate release decision and independent review before accepting real funds.
