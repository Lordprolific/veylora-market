export function isVerifiedLaunch(data) {
  if (!data || data.chainId !== 99901 ||
    !/^0x[0-9a-f]{40}$/i.test(data.token) || /^0x0{40}$/i.test(data.token) ||
    !/^0x[0-9a-f]{64}$/i.test(data.transaction) ||
    !/^0x[0-9a-f]{64}$/i.test(data.poolId) ||
    !/^[1-9][0-9]{0,76}$/.test(data.totalSupply) ||
    !/^[1-9][0-9]{0,19}$/.test(data.block) ||
    !Number.isInteger(data.decimals) || data.decimals < 0 || data.decimals > 255) return false
  if (typeof data.market !== 'string') return false
  return !data.market || data.market.toLowerCase() ===
    'https://montramarkets.xyz/token/' + data.token.toLowerCase()
}
