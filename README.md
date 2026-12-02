# Veylora Market

Veylora is a Web3 deal desk for OTC transactions, DAO procurement, and Web3 services. Publish an RFQ, collect offers, award the lowest eligible offer after the deadline, and verify private HYPE settlement on Elysium Testnet (99801).

[Marketplace](https://veylora-market.vercel.app/marketplace) · [Network Lab](https://veylora-market.vercel.app/testnet.html)

## Development

Use Node.js 22 or later, a Supabase project with anonymous sign-ins enabled, and a Vercel-compatible environment for the API routes. Apply the base schema and migrations on a new database. Configure the values in `.env.example`. Keep the Supabase service key and cron secret server-side.

```sh
npm ci
npm run build
npm run dev
```

Vite serves the UI. Use Vercel development or a preview deployment to exercise the serverless routes. The wallet signs a single-use five-minute challenge. Cloak receiving keys are derived locally from a separate wallet signature. The underlying Veylora session is browser-local. Cross-device recovery is unavailable.

## Private HYPE settlement

1. The bidder generates a Cloak address with their connected wallet and commits an offer.
2. After award, the RFQ owner funds their Cloak balance with test HYPE and sends the exact winning amount to the bidder's Cloak address. The deposit is public. The send uses Cloak's relayer.
3. The owner submits the transaction hash after three Elysium confirmations. The winner opens the encrypted note in their wallet and submits a note opening tied to the address and winning amount.
4. Veylora checks the pool, chain, transaction, and note commitment. The owner can then complete the RFQ. A confirmed transaction can settle one RFQ.

Keep `PRIVATE_HYPE_SEND_ENABLED=false` until a funded send succeeds with the configured relayer on chain 99801. Set `VITE_CLOAK_RELAYER_URL` if using a verified replacement relayer. Check browser access to the relayer, the pinned proving artifacts, and the receipt verification flow before enabling sending.

RFQs are public. Access policies restrict offer reads to the submitting bidder. Veylora receives the receipt opening for the awarded payment and can correlate it with that RFQ. Wallet signatures, Cloak spend and viewing keys, and wallet recovery phrases stay off the Veylora server, except for the single-use Veylora sign-in signature. Use test assets only.
