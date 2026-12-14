# EVM wallet integration

VeyLora Market uses injected EVM wallets on **Elysium Mainnet (99901)**. The wallet picker uses EIP-6963 discovery and supports compatible legacy injection, including OKX. On mobile, open the [VeyLora dashboard](https://veyloramarket.xyz/dashboard) inside the wallet’s in-app browser if needed. This release does not use WalletConnect QR pairing or require a VeyLora wallet extension.

## Connection and sign-in

1. Choose the wallet and select Elysium Mainnet.
2. Review the VeyLora sign-in message in the wallet. Signing a sign-in challenge does not transfer HYPE or approve spending.
3. The same-origin server verifies the wallet signature against a short-lived, single-use challenge and links the address to the VeyLora account.
4. Check the active wallet and network again after switching accounts or reconnecting. Browser-local sessions do not provide cross-device recovery.

Never enter a seed phrase or private key. Marketplace sign-in does not create a private balance.

## Refresh and disconnect

On reload, VeyLora checks accounts already authorised by the wallet. If the wallet is locked or permission has expired, unlock it and reconnect manually. Check the address before proceeding.

Disconnecting hides the active profile. Reconnecting the same wallet in the same browser can restore locally saved preferences. A different wallet, browser or site address can show a different profile.

**Preserve site data.** The wallet connection, profile and private Vault notes serve different purposes. A wallet signature alone cannot recover deleted notes. See the [mainnet guide](MAINNET.md) for HYPE and USDC payments and interrupted claims.
