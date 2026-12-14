import type { Provider } from './elysium-market-auth'
export const MAINNET_CHAIN_ID: string
export function publicMainnetSnapshot(provider: Provider): Promise<{account:string;balance:bigint}>
export function formatMainnetHype(raw:bigint): string
