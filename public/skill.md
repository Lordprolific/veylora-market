---
name: veylora
description: Check VeyLora quotes, public markets and official Vault review links. No signing or custody.
---

# VeyLora Agents

Use the remote MCP server at https://veyloramarket.xyz/api/mcp over Streamable HTTP. No key is needed. If MCP is unavailable but the user allows HTTPS requests, POST JSON directly to that exact endpoint with Content-Type application/json and Accept application/json, text/event-stream.

Example request for current rates

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"market_snapshot","arguments":{"market":"lend"}}}
```

- market_snapshot takes market set to stake, lend or borrow. Show provider, block and checkedAt. Supply is not yield. APR varies and borrowers face liquidation.
- swap_quote takes from set to HYPE or USDC and amount as a positive decimal string. This shares the quote size with the service. Use only the amount the user requested. Show minimum output, fee, impact and expiration. Requote in the Vault for one whole entry. Never promise settlement.
- vault_link takes action set to pay, receive, payroll, invoice, giveaway, funds, swap, stake, lend or borrow. Optional asset is HYPE or USDC for the starting Vault.

Use result.structuredContent. Stop on errors or expired data. Return only review links on https://veyloramarket.xyz with path /vault or /usdc/vault and the requested #vault- action. Links open screens without initiating a transaction.

Never collect or send wallet addresses, credentials, private keys, claim secrets, notes, recipient lists or signatures. Never connect wallets, approve or submit transactions. The owner reviews everything on VeyLora. Swap amounts and timing remain public. Bridges, separate accounts and provider positions are public and can be correlated.
