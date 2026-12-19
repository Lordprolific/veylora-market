# Private payroll and OTC checks

From Vault choose Payroll, or Menu → Payroll on mobile. Choose the correct Vault first. HYPE and USDC have distinct balances and schedules. Preview uses real Elysium mainnet funds. No custom token payouts.

## Payroll

Manual entry opens first on phones. Add recipients individually and choose Private inbox or Claim link for each one. The summary shows the amounts, delivery methods and exact total for the selected list. Switching tabs keeps both drafts separate. Only the visible list goes to review.

For larger batches, open Import CSV. Replace or delete all sample rows, including the EXAMPLE prefixes and receive tag placeholder. Upload or paste a UTF-8 CSV with the header `name,amount,destination`. Enter a unique staff ID, a decimal amount and either a verified receive tag or the literal `LINK`. Review amounts and tags privately. A link is a bearer credential. The first claimant can spend it. Copy each link from the matching row and send it securely. Inbox transfers require the recipient to open their original Vault to collect. A confirmed row means the transfer settled, not that the recipient collected it.

Schedule one payment run, or repeat weekly, every two weeks or monthly. Dates use UTC. Monthly schedules clamp to the last day of a short month and return to the original day. The Vault shows due runs locally. Review starts a batch, skips elapsed periods and advances the reminder. No background signing. The end date limits starting a run. Stopping an existing run does not cancel future reminders.

Each run accepts up to 100 rows and a cap. Each row needs a single sufficiently large confirmed balance entry under existing Vault limits. The browser checks the remaining rows in CSV order. Each transfer settles independently. Pause takes effect between payments. Network or relay limits may interrupt a run. Refresh in the same browser, resolve any pending operation, review the remaining rows and resume. Never reimport to retry. Duplicate protection is per batch, not across different imports, browsers or wallets.

The encrypted local Vault journal holds schedules, staff names, amounts and results. Do not clear site data. No names or CSV are submitted to the relay. Local storage does not protect against a compromised browser. Exported reports contain plaintext names, amounts and public hashes. Secure them separately.

## Proof of funds

Agree privately on the asset, minimum and a fresh counterparty reference. Open Proof of funds in the matching Vault. Send the generated code privately. The checker enters those same terms and verifies the code against the configured pool. The proof lasts 15 minutes and uses up to four notes. It exposes spend identifiers that can be tracked later. It does not reserve funds, authenticate identity or guarantee settlement. Recheck before trading.

The holder proof uses Groth16 with pinned mainnet ceremony files from gloamtrade/gloam app/src/lib/proofs/artifacts.ts. It is separate from the transfer proof. Failed downloads, invalid proofs and unavailable chain data must never show success.

## Release checks

Before production verify both assets in separate sender and recipient sessions, including interrupted delivery, link collection, duplicate prevention and expired proofs. Verify a fresh proof independently and reject it after spending a backing note. Do not use actual staff records for testing.
