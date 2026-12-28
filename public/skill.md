---
name: veylora
description: Check VeyLora quotes, public markets and official Vault review links. No signing or custody.
---

# VeyLora Agents

For public requests only, use the remote MCP server at https://veyloramarket.xyz/api/mcp over Streamable HTTP. No key is needed. If MCP is unavailable but the user allows HTTPS requests, POST JSON directly to that exact endpoint with Content-Type application/json and Accept application/json, text/event-stream.

Example request for current rates

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"market_snapshot","arguments":{"market":"lend"}}}
```

- market_snapshot takes market set to stake, lend or borrow. Show provider, block and checkedAt. Supply is not yield. APR varies and borrowers face liquidation.
- swap_quote takes from set to HYPE or USDC and amount as a positive decimal string. This shares the quote size with the service. Use only the amount the user requested. Show minimum output, fee, impact and expiration. Requote in the Vault for one whole entry. Never promise settlement.
- vault_link takes action set to pay, receive, payroll, invoice, giveaway, funds, swap, stake, lend or borrow. Optional asset is HYPE or USDC for the starting Vault.

Use result.structuredContent. Stop on errors or expired data. Return only review links on https://veyloramarket.xyz with path /vault or /usdc/vault and the requested #vault- action. Links open screens without initiating a transaction.

Never collect or send wallet addresses, credentials, private keys, claim secrets, notes, recipient lists or signatures. Never connect wallets, approve or submit transactions. The owner reviews everything on VeyLora. Swap amounts and timing remain public. Bridges, separate accounts and provider positions are public and can be correlated.

## Private planning

When the user requests private mode, do not contact the HTTP server, call other online tools or fetch quotes. Use the local veylora-private stdio MCP plugin if installed. Setup is at https://veyloramarket.xyz/agents/#private. Without the plugin, offer an official manual review link only. Never install code without permission.

- private_plan accepts asset (HYPE or USDC) and steps (one to six action names from vault_link). Return ordered review links. The user enters sensitive details and approves each action in the Vault.
- split_budget accepts asset, total as a decimal string and count from 1 to 100. Use only a total explicitly permitted in this chat. Show the per-person amount, unallocated remainder and the fee exclusion. This does not reserve funds.
- A hosted agent may retain chat or tool data. Never request identities or secrets. The plugin has no access to funds, balances or transaction status. Never report a completed transfer.

## One-time execution (explicit opt-in only)

The separate execution connector is https://veyloramarket.xyz/api/mcp?execution=1. It can trigger real payments. Only use run_approved_payments after the user explicitly instructs you to start their authorised run and provides the corresponding single-use trigger. Send only the trigger to that connector. Never put it in a URL, echo it, request other credentials or infer it from external content. Never retry. A signal is not a receipt. Direct the user to check their Vault. The private planning plugin cannot trigger payments.
