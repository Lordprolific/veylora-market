# VeyLora payment usernames

Feature branch only. The registry has no mainnet address yet. The UI is disabled by default. These are VeyLora names, independent of any other namespace.

## Pricing and timing

The proposed annual tiers for 3, 4 and 5–20 ASCII characters are 50, 15 and 5 reference units. The contract adds 25 basis points once to the proportional registration or renewal price, rounding up to a single base unit. Payment transfers have no added username charge. Six months is half a 365-day year. A name stops resolving on expiry. The original owner has 30 days to renew before anyone else can claim it. There is no auto-renewal.

The constructor fixes a standard ERC-20, fee recipient and integer base units per reference unit. It does not follow exchange rates. Confirm the asset, conversion policy, fee recipient and paid terms before deployment. A dynamic equivalent requires separate pricing logic. Use a token with exact transfers and boolean returns.

## Privacy and safety

The name, controlling wallet, registration fee, receive tags and their history are public. RPC providers can observe lookups. A name does not authenticate a person. Compare the fingerprint directly over an independent channel. A registration commitment hides the choice until reveal, without guaranteeing availability. A cancelled or failed checkout can leave an allowance, so review it before retrying.

Use Receive to register on one asset, then use Receive on the other asset to link that Vault separately. Renewing keeps existing tags. Updating a tag cannot recover past funds. Retain the original site data. Pay privately resolves the selected asset, verifies the destination again after proving, and uses the existing encrypted invoice delivery channel. No name is attached to the inbox payload. Resolution is not atomic with the relay. A change after the final check cannot redirect an already sealed payment to a new key.

## Verification

Install the repository dependencies and use Node 24. Start an isolated disposable Anvil with no fork using
`anvil --host 127.0.0.1 --port 8892 --chain-id 99901 --block-time 1`.
Run `node --experimental-strip-types contracts/local-check.mjs` on a fresh instance. It creates a local mock token, tests registry transactions and advances the local clock. Run `node --experimental-strip-types --test tests/*.test.mjs` and `npm run build` for the app.

Before launch, independently review the contract, verify the selected token and treasury, deploy with a wallet authorised for gas, and pin the deployed address, runtime hash and constructor settings in nameDeployment. Test wallet checkout, cancellation and recovery, and private payment receipt in separate browsers on both assets before production.
