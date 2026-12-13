export interface VerifiedLaunch {
  chainId: 99901
  token: string
  transaction: string
  poolId: string
  totalSupply: string
  decimals: number
  block: string
  market: string
}
export function isVerifiedLaunch(value: unknown): value is VerifiedLaunch
