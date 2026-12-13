export interface VerifiedLaunch {
  chainId: 99901
  token: string
  transaction: string
  poolId: string
  initialSupplyRaw: string
  totalSupplyRaw: string
  burnedSupplyRaw: string
  decimals: number
  block: string
  market: string
}
export function isVerifiedLaunch(value: unknown): value is VerifiedLaunch
export function formatSupply(raw: string, decimals: number): string
