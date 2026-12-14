# Testnet: invoice delivery and giveaways

> [!WARNING]
> **Archived testnet instructions.** VeyLora now runs on Elysium Mainnet (99901). Do not use these settings or addresses with real funds. See the [mainnet guide](MAINNET.md).

- A paid invoice posts an encrypted note in the relay's shared inbox before broadcasting the Elysium testnet transfer. Only the recipient's existing Vault key opens it. The browser queries the same cursor-based feed as every other Vault, without a wallet address, receive tag, invoice ID or authentication header.
- The recipient's original Vault checks the confirmed transaction against the verified pool and automatically secures the incoming note on its next visible scan. The sender initially knows the note secret; it is only credited after the recipient's sweep into a new note confirms. An offline recipient or unavailable relay can delay credit. This does not provide independent protection against network/timing correlation.
- Existing recipient-bound claim links remain valid. A giveaway is separate and single-use: whoever claims successfully first gets the note. A numeric or word/phrase answer is optional, client-side only, and can be guessed offline if it is short. Do not use personal information for clues or describe short codes as strong security.
- A verified session can review links using the existing encrypted Vault journal in the same browser profile, even when a new tab cannot see the EVM provider. A signed-in giveaway recipient without a local journal may start a new one; this does not recover balances from another browser. Invoice review cannot open a missing Vault journal, and public deposits and withdrawals still require the selected wallet.
