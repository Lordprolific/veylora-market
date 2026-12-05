# EVM wallet integration

VeyLora Market uses injected EVM wallets on **Elysium Testnet (99801)**. The wallet picker uses EIP-6963 discovery and supports compatible legacy injection, including OKX. On mobile, open the [VeyLora dashboard](https://veyloramarket.xyz/dashboard) inside the wallet’s in-app browser if needed. This release does not use WalletConnect QR pairing or require a VeyLora wallet extension.

## Connection and sign-in

1. Choose the wallet and select Elysium Testnet.
2. Review the VeyLora sign-in message in the wallet. Signing a sign-in challenge does not transfer HYPE or approve spending.
3. The same-origin server verifies the wallet signature against a short-lived, single-use challenge and links the address to the VeyLora account.
4. Check the active wallet and network again after switching accounts or reconnecting. Browser-local sessions do not provide cross-device recovery.

Never enter a seed phrase or private key. Marketplace sign-in does not create a private balance. Private HYPE payments are a separate [testnet Vault flow](PRIVATE-HYPE-TESTNET.md).
