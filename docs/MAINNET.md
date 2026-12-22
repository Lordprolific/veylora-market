# VeyLora mainnet guide

[Documentation](README.md) · [Wallet setup](VEYLORA-WALLET-INTEGRATION.md) · [Dashboard](https://veyloramarket.xyz/dashboard)

## Choose the asset first

Elysium Mainnet uses chain ID **99901**. The Vault keeps HYPE, USDC and VEYLORA balances separate. Use the asset shown on the original payment, invoice or giveaway.

| Asset | Vault | Decimals | App amount ceiling | Link paths |
| --- | --- | ---: | ---: | --- |
| HYPE | [Open HYPE](https://veyloramarket.xyz/vault) | 18 | 0.1 HYPE | `/invoice`, `/claim`, `/giveaway` |
| USDC | [Open USDC](https://veyloramarket.xyz/usdc/vault) | 6 | 500 USDC | `/usdc/invoice`, `/usdc/claim`, `/usdc/giveaway` |
| VEYLORA | [Open VEYLORA](https://veyloramarket.xyz/veylora/vault) | 18 | 1,000,000,000 VEYLORA | `/veylora/invoice`, `/veylora/claim`, `/veylora/giveaway` |

These are [app validation limits](../src/lib/vault-payment-assets.ts) as of 22 December 2026. Deposits also depend on whether deposits are enabled, the current per-deposit cap and remaining pool capacity. Check the wallet review for fees. The USDC ceiling previously shown as 1 USDC has been updated.

## Follow the funds

1. **Bridge or swap.** The [bridge](https://veyloramarket.xyz/private-bridge/) connects HyperEVM Mainnet (999) and Elysium Mainnet (99901). Check both source and destination receipts. A bridge credit goes to your public wallet. A swap quote can change before execution.
2. **Add funds.** Select the Vault asset and review the amount. Deposits expose your wallet address and amount publicly. For token approvals, review the spender and allowance separately from the deposit.
3. **Send or request.** Use the recipient’s receive tag for a private payment. For invoices, verify the tag, amount and asset before paying. Creating or opening an invoice does not establish payment. Check the recipient’s Vault for delivery.
4. **Withdraw.** Review the destination and amount. The destination and withdrawal are visible on-chain.

Private transfers reduce public exposure of the sender–recipient relationship. A relay can observe request metadata and may associate activity with a signed-in account. Keep payment details out of public marketplace descriptions.

## Public multichain bridge

[Choose a source network](https://veyloramarket.xyz/multichain/) and a token. The LI.FI widget quotes available routes to native HYPE or USDCe on Elysium. USDCe here matches the asset address used in the USDC Vault. Solana senders need a compatible Solana wallet and an Elysium receiving address. Check the actual destination, minimum received, allowance, gas and route before signing. Availability depends on liquidity and provider support.

Use the widget history for these transfers. The native HyperEVM receipt tracker handles a different path. If status is unclear, check the existing transfer before submitting another one. A completed public transfer is a wallet credit. A Vault deposit takes a separate review and transaction. The recipient privacy demo cannot receive funds.

The [network allowlist](../multichain/routes.mjs) reflects successful unsigned quote checks, not funded settlement tests. The production build installs the widget with its own lockfile to isolate React versions. For local testing run `npm run build` and `npm run preview`.

## Share and track a claim

A recipient-bound claim is for the intended recipient. An open giveaway can be claimed once by **anyone with the full link**. For a protected giveaway, send the answer separately. The part after `#` carries the key for the encrypted ticket. Never paste a real claim URL into an issue, support chat or link checker.

On the creator’s original browser, open the dashboard with the same account. The visible dashboard checks tracked links roughly every 20 seconds and when you return to the tab. Large batches and network failures can take longer. A confirmed on-chain spend removes that link from the open list and adds a notification to the bell. Opening the page, an unsuccessful claim or a failed network read cannot close a link.

| If you see this | What to do |
| --- | --- |
| A claimed giveaway still appears open | Check the account, browser, site and asset. Leave the dashboard visible for the next check. Older open giveaways are checked automatically. |
| An older protected link asks for an answer | Enter the original answer once under **Check claim status** in your own Vault. The check derives the tracking information locally. |
| An older encrypted payment says “Status unavailable” | The sender lacks the tracking data for that link. Confirm receipt with the recipient before considering another payment. |
| A claim was interrupted or a prior transaction needs verification | Return to the same Vault and let it check the pending transaction. Keep site data intact. Confirm the existing transaction’s outcome before retrying. |
| The network is unavailable | Wait for connectivity and refresh the balance. A missing receipt does not establish failure. Avoid submitting a second payment while the first is unresolved. |

For [support](https://veyloramarket.xyz/contact), include the asset, approximate time, browser, wallet app and redacted error. Never share a seed phrase, key, private note, giveaway answer or full claim link.
