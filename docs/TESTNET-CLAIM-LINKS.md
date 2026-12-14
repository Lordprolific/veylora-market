# Testnet claim links

> [!WARNING]
> **Archived testnet instructions.** VeyLora now runs on Elysium Mainnet (99901). Do not use these settings or addresses with real funds. See the [mainnet guide](MAINNET.md).

New private-payment and giveaway links expose their type through a branded
preview page. Previews are static: no amount, identity, claim status, locator,
or secret goes into social metadata.

The browser encrypts the complete existing ticket with a random AES-GCM key.
The URL fragment carries only that key. The service sees a derived lookup ID
and the encrypted envelope, not the fragment, wallet session, or plaintext.
Hosting and messaging apps can still observe network and sharing metadata.
An open giveaway is a bearer link; only share it where it should be claimed.
An answer-protected giveaway still requires its answer. A private payment
still needs the intended Vault to unlock its recipient-encrypted ticket.

The short-link service stores bounded encrypted envelopes for this testnet
pool, with request throttles and an append-only storage ceiling. If storing
an envelope fails, Copy claim link falls back to the self-contained fragment
on the matching preview route. Older /vault links remain supported.
