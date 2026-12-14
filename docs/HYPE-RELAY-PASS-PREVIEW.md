# Private Vault relay pass pilot

> [!WARNING]
> **Archived testnet instructions.** VeyLora now runs on Elysium Mainnet (99901). Do not use these settings or addresses with real funds. See the [mainnet guide](MAINNET.md).

This is a VeyLora Elysium testnet-only experiment. It is not a production privacy guarantee. Issuance checks a linked test wallet and signs four blind messages per batch. When the browser runs out, it can request another batch without waiting for a daily reset. Giveaways and other private testnet operations share this pass pool; no giveaway identifier is sent to the issuer. Temporary request throttles, signer capacity and gas balance still apply. Redemption is a separate request without the account token, wallet address (except the deliberately public withdrawal destination), login cookies, or referrer. The relay checks the signature and scope and atomically spends the nonce digest before acquiring the existing signer lane. The signer, contract, proof validation, exit limit, per-transaction fee ceiling and relay balance floor remain in place.

This uses [RFC 9474](https://www.rfc-editor.org/rfc/rfc9474.html), not a claim of Privacy Pass interoperability. The pilot key is shared across every test participant and scoped to the test vault; never issue per-account keys. The passes grant gas sponsorship, not access to notes. Unused passes are cached in the browser for the shared vault and key, not under an account ID. A pilot key can be revoked in the verifier. Passes have no per-token timestamps, and spent digests must remain until the signing key is retired; do not prune them while the key is trusted.

The cryptography does not disguise timing or network information. Hosting/ingress can see IP and timing, and a small test group is inherently easy to correlate. Shared project credentials are not operator isolation. Public funding/withdrawal flows can still be tracked. Never log request bodies, Authorization, Cookie, blind issuance payloads, or pass proofs. Do not imply privacy from the operator solely because the browser omitted credentials.

## Isolation and verification gates
- Use only a protected Preview deployment with the isolated rehearsal database and signer. Keep `HYPE_RELAY_PASS_PREVIEW` unset in shared preview configuration and production.
- In the isolated preview set `HYPE_RELAY_PASS_PREVIEW=true`, a fresh `HYPE_RELAY_PASS_SIGNING_JWK` (issuer only in the production design), shared public `HYPE_RELAY_PASS_VERIFY_JWK`, the same public key in `VITE_HYPE_RELAY_PASS_VERIFY_JWK`. Verify the exact key/pool settings without emitting secrets.
- Test the pass migrations first on the isolated rehearsal DB. Test two independent browser sessions, payment, invoice, claim and public withdrawal. Confirm that devtools network requests have no wallet session token/cookie/referrer on the relay endpoint. Check hosting/telemetry access and retention separately.
- Check pass replay with a different operation, concurrent redeem, invalid proof, a busy signer, and uncertain transport recovery, without retrying a signed transaction.
- Before promising privacy from the operator or enabling mainnet: put issuer and relay on separate credentials/roles and review their ingress/logs; design wallet-independent pass caching, key rotation and expiry, durable issuance/redemption limits, retry/recovery UX and a realistic metadata threat model. Compare against Gloam only after equivalent end-to-end verification.

The public testnet uses a separate production key and only enables the pass path with `HYPE_RELAY_PASS_ENABLED=true`. Claims here are limited to what the new relay receives directly and must not imply resistance to IP/timing correlation.
